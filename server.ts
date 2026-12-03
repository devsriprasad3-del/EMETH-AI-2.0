import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  addNote,
  appendAuditLog,
  createPendingTask,
  db,
  getAppSetting,
  getChatHistory,
  getLatestWeeklyPlan,
  getWalletSummary,
  initDatabase,
  saveChatMessage,
  setAppSetting,
} from './server/db.ts';
import {
  generateAndSaveWeeklyPlan,
  runAgentChat,
  runAutomatedInboxTriage,
} from './server/agent.ts';
import { validateTaskPayload } from './server/guardrails.ts';
import { GROQ_MODEL, isGroqConfigured, resolveProvider } from './server/llm.ts';
import {
  getSupabaseStatus,
  insertOrderToSupabase,
  requireSupabaseAuth,
  scheduleBackgroundSupabaseSync,
  syncAllDataToSupabase,
  type VerifiedSupabaseContext,
} from './server/supabase.ts';
import type {
  BillRecord,
  CalendarEventRecord,
  LlmPreference,
  ReminderRecord,
  TaskRecord,
} from './src/types.ts';

initDatabase();

const app = express();
app.use(express.json({ limit: '1mb' }));

// Automatically mirror all successful SQLite mutations to Supabase when configured
app.use('/api', (req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.path !== '/supabase/sync-all') {
    res.on('finish', () => {
      if (res.statusCode < 400) {
        scheduleBackgroundSupabaseSync(db);
      }
    });
  }
  next();
});

function parsePreference(val: unknown): LlmPreference {
  return val === 'mock' ? 'mock' : 'auto';
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'EMETH(AI)' });
});

app.get('/api/supabase/health', (_req, res) => {
  res.json(getSupabaseStatus());
});

app.get('/api/supabase/me', requireSupabaseAuth('user'), (_req, res) => {
  const ctx = res.locals.supabaseContext as VerifiedSupabaseContext;
  res.json({
    authMode: ctx.auth.authMode,
    userClaims: ctx.auth.userClaims,
    jwtClaims: ctx.auth.jwtClaims,
  });
});

app.get('/api/supabase/admin-status', requireSupabaseAuth('secret'), (_req, res) => {
  const ctx = res.locals.supabaseContext as VerifiedSupabaseContext;
  res.json({
    ok: true,
    authMode: ctx.auth.authMode,
    keyName: ctx.auth.keyName ?? 'default',
  });
});

app.get('/api/status', (_req, res) => {
  const untriaged = db
    .prepare(`SELECT COUNT(*) AS count FROM emails WHERE folder = 'inbox' AND triaged = 0`)
    .get() as { count: number };
  const pendingApprovals = db
    .prepare(`SELECT COUNT(*) AS count FROM tasks WHERE status = 'pending_approval'`)
    .get() as { count: number };
  const activeReminders = db
    .prepare(`SELECT COUNT(*) AS count FROM reminders WHERE status = 'active'`)
    .get() as { count: number };
  const unpaidBills = db
    .prepare(`SELECT COUNT(*) AS count FROM bills WHERE status = 'unpaid'`)
    .get() as { count: number };
  const wallet = getWalletSummary();
  const supabaseStatus = getSupabaseStatus();

  res.json({
    groq_configured: isGroqConfigured(),
    supabase_configured: supabaseStatus.configured,
    model: GROQ_MODEL,
    default_provider: resolveProvider('auto'),
    counts: {
      untriaged_inbox: untriaged.count,
      pending_approvals: pendingApprovals.count,
      active_reminders: activeReminders.count,
      unpaid_bills: unpaidBills.count,
    },
    live_balance: wallet.live_balance,
  });
});

// --- Persistent App Settings ---
app.get('/api/settings', (_req, res) => {
  const savedPref = getAppSetting('llm_preference');
  res.json({
    llm_preference: savedPref === 'mock' ? 'mock' : 'auto',
  });
});

app.put('/api/settings', (req, res) => {
  const pref = req.body?.llm_preference;
  if (pref !== 'auto' && pref !== 'mock') {
    res.status(400).json({ error: 'llm_preference must be "auto" or "mock".' });
    return;
  }
  setAppSetting('llm_preference', pref);
  appendAuditLog({
    event_type: 'SETTINGS_UPDATED',
    actor: 'user',
    entity_type: 'app_settings',
    summary: `Updated LLM inference mode preference to "${pref}".`,
    details: { llm_preference: pref },
  });
  res.json({ llm_preference: pref });
});

// --- Full Supabase Sync ---
app.post('/api/supabase/sync-all', async (_req, res) => {
  const result = await syncAllDataToSupabase(db);
  appendAuditLog({
    event_type: result.ok ? 'SUPABASE_FULL_SYNC' : 'SUPABASE_SYNC_PARTIAL',
    actor: 'user',
    entity_type: 'supabase',
    summary: result.ok
      ? `Synced all ${result.total_rows_synced} rows across 12 tables to Supabase.`
      : `Supabase sync completed with ${result.errors.length} issue(s); ${result.total_rows_synced} rows synced.`,
    details: {
      total_rows_synced: result.total_rows_synced,
      tables: result.tables,
      errors: result.errors,
    },
  });
  res.status(result.ok ? 200 : 207).json(result);
});

// --- Chat & Agent Loop ---
app.get('/api/agent/history', (_req, res) => {
  res.json({ messages: getChatHistory() });
});

app.delete('/api/agent/history', (_req, res) => {
  db.prepare(`DELETE FROM chat_messages`).run();
  saveChatMessage({
    role: 'assistant',
    content: 'Started a fresh Chief of Staff session. All SQLite state, approvals, and audit logs remain intact.',
    agent_state: 'done',
    pending_task_ids: [],
    tool_trace: [],
    llm_provider: 'system-init',
  });
  appendAuditLog({
    event_type: 'CHAT_SESSION_RESET',
    actor: 'user',
    entity_type: 'chat',
    summary: 'Cleared chat transcript and started a new session.',
  });
  res.json({ messages: getChatHistory() });
});

app.post('/api/agent/chat', async (req, res) => {
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!message || message.length > 2000) {
    res.status(400).json({ error: 'Message must be between 1 and 2000 characters.' });
    return;
  }
  const preference = parsePreference(req.body?.preference);
  const result = await runAgentChat(message, preference);
  res.json(result);
});

// --- Inbox & Automated Triage ---
app.get('/api/inbox', (_req, res) => {
  const emails = db
    .prepare(`SELECT * FROM emails ORDER BY received_at DESC, id DESC`)
    .all();
  res.json({ emails });
});

app.post('/api/inbox', (req, res) => {
  const sender = typeof req.body?.sender === 'string' ? req.body.sender.trim() : '';
  const senderEmail = typeof req.body?.sender_email === 'string' ? req.body.sender_email.trim() : '';
  const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
  const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';

  if (!sender || !senderEmail || !subject || !body) {
    res.status(400).json({ error: 'Sender, sender_email, subject, and body are required.' });
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(senderEmail)) {
    res.status(400).json({ error: 'Invalid sender_email format.' });
    return;
  }

  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO emails (sender, sender_email, subject, body, received_at, folder, triaged, risk_flag, blocked)
       VALUES (?, ?, ?, ?, ?, 'inbox', 0, 'none', 0)`,
    )
    .run(sender.slice(0, 120), senderEmail.slice(0, 160), subject.slice(0, 200), body.slice(0, 5000), now);
  const id = Number(info.lastInsertRowid);

  appendAuditLog({
    event_type: 'EMAIL_RECEIVED',
    actor: 'user_simulator',
    entity_type: 'email',
    entity_id: id,
    summary: `Simulated incoming email #${id} from ${senderEmail}: "${subject.slice(0, 80)}"`,
  });

  const email = db.prepare(`SELECT * FROM emails WHERE id = ?`).get(id);
  res.status(201).json({ email });
});

app.post('/api/inbox/triage', async (req, res) => {
  const preference = parsePreference(req.body?.preference);
  const summary = await runAutomatedInboxTriage(preference);
  const emails = db.prepare(`SELECT * FROM emails ORDER BY received_at DESC, id DESC`).all();
  res.json({ summary, emails });
});

// --- Approval Queue (Tasks) ---
app.get('/api/tasks', (_req, res) => {
  const tasks = db.prepare(`SELECT * FROM tasks ORDER BY id DESC`).all();
  res.json({ tasks });
});

app.patch('/api/tasks/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid task ID.' });
    return;
  }
  const task = db.prepare(`SELECT * FROM tasks WHERE id = ?`).get(id) as unknown as TaskRecord | undefined;
  if (!task) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  if (task.status !== 'pending_approval') {
    res.status(400).json({ error: 'Only pending_approval tasks can be edited.' });
    return;
  }

  const rawJsonString = req.body?.payload_json;
  if (typeof rawJsonString !== 'string') {
    res.status(400).json({ error: 'payload_json must be a JSON string.' });
    return;
  }

  let parsedPayload: unknown;
  try {
    parsedPayload = JSON.parse(rawJsonString);
  } catch (err) {
    res.status(400).json({
      error: `Invalid JSON syntax: ${err instanceof Error ? err.message : 'Unable to parse JSON'}`,
    });
    return;
  }

  const validation = validateTaskPayload(task.action_type, parsedPayload);
  if (!validation.valid || !validation.sanitized) {
    res.status(400).json({ error: validation.error || 'Payload validation failed.' });
    return;
  }

  const formattedJson = JSON.stringify(validation.sanitized, null, 2);
  const now = new Date().toISOString();

  db.prepare(`UPDATE tasks SET payload_json = ?, updated_at = ? WHERE id = ?`).run(formattedJson, now, id);

  appendAuditLog({
    event_type: 'TASK_PAYLOAD_EDITED',
    actor: 'user',
    entity_type: 'task',
    entity_id: id,
    summary: `Edited and validated JSON payload for pending Task #${id} (${task.action_type}).`,
    details: { updated_payload: validation.sanitized },
  });

  const updated = db.prepare(`SELECT * FROM tasks WHERE id = ?`).get(id);
  res.json({ task: updated });
});

app.post('/api/tasks/:id/approve', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid task ID.' });
    return;
  }
  const task = db.prepare(`SELECT * FROM tasks WHERE id = ?`).get(id) as unknown as TaskRecord | undefined;
  if (!task) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  if (task.status !== 'pending_approval') {
    res.status(400).json({ error: `Task #${id} is already ${task.status}.` });
    return;
  }

  let parsedPayload: unknown;
  try {
    parsedPayload = JSON.parse(task.payload_json);
  } catch {
    res.status(400).json({ error: 'Stored task payload is invalid JSON.' });
    return;
  }

  const validation = validateTaskPayload(task.action_type, parsedPayload);
  if (!validation.valid || !validation.sanitized) {
    res.status(400).json({ error: `Cannot approve invalid payload: ${validation.error}` });
    return;
  }

  const payload = validation.sanitized;
  const now = new Date().toISOString();

  try {
    db.exec('BEGIN IMMEDIATE');

    let resultMessage = '';

    if (task.action_type === 'pay_bill') {
      const billId = Number(payload.bill_id);
      const amount = Number(payload.amount);
      const bill = db
        .prepare(`SELECT * FROM bills WHERE id = ?`)
        .get(billId) as unknown as BillRecord | undefined;

      if (!bill) {
        throw new Error(`Bill #${billId} does not exist.`);
      }
      if (bill.status === 'paid') {
        throw new Error(`Bill #${billId} (${bill.vendor}) is already paid.`);
      }

      const wallet = getWalletSummary();
      if (amount > wallet.live_balance) {
        throw new Error(
          `Insufficient wallet balance ($${wallet.live_balance.toFixed(2)}) to pay $${amount.toFixed(2)}.`,
        );
      }

      db.prepare(`UPDATE bills SET status = 'paid', amount = ?, paid_at = ? WHERE id = ?`).run(
        amount,
        now,
        billId,
      );

      resultMessage = `Paid $${amount.toFixed(2)} to ${String(payload.payee)} (Bill #${billId}).`;
      appendAuditLog({
        event_type: 'BILL_PAID',
        actor: 'human_approved',
        entity_type: 'bill',
        entity_id: billId,
        summary: resultMessage,
        details: { task_id: id, bill_id: billId, amount, payee: payload.payee },
      });
    } else if (task.action_type === 'send_email') {
      const info = db
        .prepare(
          `INSERT INTO emails (sender, sender_email, subject, body, received_at, folder, triaged, triage_category, triage_summary, risk_flag, blocked)
           VALUES ('EMETH(AI) Executive', 'devsriprasad3@gmail.com', ?, ?, ?, 'sent', 1, 'Sent (Approved)', ?, 'none', 0)`,
        )
        .run(
          String(payload.subject),
          `To: ${String(payload.to)}\n\n${String(payload.body)}`,
          now,
          `Approved and dispatched to ${String(payload.to)}`,
        );
      const emailId = Number(info.lastInsertRowid);
      resultMessage = `Sent approved email #${emailId} to ${String(payload.to)}.`;
      appendAuditLog({
        event_type: 'EMAIL_SENT',
        actor: 'human_approved',
        entity_type: 'email',
        entity_id: emailId,
        summary: resultMessage,
        details: { task_id: id, to: payload.to, subject: payload.subject },
      });
    } else if (task.action_type === 'create_calendar_event') {
      const info = db
        .prepare(
          `INSERT INTO calendar_events (title, event_date, event_time, duration_mins, location, notes, source, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'approved_task', ?)`,
        )
        .run(
          String(payload.title),
          String(payload.event_date),
          String(payload.event_time),
          Number(payload.duration_mins ?? 30),
          String(payload.location ?? ''),
          String(payload.notes ?? ''),
          now,
        );
      const eventId = Number(info.lastInsertRowid);
      resultMessage = `Scheduled "${String(payload.title)}" on ${String(payload.event_date)} at ${String(payload.event_time)}.`;
      appendAuditLog({
        event_type: 'CALENDAR_EVENT_CREATED',
        actor: 'human_approved',
        entity_type: 'calendar_event',
        entity_id: eventId,
        summary: resultMessage,
        details: { task_id: id, event_id: eventId },
      });
    } else if (task.action_type === 'create_reminder') {
      const info = db
        .prepare(
          `INSERT INTO reminders (title, due_date, category, status, source_email_id, notes, created_at)
           VALUES (?, ?, ?, 'active', ?, ?, ?)`,
        )
        .run(
          String(payload.title),
          String(payload.due_date),
          String(payload.category ?? 'General'),
          payload.source_email_id ? Number(payload.source_email_id) : null,
          String(payload.notes ?? ''),
          now,
        );
      const remId = Number(info.lastInsertRowid);
      resultMessage = `Created reminder #${remId}: "${String(payload.title)}" due ${String(payload.due_date)}.`;
      appendAuditLog({
        event_type: 'REMINDER_CREATED',
        actor: 'human_approved',
        entity_type: 'reminder',
        entity_id: remId,
        summary: resultMessage,
        details: { task_id: id, reminder_id: remId },
      });
    }

    db.prepare(
      `UPDATE tasks SET status = 'approved', result_message = ?, updated_at = ? WHERE id = ?`,
    ).run(resultMessage, now, id);

    appendAuditLog({
      event_type: 'TASK_APPROVED',
      actor: 'user',
      entity_type: 'task',
      entity_id: id,
      summary: `Approved and executed Task #${id} (${task.action_type}): ${resultMessage}`,
      details: { action_type: task.action_type, payload },
    });

    addNote({
      title: `Executed Approved Task #${id}`,
      category: 'Execution Log',
      content: resultMessage,
      related_task_id: id,
    });

    db.exec('COMMIT');

    const updatedTask = db.prepare(`SELECT * FROM tasks WHERE id = ?`).get(id);
    res.json({ task: updatedTask, result_message: resultMessage });
  } catch (err) {
    db.exec('ROLLBACK');
    const message = err instanceof Error ? err.message : 'Approval execution failed';
    res.status(400).json({ error: message });
  }
});

app.post('/api/tasks/:id/reject', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid task ID.' });
    return;
  }
  const task = db.prepare(`SELECT * FROM tasks WHERE id = ?`).get(id) as unknown as TaskRecord | undefined;
  if (!task) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  if (task.status !== 'pending_approval') {
    res.status(400).json({ error: `Task #${id} is already ${task.status}.` });
    return;
  }

  const reason =
    typeof req.body?.reason === 'string' && req.body.reason.trim()
      ? req.body.reason.trim().slice(0, 240)
      : 'Rejected by user in Approval Queue.';
  const now = new Date().toISOString();

  db.prepare(
    `UPDATE tasks SET status = 'rejected', result_message = ?, updated_at = ? WHERE id = ?`,
  ).run(reason, now, id);

  appendAuditLog({
    event_type: 'TASK_REJECTED',
    actor: 'user',
    entity_type: 'task',
    entity_id: id,
    summary: `Rejected Task #${id} (${task.action_type}): ${reason}`,
    details: { action_type: task.action_type, reason },
  });

  addNote({
    title: `Rejected Task #${id} (${task.action_type})`,
    category: 'Approval Gate',
    content: `Task rejected without execution. Reason: ${reason}`,
    related_task_id: id,
  });

  const updatedTask = db.prepare(`SELECT * FROM tasks WHERE id = ?`).get(id);
  res.json({ task: updatedTask });
});

// --- Calendar & Reminders ---
app.get('/api/calendar', (_req, res) => {
  const events = db
    .prepare(`SELECT * FROM calendar_events ORDER BY event_date ASC, event_time ASC`)
    .all() as unknown as CalendarEventRecord[];
  const reminders = db
    .prepare(`SELECT * FROM reminders ORDER BY CASE WHEN status = 'active' THEN 0 ELSE 1 END, due_date ASC`)
    .all() as unknown as ReminderRecord[];
  res.json({ events, reminders });
});

app.post('/api/calendar', (req, res) => {
  const validation = validateTaskPayload('create_calendar_event', {
    title: req.body?.title,
    event_date: req.body?.event_date,
    event_time: req.body?.event_time,
    duration_mins: req.body?.duration_mins ?? 30,
    location: req.body?.location ?? '',
    notes: req.body?.notes ?? '',
  });
  if (!validation.valid || !validation.sanitized) {
    res.status(400).json({ error: validation.error });
    return;
  }
  const p = validation.sanitized;
  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO calendar_events (title, event_date, event_time, duration_mins, location, notes, source, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'user_manual', ?)`,
    )
    .run(
      String(p.title),
      String(p.event_date),
      String(p.event_time),
      Number(p.duration_mins),
      String(p.location ?? ''),
      String(p.notes ?? ''),
      now,
    );
  const eventId = Number(info.lastInsertRowid);
  appendAuditLog({
    event_type: 'CALENDAR_EVENT_CREATED',
    actor: 'user',
    entity_type: 'calendar_event',
    entity_id: eventId,
    summary: `User added calendar appointment "${String(p.title)}" on ${String(p.event_date)} at ${String(p.event_time)}.`,
  });
  const event = db.prepare(`SELECT * FROM calendar_events WHERE id = ?`).get(eventId);
  res.status(201).json({ event });
});

app.patch('/api/reminders/:id', (req, res) => {
  const id = Number(req.params.id);
  const status = req.body?.status === 'completed' ? 'completed' : 'active';
  const existing = db.prepare(`SELECT * FROM reminders WHERE id = ?`).get(id) as unknown as ReminderRecord | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Reminder not found.' });
    return;
  }
  db.prepare(`UPDATE reminders SET status = ? WHERE id = ?`).run(status, id);
  appendAuditLog({
    event_type: 'REMINDER_UPDATED',
    actor: 'user',
    entity_type: 'reminder',
    entity_id: id,
    summary: `Marked reminder #${id} ("${existing.title}") as ${status}.`,
  });
  const updated = db.prepare(`SELECT * FROM reminders WHERE id = ?`).get(id);
  res.json({ reminder: updated });
});

// --- Wallet ---
app.get('/api/wallet', (_req, res) => {
  res.json(getWalletSummary());
});

app.post('/api/wallet/queue-bill', (req, res) => {
  const billId = Number(req.body?.bill_id);
  if (!Number.isInteger(billId) || billId <= 0) {
    res.status(400).json({ error: 'Invalid bill_id.' });
    return;
  }
  const bill = db.prepare(`SELECT * FROM bills WHERE id = ?`).get(billId) as unknown as BillRecord | undefined;
  if (!bill) {
    res.status(404).json({ error: 'Bill not found.' });
    return;
  }
  if (bill.status === 'paid') {
    res.status(400).json({ error: 'Bill is already paid.' });
    return;
  }

  // Prevent duplicate pending tasks for the same bill
  const existingPending = db
    .prepare(`SELECT * FROM tasks WHERE status = 'pending_approval' AND action_type = 'pay_bill'`)
    .all() as unknown as TaskRecord[];
  const duplicate = existingPending.find((t) => {
    try {
      const p = JSON.parse(t.payload_json) as { bill_id?: number };
      return p.bill_id === billId;
    } catch {
      return false;
    }
  });
  if (duplicate) {
    res.json({ task: duplicate, already_queued: true });
    return;
  }

  const task = createPendingTask({
    action_type: 'pay_bill',
    summary: `Pay ${bill.vendor} invoice ${bill.invoice_ref} ($${bill.amount.toFixed(2)})`,
    risk_level: 'high',
    origin: 'wallet_ui',
    payload: {
      bill_id: bill.id,
      payee: bill.vendor,
      amount: bill.amount,
      reason: `${bill.category} invoice ${bill.invoice_ref} due ${bill.due_date}`,
    },
  });

  res.status(201).json({ task, already_queued: false });
});

// --- Weekly Plan ---
app.get('/api/weekly-plan', (_req, res) => {
  res.json({ plan: getLatestWeeklyPlan() });
});

app.post('/api/weekly-plan/generate', async (req, res) => {
  const preference = parsePreference(req.body?.preference);
  const plan = await generateAndSaveWeeklyPlan(preference);
  res.json({ plan });
});

// --- Notes (Read-Only Scratchpad) ---
app.get('/api/notes', (_req, res) => {
  const notes = db.prepare(`SELECT * FROM notes ORDER BY id DESC`).all();
  res.json({ notes });
});

// --- Audit Log & All Task Records ---
app.get('/api/audit', (_req, res) => {
  const auditLogs = db.prepare(`SELECT * FROM audit_log ORDER BY id DESC`).all();
  const tasks = db.prepare(`SELECT * FROM tasks ORDER BY id DESC`).all();
  res.json({ audit_logs: auditLogs, tasks });
});

// --- Website Orders (SQLite + Supabase Sync) ---
const ORDER_CATALOG: Record<string, number> = {
  'EMETH(AI) Executive Concierge': 299.0,
  'Q4 Operations & Cashflow Audit': 450.0,
  'Team Seat License (Annual)': 180.0,
  'Custom Workflow Integration': 750.0,
};

app.get('/api/orders', (_req, res) => {
  const orders = db.prepare(`SELECT * FROM orders ORDER BY id DESC`).all();
  res.json({
    orders,
    catalog: Object.entries(ORDER_CATALOG).map(([name, unit_price]) => ({ name, unit_price })),
    supabase: getSupabaseStatus(),
  });
});

app.post('/api/orders', async (req, res) => {
  const customerName = typeof req.body?.customer_name === 'string' ? req.body.customer_name.trim() : '';
  const customerEmail = typeof req.body?.customer_email === 'string' ? req.body.customer_email.trim() : '';
  const productName = typeof req.body?.product_name === 'string' ? req.body.product_name.trim() : '';
  const quantity = Number(req.body?.quantity);
  const company = typeof req.body?.company === 'string' ? req.body.company.trim().slice(0, 160) : '';
  const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 500) : '';

  if (!customerName || customerName.length > 120) {
    res.status(400).json({ error: 'Customer name is required (max 120 chars).' });
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {
    res.status(400).json({ error: 'Valid customer email is required.' });
    return;
  }
  if (!Object.prototype.hasOwnProperty.call(ORDER_CATALOG, productName)) {
    res.status(400).json({ error: 'Invalid product selected from catalog.' });
    return;
  }
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000) {
    res.status(400).json({ error: 'Quantity must be an integer between 1 and 1000.' });
    return;
  }

  const unitPrice = ORDER_CATALOG[productName];
  const totalAmount = Number((unitPrice * quantity).toFixed(2));
  const now = new Date().toISOString();
  const orderRef = `ORD-${Date.now().toString().slice(-6)}`;

  const syncResult = await insertOrderToSupabase({
    order_ref: orderRef,
    customer_name: customerName,
    customer_email: customerEmail,
    product_name: productName,
    quantity,
    unit_price: unitPrice,
    total_amount: totalAmount,
    company: company || null,
    notes: notes || null,
    status: 'submitted',
  });

  const info = db
    .prepare(
      `INSERT INTO orders (order_ref, customer_name, customer_email, product_name, quantity, unit_price, total_amount, company, notes, status, supabase_synced, supabase_record_id, supabase_error, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitted', ?, ?, ?, ?)`,
    )
    .run(
      orderRef,
      customerName,
      customerEmail,
      productName,
      quantity,
      unitPrice,
      totalAmount,
      company || null,
      notes || null,
      syncResult.synced ? 1 : 0,
      syncResult.recordId,
      syncResult.error,
      now,
    );

  const orderId = Number(info.lastInsertRowid);

  appendAuditLog({
    event_type: syncResult.synced ? 'ORDER_SYNCED_SUPABASE' : 'ORDER_SAVED_LOCAL',
    actor: 'order_form',
    entity_type: 'order',
    entity_id: orderId,
    summary: `Submitted order ${orderRef} (${quantity}x ${productName}, $${totalAmount.toFixed(2)})${syncResult.synced ? ' — synced to Supabase' : ' — saved locally (Supabase pending)'}`,
    details: {
      order_ref: orderRef,
      total_amount: totalAmount,
      supabase_synced: syncResult.synced,
      supabase_error: syncResult.error,
    },
  });

  addNote({
    title: `Order ${orderRef}: ${customerName}`,
    category: 'Orders',
    content: `${quantity}x ${productName} ($${totalAmount.toFixed(2)}) for ${customerEmail}.\nSupabase Sync: ${syncResult.synced ? `Synced (ID ${syncResult.recordId ?? 'ok'})` : `Local fallback (${syncResult.error ?? 'not configured'})`}`,
  });

  const order = db.prepare(`SELECT * FROM orders WHERE id = ?`).get(orderId);
  res.status(201).json({
    order,
    supabase_synced: syncResult.synced,
    supabase_error: syncResult.error,
  });
});

app.post('/api/orders/:id/sync', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid order ID.' });
    return;
  }

  const existing = db.prepare(`SELECT * FROM orders WHERE id = ?`).get(id) as
    | {
        id: number;
        order_ref: string;
        customer_name: string;
        customer_email: string;
        product_name: string;
        quantity: number;
        unit_price: number;
        total_amount: number;
        company: string | null;
        notes: string | null;
        status: string;
        supabase_synced: number;
      }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }

  if (existing.supabase_synced === 1) {
    res.json({ order: existing, supabase_synced: true, supabase_error: null });
    return;
  }

  const syncResult = await insertOrderToSupabase({
    order_ref: existing.order_ref,
    customer_name: existing.customer_name,
    customer_email: existing.customer_email,
    product_name: existing.product_name,
    quantity: existing.quantity,
    unit_price: existing.unit_price,
    total_amount: existing.total_amount,
    company: existing.company,
    notes: existing.notes,
    status: existing.status,
  });

  db.prepare(
    `UPDATE orders SET supabase_synced = ?, supabase_record_id = ?, supabase_error = ? WHERE id = ?`,
  ).run(syncResult.synced ? 1 : 0, syncResult.recordId, syncResult.error, id);

  if (syncResult.synced) {
    appendAuditLog({
      event_type: 'ORDER_SYNCED_SUPABASE',
      actor: 'order_sync_retry',
      entity_type: 'order',
      entity_id: id,
      summary: `Synced order ${existing.order_ref} to Supabase (record ID: ${syncResult.recordId ?? 'ok'}).`,
      details: { order_ref: existing.order_ref, supabase_record_id: syncResult.recordId },
    });
  }

  const updated = db.prepare(`SELECT * FROM orders WHERE id = ?`).get(id);
  res.json({
    order: updated,
    supabase_synced: syncResult.synced,
    supabase_error: syncResult.error,
  });
});

async function startServer() {
  const PORT = 3000;
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`EMETH(AI) server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();

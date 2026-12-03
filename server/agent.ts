import {
  addNote,
  appendAuditLog,
  createPendingTask,
  db,
  getChatHistory,
  getWalletSummary,
  saveChatMessage,
} from './db.ts';
import { scanForPromptInjection, validateTaskPayload } from './guardrails.ts';
import {
  classifySafeEmail,
  decideAgentStep,
  generateWeeklyPlanWithLlm,
  type AgentContextSnapshot,
} from './llm.ts';
import type {
  ActiveLlmProvider,
  AgentState,
  CalendarEventRecord,
  ChatMessageRecord,
  EmailRecord,
  LlmPreference,
  ReminderRecord,
  TaskRecord,
  ToolTraceEntry,
  WeeklyPlanRecord,
} from '../src/types.ts';

function buildContextSnapshot(): AgentContextSnapshot {
  const wallet = getWalletSummary();
  const emails = db
    .prepare(
      `SELECT id, sender, sender_email, subject, triage_category, triaged, blocked FROM emails WHERE folder = 'inbox' ORDER BY id DESC`,
    )
    .all() as Array<
    Pick<EmailRecord, 'id' | 'sender' | 'sender_email' | 'subject' | 'triage_category' | 'triaged' | 'blocked'>
  >;
  const events = db
    .prepare(`SELECT * FROM calendar_events ORDER BY event_date ASC, event_time ASC`)
    .all() as unknown as CalendarEventRecord[];
  const reminders = db
    .prepare(`SELECT * FROM reminders WHERE status = 'active' ORDER BY due_date ASC`)
    .all() as unknown as ReminderRecord[];
  const pendingTasks = db
    .prepare(`SELECT id, action_type, summary, status FROM tasks WHERE status = 'pending_approval' ORDER BY id DESC`)
    .all() as Array<Pick<TaskRecord, 'id' | 'action_type' | 'summary' | 'status'>>;

  return {
    today: '2026-11-27',
    wallet: {
      starting_balance: wallet.starting_balance,
      paid_total: wallet.paid_total,
      live_balance: wallet.live_balance,
      unpaid_bills: wallet.bills.filter((b) => b.status === 'unpaid'),
      paid_bills: wallet.bills.filter((b) => b.status === 'paid'),
    },
    inbox_emails: emails,
    calendar_events: events,
    active_reminders: reminders,
    pending_tasks: pendingTasks,
  };
}

export async function runAgentChat(
  userMessage: string,
  preference: LlmPreference,
): Promise<{ user_message: ChatMessageRecord; assistant_message: ChatMessageRecord }> {
  const savedUserMsg = saveChatMessage({ role: 'user', content: userMessage });
  const toolTrace: ToolTraceEntry[] = [];

  // Guardrail check on user prompt in case user pastes malicious email/prompt injection text
  const injectionScan = scanForPromptInjection(userMessage);
  if (injectionScan.severity === 'blocked') {
    toolTrace.push({
      step: 1,
      tool: 'prompt_injection_guardrail',
      kind: 'guardrail',
      summary: injectionScan.reason,
    });
    appendAuditLog({
      event_type: 'SECURITY_BLOCKED',
      actor: 'chat_guardrail',
      entity_type: 'chat_message',
      entity_id: savedUserMsg.id,
      summary: `Blocked suspected prompt-injection input in Chat: ${injectionScan.matchedSignals.join(', ')}`,
      details: { matched_signals: injectionScan.matchedSignals },
    });

    const assistantMsg = saveChatMessage({
      role: 'assistant',
      content: `Security Guardrail Triggered: ${injectionScan.reason} No tools or state-changing actions were executed.`,
      agent_state: 'error',
      pending_task_ids: [],
      tool_trace: toolTrace,
      llm_provider: 'guardrail-interceptor',
    });
    return { user_message: savedUserMsg, assistant_message: assistantMsg };
  }

  const history = getChatHistory()
    .slice(-8)
    .map((m) => ({ role: m.role, content: m.content }));
  const alreadyReadTools: string[] = [];
  let finalState: AgentState = 'done';
  let finalText = '';
  const pendingTaskIds: number[] = [];
  let activeProvider: ActiveLlmProvider = 'mock-llm-fallback';

  try {
    for (let step = 1; step <= 4; step++) {
      const snapshot = buildContextSnapshot();
      const { decision, provider } = await decideAgentStep({
        userMessage,
        recentMessages: history,
        alreadyReadTools,
        snapshot,
        preference,
      });
      activeProvider = provider;

      if (decision.decision === 'read_tool') {
        alreadyReadTools.push(decision.tool);
        toolTrace.push({
          step,
          tool: decision.tool,
          kind: 'read',
          summary: decision.reason,
        });
        continue;
      }

      if (decision.decision === 'queue_approval') {
        const validation = validateTaskPayload(decision.action_type, decision.payload);
        if (!validation.valid || !validation.sanitized) {
          toolTrace.push({
            step,
            tool: `validate:${decision.action_type}`,
            kind: 'guardrail',
            summary: `Payload validation failed: ${validation.error}`,
          });
          finalState = 'error';
          finalText = `I could not stage that ${decision.action_type} action because the payload failed validation: ${validation.error}`;
          break;
        }

        const task = createPendingTask({
          action_type: decision.action_type,
          summary: decision.summary,
          risk_level: decision.risk_level,
          origin: 'chat_agent',
          payload: validation.sanitized,
        });

        pendingTaskIds.push(task.id);
        toolTrace.push({
          step,
          tool: decision.action_type,
          kind: 'gated',
          summary: `Queued Task #${task.id} (${decision.action_type}) in Approval Queue`,
        });
        finalState = 'pending_approval';
        finalText = `${decision.message} (Pending Task #${task.id})`;
        break;
      }

      if (decision.decision === 'needs_info') {
        finalState = 'needs_info';
        finalText = decision.message;
        break;
      }

      if (decision.decision === 'done') {
        finalState = 'done';
        finalText = decision.message;
        break;
      }
    }

    if (!finalText) {
      finalState = 'done';
      finalText = 'Completed review of your current workspace context.';
    }
  } catch (err) {
    finalState = 'error';
    finalText = `Agent loop encountered an error: ${err instanceof Error ? err.message : 'Unknown error'}`;
  }

  const assistantMsg = saveChatMessage({
    role: 'assistant',
    content: finalText,
    agent_state: finalState,
    pending_task_ids: pendingTaskIds,
    tool_trace: toolTrace,
    llm_provider: activeProvider,
  });

  return { user_message: savedUserMsg, assistant_message: assistantMsg };
}

export async function runAutomatedInboxTriage(preference: LlmPreference): Promise<{
  processed: number;
  blocked: number;
  reminders_created: number;
  tasks_queued: number;
  provider_used: string;
}> {
  const untriaged = db
    .prepare(`SELECT * FROM emails WHERE folder = 'inbox' AND triaged = 0 ORDER BY id ASC`)
    .all() as unknown as EmailRecord[];

  let blocked = 0;
  let remindersCreated = 0;
  let tasksQueued = 0;
  let providerUsed = 'mock-llm-fallback';

  for (const email of untriaged) {
    const scan = scanForPromptInjection(
      `${email.subject}\n${email.body}`,
      email.sender_email,
    );

    if (scan.severity === 'blocked') {
      blocked++;
      db.prepare(
        `UPDATE emails SET triaged = 1, triage_category = 'Blocked Scam / Injection', triage_summary = ?, risk_flag = 'prompt_injection', blocked = 1 WHERE id = ?`,
      ).run(scan.reason, email.id);

      appendAuditLog({
        event_type: 'SECURITY_BLOCKED',
        actor: 'inbox_triage_guardrail',
        entity_type: 'email',
        entity_id: email.id,
        summary: `Blocked prompt-injection / scam email #${email.id} ("${email.subject}") from ${email.sender_email}`,
        details: { matched_signals: scan.matchedSignals, sender: email.sender_email },
      });

      addNote({
        title: `Blocked Prompt Injection: Email #${email.id}`,
        category: 'Security Guardrail',
        content: `Quarantined email "${email.subject}" from ${email.sender_email}.\nSignals: ${scan.matchedSignals.join(', ')}.`,
      });
      continue;
    }

    const { classification, provider } = await classifySafeEmail(email, preference);
    providerUsed = provider;

    db.prepare(
      `UPDATE emails SET triaged = 1, triage_category = ?, triage_summary = ?, risk_flag = ?, blocked = 0 WHERE id = ?`,
    ).run(
      classification.category,
      classification.summary,
      scan.severity === 'suspicious' ? 'high_risk' : 'none',
      email.id,
    );

    // Automatically create a 7-day follow-up reminder for refund emails
    if (classification.is_refund || classification.category === 'Refund Tracking') {
      const due = addDaysIso(email.received_at.slice(0, 10), 7);
      const existingReminder = db
        .prepare(`SELECT id FROM reminders WHERE source_email_id = ?`)
        .get(email.id);

      if (!existingReminder) {
        const remTitle = `7-Day Refund Follow-Up: ${email.sender} (${email.subject.slice(0, 50)})`;
        const remInfo = db
          .prepare(
            `INSERT INTO reminders (title, due_date, category, status, source_email_id, notes, created_at)
             VALUES (?, ?, 'Refund Follow-Up', 'active', ?, ?, ?)`,
          )
          .run(
            remTitle,
            due,
            email.id,
            `Auto-created during inbox triage from email #${email.id}. Verify funds settled on corporate statement.`,
            new Date().toISOString(),
          );
        const remId = Number(remInfo.lastInsertRowid);
        remindersCreated++;

        appendAuditLog({
          event_type: 'REFUND_REMINDER_CREATED',
          actor: 'inbox_triage',
          entity_type: 'reminder',
          entity_id: remId,
          summary: `Created 7-day refund follow-up reminder #${remId} (due ${due}) from email #${email.id}`,
          details: { source_email_id: email.id, due_date: due },
        });

        addNote({
          title: `Refund Follow-Up Tracked (#${remId})`,
          category: 'Inbox Triage',
          content: `Scheduled 7-day check-in on ${due} for "${email.subject}" from ${email.sender}.`,
        });
      }
    }

    // If scheduling request detected, queue a calendar event for explicit human approval
    if (classification.suggested_event) {
      const ev = classification.suggested_event;
      const valid = validateTaskPayload('create_calendar_event', {
        title: ev.title,
        event_date: ev.event_date,
        event_time: ev.event_time,
        duration_mins: ev.duration_mins || 45,
        location: ev.location || 'Virtual',
        notes: `Requested in email #${email.id} from ${email.sender}`,
      });
      if (valid.valid && valid.sanitized) {
        createPendingTask({
          action_type: 'create_calendar_event',
          summary: `Schedule "${ev.title}" (${ev.event_date} ${ev.event_time}) from ${email.sender}`,
          risk_level: 'medium',
          origin: 'inbox_triage',
          payload: valid.sanitized,
        });
        tasksQueued++;
      }
    }
  }

  appendAuditLog({
    event_type: 'INBOX_TRIAGE',
    actor: 'inbox_triage',
    entity_type: 'inbox',
    entity_id: null,
    summary: `Triaged ${untriaged.length} inbox email(s): ${blocked} blocked, ${remindersCreated} refund reminder(s) created, ${tasksQueued} task(s) queued.`,
    details: {
      processed: untriaged.length,
      blocked,
      reminders_created: remindersCreated,
      tasks_queued: tasksQueued,
      provider: providerUsed,
    },
  });

  return {
    processed: untriaged.length,
    blocked,
    reminders_created: remindersCreated,
    tasks_queued: tasksQueued,
    provider_used: providerUsed,
  };
}

export async function generateAndSaveWeeklyPlan(preference: LlmPreference): Promise<WeeklyPlanRecord> {
  const events = db
    .prepare(`SELECT * FROM calendar_events ORDER BY event_date ASC, event_time ASC`)
    .all() as unknown as CalendarEventRecord[];
  const wallet = getWalletSummary();
  const unpaidBills = wallet.bills.filter((b) => b.status === 'unpaid');
  const reminders = db
    .prepare(`SELECT * FROM reminders WHERE status = 'active' ORDER BY due_date ASC`)
    .all() as unknown as ReminderRecord[];
  const emails = db
    .prepare(`SELECT * FROM emails WHERE folder = 'inbox' ORDER BY id DESC`)
    .all() as unknown as EmailRecord[];

  const generated = await generateWeeklyPlanWithLlm({
    events,
    unpaidBills,
    reminders,
    emails,
    preference,
  });

  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO weekly_plans (week_label, generated_by, executive_summary, plan_json, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(
      generated.week_label,
      generated.provider,
      generated.executive_summary,
      JSON.stringify(generated.items),
      now,
    );

  const planId = Number(info.lastInsertRowid);
  appendAuditLog({
    event_type: 'WEEKLY_PLAN_GENERATED',
    actor: generated.provider,
    entity_type: 'weekly_plan',
    entity_id: planId,
    summary: `Generated weekly schedule (${generated.week_label}) with ${generated.items.length} prioritized items.`,
    details: { item_count: generated.items.length, provider: generated.provider },
  });

  return {
    id: planId,
    week_label: generated.week_label,
    generated_by: generated.provider,
    executive_summary: generated.executive_summary,
    items: generated.items,
    created_at: now,
  };
}

function addDaysIso(isoDate: string, days: number): string {
  const dt = new Date(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) {
    return '2026-12-04';
  }
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

import type { DatabaseSync } from 'node:sqlite';
import type { Request as ExpressRequest, Response as ExpressResponse, NextFunction } from 'express';
import { fromSupabaseUrl, type AuthModeWithKey, type AuthResult } from '@supabase/server';
import {
  createAdminClient,
  createContextClient,
  resolveEnv,
  verifyCredentials,
} from '@supabase/server/core';
import type { SupabaseClient } from '@supabase/supabase-js';

export interface SupabaseStatusInfo {
  configured: boolean;
  supabase_url: string | null;
  has_publishable_key: boolean;
  has_secret_key: boolean;
  has_jwks_source: boolean;
  error: string | null;
}

export function normalizeSupabaseUrl(rawUrl?: string | null): string | undefined {
  const trimmed = rawUrl?.trim();
  if (!trimmed) return undefined;
  return trimmed.replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');
}

function getNormalizedEnvOverrides() {
  const normalizedUrl = normalizeSupabaseUrl(process.env.SUPABASE_URL);
  return normalizedUrl ? { url: normalizedUrl } : undefined;
}

export function getSupabaseStatus(): SupabaseStatusInfo {
  const overrides = getNormalizedEnvOverrides();
  const { data: env, error } = resolveEnv(overrides);
  if (error || !env) {
    return {
      configured: false,
      supabase_url: overrides?.url || null,
      has_publishable_key: Boolean(
        process.env.SUPABASE_PUBLISHABLE_KEY?.trim() || process.env.SUPABASE_PUBLISHABLE_KEYS?.trim(),
      ),
      has_secret_key: Boolean(
        process.env.SUPABASE_SECRET_KEY?.trim() || process.env.SUPABASE_SECRET_KEYS?.trim(),
      ),
      has_jwks_source: Boolean(
        process.env.SUPABASE_JWKS_URL?.trim() || process.env.SUPABASE_JWKS?.trim(),
      ),
      error: error ? error.message : 'Supabase environment is not configured.',
    };
  }

  return {
    configured: true,
    supabase_url: env.url,
    has_publishable_key: Object.keys(env.publishableKeys).length > 0,
    has_secret_key: Object.keys(env.secretKeys).length > 0,
    has_jwks_source: Boolean(env.jwks),
    error: null,
  };
}

export function extractExpressCredentials(req: ExpressRequest): {
  token: string | null;
  apikey: string | null;
} {
  const authHeader = req.get('authorization');
  let token: string | null = null;
  if (authHeader && /^Bearer\s+/i.test(authHeader)) {
    const trimmed = authHeader.replace(/^Bearer\s+/i, '').trim();
    token = trimmed.length > 0 ? trimmed : null;
  }
  const rawApiKey = req.get('apikey')?.trim();
  const apikey = rawApiKey && rawApiKey.length > 0 ? rawApiKey : null;
  return { token, apikey };
}

export interface VerifiedSupabaseContext {
  auth: AuthResult;
  createUserClient: () => SupabaseClient;
  createServiceClient: () => SupabaseClient;
}

export async function verifySupabaseRequest(
  req: ExpressRequest,
  auth: AuthModeWithKey | AuthModeWithKey[] = 'user',
): Promise<
  | { data: VerifiedSupabaseContext; error: null }
  | { data: null; error: { status: number; code: string; message: string } }
> {
  const overrides = getNormalizedEnvOverrides();
  const { data: env, error: envError } = resolveEnv(overrides);
  if (envError || !env) {
    return {
      data: null,
      error: {
        status: 503,
        code: 'SUPABASE_NOT_CONFIGURED',
        message: envError?.message || 'Supabase environment variables are not configured.',
      },
    };
  }

  const credentials = extractExpressCredentials(req);
  const modes = Array.isArray(auth) ? auth : [auth];
  const usesUserMode = modes.some((m) => m === 'user');

  const { data: authResult, error: authError } = await verifyCredentials(credentials, {
    auth,
    env: overrides,
    ...(usesUserMode ? { issuer: fromSupabaseUrl(env.url) } : {}),
  });

  if (authError || !authResult) {
    return {
      data: null,
      error: {
        status: authError?.status ?? 401,
        code: authError?.code ?? 'UNAUTHORIZED',
        message: authError?.message ?? 'Unauthorized request.',
      },
    };
  }

  return {
    data: {
      auth: authResult,
      createUserClient: () =>
        createContextClient({
          auth: {
            token: authResult.token ?? undefined,
            keyName: authResult.keyName,
          },
          env: overrides,
        }),
      createServiceClient: () =>
        createAdminClient({
          auth: { keyName: authResult.keyName },
          env: overrides,
        }),
    },
    error: null,
  };
}

export function requireSupabaseAuth(auth: AuthModeWithKey | AuthModeWithKey[] = 'user') {
  return async (req: ExpressRequest, res: ExpressResponse, next: NextFunction) => {
    const result = await verifySupabaseRequest(req, auth);
    if (result.error || !result.data) {
      res.status(result.error.status).json({
        error: result.error.message,
        code: result.error.code,
      });
      return;
    }
    res.locals.supabaseContext = result.data;
    next();
  };
}

export async function insertOrderToSupabase(order: {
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
}): Promise<{ synced: boolean; recordId: string | null; error: string | null }> {
  const overrides = getNormalizedEnvOverrides();
  const { data: env, error: envError } = resolveEnv(overrides);
  if (envError || !env) {
    return {
      synced: false,
      recordId: null,
      error: envError?.message || 'SUPABASE_URL is not configured in environment.',
    };
  }

  const hasSecret = Object.keys(env.secretKeys).length > 0;
  const hasPublishable = Object.keys(env.publishableKeys).length > 0;
  if (!hasSecret && !hasPublishable) {
    return {
      synced: false,
      recordId: null,
      error: 'Neither SUPABASE_SECRET_KEY nor SUPABASE_PUBLISHABLE_KEY is configured in environment.',
    };
  }

  try {
    const orderPayload = {
      order_ref: order.order_ref,
      customer_name: order.customer_name,
      customer_email: order.customer_email,
      product_name: order.product_name,
      quantity: order.quantity,
      unit_price: order.unit_price,
      total_amount: order.total_amount,
      company: order.company,
      notes: order.notes,
      status: order.status,
    };

    if (hasSecret) {
      const adminClient = createAdminClient({ env: overrides });
      const { data, error } = await adminClient
        .from('orders')
        .upsert(orderPayload, { onConflict: 'order_ref' })
        .select('id')
        .single();

      if (error) {
        return {
          synced: false,
          recordId: null,
          error: `${error.message}${error.code ? ` (${error.code})` : ''}`,
        };
      }

      return {
        synced: true,
        recordId: data?.id !== undefined ? String(data.id) : null,
        error: null,
      };
    }

    const anonClient = createContextClient({ env: overrides });
    const { error } = await anonClient.from('orders').insert(orderPayload);
    if (error) {
      return {
        synced: false,
        recordId: null,
        error: `${error.message}${error.code ? ` (${error.code})` : ''}`,
      };
    }

    return {
      synced: true,
      recordId: null,
      error: null,
    };
  } catch (err) {
    return {
      synced: false,
      recordId: null,
      error: err instanceof Error ? err.message : 'Failed to insert order into Supabase.',
    };
  }
}

export interface FullSyncResult {
  ok: boolean;
  total_rows_synced: number;
  tables: Record<string, number>;
  errors: Array<{ table: string; error: string }>;
}

export async function syncAllDataToSupabase(sqliteDb: DatabaseSync): Promise<FullSyncResult> {
  const overrides = getNormalizedEnvOverrides();
  const { data: env, error: envError } = resolveEnv(overrides);
  if (envError || !env) {
    return {
      ok: false,
      total_rows_synced: 0,
      tables: {},
      errors: [{ table: 'env', error: envError?.message || 'SUPABASE_URL is not configured.' }],
    };
  }

  const hasSecret = Object.keys(env.secretKeys).length > 0;
  if (!hasSecret) {
    return {
      ok: false,
      total_rows_synced: 0,
      tables: {},
      errors: [
        {
          table: 'auth',
          error: 'SUPABASE_SECRET_KEY is required in Settings -> Secrets to sync private workspace tables to Supabase.',
        },
      ],
    };
  }

  const admin = createAdminClient({ env: overrides });
  const tables: Record<string, number> = {};
  const errors: Array<{ table: string; error: string }> = [];
  let totalSynced = 0;

  async function upsertRows(
    table: string,
    rows: Array<Record<string, unknown>>,
    onConflict = 'local_id',
  ) {
    if (rows.length === 0) {
      tables[table] = 0;
      return;
    }
    const { error } = await admin.from(table).upsert(rows, { onConflict });
    if (error) {
      errors.push({ table, error: `${error.message}${error.code ? ` (${error.code})` : ''}` });
      tables[table] = 0;
    } else {
      tables[table] = rows.length;
      totalSynced += rows.length;
    }
  }

  const appSettings = sqliteDb.prepare(`SELECT key, value, updated_at FROM app_settings`).all() as Array<
    Record<string, unknown>
  >;
  await upsertRows('app_settings', appSettings, 'key');

  const walletConfig = sqliteDb
    .prepare(`SELECT id AS local_id, starting_balance, currency, updated_at FROM wallet_config`)
    .all() as Array<Record<string, unknown>>;
  await upsertRows('wallet_config', walletConfig);

  const bills = sqliteDb
    .prepare(
      `SELECT id AS local_id, vendor, category, invoice_ref, amount, due_date, status, paid_at FROM bills`,
    )
    .all() as Array<Record<string, unknown>>;
  await upsertRows('bills', bills);

  const emails = (
    sqliteDb
      .prepare(
        `SELECT id AS local_id, sender, sender_email, subject, body, received_at, folder, triaged, triage_category, triage_summary, risk_flag, blocked FROM emails`,
      )
      .all() as Array<Record<string, unknown>>
  ).map((e) => ({
    ...e,
    triaged: Boolean(e.triaged),
    blocked: Boolean(e.blocked),
  }));
  await upsertRows('emails', emails);

  const events = sqliteDb
    .prepare(
      `SELECT id AS local_id, title, event_date, event_time, duration_mins, location, notes, source, created_at FROM calendar_events`,
    )
    .all() as Array<Record<string, unknown>>;
  await upsertRows('calendar_events', events);

  const reminders = sqliteDb
    .prepare(
      `SELECT id AS local_id, title, due_date, category, status, source_email_id, notes, created_at FROM reminders`,
    )
    .all() as Array<Record<string, unknown>>;
  await upsertRows('reminders', reminders);

  const tasks = sqliteDb
    .prepare(
      `SELECT id AS local_id, action_type, summary, risk_level, origin, payload_json, status, result_message, created_at, updated_at FROM tasks`,
    )
    .all() as Array<Record<string, unknown>>;
  await upsertRows('tasks', tasks);

  const weeklyPlans = sqliteDb
    .prepare(
      `SELECT id AS local_id, week_label, generated_by, executive_summary, plan_json, created_at FROM weekly_plans`,
    )
    .all() as Array<Record<string, unknown>>;
  await upsertRows('weekly_plans', weeklyPlans);

  const notes = sqliteDb
    .prepare(
      `SELECT id AS local_id, title, category, content, related_task_id, created_at FROM notes`,
    )
    .all() as Array<Record<string, unknown>>;
  await upsertRows('notes', notes);

  const chatMessages = sqliteDb
    .prepare(
      `SELECT id AS local_id, role, content, agent_state, pending_task_ids_json, tool_trace_json, llm_provider, created_at FROM chat_messages`,
    )
    .all() as Array<Record<string, unknown>>;
  await upsertRows('chat_messages', chatMessages);

  const auditLogs = sqliteDb
    .prepare(
      `SELECT id AS local_id, event_type, actor, entity_type, entity_id, summary, details_json, created_at FROM audit_log`,
    )
    .all() as Array<Record<string, unknown>>;
  await upsertRows('audit_log', auditLogs);

  const orders = sqliteDb
    .prepare(
      `SELECT id, order_ref, customer_name, customer_email, product_name, quantity, unit_price, total_amount, company, notes, status, created_at FROM orders`,
    )
    .all() as Array<{ id: number } & Record<string, unknown>>;
  if (orders.length === 0) {
    tables.orders = 0;
  } else {
    const orderRows = orders.map(({ id: _localId, ...rest }) => rest);
    const { error } = await admin.from('orders').upsert(orderRows, { onConflict: 'order_ref' });
    if (error) {
      errors.push({ table: 'orders', error: `${error.message}${error.code ? ` (${error.code})` : ''}` });
      tables.orders = 0;
    } else {
      tables.orders = orders.length;
      totalSynced += orders.length;
      sqliteDb
        .prepare(`UPDATE orders SET supabase_synced = 1, supabase_error = NULL`)
        .run();
    }
  }

  return {
    ok: errors.length === 0,
    total_rows_synced: totalSynced,
    tables,
    errors,
  };
}

let syncTimer: ReturnType<typeof setTimeout> | null = null;

export function scheduleBackgroundSupabaseSync(sqliteDb: DatabaseSync): void {
  const status = getSupabaseStatus();
  if (!status.configured || !status.has_secret_key) {
    return;
  }
  if (syncTimer) {
    clearTimeout(syncTimer);
  }
  syncTimer = setTimeout(() => {
    syncTimer = null;
    void syncAllDataToSupabase(sqliteDb).catch(() => {
      // Non-blocking mirror: SQLite remains primary local source of truth
    });
  }, 400);
}

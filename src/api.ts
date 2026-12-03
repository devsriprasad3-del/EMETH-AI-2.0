import type {
  AuditLogRecord,
  CalendarEventRecord,
  ChatMessageRecord,
  EmailRecord,
  LlmPreference,
  NoteRecord,
  OrderRecord,
  ReminderRecord,
  SupabasePublicStatus,
  SystemStatusResponse,
  TaskRecord,
  WalletSummary,
  WeeklyPlanRecord,
} from './types';

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options?.headers ?? {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = typeof data?.error === 'string' ? data.error : `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

export const api = {
  getStatus: () => requestJson<SystemStatusResponse>('/api/status'),

  getChatHistory: () => requestJson<{ messages: ChatMessageRecord[] }>('/api/agent/history'),
  clearChatHistory: () =>
    requestJson<{ messages: ChatMessageRecord[] }>('/api/agent/history', { method: 'DELETE' }),
  sendChat: (message: string, preference: LlmPreference) =>
    requestJson<{ user_message: ChatMessageRecord; assistant_message: ChatMessageRecord }>(
      '/api/agent/chat',
      { method: 'POST', body: JSON.stringify({ message, preference }) },
    ),

  getInbox: () => requestJson<{ emails: EmailRecord[] }>('/api/inbox'),
  addSimulatedEmail: (payload: {
    sender: string;
    sender_email: string;
    subject: string;
    body: string;
  }) =>
    requestJson<{ email: EmailRecord }>('/api/inbox', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  runInboxTriage: (preference: LlmPreference) =>
    requestJson<{
      summary: {
        processed: number;
        blocked: number;
        reminders_created: number;
        tasks_queued: number;
        provider_used: string;
      };
      emails: EmailRecord[];
    }>('/api/inbox/triage', { method: 'POST', body: JSON.stringify({ preference }) }),

  getTasks: () => requestJson<{ tasks: TaskRecord[] }>('/api/tasks'),
  updateTaskPayload: (id: number, payloadJson: string) =>
    requestJson<{ task: TaskRecord }>(`/api/tasks/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ payload_json: payloadJson }),
    }),
  approveTask: (id: number) =>
    requestJson<{ task: TaskRecord; result_message: string }>(`/api/tasks/${id}/approve`, {
      method: 'POST',
    }),
  rejectTask: (id: number, reason?: string) =>
    requestJson<{ task: TaskRecord }>(`/api/tasks/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  getCalendar: () =>
    requestJson<{ events: CalendarEventRecord[]; reminders: ReminderRecord[] }>('/api/calendar'),
  addCalendarEvent: (payload: {
    title: string;
    event_date: string;
    event_time: string;
    duration_mins: number;
    location: string;
    notes: string;
  }) =>
    requestJson<{ event: CalendarEventRecord }>('/api/calendar', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  toggleReminder: (id: number, status: 'active' | 'completed') =>
    requestJson<{ reminder: ReminderRecord }>(`/api/reminders/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  getWallet: () => requestJson<WalletSummary>('/api/wallet'),
  queueBillPayment: (billId: number) =>
    requestJson<{ task: TaskRecord; already_queued: boolean }>('/api/wallet/queue-bill', {
      method: 'POST',
      body: JSON.stringify({ bill_id: billId }),
    }),

  getWeeklyPlan: () => requestJson<{ plan: WeeklyPlanRecord | null }>('/api/weekly-plan'),
  generateWeeklyPlan: (preference: LlmPreference) =>
    requestJson<{ plan: WeeklyPlanRecord }>('/api/weekly-plan/generate', {
      method: 'POST',
      body: JSON.stringify({ preference }),
    }),

  getNotes: () => requestJson<{ notes: NoteRecord[] }>('/api/notes'),

  getAudit: () =>
    requestJson<{ audit_logs: AuditLogRecord[]; tasks: TaskRecord[] }>('/api/audit'),

  getOrders: () =>
    requestJson<{
      orders: OrderRecord[];
      catalog: Array<{ name: string; unit_price: number }>;
      supabase: SupabasePublicStatus;
    }>('/api/orders'),
  submitOrder: (payload: {
    customer_name: string;
    customer_email: string;
    product_name: string;
    quantity: number;
    company?: string;
    notes?: string;
  }) =>
    requestJson<{
      order: OrderRecord;
      supabase_synced: boolean;
      supabase_error: string | null;
    }>('/api/orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  syncOrder: (id: number) =>
    requestJson<{
      order: OrderRecord;
      supabase_synced: boolean;
      supabase_error: string | null;
    }>(`/api/orders/${id}/sync`, {
      method: 'POST',
    }),

  getSettings: () => requestJson<{ llm_preference: LlmPreference }>('/api/settings'),
  updateSettings: (llmPreference: LlmPreference) =>
    requestJson<{ llm_preference: LlmPreference }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({ llm_preference: llmPreference }),
    }),

  syncAllToSupabase: () =>
    requestJson<{
      ok: boolean;
      total_rows_synced: number;
      tables: Record<string, number>;
      errors: Array<{ table: string; error: string }>;
    }>('/api/supabase/sync-all', {
      method: 'POST',
    }),
};

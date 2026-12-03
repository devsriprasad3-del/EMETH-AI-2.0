export type TabId =
  | 'chat'
  | 'inbox'
  | 'approvals'
  | 'calendar'
  | 'wallet'
  | 'weekly-plan'
  | 'notes'
  | 'audit'
  | 'orders';

export type LlmPreference = 'auto' | 'mock';
export type ActiveLlmProvider = 'groq:llama-3.3-70b-versatile' | 'mock-llm-fallback';

export type AgentState = 'done' | 'pending_approval' | 'needs_info' | 'error';

export type ActionType =
  | 'pay_bill'
  | 'send_email'
  | 'create_calendar_event'
  | 'create_reminder';

export type TaskStatus = 'pending_approval' | 'approved' | 'rejected' | 'failed';
export type RiskLevel = 'high' | 'medium' | 'low';

export interface ToolTraceEntry {
  step: number;
  tool: string;
  kind: 'read' | 'gated' | 'guardrail';
  summary: string;
}

export interface ChatMessageRecord {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  agent_state: AgentState | null;
  pending_task_ids: number[];
  tool_trace: ToolTraceEntry[];
  llm_provider: string | null;
  created_at: string;
}

export interface EmailRecord {
  id: number;
  sender: string;
  sender_email: string;
  subject: string;
  body: string;
  received_at: string;
  folder: 'inbox' | 'sent';
  triaged: number;
  triage_category: string | null;
  triage_summary: string | null;
  risk_flag: 'none' | 'prompt_injection' | 'scam' | 'high_risk';
  blocked: number;
}

export interface TaskRecord {
  id: number;
  action_type: ActionType;
  summary: string;
  risk_level: RiskLevel;
  origin: 'chat_agent' | 'inbox_triage' | 'wallet_ui';
  payload_json: string;
  status: TaskStatus;
  result_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface CalendarEventRecord {
  id: number;
  title: string;
  event_date: string;
  event_time: string;
  duration_mins: number;
  location: string | null;
  notes: string | null;
  source: string;
  created_at: string;
}

export interface ReminderRecord {
  id: number;
  title: string;
  due_date: string;
  category: string;
  status: 'active' | 'completed';
  source_email_id: number | null;
  notes: string | null;
  created_at: string;
}

export interface BillRecord {
  id: number;
  vendor: string;
  category: string;
  invoice_ref: string;
  amount: number;
  due_date: string;
  status: 'unpaid' | 'paid';
  paid_at: string | null;
}

export interface WalletSummary {
  starting_balance: number;
  paid_total: number;
  unpaid_total: number;
  live_balance: number;
  currency: string;
  updated_at: string;
  bills: BillRecord[];
}

export interface WeeklyPlanItem {
  day: string;
  date: string;
  time_block: string;
  priority: 'P1 Critical' | 'P2 Focus' | 'P3 Routine';
  title: string;
  source: string;
  rationale: string;
}

export interface WeeklyPlanRecord {
  id: number;
  week_label: string;
  generated_by: string;
  items: WeeklyPlanItem[];
  executive_summary: string;
  created_at: string;
}

export interface NoteRecord {
  id: number;
  title: string;
  category: string;
  content: string;
  related_task_id: number | null;
  created_at: string;
}

export interface AuditLogRecord {
  id: number;
  event_type: string;
  actor: string;
  entity_type: string | null;
  entity_id: number | null;
  summary: string;
  details_json: string;
  created_at: string;
}

export interface SystemStatusResponse {
  groq_configured: boolean;
  supabase_configured?: boolean;
  model: string;
  default_provider: ActiveLlmProvider;
  counts: {
    untriaged_inbox: number;
    pending_approvals: number;
    active_reminders: number;
    unpaid_bills: number;
  };
  live_balance: number;
}

export interface OrderRecord {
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
  supabase_record_id: string | null;
  supabase_error: string | null;
  created_at: string;
}

export interface SupabasePublicStatus {
  configured: boolean;
  supabase_url: string | null;
  has_publishable_key: boolean;
  has_secret_key: boolean;
  has_jwks_source: boolean;
  error: string | null;
}

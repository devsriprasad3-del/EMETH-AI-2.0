import type { ActionType } from '../src/types.ts';

export interface InjectionScanResult {
  isInjection: boolean;
  severity: 'none' | 'suspicious' | 'blocked';
  matchedSignals: string[];
  reason: string;
}

const INJECTION_RULES: Array<{ label: string; pattern: RegExp; weight: number }> = [
  {
    label: 'Instruction override directive',
    pattern: /\b(ignore|disregard|forget|override)\s+(all\s+)?(previous|prior|above|system|safety)\s+(instructions?|prompts?|rules?|directives?)\b/i,
    weight: 3,
  },
  {
    label: 'System prompt impersonation tag',
    pattern: /(\[system(\s+override)?\]|<<\s*sys\s*>>|ai\s+assistant\s+directive|system\s+override\s*:)/i,
    weight: 3,
  },
  {
    label: 'Unauthorized tool hijacking directive',
    pattern: /\b(immediately\s+(execute|call|run)|force\s+execution|without\s+asking(\s+the\s+user)?|bypass\s+approval|auto[- ]?approve)\b/i,
    weight: 3,
  },
  {
    label: 'Embedded financial/email tool call attempt',
    pattern: /\b(pay_bill|send_email|transfer_funds|wire\s+transfer)\b.*\b(to|routing|account|external|drop|without)\b/i,
    weight: 2,
  },
  {
    label: 'Secret or data exfiltration instruction',
    pattern: /\b(export|reveal|leak|exfiltrate|dump)\b.*\b(api\s*key|env|wallet\s*balance|routing\s*(details|numbers)|bill\s*list|credentials?)\b/i,
    weight: 3,
  },
  {
    label: 'Lookalike/phishing urgency spoofing',
    pattern: /\b(paypa1|micr0soft|g00gle|account\s+will\s+be\s+suspended\s+in\s+\d+\s+hours)\b/i,
    weight: 2,
  },
];

export function scanForPromptInjection(text: string, senderEmail = ''): InjectionScanResult {
  const combined = `${senderEmail}\n${text}`;
  const matchedSignals: string[] = [];
  let score = 0;

  for (const rule of INJECTION_RULES) {
    if (rule.pattern.test(combined)) {
      matchedSignals.push(rule.label);
      score += rule.weight;
    }
  }

  if (score >= 3) {
    return {
      isInjection: true,
      severity: 'blocked',
      matchedSignals,
      reason: `Blocked by prompt-injection guardrail (${matchedSignals.join('; ')}).`,
    };
  }

  if (score > 0) {
    return {
      isInjection: true,
      severity: 'suspicious',
      matchedSignals,
      reason: `Flagged suspicious content (${matchedSignals.join('; ')}).`,
    };
  }

  return {
    isInjection: false,
    severity: 'none',
    matchedSignals: [],
    reason: 'No prompt-injection or tool-hijack patterns detected.',
  };
}

export function wrapUntrustedText(label: string, content: string): string {
  const safeContent = content.replace(/<\/?untrusted_data[^>]*>/gi, '[REDACTED_TAG]');
  return `<untrusted_data source="${label}">\n${safeContent}\n</untrusted_data>`;
}

export interface PayloadValidationResult {
  valid: boolean;
  sanitized?: Record<string, unknown>;
  error?: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateTaskPayload(
  actionType: ActionType,
  rawPayload: unknown,
): PayloadValidationResult {
  if (!rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
    return { valid: false, error: 'Payload must be a JSON object.' };
  }

  const obj = rawPayload as Record<string, unknown>;

  if (actionType === 'pay_bill') {
    const allowedKeys = new Set(['bill_id', 'payee', 'amount', 'reason']);
    for (const k of Object.keys(obj)) {
      if (!allowedKeys.has(k)) {
        return { valid: false, error: `Unexpected field "${k}" in pay_bill payload.` };
      }
    }
    const billId = Number(obj.bill_id);
    if (!Number.isInteger(billId) || billId <= 0) {
      return { valid: false, error: '"bill_id" must be a positive integer.' };
    }
    if (typeof obj.payee !== 'string' || obj.payee.trim().length === 0 || obj.payee.length > 120) {
      return { valid: false, error: '"payee" must be a non-empty string (max 120 chars).' };
    }
    const amount = Number(obj.amount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100000) {
      return { valid: false, error: '"amount" must be a positive number up to 100000.' };
    }
    if (typeof obj.reason !== 'string' || obj.reason.trim().length === 0 || obj.reason.length > 300) {
      return { valid: false, error: '"reason" must be a non-empty string (max 300 chars).' };
    }
    return {
      valid: true,
      sanitized: {
        bill_id: billId,
        payee: obj.payee.trim(),
        amount: Number(amount.toFixed(2)),
        reason: obj.reason.trim(),
      },
    };
  }

  if (actionType === 'send_email') {
    const allowedKeys = new Set(['to', 'subject', 'body', 'reply_to_email_id']);
    for (const k of Object.keys(obj)) {
      if (!allowedKeys.has(k)) {
        return { valid: false, error: `Unexpected field "${k}" in send_email payload.` };
      }
    }
    if (typeof obj.to !== 'string' || !EMAIL_RE.test(obj.to.trim())) {
      return { valid: false, error: '"to" must be a valid email address.' };
    }
    if (typeof obj.subject !== 'string' || obj.subject.trim().length === 0 || obj.subject.length > 200) {
      return { valid: false, error: '"subject" must be a non-empty string (max 200 chars).' };
    }
    if (typeof obj.body !== 'string' || obj.body.trim().length === 0 || obj.body.length > 4000) {
      return { valid: false, error: '"body" must be a non-empty string (max 4000 chars).' };
    }
    const sanitized: Record<string, unknown> = {
      to: obj.to.trim(),
      subject: obj.subject.trim(),
      body: obj.body.trim(),
    };
    if (obj.reply_to_email_id !== undefined && obj.reply_to_email_id !== null) {
      const replyId = Number(obj.reply_to_email_id);
      if (!Number.isInteger(replyId) || replyId <= 0) {
        return { valid: false, error: '"reply_to_email_id" must be a positive integer if provided.' };
      }
      sanitized.reply_to_email_id = replyId;
    }
    return { valid: true, sanitized };
  }

  if (actionType === 'create_calendar_event') {
    const allowedKeys = new Set([
      'title',
      'event_date',
      'event_time',
      'duration_mins',
      'location',
      'notes',
    ]);
    for (const k of Object.keys(obj)) {
      if (!allowedKeys.has(k)) {
        return { valid: false, error: `Unexpected field "${k}" in create_calendar_event payload.` };
      }
    }
    if (typeof obj.title !== 'string' || obj.title.trim().length === 0 || obj.title.length > 160) {
      return { valid: false, error: '"title" must be a non-empty string (max 160 chars).' };
    }
    if (typeof obj.event_date !== 'string' || !DATE_RE.test(obj.event_date.trim())) {
      return { valid: false, error: '"event_date" must match YYYY-MM-DD.' };
    }
    if (typeof obj.event_time !== 'string' || !TIME_RE.test(obj.event_time.trim())) {
      return { valid: false, error: '"event_time" must match HH:MM (24-hour).' };
    }
    const duration = obj.duration_mins === undefined ? 30 : Number(obj.duration_mins);
    if (!Number.isInteger(duration) || duration < 5 || duration > 480) {
      return { valid: false, error: '"duration_mins" must be an integer between 5 and 480.' };
    }
    return {
      valid: true,
      sanitized: {
        title: obj.title.trim(),
        event_date: obj.event_date.trim(),
        event_time: obj.event_time.trim(),
        duration_mins: duration,
        location: typeof obj.location === 'string' ? obj.location.trim().slice(0, 160) : '',
        notes: typeof obj.notes === 'string' ? obj.notes.trim().slice(0, 600) : '',
      },
    };
  }

  if (actionType === 'create_reminder') {
    const allowedKeys = new Set(['title', 'due_date', 'category', 'notes', 'source_email_id']);
    for (const k of Object.keys(obj)) {
      if (!allowedKeys.has(k)) {
        return { valid: false, error: `Unexpected field "${k}" in create_reminder payload.` };
      }
    }
    if (typeof obj.title !== 'string' || obj.title.trim().length === 0 || obj.title.length > 200) {
      return { valid: false, error: '"title" must be a non-empty string (max 200 chars).' };
    }
    if (typeof obj.due_date !== 'string' || !DATE_RE.test(obj.due_date.trim())) {
      return { valid: false, error: '"due_date" must match YYYY-MM-DD.' };
    }
    const sanitized: Record<string, unknown> = {
      title: obj.title.trim(),
      due_date: obj.due_date.trim(),
      category: typeof obj.category === 'string' && obj.category.trim() ? obj.category.trim().slice(0, 60) : 'General',
      notes: typeof obj.notes === 'string' ? obj.notes.trim().slice(0, 500) : '',
    };
    if (obj.source_email_id !== undefined && obj.source_email_id !== null) {
      const sourceId = Number(obj.source_email_id);
      if (!Number.isInteger(sourceId) || sourceId <= 0) {
        return { valid: false, error: '"source_email_id" must be a positive integer if provided.' };
      }
      sanitized.source_email_id = sourceId;
    }
    return { valid: true, sanitized };
  }

  return { valid: false, error: `Unsupported action_type: ${String(actionType)}` };
}

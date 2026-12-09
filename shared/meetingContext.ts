export const MEETING_CONTEXT_AGENDA_LIMIT = 120;
export const MEETING_CONTEXT_TERM_LIMIT = 40;
export const MEETING_CONTEXT_TERM_COUNT = 10;

export interface MeetingContext {
  agenda?: string;
  terms?: string[];
}

export function parseMeetingContext(value: unknown): MeetingContext | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).some((key) => key !== 'agenda' && key !== 'terms')) {
    throw new Error('invalid meeting context');
  }
  const { agenda, terms } = value as Record<string, unknown>;
  const context: MeetingContext = {};
  if (agenda !== undefined) {
    const label = parseLabel(agenda, MEETING_CONTEXT_AGENDA_LIMIT);
    if (label) context.agenda = label;
  }
  if (terms !== undefined) {
    if (!Array.isArray(terms) || terms.length > MEETING_CONTEXT_TERM_COUNT) throw new Error('invalid meeting context terms');
    const labels = [...new Set(terms.map((term: unknown) => parseLabel(term, MEETING_CONTEXT_TERM_LIMIT)).filter(Boolean))];
    if (labels.length) context.terms = labels;
  }
  return context.agenda || context.terms ? context : undefined;
}

function parseLabel(value: unknown, limit: number): string {
  if (typeof value !== 'string' || value.length > limit || /[\p{Cc}\u2028\u2029]/u.test(value)) {
    throw new Error('invalid meeting context label');
  }
  return value.trim();
}

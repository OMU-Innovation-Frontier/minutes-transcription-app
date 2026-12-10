import { MEETING_CONTEXT_TERM_COUNT, MEETING_CONTEXT_TERM_LIMIT } from '../../shared/meetingContext';
import type { GlossaryEntry } from '../../shared/correction';

// Prefer distinctive terms over complete sentences. The excerpts are already bounded by PDF extraction.
const candidatePattern = /[\p{Script=Katakana}ー]{3,}|\p{Script=Han}{3,}|[A-Za-z][A-Za-z0-9_-]{2,}/gu;

export function extractMaterialRecognitionTerms(text: string): string[] {
  return (text.normalize('NFKC').match(candidatePattern) ?? [])
    .filter(term => term.length <= MEETING_CONTEXT_TERM_LIMIT && (!/^[a-z]/u.test(term) || /[A-Z]/u.test(term)));
}

export function materialRecognitionTerms(candidates: readonly string[], glossary: readonly GlossaryEntry[]): string[] {
  if (!candidates.length) return [];
  const terms = new Map<string, string>();
  for (const value of [...glossary.map(entry => entry.canonical), ...candidates]) {
    const term = value.normalize('NFKC').trim().replace(/\s+/gu, ' ');
    const key = term.toLowerCase();
    if (term.length <= MEETING_CONTEXT_TERM_LIMIT && /[\p{L}\p{N}]/u.test(term)
      && !/\p{Cc}/u.test(term) && !terms.has(key)) terms.set(key, term);
    if (terms.size === MEETING_CONTEXT_TERM_COUNT) break;
  }
  return [...terms.values()];
}

import type { SummarySentence } from '../../../shared/summary.js';

// Intentionally narrow: a labeled location, two simple codes and an explicit
// self-correction ending in a complete assertion. Never rewrite questions,
// partial clauses, cross-utterance corrections, or other uses of either code.
const LOCATION_CORRECTION = /(^|[。！？!?]\s*)((?:(?:たとえば|例えば|例として)[、，]\s*)?(?:会場|受付|部屋|教室|会議室)は\s*)([A-Z]{1,3}[0-9]{2,5})\s*[、，]\s*いえ\s*([A-Z]{1,3}[0-9]{2,5})(?=\s*です(?:。|\s*$))/gu;

export function projectFinalSummarySentences(sentences: readonly SummarySentence[]): SummarySentence[] {
  return sentences.map(sentence => {
    const matches = [...sentence.text.matchAll(LOCATION_CORRECTION)];
    if (matches.length !== 1) return sentence;
    const [full, boundary, subject, before, after] = matches[0]!;
    if (before === after) return sentence;
    const start = matches[0]!.index;
    const text = sentence.text.slice(0, start) + boundary + subject + after + sentence.text.slice(start + full.length);
    // Keep stable IDs, speaker and timestamps; persisted transcript is untouched.
    return { ...sentence, text };
  });
}

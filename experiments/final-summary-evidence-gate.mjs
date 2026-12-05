// Experiment only. Do not use this rule to remove existing production decisions.
// An explicit citation gate can flag uncertainty; it cannot establish semantic
// entailment or recognize implicit agreements across sentences.
const example = /(?:たとえば|例えば|仮に|仮例|例として|仮の例)/u;
const affirmed = /(?:に決めました|と決めました|に決まりました|で確定です|で合意しました|と合意しました|を採用します)(?:[。！!]?\s*)$/u;
const ambiguous = /[？?「」]|(?:かもしれ|未決|未確定|提案|仮案|候補|条件付き)/u;
export function inspectDecisionEvidence(ids, originals) {
  if (!ids.length || ids.some(id=>!originals.has(id))) return 'needs_review';
  const sources=ids.map(id=>originals.get(id));
  const examples=sources.map(value=>example.test(value));
  if(examples.every(Boolean)) return 'example';
  if(examples.some(Boolean)||sources.some(value=>ambiguous.test(value))) return 'needs_review';
  return sources.some(value=>affirmed.test(value)) ? 'explicit' : 'needs_review';
}

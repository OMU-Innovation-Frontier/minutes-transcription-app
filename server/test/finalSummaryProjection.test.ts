// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { FinalSummaryInput, SummarySentence } from '../../shared/summary.js';
import { projectFinalSummarySentences } from '../src/summary/finalSummaryProjection.js';
import { GroqSummaryProvider } from '../src/summary/groqSummaryProvider.js';
import { OpenAISummaryProvider } from '../src/summary/openAISummaryProvider.js';

const sentence = (text: string, id = 'a'): SummarySentence => ({ id, text, startTime: 100, endTime: 900, speakerLabel: '話者A' });
const corrected = 'たとえば、会場はB202、いえB203です。B203は金曜だけです。';
const projected = 'たとえば、会場はB203です。B203は金曜だけです。';

describe('final-summary-only projection', () => {
  it('changes only the corrected span and retains original data and evidence ID', () => {
    const original = Object.freeze(sentence(corrected));
    const otherUse = sentence('機器の保管先B202は変更しない。', 'b');
    const input = Object.freeze([original, otherUse]);
    expect(projectFinalSummarySentences(input)).toEqual([{ ...original, text: projected }, otherUse]);
    expect(original.text).toBe(corrected);
  });
  it('accepts an explicit correction after a separate preceding statement', () => {
    expect(projectFinalSummarySentences([sentence('仮例です。受付はR405、いえR407です。午後のみです。')])[0]?.text)
      .toBe('仮例です。受付はR407です。午後のみです。');
  });
  it.each([
    '会場はB202、いえB203ですか？',
    '会場はB202、いえB203です？',
    '会場はB202、いえB203ですかもしれません。',
    '会場はB202、いえB203も使います。',
    '会場はB202、またはB203です。',
    '会場はB202です。いえB203です。',
    '会場はB202、いえB203',
    '会場はB202、いえB202です。',
    '会場はB202、いえB203です。受付はR405、いえR407です。',
    '「会場はB202、いえB203です。」という質問を聞き取れましたか？',
    '金額は1200、いえ1300です。',
  ])('leaves unsupported or ambiguous forms unchanged: %s', text => {
    const original = sentence(text);
    expect(projectFinalSummarySentences([original])[0]).toBe(original);
  });
  it.each(['groq', 'openai'] as const)('uses the projection only in the %s final request', async kind => {
    const captured: Array<Record<string, unknown>> = [];
    const transport: typeof fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      captured.push(JSON.parse(kind === 'groq' ? body.messages[1].content : body.input));
      return new Response('{}', { status: 400 });
    };
    const provider = kind === 'groq'
      ? new GroqSummaryProvider({ apiKey: 'test', finalModel: 'openai/gpt-oss-20b', liveModel: 'openai/gpt-oss-20b', fetch: transport })
      : new OpenAISummaryProvider({ apiKey: 'test', finalModel: 'gpt-6-luna', liveModel: 'gpt-6-luna', finalReasoningEffort: 'medium', liveReasoningEffort: 'low', fetch: transport });
    const final: FinalSummaryInput = { meetingId: 'synthetic', sentences: [sentence(corrected)], liveSummary: null };
    await expect(provider.createFinalSummary(final)).rejects.toThrow();
    await expect(provider.updateSummary({ meetingId: final.meetingId, previousSummary: null, newSentences: final.sentences })).rejects.toThrow();
    expect(captured).toHaveLength(2);
    expect(captured[0]?.completedSentences).toEqual([sentence(projected)]);
    expect(captured[1]?.newCompletedSentences).toEqual(final.sentences);
    expect(final.sentences[0]?.text).toBe(corrected);
  });
});

it('keeps final-only rules for evidence, examples, answered questions and open items', async () => {
  const { summaryInstructions } = await import('../src/summary/summaryProviderCommon.js');
  const final = summaryInstructions('final_summary');
  const live = summaryInstructions('live_summary');
  for (const rule of [
    '実際の合意・採用・変更だけ',
    '例だと明示',
    '質問と回答の両方の根拠文ID',
    '未決定・未確認・未検証事項はunresolvedItems',
    'overviewを空欄にせず',
  ]) {
    expect(final).toContain(rule);
    expect(live).not.toContain(rule);
  }
});

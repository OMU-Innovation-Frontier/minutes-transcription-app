import assert from 'node:assert/strict';
import { test } from 'vitest';
import { inspectDecisionEvidence } from './final-summary-evidence-gate.mjs';

const classify=(texts,refs)=>inspectDecisionEvidence(refs??texts.map((_,i)=>String(i)),new Map(texts.map((x,i)=>[String(i),x])));
test('marks illustrated changes for review, never as a decision',()=>{
  assert.equal(classify(['たとえば、会場はB203です。金曜の説明会だけです。']),'example');
  assert.equal(classify(['仮に金曜に決めましたとします。']),'example');
  assert.equal(classify(['展示の仮例です。会場はR407です。']),'example');
});
test('accepts only clearly affirmed decisions; questions and ambiguous speech stay unverified',()=>{
  assert.equal(classify(['資料は3部印刷することに決めました。']),'explicit');
  assert.equal(classify(['今月の回収日は金曜で確定です。']),'explicit');
  for (const text of ['決めましたか？','決定していません。','仮案ですが金曜です。','金曜でいきましょう。','その場合は「要確認」とします。','機器保管先は変わりません。']) {
    assert.equal(classify([text]),'needs_review',text);
  }
  assert.equal(classify(['金曜で確定です。'],['0','unknown']),'needs_review');
  assert.equal(classify([]),'needs_review');
});
test('refers to the cited decision rather than a separate example',()=>{
  const texts=['たとえば会場はD203です。','本番の開催日は金曜に決めました。'];
  assert.equal(classify(texts,['1']),'explicit');
  assert.equal(classify(texts,['0','1']),'needs_review');
});

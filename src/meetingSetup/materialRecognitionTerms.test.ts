import { expect, it } from 'vitest';
import { materialRecognitionTerms } from './materialRecognitionTerms';

it('normalizes, deduplicates and bounds candidates with the dictionary first', () => {
  const extra = Array.from({ length: 12 }, (_, index) => 'LUMEN' + index);
  const result = materialRecognitionTerms(
    ['ＮＥＢＵＬＡ NEBULA Nebula ミナトリンク ' + 'Z'.repeat(41) + ' ' + extra.join(' ')],
    [{ canonical: 'Nebula', aliases: [] }, { canonical: '試験機', aliases: [] }],
  );
  expect(result).toEqual(['Nebula', '試験機', 'ミナトリンク', ...extra.slice(0, 7)]);
  expect(materialRecognitionTerms([], [{ canonical: 'Nebula', aliases: [] }])).toEqual([]);
});

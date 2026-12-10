import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { invitationQr } from './invitationQr';

it('matches a separately generated QR version 6-L byte-mode matrix with mask 0', () => {
  const matrix = invitationQr('https://minutes.example.test/#meeting-invite=' + 'z'.repeat(43));
  expect(matrix?.length).toBe(41);
  expect(createHash('sha256').update(matrix?.flat().map(Number).join('') ?? '').digest('hex'))
    .toBe('f71ff598efc37cab9bc9afac5824e24adb22763cba204549fcbefd1d8da7704e');
});

it('rejects text outside the fixed ASCII invitation capacity', () => {
  expect(invitationQr('a'.repeat(134))).toBeDefined();
  expect(invitationQr('a'.repeat(135))).toBeUndefined();
  expect(invitationQr('会議')).toBeUndefined();
});

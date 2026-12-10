// A fixed QR version 6-L, byte mode. The short invitation URL fits without
// dynamic version selection. The QR is rendered locally; no external service sees the link.
const SIZE = 41;
const DATA_PER_BLOCK = 68;
const CHECK_PER_BLOCK = 18;

function multiply(a: number, b: number): number {
  let out = 0;
  while (b) {
    if (b & 1) out ^= a;
    a = ((a << 1) ^ (a & 128 ? 0x11d : 0)) & 255;
    b >>>= 1;
  }
  return out;
}

function parity(data: readonly number[]): number[] {
  let poly = [1];
  let root = 1;
  for (let i = 0; i < CHECK_PER_BLOCK; i++) {
    const next = Array<number>(poly.length + 1).fill(0);
    for (const [index, coefficient] of poly.entries()) {
      next[index] = next[index]! ^ coefficient;
      next[index + 1] = next[index + 1]! ^ multiply(coefficient, root);
    }
    poly = next;
    root = multiply(root, 2);
  }
  const work = [...data, ...Array<number>(CHECK_PER_BLOCK).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const factor = work[i]!;
    for (const [j, coefficient] of poly.entries()) work[i + j] = work[i + j]! ^ multiply(coefficient, factor);
  }
  return work.slice(data.length);
}

export function invitationQr(value: string): boolean[][] | undefined {
  const bytes = new TextEncoder().encode(value);
  if (!bytes.length || bytes.length > 134 || bytes.some(byte => byte > 127)) return undefined;
  const bits: number[] = [];
  function append(value: number, width: number): void {
    for (let shift = width - 1; shift >= 0; shift--) bits.push((value >>> shift) & 1);
  }
  append(4, 4);
  append(bytes.length, 8);
  bytes.forEach(byte => append(byte, 8));
  append(0, 4);
  const codewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    codewords.push(bits.slice(i, i + 8).reduce((accumulator, bit) => (accumulator << 1) | bit, 0));
  }
  for (let i = 0; codewords.length < 2 * DATA_PER_BLOCK; i++) codewords.push(i % 2 === 0 ? 236 : 17);
  const first = codewords.slice(0, DATA_PER_BLOCK);
  const second = codewords.slice(DATA_PER_BLOCK);
  const paritySecond = parity(second);
  const interleaved = first.flatMap((byte, index) => [byte, second[index]!])
    .concat(parity(first).flatMap((byte, index) => [byte, paritySecond[index]!]));

  const modules = Array.from({ length: SIZE }, () => Array<boolean | null>(SIZE).fill(null));
  const set = (x: number, y: number, dark: boolean): void => {
    if (x >= 0 && x < SIZE && y >= 0 && y < SIZE) modules[y]![x] = dark;
  };
  for (let i = 0; i < SIZE; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [x, y] of ([[3, 3], [SIZE - 4, 3], [3, SIZE - 4]] as const)) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const ring = Math.max(Math.abs(dx), Math.abs(dy));
        set(x + dx, y + dy, ring !== 2 && ring !== 4);
      }
    }
  }
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) set(34 + dx, 34 + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }

  // Format L + mask 0, including BCH parity and the format mask.
  const format = 0x77c4;
  const formatBit = (index: number) => Boolean((format >>> index) & 1);
  for (let i = 0; i <= 5; i++) set(8, i, formatBit(i));
  set(8, 7, formatBit(6)); set(8, 8, formatBit(7)); set(7, 8, formatBit(8));
  for (let i = 9; i < 15; i++) set(14 - i, 8, formatBit(i));
  for (let i = 0; i < 8; i++) set(SIZE - 1 - i, 8, formatBit(i));
  for (let i = 8; i < 15; i++) set(8, SIZE - 15 + i, formatBit(i));
  set(8, SIZE - 8, true);

  let cursor = 0;
  for (let right = SIZE - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vertical = 0; vertical < SIZE; vertical++) {
      const y = ((right + 1) & 2) === 0 ? SIZE - 1 - vertical : vertical;
      for (let delta = 0; delta < 2; delta++) {
        const x = right - delta;
        if (modules[y]![x] !== null) continue;
        const data = ((interleaved[cursor >>> 3] ?? 0) >>> (7 - (cursor & 7))) & 1;
        set(x, y, Boolean(data ^ ((x + y) % 2 === 0 ? 1 : 0)));
        cursor++;
      }
    }
  }
  return modules.map(row => row.map(Boolean));
}

export function renderInvitationQr(canvas: HTMLCanvasElement, value: string): boolean {
  const modules = invitationQr(value);
  const ctx = canvas.getContext('2d');
  if (!modules || !ctx) return false;
  const quiet = 4;
  const scale = 6;
  const pixels = (SIZE + 2 * quiet) * scale;
  canvas.width = canvas.height = pixels;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, pixels, pixels);
  ctx.fillStyle = '#000000';
  modules.forEach((row, y) => row.forEach((dark, x) => {
    if (dark) ctx.fillRect((x + quiet) * scale, (y + quiet) * scale, scale, scale);
  }));
  return true;
}

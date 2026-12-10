import { describe, expect, it, vi } from 'vitest';
import { initializeMeetingMaterials } from './meetingMaterials';
import shell from '../../index.html?raw';

function setup(read = vi.fn().mockResolvedValue({ text: 'ミナトリンク', partial: false })) {
  const doc = new DOMParser().parseFromString(shell, 'text/html');
  const section = doc.querySelector<HTMLElement>('#meeting-materials')!;
  const input = section.querySelector<HTMLInputElement>('#meeting-files')!;
  const optIn = section.querySelector<HTMLInputElement>('#meeting-material-use-text')!;
  const state = initializeMeetingMaterials(section, read);
  const add = (name: string) => {
    Object.defineProperty(input, 'files', { configurable: true, value: [new File(['abc'], name)] });
    input.dispatchEvent(new Event('change'));
  };
  return { optIn, section, state, add, read };
}

describe('meeting material consent', () => {
  it('requires explicit opt-in and clears excerpts without changing the existing sharing list', async () => {
    const { optIn, section, state, add } = setup();
    add('private-filename.pdf');
    expect(optIn.disabled).toBe(true);
    await vi.waitFor(() => expect(optIn.disabled).toBe(false));
    expect(optIn.checked).toBe(false);
    expect(state.recognitionTerms()).toEqual(['ミナトリンク']);
    expect(state.consume()).toBeUndefined();
    expect(state.recognitionTerms()).toEqual([]);
    add('private-filename.pdf');
    await vi.waitFor(() => expect(optIn.disabled).toBe(false));
    optIn.checked = true;
    expect(state.consume()).toEqual([{ text: 'ミナトリンク' }]);
    expect(state.consume()).toBeUndefined();
    expect(section.querySelector('#meeting-material-list')!.children).toHaveLength(2);
    expect(state.forSharing().map(material => Object.keys(material))).toEqual([['file'], ['file']]);
    expect(optIn.disabled).toBe(true);
  });

  it('never reads Word or forwards removed or unreadable material', async () => {
    const read = vi.fn().mockResolvedValue({ text: '', partial: false });
    const { optIn, section, state, add } = setup(read);
    add('private-word.docx');
    expect(read).not.toHaveBeenCalled();
    add('picture-only.pdf');
    await vi.waitFor(() => expect(section.textContent).toContain('画像だけのPDFは使えません'));
    expect(optIn.disabled).toBe(true);
    section.querySelector<HTMLButtonElement>('[aria-label="picture-only.pdfを取り消す"]')!.click();
    expect(state.consume()).toBeUndefined();
  });

  it('cancels a removed PDF and ignores its late text', async () => {
    let finish!: (v: { text: string; partial: boolean }) => void;
    const read = vi.fn(() => new Promise<{ text: string; partial: boolean }>(resolve => { finish = resolve; }));
    const { optIn, section, state, add } = setup(read);
    add('pending.pdf');
    expect(state.reading).toBe(true);
    expect(state.recognitionTerms()).toEqual([]);
    section.querySelector<HTMLButtonElement>('[aria-label="pending.pdfを取り消す"]')!.click();
    expect(state.reading).toBe(false);
    finish({ text: 'ミナトリンク', partial: false });
    await Promise.resolve();
    expect(state.recognitionTerms()).toEqual([]);
    expect(optIn.disabled).toBe(true);
    expect(state.consume()).toBeUndefined();
  });
});

it('releases a stalled reader after the deadline and ignores expired results', async () => {
  vi.useFakeTimers();
  try {
    let finish!: (result: { text: string; partial: boolean }) => void;
    const { add, section, state } = setup(vi.fn(() => new Promise(resolve => { finish = resolve; })));
    add('stalled.pdf');
    expect(state.reading).toBe(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(state.reading).toBe(false);
    expect(section.textContent).toContain('時間内に完了しませんでした');
    finish({ text: 'ミナトリンク', partial: false });
    await Promise.resolve();
    expect(state.recognitionTerms()).toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});

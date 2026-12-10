import { describe, expect, it, vi } from 'vitest';
import { initializeMeetingMaterials } from './meetingMaterials';
import shell from '../../index.html?raw';

function setup(read = vi.fn().mockResolvedValue({ text: '架空の議題「製品A」', partial: false })) {
  const doc = new DOMParser().parseFromString(shell, 'text/html');
  const section = doc.querySelector<HTMLElement>('#meeting-materials')!;
  const input = section.querySelector<HTMLInputElement>('#meeting-files')!;
  const optIn = section.querySelector<HTMLInputElement>('#meeting-material-use-text')!;
  const useTerms = section.querySelector<HTMLInputElement>('#meeting-material-use-terms')!;
  const state = initializeMeetingMaterials(section, read);
  const add = (name: string) => {
    Object.defineProperty(input, 'files', { configurable: true, value: [new File(['abc'], name)] });
    input.dispatchEvent(new Event('change'));
  };
  return { optIn, useTerms, section, state, add, read };
}

describe('meeting material consent', () => {
  it('requires explicit opt-in and clears excerpts without changing the existing sharing list', async () => {
    const { optIn, useTerms, section, state, add } = setup();
    add('private-filename.pdf');
    expect(optIn.disabled).toBe(true);
    await vi.waitFor(() => expect(optIn.disabled).toBe(false));
    expect(optIn.checked).toBe(false);
    expect(state.recognitionTexts()).toEqual([]);
    useTerms.checked = true;
    expect(state.recognitionTexts()).toEqual(['架空の議題「製品A」']);
    expect(state.consume()).toBeUndefined();
    expect(state.recognitionTexts()).toEqual([]);
    add('private-filename.pdf');
    await vi.waitFor(() => expect(optIn.disabled).toBe(false));
    optIn.checked = true;
    expect(state.consume()).toEqual([{ text: '架空の議題「製品A」' }]);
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

  it('cancels a pending PDF when the meeting starts and ignores its late text', async () => {
    let finish!: (v: { text: string; partial: boolean }) => void;
    const read = vi.fn(() => new Promise<{ text: string; partial: boolean }>(resolve => { finish = resolve; }));
    const { optIn, useTerms, state, add } = setup(read);
    add('pending.pdf');
    expect(useTerms.disabled).toBe(true);
    expect(state.recognitionTexts()).toEqual([]);
    expect(state.consume()).toBeUndefined();
    finish({ text: 'Do not reuse this text', partial: false });
    await Promise.resolve();
    expect(optIn.disabled).toBe(true);
    expect(state.consume()).toBeUndefined();
  });
});

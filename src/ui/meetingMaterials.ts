import { MAX_SUMMARY_MATERIALS, type SummaryMaterial } from '../../shared/summaryMaterials';
import { extractMaterialRecognitionTerms } from '../meetingSetup/materialRecognitionTerms';
import { MAX_REFERENCE_PDF_BYTES, readPdfSummaryText } from './pdfSummaryText';

export type MeetingMaterial = { file: File } | { url: string };
const PDF_READ_TIMEOUT_MS = 10_000;

type Entry = { material: MeetingMaterial; controller?: AbortController; text?: string; terms?: string[]; note?: HTMLElement; available?: boolean };

export function initializeMeetingMaterials(section: HTMLElement, readPdf = readPdfSummaryText, onReadingChange?: () => void) {
  const dropZone = section.querySelector<HTMLElement>('#meeting-file-drop')!;
  const picker = section.querySelector<HTMLButtonElement>('#meeting-file-picker')!;
  const files = section.querySelector<HTMLInputElement>('#meeting-files')!;
  const urlForm = section.querySelector<HTMLFormElement>('#meeting-url-form')!;
  const url = section.querySelector<HTMLInputElement>('#meeting-url')!;
  const status = section.querySelector<HTMLElement>('#meeting-material-status')!;
  const list = section.querySelector<HTMLUListElement>('#meeting-material-list')!;
  const reference = section.querySelector<HTMLElement>('#meeting-material-reference')!;
  const optIn = section.querySelector<HTMLInputElement>('#meeting-material-use-text')!;
  const entries: Entry[] = [];

  function updateReference(): void {
    reference.hidden = !entries.some(entry => entry.available);
    optIn.disabled = !entries.some(entry => entry.text);
    if (optIn.disabled) optIn.checked = false;
    onReadingChange?.();
  }

  function add(material: MeetingMaterial): void {
    const entry: Entry = { material };
    entries.push(entry);
    const label = 'file' in material ? material.file.name : material.url;
    const item = document.createElement('li');
    const description = document.createElement('div');
    const name = document.createElement('span');
    name.textContent = label;
    description.append(name);
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'icon-button material-remove';
    remove.textContent = '×';
    remove.setAttribute('aria-label', label + 'を取り消す');
    remove.addEventListener('click', () => {
      const adjacent = item.nextElementSibling ?? item.previousElementSibling;
      entry.controller?.abort();
      entries.splice(entries.indexOf(entry), 1);
      item.remove();
      list.hidden = entries.length === 0;
      updateReference();
      status.textContent = '資料の追加を取り消しました。';
      (adjacent?.querySelector('button') ?? ('file' in material ? picker : url)).focus();
    });
    item.append(description, remove);
    list.append(item);
    list.hidden = false;
    if ('file' in material && /\.pdf$/i.test(material.file.name)) {
      const note = document.createElement('small');
      entry.available = true;
      entry.note = note;
      note.setAttribute('role', 'status');
      description.append(note);
      if (material.file.size > MAX_REFERENCE_PDF_BYTES || !material.file.size) {
        note.textContent = '文字を読むには8 MB以下の空でないPDFを選んでください。';
      } else if (entries.filter(value => value.controller || value.text).length >= MAX_SUMMARY_MATERIALS) {
        note.textContent = 'PDFの参考資料は3件までです。このファイルは表示のみです。';
      } else {
        const controller = new AbortController();
        entry.controller = controller;
        note.textContent = 'PDFの文字を読み取り中…';
        const timeout = window.setTimeout(() => {
          controller.abort();
          entry.controller = undefined;
          note.textContent = 'PDFの読み取りが時間内に完了しませんでした。';
          updateReference();
        }, PDF_READ_TIMEOUT_MS);
        controller.signal.addEventListener('abort', () => window.clearTimeout(timeout), { once: true });
        void readPdf(material.file, controller.signal).then(({ text, partial }) => {
          if (controller.signal.aborted) return;
          if (text) {
            entry.text = text;
            entry.terms = extractMaterialRecognitionTerms(text);
          }
          note.textContent = !text ? '文字を読み取れませんでした。画像だけのPDFは使えません。'
            : partial ? '先頭ページの文字の一部を使えます。' : '文字を読み取りました。';
        }).catch(() => {
          if (!controller.signal.aborted) note.textContent = '文字を読み取れませんでした。PDFを確認してください。';
        }).finally(() => {
          window.clearTimeout(timeout);
          if (!controller.signal.aborted) {
            entry.controller = undefined;
            updateReference();
          }
        });
      }
    }
    updateReference();
  }

  function addFiles(selected: FileList): void {
    if (!selected.length) return;
    const accepted = Array.from(selected).filter(file => /\.(pdf|docx?)$/i.test(file.name));
    for (const file of accepted) add({ file });
    status.textContent = accepted.length === selected.length
      ? `${accepted.length}件のファイルを追加しました。`
      : `${accepted.length}件追加しました。追加できる形式はPDF・Wordです。`;
  }

  picker.addEventListener('click', () => files.click());
  files.addEventListener('change', () => {
    if (files.files) addFiles(files.files);
    files.value = '';
  });
  dropZone.addEventListener('dragover', event => {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    dropZone.classList.add('is-dragging');
  });
  dropZone.addEventListener('dragleave', event => {
    if (event.relatedTarget instanceof Node && dropZone.contains(event.relatedTarget)) return;
    dropZone.classList.remove('is-dragging');
  });
  dropZone.addEventListener('drop', event => {
    event.preventDefault();
    dropZone.classList.remove('is-dragging');
    if (event.dataTransfer) addFiles(event.dataTransfer.files);
  });
  url.addEventListener('input', () => url.setCustomValidity(''));
  urlForm.addEventListener('submit', event => {
    event.preventDefault();
    const parsed = URL.parse(url.value.trim());
    if (!parsed || !['http:', 'https:'].includes(parsed.protocol)) {
      url.setCustomValidity('https:// または http:// で始まるURLを入力してください。');
      url.reportValidity();
      return;
    }
    add({ url: url.value.trim() });
    url.value = '';
    status.textContent = 'URLを追加しました。';
    url.focus();
  });

  function selectedEntries(selection?: readonly MeetingMaterial[]): Entry[] {
    return selection ? entries.filter(entry => selection.includes(entry.material)) : entries;
  }

  return {
    forSharing: () => entries.map(entry => entry.material),
    get reading() { return entries.some(entry => entry.controller); },
    recognitionTerms: (selection?: readonly MeetingMaterial[]) => selectedEntries(selection).flatMap(entry => entry.terms ?? []),
    /** Snapshot only opted-in, ready excerpts. Nothing carries over to a subsequent meeting. */
    consume(selection?: readonly MeetingMaterial[]): SummaryMaterial[] | undefined {
      const excerpts = optIn.checked ? selectedEntries(selection).flatMap(entry => entry.text ? [{ text: entry.text }] : []) : [];
      for (const entry of entries) {
        entry.controller?.abort();
        entry.controller = undefined;
        entry.text = undefined;
        entry.terms = undefined;
        entry.available = false;
        entry.note?.remove();
        entry.note = undefined;
      }
      optIn.checked = false;
      status.textContent = '';
      updateReference();
      return excerpts.length ? excerpts : undefined;
    },
  };
}

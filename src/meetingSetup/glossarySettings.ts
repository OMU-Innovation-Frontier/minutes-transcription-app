import type { GlossaryEntry } from '../../shared/correction';
import { parseMeetingGlossary, saveMeetingTextPreference } from './meetingSetup';

export function initializeGlossarySettings(
  initialText: string,
  onSave: (text: string) => void,
  lifecycle: { onOpen?: () => void; onClose?: () => void; onDismiss?: () => void } = {},
): { close: () => void } {
  const form = document.querySelector<HTMLFormElement>('#setup-glossary-form')!;
  const word = document.querySelector<HTMLInputElement>('#setup-glossary-word')!;
  const reading = document.querySelector<HTMLInputElement>('#setup-glossary-reading')!;
  const save = document.querySelector<HTMLButtonElement>('#setup-glossary-save')!;
  const status = document.querySelector<HTMLElement>('#setup-glossary-status')!;
  const list = document.querySelector<HTMLUListElement>('#setup-glossary-list')!;
  const empty = document.querySelector<HTMLElement>('#setup-glossary-empty')!;
  const browser = document.querySelector<HTMLElement>('#setup-glossary-browser')!;
  const browse = document.querySelector<HTMLButtonElement>('#dictionary-button')!;
  const add = document.querySelector<HTMLButtonElement>('#setup-glossary-add')!;
  const editor = document.querySelector<HTMLElement>('#setup-glossary-editor')!;
  const back = document.querySelector<HTMLButtonElement>('#setup-glossary-back')!;
  const dialog = document.querySelector<HTMLElement>('#dictionary-panel')!;
  const closeButton = document.querySelector<HTMLButtonElement>('#setup-glossary-close')!;
  let entries = parseMeetingGlossary(initialText);
  let editing: GlossaryEntry | undefined;

  function setStatus(message: string, error = false): void {
    status.dataset.kind = error ? 'error' : 'info';
    status.textContent = message;
  }

  function showEditor(visible: boolean): void {
    browser.hidden = visible;
    editor.hidden = !visible;
    dialog.setAttribute('aria-labelledby', visible ? 'dictionary-editor-title' : 'dictionary-title');
    (visible ? word : add).focus();
  }

  function close(): void {
    if (dialog.hidden) return;
    dialog.hidden = true;
    const openMenu = list.querySelector<HTMLDetailsElement>('.glossary-menu[open]');
    if (openMenu) openMenu.open = false;
    resetEditor();
    lifecycle.onClose?.();
    browse.focus();
  }

  function sortKey(entry: GlossaryEntry): { group: number; value: string } {
    const canonical = entry.canonical.normalize('NFKC').toLowerCase();
    if (/^\p{Script=Latin}/u.test(canonical)) return { group: 1, value: canonical };

    const reading = (entry.aliases?.[0] || entry.canonical).normalize('NFKC')
      .replace(/[ァ-ヶ]/gu, character => String.fromCharCode(character.charCodeAt(0) - 0x60));
    if (/^[ぁ-ゖ]/u.test(reading)) return { group: 0, value: reading };
    return { group: 2, value: canonical };
  }

  function resetEditor(): void {
    editing = undefined;
    form.reset();
    reading.removeAttribute('aria-invalid');
    save.textContent = '登録';
  }

  function persist(next: GlossaryEntry[]): void {
    const text = next.map(entry => [entry.canonical, ...entry.aliases ?? []].join(', ')).join('\n');
    entries = next;
    const saved = saveMeetingTextPreference('correction-glossary', text);
    onSave(text);
    resetEditor();
    render();
    showEditor(false);
    setStatus(saved ? 'このブラウザーに保存しました。' : 'このページで始める会議に適用します。');
  }

  function render(): void {
    list.replaceChildren();
    empty.hidden = entries.length > 0;
    const ordered = [...entries].sort((a, b) => {
      const first = sortKey(a);
      const second = sortKey(b);
      return first.group - second.group || first.value.localeCompare(second.value, first.group === 1 ? 'en' : 'ja')
        || a.canonical.localeCompare(b.canonical, 'ja');
    });
    for (const entry of ordered) {
      const item = document.createElement('li');
      const text = document.createElement('div');
      text.className = 'glossary-entry';
      const canonical = document.createElement('strong');
      canonical.textContent = entry.canonical;
      const aliases = document.createElement('span');
      aliases.textContent = entry.aliases?.join('、') || 'よみ未登録';
      text.append(canonical, aliases);
      const actions = document.createElement('details');
      actions.className = 'glossary-menu';
      const menu = document.createElement('summary');
      const icon = document.createElement('span');
      icon.textContent = '…';
      icon.setAttribute('aria-hidden', 'true');
      menu.append(icon);
      menu.setAttribute('aria-label', entry.canonical + 'の操作');
      const panel = document.createElement('div');
      panel.className = 'glossary-menu__panel';
      actions.append(menu, panel);
      actions.addEventListener('toggle', () => {
        if (actions.open) {
          for (const other of list.querySelectorAll('details')) {
            if (other !== actions) other.open = false;
          }
        }
      });
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'secondary-button';
      edit.textContent = '編集';
      edit.setAttribute('aria-label', entry.canonical + 'を編集');
      edit.addEventListener('click', () => {
        actions.open = false;
        editing = entry;
        word.value = entry.canonical;
        reading.value = entry.aliases?.[0] ?? '';
        save.textContent = '保存';
        setStatus('');
        showEditor(true);
      });
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'secondary-button';
      remove.textContent = '削除';
      remove.setAttribute('aria-label', entry.canonical + 'を削除');
      remove.addEventListener('click', () => {
        persist(entries.filter(candidate => candidate !== entry));
      });
      panel.append(edit, remove);
      item.className = 'glossary-row';
      item.append(text, actions);
      list.append(item);
    }
  }

  reading.addEventListener('input', () => {
    if (reading.getAttribute('aria-invalid') !== 'true') return;
    reading.removeAttribute('aria-invalid');
    setStatus('');
  });

  form.addEventListener('submit', event => {
    event.preventDefault();
    reading.removeAttribute('aria-invalid');
    const canonical = word.value.trim().normalize('NFC');
    const pronunciation = reading.value.trim().normalize('NFKC');
    if (!canonical || /[,、，\r\n]/u.test(canonical)) {
      setStatus('単語を入力してください。カンマと改行は使用できません。', true);
      return;
    }
    // Existing entries may contain readings accepted by the previous editor.
    const sameReading = editing !== undefined && pronunciation === (editing.aliases?.[0] ?? '');
    if (pronunciation && !sameReading && !/^[ぁ-ゖーa-zA-Z\s]+$/u.test(pronunciation)) {
      reading.setAttribute('aria-invalid', 'true');
      setStatus('よみはひらがな・アルファベットで入力してください。', true);
      return;
    }
    if (entries.some(entry => entry !== editing && entry.canonical === canonical)) {
      setStatus('この単語は登録済みです。一覧の「編集」から変更できます。', true);
      return;
    }
    const aliases = sameReading ? editing?.aliases : pronunciation ? [pronunciation] : [];
    const entry: GlossaryEntry = { canonical, aliases };
    const next = editing ? entries.map(old => old === editing ? entry : old) : [...entries, entry];
    if (next.length > 100 || next.map(item => [item.canonical, ...item.aliases ?? []].join(', ')).join('\n').length > 2000) {
      setStatus('辞書は100語・合計2000文字以内で登録してください。', true);
      return;
    }
    persist(next);
  });
  add.addEventListener('click', () => {
    resetEditor();
    setStatus('');
    showEditor(true);
  });
  browse.addEventListener('click', () => {
    lifecycle.onOpen?.();
    dialog.hidden = false;
    setStatus('');
    resetEditor();
    showEditor(false);
  });
  back.addEventListener('click', () => {
    resetEditor();
    setStatus('');
    showEditor(false);
  });
  closeButton.addEventListener('click', close);
  dialog.addEventListener('click', event => {
    if (event.target instanceof Element && event.target.classList.contains('settings-panel__backdrop')) {
      close();
      lifecycle.onDismiss?.();
    }
  });
  dialog.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      const openMenu = list.querySelector<HTMLDetailsElement>('.glossary-menu[open]');
      if (openMenu) {
        event.preventDefault();
        openMenu.open = false;
        openMenu.querySelector('summary')?.focus();
      } else if (!editor.hidden) back.click();
      else close();
    }
    if (event.key === 'Tab') {
      const controls = [...dialog.querySelectorAll<HTMLElement>('button, input, summary')]
        .filter(control => control.getClientRects().length > 0 && !control.hasAttribute('disabled'));
      const target = event.shiftKey ? controls.at(-1) : controls[0];
      const edge = event.shiftKey ? controls[0] : controls.at(-1);
      if (document.activeElement === edge) {
        event.preventDefault();
        target?.focus();
      }
    }
  });
  render();
  return { close };
}

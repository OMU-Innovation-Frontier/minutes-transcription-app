import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { initializeGlossarySettings } from './glossarySettings';
import { parseMeetingGlossary } from './meetingSetup';

const field = (id: string) => document.getElementById(id) as HTMLInputElement;
const submit = () => document.getElementById('setup-glossary-form')!
  .dispatchEvent(new Event('submit', { cancelable: true }));

afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

it('adds hiragana and alphabet readings, restores the list and edits existing aliases without loss', () => {
  document.body.innerHTML = readFileSync('index.html', 'utf8');
  const save = vi.fn();
  const onDismiss = vi.fn();
  initializeGlossarySettings('Soniox, ソニオックス, ソニックス', save, { onDismiss });
  expect(document.getElementById('dictionary-panel')?.hidden).toBe(true);
  document.getElementById('dictionary-button')!.click();
  document.getElementById('setup-glossary-add')!.click();
  expect(document.getElementById('setup-glossary-list')?.textContent).toContain('ソニオックス、ソニックス');
  field('setup-glossary-word').value = 'Minutes';
  field('setup-glossary-reading').value = 'みにっつ';
  submit();
  document.getElementById('setup-glossary-add')!.click();
  field('setup-glossary-word').value = 'API';
  field('setup-glossary-reading').value = 'api';
  submit();
  expect(document.getElementById('setup-glossary-browser')?.hidden).toBe(false);
  expect([...document.querySelectorAll('#setup-glossary-list strong')].map(item => item.textContent))
    .toEqual(['API', 'Minutes', 'Soniox']);
  document.querySelector<HTMLElement>('[aria-label="Sonioxの操作"]')!.click();
  document.querySelector<HTMLButtonElement>('[aria-label="Sonioxを編集"]')!.click();
  expect(document.getElementById('setup-glossary-browser')?.hidden).toBe(true);
  field('setup-glossary-word').value = 'Soniox STT';
  submit();
  const text = localStorage.getItem('minutes.correction-glossary')!;
  expect(parseMeetingGlossary(text)).toEqual([
    { canonical: 'Soniox STT', aliases: ['ソニオックス', 'ソニックス'] },
    { canonical: 'Minutes', aliases: ['みにっつ'] },
    { canonical: 'API', aliases: ['api'] },
  ]);
  expect(save).toHaveBeenLastCalledWith(text);
  document.body.innerHTML = readFileSync('index.html', 'utf8');
  initializeGlossarySettings(text, save, { onDismiss });
  document.getElementById('dictionary-button')!.click();
  expect(document.querySelectorAll('#setup-glossary-list li')).toHaveLength(3);
  document.querySelector<HTMLElement>('[aria-label="APIの操作"]')!.click();
  document.querySelector<HTMLButtonElement>('[aria-label="APIを削除"]')!.click();
  expect(parseMeetingGlossary(localStorage.getItem('minutes.correction-glossary')!)).toHaveLength(2);
  document.getElementById('setup-glossary-add')!.click();
  document.getElementById('setup-glossary-back')!.click();
  expect(document.getElementById('setup-glossary-editor')?.hidden).toBe(true);
  document.querySelector<HTMLElement>('#dictionary-panel .settings-panel__backdrop')!.click();
  expect(document.getElementById('dictionary-panel')?.hidden).toBe(true);
  expect(onDismiss).toHaveBeenCalledOnce();
});

it('rejects invalid readings and duplicate words while allowing a word without a reading', () => {
  document.body.innerHTML = readFileSync('index.html', 'utf8');
  const save = vi.fn();
  initializeGlossarySettings('', save);
  document.getElementById('dictionary-button')!.click();
  document.getElementById('setup-glossary-add')!.click();
  field('setup-glossary-word').value = '単語';
  field('setup-glossary-reading').value = '漢字';
  submit();
  expect(save).not.toHaveBeenCalled();
  const status = document.getElementById('setup-glossary-status')!;
  expect(status.textContent).toContain('ひらがな');
  expect(status.dataset.kind).toBe('error');
  expect(field('setup-glossary-reading').getAttribute('aria-invalid')).toBe('true');
  expect(document.getElementById('setup-glossary-help')?.textContent).toBe('※アルファベット・ひらがなのみ');
  field('setup-glossary-reading').value = '';
  field('setup-glossary-reading').dispatchEvent(new Event('input'));
  expect(field('setup-glossary-reading').hasAttribute('aria-invalid')).toBe(false);
  expect(status.textContent).toBe('');
  submit();
  expect(save).toHaveBeenCalledWith('単語');
  document.getElementById('setup-glossary-add')!.click();
  field('setup-glossary-word').value = '単語';
  submit();
  expect(save).toHaveBeenCalledTimes(1);
  expect(document.getElementById('setup-glossary-status')?.textContent).toContain('登録済み');
});

it('lists Japanese words by reading before Latin words by spelling regardless of their readings', () => {
  document.body.innerHTML = readFileSync('index.html', 'utf8');
  const save = vi.fn();
  initializeGlossarySettings([
    'Minutes, あ',
    '涼, りょう',
    '大阪公立大学, おおさかこうりつだいがく',
    'カナ',
    'Mani, わ',
    'ＡＰＩ',
    '漢字',
    '田口, たぐち',
  ].join('\n'), save);

  document.getElementById('dictionary-button')!.click();
  expect([...document.querySelectorAll('#setup-glossary-list strong')].map(item => item.textContent))
    .toEqual(['大阪公立大学', 'カナ', '田口', '涼', 'ＡＰＩ', 'Mani', 'Minutes', '漢字']);
  expect(save).not.toHaveBeenCalled();
});

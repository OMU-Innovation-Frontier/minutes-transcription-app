import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { StartTranscriptionOptions } from './transcription/types';
import type { AudioCaptureCallbacks } from './audio/types';

const { startProvider, stopProvider, createProvider, startMicrophone, readPdf } = vi.hoisted(() => ({
  startProvider: vi.fn<(options: StartTranscriptionOptions) => Promise<void>>(async () => undefined),
  stopProvider: vi.fn<() => Promise<void>>(async () => undefined),
  createProvider: vi.fn(),
  startMicrophone: vi.fn(),
  readPdf: vi.fn<(file: File) => Promise<{ text: string; partial: boolean }>>(),
}));

vi.mock('./audio/audioCapture', () => ({
  AudioCapture: class {
    currentMimeType = 'audio/webm';
    constructor(_sink: unknown, private callbacks: AudioCaptureCallbacks) {}
    async start() { startMicrophone(); this.callbacks.onStateChange?.('recording'); }
    async stop() { this.callbacks.onStateChange?.('idle'); }
  },
}));
vi.mock('./transcription/providerFactory', () => ({
  createSpeechToTextProvider: (kind: string) => {
    createProvider(kind);
    return {
      id: kind === 'soniox' ? 'soniox' : 'mock', label: 'Mock', isMock: true, isSupported: () => true,
      start: startProvider, stop: stopProvider, abort: async () => undefined,
      acceptChunk: () => undefined,
    };
  },
}));
vi.mock('./localRecording/localEvaluationRecorder', () => ({
  initializeLocalEvaluationRecorder: () => ({ dispose: () => undefined }),
}));
vi.mock('./history/indexedDbMeetingHistoryRepository', async () => {
  const { InMemoryMeetingHistoryRepository } = await import('./history/inMemoryMeetingHistoryRepository');
  return { IndexedDbMeetingHistoryRepository: class extends InMemoryMeetingHistoryRepository {
    async close() {}
  } };
});

const pdfOnlyDecision = 'ミナトリンク ＮＥＢＵＬＡ nebula NEBULA。計画を延期する。';
vi.mock('./ui/pdfSummaryText', async original => ({
  ...await original<typeof import('./ui/pdfSummaryText')>(),
  readPdfSummaryText: readPdf,
}));
vi.mock('./account/accountLogin', () => ({
  initializeAccountLogin: () => ({ getAccessToken: async () => 'synthetic-session' }),
}));
vi.mock('./ui/invitationQr', () => ({ renderInvitationQr: () => true }));

const button = (id: string) => document.getElementById(id) as HTMLButtonElement;
const input = (id: string) => document.getElementById(id) as HTMLInputElement;

beforeEach(() => {
  readPdf.mockReset();
  readPdf.mockImplementation(async file => ({ text: file.name === 'synthetic-blank.pdf' ? '' : pdfOnlyDecision, partial: false }));
  vi.stubEnv('VITE_ACCOUNT_SUPABASE_URL', '');
  vi.stubEnv('VITE_ACCOUNT_SUPABASE_PUBLISHABLE_KEY', '');
});

afterEach(() => {
  window.dispatchEvent(new Event('pagehide'));
  localStorage.clear();
  sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it('starts either way in one click and saves the title with or without a final summary', async () => {
  vi.stubGlobal('indexedDB', {});
  const request = vi.fn(async (url: string, init?: RequestInit) => new Response(JSON.stringify(
    url.endsWith('/final') && init?.method === 'POST'
      ? { version: 1, overview: '合成の最終要約', agenda: [], keyPoints: [], decisions: [], unresolvedItems: [], actionItems: [], nextChecks: [] }
      : { enabled: true, provider: 'groq', apiUsed: true, intervalSeconds: 10 },
  ), { status: 200 }));
  vi.stubGlobal('fetch', request);
  document.body.innerHTML = readFileSync('index.html', 'utf8');
  await import('./main');
  startProvider.mockClear();
  expect(button('account-entry').hidden).toBe(true);
  expect(document.getElementById('home-title')?.textContent).toBe('録音ノート');
  expect(button('workspace-start-button').textContent?.trim()).toBe('録音を始める');
  expect(document.getElementById('meeting-context-fields')).toBeNull();
  expect(document.getElementById('meeting-materials')?.hidden).toBe(true);
  button('sidebar-collapse-button').click();
  expect(document.getElementById('workspace-sidebar')?.hidden).toBe(true);
  expect(document.activeElement).toBe(button('sidebar-open-button'));
  button('sidebar-open-button').click();
  expect(document.getElementById('workspace-sidebar')?.hidden).toBe(false);
  button('home-settings-button').click();
  const model = document.querySelector<HTMLSelectElement>('#setup-groq-model')!;
  expect(document.querySelector('#setup-provider')).toBeNull();
  model.value = 'whisper-large-v3';
  model.dispatchEvent(new Event('change'));
  document.querySelector<HTMLElement>('.settings-panel__sheet')!.click();
  expect(document.getElementById('settings-panel')?.hidden).toBe(false);
  document.querySelector<HTMLElement>('#settings-panel .settings-panel__backdrop')!.click();
  expect(document.getElementById('settings-panel')?.hidden).toBe(true);
  expect(document.getElementById('workspace')?.inert).toBe(false);
  expect(document.documentElement.dataset.appView).toBe('home');

  for (const withSummary of [false, true]) {
    const title = withSummary ? 'Second synthetic meeting' : 'First synthetic meeting';
    startProvider.mockClear();
    startProvider.mockImplementationOnce(async (options) => {
      options.callbacks?.onTranscript?.({
        sessionId: options.sessionId, segmentId: 'title-suggestion', sequence: 1,
        revision: 1, text: '合成の会議内容です。', isFinal: true, language: 'ja-JP',
        provider: 'mock', startTime: 0, endTime: 1000, createdAt: new Date().toISOString(),
      });
    });
    button(withSummary ? 'workspace-start-button' : 'new-meeting-button').click();
    expect(document.documentElement.dataset.appView).toBe('meeting');
    expect(document.getElementById('settings-panel')?.hidden).toBe(true);
    expect(button('home-settings-button').hidden).toBe(true);
    expect(document.getElementById('meeting-title')?.textContent).toBe('新規会議');
    await vi.waitFor(() => expect(button('end-meeting-button').disabled).toBe(false));
    expect(startProvider).toHaveBeenCalledTimes(1);
    expect(createProvider).toHaveBeenLastCalledWith('groq-whisper');
    expect(startProvider).toHaveBeenCalledWith(expect.objectContaining({ groqModel: 'whisper-large-v3' }));
    expect(button('start-button').dataset.mode).toBe('stop');
    button('start-button').click();
    await vi.waitFor(() => {
      expect(button('start-button').dataset.mode).toBe('start');
      expect(button('start-button').disabled).toBe(false);
    });
    expect(document.documentElement.dataset.appView).toBe('meeting');
    expect(button('start-button').getAttribute('aria-label')).toBe('録音を再開');
    button('end-meeting-button').click();
    expect(input('end-meeting-title-input').value).toBe('合成の会議内容です。');
    input('end-meeting-title-input').value = title;
    const finalRequests = () => request.mock.calls.filter(([url]) => url.endsWith('/final'));
    const summaryButton = button('confirm-end-meeting-with-summary-button');
    await vi.waitFor(() => expect(summaryButton.disabled).toBe(false));
    expect(document.getElementById('end-meeting-summary-status')?.textContent).toBe('最終要約とTODOを作成できます。');
    expect(finalRequests()).toHaveLength(0);
    (withSummary ? summaryButton : button('confirm-end-meeting-button')).click();
    await vi.waitFor(() => expect(document.documentElement.dataset.appView).toBe('meeting-detail'));
    expect(document.getElementById('detail-title')?.textContent).toBe(title);
    await vi.waitFor(() => expect(button('new-meeting-button').disabled).toBe(false));
    expect(finalRequests()).toHaveLength(withSummary ? 1 : 0);
    if (withSummary) {
      expect(finalRequests()[0]?.[1]?.headers).toMatchObject({ 'x-summary-provider': 'groq' });
      expect(document.body.textContent).toContain('合成の最終要約');
      expect(button('home-settings-button').hidden).toBe(false);
      button('home-settings-button').focus();
      button('home-settings-button').click();
      expect(document.getElementById('settings-panel')?.hidden).toBe(false);
      expect(document.getElementById('meeting-setup-settings')?.hidden).toBe(false);
      button('settings-close-button').click();
      expect(document.activeElement).toBe(button('home-settings-button'));
      expect(document.documentElement.dataset.appView).toBe('meeting-detail');
    }
    button('detail-home-button').click();
  }

  const secondMeeting = document.querySelector<HTMLButtonElement>('[aria-label^="「Second synthetic meeting」の詳細"]')!;
  secondMeeting.click();
  await vi.waitFor(() => expect(button('detail-view-summary').getAttribute('aria-pressed')).toBe('true'));
  expect(document.getElementById('detail-summary-content')?.hidden).toBe(false);
  expect(document.getElementById('detail-transcript-section')?.hidden).toBe(true);
  button('detail-view-transcript').click();
  expect(document.getElementById('detail-summary-section')?.hidden).toBe(true);
  expect(document.getElementById('detail-transcript-section')?.hidden).toBe(false);
  button('detail-view-summary').click();
  expect(document.getElementById('detail-summary-section')?.hidden).toBe(false);
  button('detail-home-button').click();

  const firstMeeting = () => document.querySelector<HTMLButtonElement>('[aria-label^="「First synthetic meeting」の詳細"]');
  firstMeeting()?.click();
  await vi.waitFor(() => expect(button('detail-view-transcript').getAttribute('aria-pressed')).toBe('true'));
  expect(document.getElementById('detail-summary-section')?.hidden).toBe(true);
  const rename = [...document.querySelectorAll<HTMLButtonElement>('.history-entry__menu button')]
    .find((action) => action.textContent === '編集' && action.closest('li')?.contains(firstMeeting()));
  expect(rename).toBeDefined();
  rename?.click();
  expect(input('rename-meeting-history-input').value).toBe('First synthetic meeting');
  input('rename-meeting-history-input').value = '  Renamed synthetic meeting  ';
  document.getElementById('rename-meeting-history-form')?.dispatchEvent(new Event('submit', { cancelable: true }));
  await vi.waitFor(() => expect(document.getElementById('detail-title')?.textContent).toBe('Renamed synthetic meeting'));
  expect(document.getElementById('detail-transcript')?.textContent).toContain('合成の会議内容です。');
  await vi.waitFor(() => expect(document.getElementById('rename-meeting-history-dialog')?.hidden).toBe(true));
  button('detail-home-button').click();

  const deleteLatest = () => document.querySelector<HTMLButtonElement>('[aria-label="「Second synthetic meeting」を削除"]');
  await vi.waitFor(() => expect(deleteLatest()?.disabled).toBe(false));
  deleteLatest()?.click();
  expect(document.documentElement.dataset.appView).toBe('home');
  expect(document.getElementById('delete-meeting-history-dialog')?.hidden).toBe(false);
  expect(document.getElementById('delete-meeting-history-title')?.textContent).toBe('Second synthetic meeting');
  button('cancel-delete-meeting-history-button').click();
  expect(deleteLatest()).not.toBeNull();
  deleteLatest()?.click();
  button('confirm-delete-meeting-history-button').click();
  await vi.waitFor(() => expect(deleteLatest()).toBeNull());
  await vi.waitFor(() => expect(document.getElementById('delete-meeting-history-dialog')?.hidden).toBe(true));
  expect(document.querySelector('[aria-label="「Renamed synthetic meeting」を削除"]')).not.toBeNull();
  expect(document.getElementById('meeting-history-list')?.textContent).not.toContain('Second synthetic meeting');
  expect(document.documentElement.dataset.appView).toBe('home');
});

it('recovers an unfinished meeting after reloading without starting recording', async () => {
  vi.resetModules();
  vi.stubGlobal('indexedDB', {});
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
    enabled: false, provider: 'mock', apiUsed: false, intervalSeconds: 10,
  }), { status: 200 })));
  document.body.innerHTML = readFileSync('index.html', 'utf8');
  await import('./main');
  startProvider.mockClear();
  startProvider.mockImplementationOnce(async (options) => {
    options.callbacks?.onTranscript?.({
      sessionId: options.sessionId, segmentId: 'synthetic-segment', sequence: 1,
      revision: 1, text: '保存する合成発言です。', isFinal: true, language: 'ja-JP',
      provider: 'mock', startTime: 0, endTime: 1000, createdAt: new Date().toISOString(),
    });
  });
  button('workspace-start-button').click();
  await vi.waitFor(() => expect(button('start-button').dataset.mode).toBe('stop'));
  await vi.waitFor(() => expect(startProvider).toHaveBeenCalled());
  window.dispatchEvent(new Event('pagehide'));
  vi.resetModules();
  startProvider.mockClear();
  document.body.innerHTML = readFileSync('index.html', 'utf8');
  await import('./main');
  expect(document.documentElement.dataset.appView).toBe('meeting');
  expect(document.getElementById('meeting-title')?.textContent).toBe('新規会議');
  expect(button('start-button').disabled).toBe(false);
  expect(startProvider).not.toHaveBeenCalled();
  expect(document.getElementById('final-transcript')?.textContent).toContain('保存する合成発言です。');
});


it('uses the selected Luna model for interim and final summaries with correction switched off', async () => {
  vi.resetModules();
  vi.stubGlobal('indexedDB', {});
  let version = 0;
  const request = vi.fn(async (url: string, init?: RequestInit) => {
    const { pathname, searchParams } = new URL(url);
    let value: object = { enabled: true, provider: searchParams.has('provider') ? 'openai' : 'groq', apiUsed: true, intervalSeconds: 10 };
    if (pathname === '/api/text-models') value = { lunaSummary: true, lunaCorrection: true };
    if (pathname === '/api/summary/live' && init?.method === 'POST') value = {
      version: ++version, topic: `Topic ${version}`, keyPoints: [], decisions: [], actionItems: [], openQuestions: [],
    };
    if (pathname === '/api/summary/final' && init?.method === 'POST') value = {
      version: version + 1, overview: 'Lunaの合成要約', agenda: [], keyPoints: [], decisions: [], unresolvedItems: [], actionItems: [], nextChecks: [],
    };
    return new Response(JSON.stringify(value));
  });
  vi.stubGlobal('fetch', request);
  document.body.innerHTML = readFileSync('index.html', 'utf8');
  await import('./main');
  button('home-settings-button').click();
  const luna = document.querySelector<HTMLOptionElement>('#setup-summary-model option[value="openai"]')!;
  await vi.waitFor(() => expect(luna.hidden).toBe(false));
  const summaryModel = document.querySelector<HTMLSelectElement>('#setup-summary-model')!;
  summaryModel.value = 'openai';
  summaryModel.dispatchEvent(new Event('change'));
  input('setup-correction-toggle').click();
  expect(document.getElementById('setup-correction-model-field')?.hidden).toBe(true);
  button('settings-close-button').click();
  button('dictionary-button').click();
  expect(document.getElementById('settings-panel')?.hidden).toBe(true);
  button('home-settings-button').click();
  expect(document.getElementById('dictionary-panel')?.hidden).toBe(true);
  button('dictionary-button').click();
  expect(document.getElementById('settings-panel')?.hidden).toBe(true);
  button('setup-glossary-add').click();
  input('setup-glossary-word').value = 'Minutes';
  input('setup-glossary-reading').value = 'みにっつ';
  button('setup-glossary-save').click();
  expect(localStorage.getItem('minutes.correction-glossary')).toBe('Minutes, みにっつ');
  expect(document.getElementById('setup-glossary-list')?.textContent).toContain('Minutes');
  button('setup-glossary-close').click();
  let options!: StartTranscriptionOptions;
  startProvider.mockImplementationOnce(async (value) => { options = value; });
  button('workspace-start-button').click();
  await vi.waitFor(() => expect(options).toBeDefined());
  const emit = (sequence: number) => options.callbacks?.onTranscript?.({
    sessionId: options.sessionId, segmentId: `manual-${sequence}`, sequence,
    revision: 1, text: `合成の発言${sequence}です。`, isFinal: true, language: 'ja-JP',
    provider: 'mock', startTime: sequence * 1000, endTime: sequence * 1000 + 500, createdAt: new Date().toISOString(),
  });
  emit(1);
  button('finalize-sentence-button').click();
  await vi.waitFor(() => expect(button('summarize-now-button').disabled).toBe(false));
  expect(version).toBe(0);
  expect(document.getElementById('summary-sheet-content')?.hidden).toBe(true);
  button('summary-toggle-button').click();
  expect(document.getElementById('summary-sheet-content')?.hidden).toBe(false);
  button('summarize-now-button').click();
  button('summarize-now-button').click();
  await vi.waitFor(() => expect(document.getElementById('interim-summary-history')?.childElementCount).toBe(1));
  expect(version).toBe(1);
  expect(button('start-button').dataset.mode).toBe('stop');
  expect(button('summarize-now-button').disabled).toBe(true);
  emit(2);
  button('finalize-sentence-button').click();
  await vi.waitFor(() => expect(button('summarize-now-button').disabled).toBe(false));
  button('summarize-now-button').click();
  await vi.waitFor(() => expect(document.getElementById('interim-summary-history')?.childElementCount).toBe(2));
  button('end-meeting-button').click();
  const save = button('confirm-end-meeting-with-summary-button');
  await vi.waitFor(() => expect(save.disabled).toBe(false));
  save.click();
  await vi.waitFor(() => expect(document.body.textContent).toContain('Lunaの合成要約'));
  const posts = request.mock.calls.filter(([, init]) => init?.method === 'POST');
  expect(posts.map(([url]) => url.split('/api/')[1])).toEqual([
    'summary/live?provider=openai', 'summary/live?provider=openai', 'summary/final?provider=openai',
  ]);
  expect(posts.every(([, init]) => new Headers(init?.headers).get('x-summary-provider') === 'openai')).toBe(true);
});


it('displays Soniox speaker text while recording and saves only confirmed turns', async () => {
  vi.resetModules();
  vi.stubGlobal('indexedDB', {});
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/live')) {
      const { newSentences } = JSON.parse(String(init?.body));
      expect(newSentences).toMatchObject([{ speakerLabel: '話者A', text: '合成の確定結果です。山田です。' }]);
      return new Response(JSON.stringify({ version: 1, topic: null, keyPoints: [], decisions: [], actionItems: [], openQuestions: [],
        speakerNameSuggestions: [{ speakerLabel: '話者A', name: '山田', evidenceSentenceIds: [newSentences[0].id] }],
      }));
    }
    return new Response(JSON.stringify(url.endsWith('/api/transcription/status') ? { sonioxRecordingLimitMs: 600_000 }
      : { enabled: true, provider: 'mock', apiUsed: false, intervalSeconds: 10 }));
  }));
  document.body.innerHTML = readFileSync('index.html', 'utf8');
  await import('./main');
  const sonioxChoice = document.querySelector<HTMLOptionElement>('#setup-groq-model option[value="soniox"]')!;
  const sonixChoice = document.querySelector<HTMLOptionElement>('#setup-groq-model option[value="sonix"]')!;
  await vi.waitFor(() => expect(sonioxChoice.hidden).toBe(false));
  button('home-settings-button').click();
  expect(sonioxChoice.disabled).toBe(false);
  expect(sonixChoice.hidden).toBe(true);
  expect(sonixChoice.disabled).toBe(true);
  const transcriptionModel = document.querySelector<HTMLSelectElement>('#setup-groq-model')!;
  transcriptionModel.value = 'soniox';
  transcriptionModel.dispatchEvent(new Event('change'));
  expect(sonioxChoice.selected).toBe(true);
  button('settings-close-button').click();
  expect(document.querySelector('.home-hero > p')).toBeNull();
  expect(button('workspace-start-button').hasAttribute('aria-description')).toBe(false);

  startProvider.mockClear();
  button('new-meeting-button').click();
  await vi.waitFor(() => expect(startProvider).toHaveBeenCalledOnce());
  await vi.waitFor(() => expect(button('start-button').disabled).toBe(false));
  expect(createProvider).toHaveBeenLastCalledWith('soniox');
  const options = startProvider.mock.calls[0]![0];
  const update = {
    sessionId: options.sessionId, revision: 0, language: 'ja-JP' as const,
    startTime: 0, endTime: 1_000, createdAt: new Date().toISOString(),
  };
  options.callbacks?.onTranscript?.({
    ...update, segmentId: 'preview', sequence: 0, provider: 'soniox', text: '話者A　合成の速報', isFinal: false,
  });
  expect(document.getElementById('interim-text')?.textContent).toBe('話者A　合成の速報');
  expect(document.getElementById('final-transcript')?.textContent).not.toContain('合成の速報');

  options.callbacks?.onTranscript?.({
    ...update, segmentId: 'final', sequence: 1, provider: 'soniox', text: '合成の確定結果です。山田です。', isFinal: true, speakerLabel: '話者A',
  });
  options.callbacks?.onTranscript?.({ ...update, segmentId: 'preview', sequence: 2, provider: 'soniox', text: '', isFinal: false });
  expect(document.getElementById('final-transcript')?.textContent).toContain('話者A');
  await vi.waitFor(() => expect(button('summarize-now-button').disabled).toBe(false));
  button('summarize-now-button').click();
  const confirmation = () => document.querySelector<HTMLButtonElement>('#speaker-suggestions button');
  await vi.waitFor(() => expect(confirmation()).not.toBeNull());
  const displayedSpeaker = () => document.querySelector('#final-transcript .utterance__meta > span')?.textContent;
  expect(displayedSpeaker()).toBe('話者A');
  confirmation()?.click();
  expect(displayedSpeaker()).toBe('山田');
  expect(document.getElementById('final-transcript')?.textContent).not.toContain('話者A');
  button('end-meeting-button').click();
  button('confirm-end-meeting-button').click();
  await vi.waitFor(() => expect(document.documentElement.dataset.appView).toBe('meeting-detail'));
  const detail = document.getElementById('detail-transcript')?.textContent;
  expect(detail).toContain('山田');
  expect(detail).not.toContain('話者A');
  expect(detail).toContain('合成の確定結果');
  expect(detail).not.toContain('合成の速報');
  expect(document.getElementById('interim-text')?.textContent).toBe('');
});

it('starts recording explicitly and publishes its final summary only to the bound share', async () => {
  vi.resetModules();
  vi.stubGlobal('indexedDB', {});
  vi.stubEnv('PROD', true);
  startProvider.mockClear();
  startMicrophone.mockClear();
  let sharedTitle = '';
  let createCount = 0;
  let boundMeetingId = '';
  const publications: Array<{ meetingId: string; summary: { overview: string } }> = [];
  let completeRead!: (result: { text: string; partial: boolean }) => void;
  readPdf.mockImplementationOnce(() => new Promise(resolve => { completeRead = resolve; }));
  const request = vi.fn(async (url: string, init?: RequestInit) => {
    const final = url.endsWith('/final');
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    if (url === '/auth/session') return Response.json({ expiresAt: Date.now() + 60_000 });
    if (url === '/api/meeting-share') {
      if (init?.method === 'HEAD') return new Response(null, { status: 204 });
      if (new Headers(init?.headers).get('x-meeting-share-action') === 'create') {
        expect(body.autoPublishFinal).toBe(true);
        sharedTitle = body.title;
        createCount += 1;
        return Response.json({ invitation: (createCount === 1 ? 'A' : createCount === 2 ? 'C' : 'D').repeat(43) }, { status: 201 });
      }
      const headers = new Headers(init?.headers);
      const action = headers.get('x-meeting-share-action');
      if (action === 'bind-recording') {
        const target = headers.get('x-meeting-share');
        expect(target).toBe((createCount === 2 ? 'C' : 'D').repeat(43));
        boundMeetingId = body.meetingId;
        return new Response(null, { status: 204 });
      }
      if (action === 'publish-final') {
        const target = headers.get('x-meeting-share');
        expect(target).toBe((createCount === 2 ? 'C' : 'D').repeat(43));
        expect(body.meetingId).toBe(boundMeetingId);
        expect(Object.keys(body).sort()).toEqual(['meetingId', 'summary']);
        publications.push(body);
        return new Response(null, { status: createCount === 2 ? 204 : 409 });
      }
      const guest = new Headers(init?.headers).get('x-meeting-share') === 'B'.repeat(43);
      return Response.json({ title: guest ? '参加者として開いた別の会議' : sharedTitle,
        summary: null, role: guest ? 'guest' : 'owner', materials: [], expiresAt: Date.now() + 60_000 });
    }
    return Response.json(url.endsWith('/api/transcription/status') ? { sonioxRecordingLimitMs: 600_000 }
      : url.endsWith('/live') ? { version: 1, topic: null, keyPoints: [], decisions: [], actionItems: [], openQuestions: [] }
      : final ? { version: (body.liveSummary?.version ?? 0) + 1, overview: '合成要約', agenda: [], keyPoints: [], decisions: [], unresolvedItems: [], actionItems: [], nextChecks: [] }
      : { enabled: true, provider: 'groq', apiUsed: true, intervalSeconds: 10 });
  });
  vi.stubGlobal('fetch', request);
  document.body.innerHTML = readFileSync('index.html', 'utf8');
  const dialog = document.querySelector<HTMLDialogElement>('#cloud-share-dialog')!;
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; };
  await import('./main');
  const soniox = document.querySelector<HTMLOptionElement>('#setup-groq-model option[value="soniox"]')!;
  await vi.waitFor(() => expect(soniox.hidden).toBe(false));
  button('home-settings-button').click();
  soniox.selected = true;
  soniox.parentElement?.dispatchEvent(new Event('change'));
  button('settings-close-button').click();

  const modeToggle = button('history-mode-toggle');
  modeToggle.click();
  expect(modeToggle.getAttribute('aria-expanded')).toBe('true');
  expect(document.getElementById('sidebar-modes')?.hidden).toBe(false);
  button('meeting-room-mode').click();
  expect(modeToggle.textContent?.trim()).toBe('会議ルーム');
  expect(modeToggle.getAttribute('aria-expanded')).toBe('false');
  expect(document.getElementById('sidebar-modes')?.hidden).toBe(true);
  expect(document.getElementById('meeting-context-fields')).toBeNull();
  expect(document.getElementById('home-title')?.textContent).toBe('会議ルーム');
  expect(document.getElementById('meeting-materials')?.hidden).toBe(false);
  const pdfPicker = input('meeting-files');
  const selectPdfs = (names: string[]) => {
    Object.defineProperty(pdfPicker, 'files', { configurable: true, value: names.map(name => Object.assign(new File(['%PDF-1.7'], name), { arrayBuffer: async () => new TextEncoder().encode('%PDF-1.7').buffer })) });
    pdfPicker.dispatchEvent(new Event('change'));
  };
  selectPdfs(['synthetic-reference.pdf']);
  const usePdf = input('meeting-material-use-text');
  const start = button('workspace-start-button');
  const reading = document.getElementById('meeting-material-reading')!;
  expect(document.getElementById('meeting-material-use-terms')).toBeNull();
  expect(start.disabled).toBe(true);
  expect(reading.hidden).toBe(false);
  start.click();
  button('new-meeting-button').dispatchEvent(new MouseEvent('click'));

  const shareForm = document.querySelector<HTMLFormElement>('#cloud-share-create')!;
  await vi.waitFor(() => expect(button('cloud-share-open').hidden).toBe(false));
  async function createShare(title: string): Promise<void> {
    button('cloud-share-open').click();
    shareForm.querySelector<HTMLInputElement>('[name="title"]')!.value = title;
    shareForm.querySelector<HTMLButtonElement>('[type="submit"]')!.click();
    await vi.waitFor(() => {
      expect(document.getElementById('home-title')?.textContent).toBe(title);
      expect(button('cloud-share-close').disabled).toBe(false);
    });
    expect(input('cloud-share-url').value).toContain('#meeting-invite=');
    expect(document.getElementById('cloud-share-qr')?.hidden).toBe(false);
    button('cloud-share-copy').click();
    await vi.waitFor(() => expect(button('cloud-share-close').disabled).toBe(false));
    dialog.close();
    expect(new Headers(request.mock.lastCall?.[1]?.headers).get('x-meeting-share-action')).not.toBe('publish-final');
  }
  await createShare('共有の旧名');
  await createShare('共有の新しい名前');
  history.replaceState(null, '', '#meeting-invite=' + 'B'.repeat(43));
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  await vi.waitFor(() => expect(document.getElementById('cloud-share-title')?.textContent).toBe('参加者として開いた別の会議'));
  dialog.close();
  expect(document.getElementById('home-title')?.textContent).toBe('共有の新しい名前');
  expect(startMicrophone).not.toHaveBeenCalled();
  expect(start.textContent?.trim()).toBe('録音を開始');
  expect(start.disabled).toBe(true);
  completeRead({ text: pdfOnlyDecision, partial: false });
  await vi.waitFor(() => expect(start.disabled).toBe(false));
  expect(reading.hidden).toBe(true);
  expect(startMicrophone).not.toHaveBeenCalled();
  expect(startProvider).not.toHaveBeenCalled();
  expect(usePdf.checked).toBe(false);
  const requestBodies = (path: string) => request.mock.calls
    .filter(([url, init]) => url.endsWith(path) && init?.method === 'POST')
    .map(([, init]) => JSON.parse(String(init?.body)));

  for (const [index, scenario] of ['readable', 'no new PDF', 'unreadable', 'summary opted in'].entries()) {
    const withPdf = scenario === 'readable' || scenario === 'summary opted in';
    if (scenario === 'summary opted in') {
      selectPdfs(['synthetic-reference.pdf']);
      await vi.waitFor(() => expect(usePdf.disabled).toBe(false));
      usePdf.click();
      await createShare('掲載に失敗する共有');
    }
    if (scenario === 'unreadable') {
      selectPdfs(['synthetic-blank.pdf']);
      await vi.waitFor(() => expect(document.getElementById('meeting-material-list')?.textContent).toContain('画像だけのPDF'));
      expect(usePdf.disabled).toBe(true);
    }
    button('workspace-start-button').click();
    await vi.waitFor(() => expect(button('end-meeting-button').disabled).toBe(false));
    expect(startMicrophone).toHaveBeenCalledTimes(index + 1);
    expect(document.getElementById('meeting-title')?.textContent).toBe(index === 0 ? '共有の新しい名前' : index === 3 ? '掲載に失敗する共有' : '新規会議');
    const options = startProvider.mock.lastCall![0];
    expect(createProvider).toHaveBeenLastCalledWith('soniox');
    expect(options.meetingContext).toEqual(withPdf ? { terms: ['ミナトリンク', 'NEBULA'] } : undefined);
    expect(options).not.toHaveProperty('summaryMaterials');
    options.callbacks?.onTranscript?.({
      sessionId: options.sessionId, segmentId: 'synthetic', sequence: 1, revision: 1,
      text: '合成の発言です。', isFinal: true, language: 'ja-JP', provider: 'soniox', speakerLabel: '話者A',
      startTime: 0, endTime: 1_000, createdAt: new Date().toISOString(),
    });
    await vi.waitFor(() => expect(button('summarize-now-button').disabled).toBe(false));
    button('summarize-now-button').click();
    const count = index + 1;
    await vi.waitFor(() => expect(requestBodies('/live')).toHaveLength(count));
    button('end-meeting-button').click();
    await vi.waitFor(() => expect(button('confirm-end-meeting-with-summary-button').disabled).toBe(false));
    button('confirm-end-meeting-with-summary-button').click();
    await vi.waitFor(() => {
      expect(document.documentElement.dataset.appView).toBe('meeting-detail');
      expect(button('new-meeting-button').disabled).toBe(false);
      expect(requestBodies('/final')).toHaveLength(count);
    });
    for (const path of ['/live', '/final']) {
      const body = requestBodies(path).at(-1);
      if (scenario === 'summary opted in' && path === '/final') {
        expect(body.summaryMaterials).toEqual([{ text: pdfOnlyDecision }]);
        expect(JSON.stringify(body.sentences)).not.toContain(pdfOnlyDecision);
        expect(JSON.stringify(body)).not.toContain('synthetic-reference.pdf');
      } else expect(body).not.toHaveProperty('summaryMaterials');
      expect(body).not.toHaveProperty('meetingContext');
    }
    expect(requestBodies('/live').at(-1).meetingId).toBe(requestBodies('/final').at(-1).meetingId);
    if (index === 0 || index === 3) {
      await vi.waitFor(() => expect(document.getElementById('detail-final-share-status')?.textContent)
        .toContain(index === 0 ? '掲載しました' : '自動掲載できませんでした'));
      expect(document.getElementById('final-summary')?.textContent).toContain('合成要約');
    }
    if (index === 0) expect(document.getElementById('detail-title')?.textContent).toBe('共有の新しい名前');
    button('detail-home-button').click();
  }
  expect(start.textContent?.trim()).toBe('新規会議');
  expect(request.mock.calls.some(([, init]) => new Headers(init?.headers).get('x-meeting-share-action') === 'publish')).toBe(false);
  expect(publications.map(item => item.meetingId)).toEqual([requestBodies('/final')[0].meetingId, requestBodies('/final')[3].meetingId]);
  expect(publications.every(item => item.summary.overview === '合成要約')).toBe(true);
  expect(requestBodies('/final')[0].meetingId).not.toBe(requestBodies('/final')[1].meetingId);
});

import { expect, it, vi } from 'vitest';
import { createInitialMeetingSetupDraft, createMeetingSettingsSnapshot } from '../meetingSetup/meetingSetup';
import { downloadMeetingFile } from './meetingExport';
import { createMeetingPdfFile } from './meetingPdf';
import { createMeetingRecord } from './meetingRecord';
import { initializeMeetingShareDialog } from './meetingShareDialog';

vi.mock('./meetingPdf', () => ({ createMeetingPdfFile: vi.fn() }));
vi.mock('./meetingExport', async importOriginal => ({
  ...await importOriginal<typeof import('./meetingExport')>(),
  downloadMeetingFile: vi.fn(),
}));

it('prepares the selected meeting PDF once and saves it from the detail share dialog', async () => {
  const date = '2026-11-12T01:00:00.000Z';
  const record = createMeetingRecord({
    meetingId: 'synthetic-history-pdf', createdAt: date, updatedAt: date,
    startedAt: date, endedAt: date, sentences: [],
    settingsSnapshot: createMeetingSettingsSnapshot(createInitialMeetingSetupDraft('mock'), date),
  });
  const elements = {
    dialog: document.createElement('dialog'),
    title: document.createElement('p'),
    download: document.createElement('button'),
    nativeShare: document.createElement('button'),
    status: document.createElement('p'),
  };
  elements.dialog.showModal = () => { elements.dialog.open = true; };
  const { open } = initializeMeetingShareDialog(elements);
  const file = new File(['%PDF'], 'synthetic.pdf', { type: 'application/pdf' });
  vi.mocked(createMeetingPdfFile).mockResolvedValue(file);

  open(record);
  expect(elements.download.disabled).toBe(true);
  elements.download.click();
  open(record);
  expect(downloadMeetingFile).not.toHaveBeenCalled();

  await vi.waitFor(() => expect(elements.download.disabled).toBe(false));
  expect(createMeetingPdfFile).toHaveBeenCalledExactlyOnceWith(record);
  elements.download.click();
  expect(downloadMeetingFile).toHaveBeenCalledExactlyOnceWith(file, file.name);
});

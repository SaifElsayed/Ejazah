// 002:T209: each ijazah's riwaya of the list (`listedRiwaya`) in the credentials queue, its own
// column, and on the credential's panel with the line saying what it decides; an old row the
// administration has not set yet says so, in both languages.
import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { setLocale, translate, type MessageKey } from '../../i18n';
import { inBothLocales, mutation, query, renderApp } from '../../test/app-harness';

vi.mock('../../lib/pdf', () => ({
  openPdf: vi.fn(async () => ({ pageCount: 1, renderPage: vi.fn(async () => {}), close: vi.fn() })),
}));

afterEach(() => setLocale('ar'));

const A = '0193a6f0-0000-7000-8000-0000000000c1';
const B = '0193a6f0-0000-7000-8000-0000000000c2';
const QURAN = {
  id: '0193a6f0-0000-7000-8000-0000000000a1',
  nameAr: 'القرآن الكريم',
  nameEn: 'Quran',
};
const WARSH = {
  id: '0193a6f0-0000-7000-8000-0000000000f2',
  nameAr: 'ورش عن نافع',
  nameEn: 'Warsh from Nafi',
};

const rowA = {
  credentialId: A,
  teacher: { userId: '0193a6f0-0000-7000-8000-00000000000a', displayName: 'الشيخ ياسر حمدي' },
  subject: QURAN,
  origin: 'application',
  submittedAt: '2026-10-14T09:00:00.000Z',
  status: 'pending',
  listedRiwaya: WARSH,
} as const;
const rowB = {
  credentialId: B,
  teacher: { userId: '0193a6f0-0000-7000-8000-00000000000b', displayName: 'الشيخ أحمد المصري' },
  subject: QURAN,
  origin: 'added',
  submittedAt: '2026-10-13T09:00:00.000Z',
  status: 'pending',
} as const;

function open(at = '/credentials') {
  const api = {
    credentials: {
      list: query(),
      get: query(),
      approve: mutation(),
      reject: mutation(),
      requestDocument: mutation(),
      correct: mutation(),
    },
    home: { summary: query() },
    documents: { link: mutation() },
  };
  api.credentials.list.query.mockResolvedValue({ rows: [rowB, rowA], total: 2, pageSize: 25 });
  api.credentials.get.query.mockImplementation(async (input) => ({
    ...((input as { credentialId: string }).credentialId === A ? rowA : rowB),
    documentId: '0193a6f0-0000-7000-8000-0000000000d1',
    history: [],
  }));
  api.home.summary.query.mockResolvedValue({
    queues: {
      applications: { open: 0, waitingOnApplicant: 0 },
      credentials: { open: 2, addedSubjects: 1 },
    },
    latestActions: [],
  });
  api.documents.link.mutate.mockResolvedValue({
    url: 'http://localhost:3000/files/credentials/a.pdf?expires=x&signature=y',
    expiresAt: '2026-10-25T10:10:00.000Z',
  });
  return renderApp({ at, session: { token: 't', step: 'verified' }, api });
}

const ar = (key: MessageKey) => translate('ar', key);

/** The credential's panel, once loaded. */
async function panel() {
  const heading = await screen.findByText(
    (_, element) => element?.tagName === 'STRONG' && element.classList.contains('text-title-3'),
  );
  return within(heading.closest('section.panel') as HTMLElement);
}

describe('the riwaya of the list (002:T209)', () => {
  it('gives the queue a riwaya column: the listed name, or not set yet, in both languages', async () => {
    await inBothLocales(
      () => open(),
      async (t, locale) => {
        const header = await screen.findByRole('columnheader', {
          name: t('admin.credentials.columns.riwaya'),
        });
        expect(header).toBeTruthy();
        const rowOf = (name: string) => within(screen.getByText(name).closest('tr') as HTMLElement);
        expect(
          rowOf(rowA.teacher.displayName).getByText(locale === 'ar' ? WARSH.nameAr : WARSH.nameEn),
        ).toBeTruthy();
        expect(
          rowOf(rowB.teacher.displayName).getByText(t('admin.credentials.panel.listedRiwayaNone')),
        ).toBeTruthy();
      },
    );
  });

  it('shows the listed riwaya on the panel, with what it decides', async () => {
    open(`/credentials?credential=${A}`);
    const form = await panel();
    expect(form.getByText(ar('admin.credentials.panel.listedRiwaya'))).toBeTruthy();
    expect(form.getByText(WARSH.nameAr)).toBeTruthy();
    expect(form.getByText(ar('admin.credentials.panel.listedRiwayaHint'))).toBeTruthy();
    expect(form.queryByText(ar('admin.credentials.panel.listedRiwayaUnset'))).toBeNull();
  });

  it('says on the panel when an old row has no riwaya of the list yet', async () => {
    open();
    const cell = await screen.findByText(rowB.teacher.displayName);
    fireEvent.click(cell.closest('tr') as HTMLElement);
    const form = await panel();
    expect(form.getByText(ar('admin.credentials.panel.listedRiwaya'))).toBeTruthy();
    expect(form.getByText(ar('admin.credentials.panel.listedRiwayaUnset'))).toBeTruthy();
  });
});

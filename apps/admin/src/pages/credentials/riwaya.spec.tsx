// 002:T209: each ijazah's riwaya of the list (`listedRiwaya`) in the credentials queue, its own
// column, and on the credential's panel with the line saying what it decides; an old row the
// administration has not set yet says so, in both languages.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { setLocale, translate, type MessageKey } from '../../i18n';
import { inBothLocales, mutation, query, refusal, renderApp } from '../../test/app-harness';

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
/** Q-A2-1: a verified credential, its riwaya of the list set at the approval. */
const V = '0193a6f0-0000-7000-8000-0000000000c3';
const HAFS = {
  id: '0193a6f0-0000-7000-8000-0000000000f1',
  nameAr: 'حفص عن عاصم',
  nameEn: 'Hafs from Asim',
};
const rowV = {
  credentialId: V,
  teacher: { userId: '0193a6f0-0000-7000-8000-00000000000b', displayName: 'الشيخ أحمد المصري' },
  subject: QURAN,
  origin: 'application',
  submittedAt: '2026-03-10T09:00:00.000Z',
  status: 'approved',
  reviewedAt: '2026-03-18T09:00:00.000Z',
  listedRiwaya: HAFS,
  holderName: 'أحمد بن عبد الله المصري',
  riwaya: 'حفص عن عاصم',
  chain: [{ position: 1, names: ['رسول الله ﷺ'] }],
  reviewedByName: 'سارة عادل',
} as const;
/** `credentials.riwayat`: the seeded list, as the panel's choice reads it (here two of the 20). */
const RIWAYAT = [
  { ...HAFS, readingAr: 'عاصم', readingEn: 'Asim' },
  { ...WARSH, readingAr: 'نافع', readingEn: "Nafi'" },
];
const DETAILS: Readonly<Record<string, object>> = { [A]: rowA, [B]: rowB, [V]: rowV };

function open(at = '/credentials') {
  const api = {
    credentials: {
      list: query(),
      get: query(),
      approve: mutation(),
      reject: mutation(),
      requestDocument: mutation(),
      correct: mutation(),
      riwayat: query(),
    },
    home: { summary: query() },
    documents: { link: mutation() },
  };
  api.credentials.list.query.mockResolvedValue({ rows: [rowB, rowA], total: 2, pageSize: 25 });
  api.credentials.riwayat.query.mockResolvedValue({ riwayat: RIWAYAT });
  api.credentials.get.query.mockImplementation(async (input) => ({
    ...DETAILS[(input as { credentialId: string }).credentialId],
    documentId: '0193a6f0-0000-7000-8000-0000000000d1',
    history: [],
  }));
  api.credentials.approve.mutate.mockResolvedValue(undefined);
  api.credentials.correct.mutate.mockResolvedValue(undefined);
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
  return { ...renderApp({ at, session: { token: 't', step: 'verified' }, api }), api };
}

const ar = (key: MessageKey, values?: Record<string, string | number>) =>
  translate('ar', key, values);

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

// Q-A2-1: the riwaya chosen from the list at the approval (required on an old row with none, kept
// otherwise) and changed by a correction, each sent as `riwayaId`.
describe('the riwaya chosen from the list (002:T209, Q-A2-1)', () => {
  const type = (field: HTMLElement, value: string) =>
    fireEvent.change(field, { target: { value } });

  async function dialog(title: string) {
    const heading = await screen.findByRole('heading', { level: 2, name: title });
    return within(heading.closest('section.dialog') as HTMLElement);
  }

  const approveButton = (form: ReturnType<typeof within>) =>
    form.getByRole('button', { name: ar('admin.credentials.panel.approve') }) as HTMLButtonElement;

  it('needs a riwaya chosen on an old row with none, and sends it as riwayaId at the approval', async () => {
    const { api } = open(`/credentials?credential=${B}`);
    const form = await panel();
    type(form.getByLabelText(ar('admin.credentials.panel.holderName')), 'أحمد المصري');
    type(form.getByLabelText(ar('admin.credentials.panel.riwaya')), 'ورش عن نافع');
    fireEvent.click(
      form.getByRole('button', { name: ar('admin.credentials.panel.addGeneration') }),
    );
    const generation = form
      .getAllByRole('listitem')
      .find((item: HTMLElement) => item.classList.contains('chain-input'));
    fireEvent.click(
      within(generation as HTMLElement).getByRole('button', {
        name: ar('admin.credentials.panel.addName'),
      }),
    );
    const name = form.getByRole('textbox', {
      name: ar('admin.credentials.panel.generationNameLabel', { n: 1 }),
    });
    type(name, 'رسول الله ﷺ');
    fireEvent.keyDown(name, { key: 'Enter' });
    expect(await form.findByText(ar('admin.credentials.panel.listedRiwayaRequired'))).toBeTruthy();
    expect(approveButton(form).disabled).toBe(true);
    fireEvent.click(await form.findByRole('radio', { name: WARSH.nameAr }));
    await waitFor(() => expect(approveButton(form).disabled).toBe(false));
    fireEvent.click(approveButton(form));
    const confirm = await dialog(
      ar('admin.dialogs.confirm.approveCredential.title', {
        teacher: rowB.teacher.displayName,
        subject: QURAN.nameAr,
      }),
    );
    fireEvent.click(
      confirm.getByRole('button', { name: ar('admin.dialogs.confirm.approveCredential.confirm') }),
    );
    await waitFor(() =>
      expect(api.credentials.approve.mutate).toHaveBeenCalledWith({
        credentialId: B,
        holderName: 'أحمد المصري',
        riwaya: 'ورش عن نافع',
        chain: [{ names: ['رسول الله ﷺ'] }],
        riwayaId: WARSH.id,
      }),
    );
  });

  it('keeps the uploaded riwaya chosen, in both languages', async () => {
    await inBothLocales(
      () => open(`/credentials?credential=${A}`),
      async (t, locale) => {
        const form = await panel();
        const chosen = (await form.findByRole('radio', {
          name: locale === 'ar' ? WARSH.nameAr : WARSH.nameEn,
        })) as HTMLInputElement;
        expect(chosen.checked).toBe(true);
        expect(form.getByText(t('admin.credentials.panel.listedRiwayaHint'))).toBeTruthy();
        expect(form.queryByText(t('admin.credentials.panel.listedRiwayaRequired'))).toBeNull();
      },
    );
  });

  // PR #174 r1 D3: a new upload holds only its riwaya of the list, so the approval's riwaya text
  // starts from that riwaya's name (the transcription is Arabic in both languages), keeping the two
  // in step as a correction's fallback does.
  it('starts the approval’s riwaya text from the riwaya of the list, in both languages', async () => {
    await inBothLocales(
      () => open(`/credentials?credential=${A}`),
      async (t) => {
        const form = await panel();
        const riwaya = form.getByLabelText(t('admin.credentials.panel.riwaya')) as HTMLInputElement;
        expect(riwaya.value).toBe(WARSH.nameAr);
      },
    );
  });

  // 005:T046 (V7): the text box follows the list, and is closed while a riwaya of it is chosen.
  it('writes the chosen riwaya’s Arabic name into the closed text box, in both languages', async () => {
    await inBothLocales(
      () => open(`/credentials?credential=${A}`),
      async (t, locale) => {
        const form = await panel();
        const box = form.getByLabelText(t('admin.credentials.panel.riwaya')) as HTMLInputElement;
        expect(box.disabled).toBe(true);
        expect(form.getByText(t('admin.credentials.panel.riwayaFromList'))).toBeTruthy();
        fireEvent.click(
          await form.findByRole('radio', { name: locale === 'ar' ? HAFS.nameAr : HAFS.nameEn }),
        );
        expect(box.value).toBe(HAFS.nameAr);
      },
    );
  });

  it('leaves the text box of an old row open until a riwaya is chosen', async () => {
    open(`/credentials?credential=${B}`);
    const form = await panel();
    const box = form.getByLabelText(ar('admin.credentials.panel.riwaya')) as HTMLInputElement;
    expect(box.disabled).toBe(false);
    fireEvent.click(await form.findByRole('radio', { name: WARSH.nameAr }));
    expect([box.value, box.disabled]).toEqual([WARSH.nameAr, true]);
  });

  it('says a refused mismatch with the two names, keeping the confirmation open', async () => {
    const { api } = open(`/credentials?credential=${V}`);
    api.credentials.correct.mutate.mockRejectedValue(
      refusal('VALIDATION_FAILED', [{ path: 'riwaya', code: 'mismatch' }]),
    );
    const form = await panel();
    fireEvent.click(await form.findByRole('radio', { name: WARSH.nameAr }));
    type(form.getByLabelText(ar('admin.credentials.panel.correctReason')), 'الرواية كما في الملف');
    fireEvent.click(
      form.getByRole('button', { name: ar('admin.credentials.panel.saveCorrection') }),
    );
    const confirm = await dialog(
      ar('admin.dialogs.confirm.saveCredentialCorrection.title', {
        teacher: rowV.teacher.displayName,
      }),
    );
    fireEvent.click(
      confirm.getByRole('button', {
        name: ar('admin.dialogs.confirm.saveCredentialCorrection.confirm'),
      }),
    );
    expect(
      await confirm.findByText(
        ar('admin.credentials.panel.riwayaMismatch', {
          typed: WARSH.nameAr,
          listed: WARSH.nameAr,
        }),
      ),
    ).toBeTruthy();
  });

  it('changes the riwaya by a correction, sent as riwayaId with its reason', async () => {
    const { api } = open(`/credentials?credential=${V}`);
    const form = await panel();
    const kept = (await form.findByRole('radio', { name: HAFS.nameAr })) as HTMLInputElement;
    expect(kept.checked).toBe(true);
    expect(form.getByText(ar('admin.credentials.panel.listedRiwayaCorrectHint'))).toBeTruthy();
    fireEvent.click(form.getByRole('radio', { name: WARSH.nameAr }));
    type(form.getByLabelText(ar('admin.credentials.panel.correctReason')), 'الرواية كما في الملف');
    fireEvent.click(
      form.getByRole('button', { name: ar('admin.credentials.panel.saveCorrection') }),
    );
    const confirm = await dialog(
      ar('admin.dialogs.confirm.saveCredentialCorrection.title', {
        teacher: rowV.teacher.displayName,
      }),
    );
    fireEvent.click(
      confirm.getByRole('button', {
        name: ar('admin.dialogs.confirm.saveCredentialCorrection.confirm'),
      }),
    );
    await waitFor(() =>
      expect(api.credentials.correct.mutate).toHaveBeenCalledWith({
        credentialId: V,
        riwaya: WARSH.nameAr,
        riwayaId: WARSH.id,
        reason: 'الرواية كما في الملف',
      }),
    );
  });
});

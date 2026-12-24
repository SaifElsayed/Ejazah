// 005:T024 (B49; FR-624; R-410; the note under T024, Q-S1 (a), Q-X2 (a)): the settings page,
// `/settings`. Every key `settings.list` answers, under its group's heading, the groups in the
// contract's order (`GROUP_ORDER`) and the keys in the list's, which is the registry's. Each row: the
// label, the value with its unit, the default (the registry's, which is the seed's value; B49's
// Q-A1 (a)) drawn as a value is, the bounds, the SRS §3.14 row it governs, and the change
// (`SettingDialog`). 002:T220: beside the value, when a change applies («متى يسري», `applies.ts`). The
// page says that a change judges nothing again and is audited, and leads to the administrators
// (`/settings/admins`), the settings section's other page.
//
// The columns are one list (`COLUMNS`), so a further field of a row is one entry.
//
// 006:T021 (B-P4's conflict check, Q-7, the owner's design, 2026-11-25: «لكل الزراير»): beside each
// setting's name, the design system's «i» button (`InfoButton`): its hover hint «اضغط للشرح», a press
// opens the setting's explanation, `admin.settings.explain.<key>` (one per registry key, both
// catalogues, `tests/admin-i18n/settings-labels.spec.ts`). It writes nothing.
//
// 006:T033 (B-FA; FR-763; the owner's top switches, 2026-12-01): the keys `settings.list` names in
// `topSwitches` come first, in its order (`TopSwitchesSection`, each with its explanation in a
// window and its 3-step turn-on and turn-off), above a divider (the document's own separator; the
// design system has no divider of its own); every other setting follows under its group as before,
// and no top key is drawn there, so the plain change dialog never opens for one.
//
// 002:T291: a search by the settings' names (`nameSearch`), over the switches, the free offers and the
// groups; while it is on, a group with nothing found and the Terms notice are not drawn.
import { useState } from 'react';
import { useNavigate } from 'react-router';

import {
  Banner,
  Button,
  type Content,
  DataTable,
  type DataTableColumn,
  EmptyState,
  InfoButton,
  Page,
  Skeleton,
  TextLink,
  Toolbar,
} from '../../design/components';
import { type Locale, type MessageKey, type MessageValues, useLocale, useT } from '../../i18n';
import { errorMessageKey } from '../../lib/error-message';
import { dayMonthYear, timeOfDay } from '../../lib/format';
import { panelTimeZone } from '../../lib/zone';
import { FREE_OFFER_TRACKS } from '../programmes/free-offer-words';
import { type SettingRow, type TermsNotice, useSettings } from './queries';
import { nameSearch } from './search';
import { SettingDialog } from './SettingDialog';
import { freeOfferName, TopSwitchesSection } from './TopSwitches';
import { appliesWords, boundsText, GROUP_LABEL, GROUP_ORDER, labelKey, valueText } from './words';

const ADMINS_PATH = '/settings/admins';

/** A key's explanation: every registry key has one (the labels spec). */
const explainKey = (key: string) => `admin.settings.explain.${key}` as MessageKey;

/** The setting an explanation names by its value now (003:T129, B-MK: the make-up horizon names the lead). */
const LEAD_KEY = 'first_session_lead_hours';

/** `{ lead }` from the list as answered, the value or else the default; «—» when the row is not listed. */
function explainValuesOf(items: readonly SettingRow[]): MessageValues {
  const row = items.find((setting) => setting.key === LEAD_KEY);
  const value = row === undefined ? undefined : (row.value ?? row.default);
  return { lead: typeof value === 'number' ? String(value) : '—' };
}

type Translate = (key: MessageKey, values?: MessageValues) => string;

interface Column {
  readonly table: Omit<DataTableColumn, 'header'>;
  readonly header: MessageKey;
  readonly cell: (
    setting: SettingRow,
    words: {
      readonly t: Translate;
      readonly locale: Locale;
      readonly change: () => void;
      /** The values an explanation may name (003:T129: `lead`, the first-session lead now). */
      readonly explainValues: MessageValues;
    },
  ) => Content;
}

const COLUMNS: readonly Column[] = [
  {
    table: { key: 'setting', wrap: true },
    header: 'admin.settings.columns.setting',
    cell: (setting, { t, explainValues }) => {
      const label = t(labelKey(setting.key));
      return (
        <span className="row gap-1">
          <span>{label}</span>
          <InfoButton
            hint={t('admin.settings.explainButton.hint')}
            accessibilityLabel={t('admin.settings.explainButton.a11y', { setting: label })}
            title={label}
            text={t(explainKey(setting.key), explainValues)}
            closeLabel={t('admin.settings.explainButton.close')}
          />
        </span>
      );
    },
  },
  {
    table: { key: 'value' },
    header: 'admin.settings.columns.value',
    cell: (setting, { t, locale }) => <span>{valueText(t, locale, setting)}</span>,
  },
  {
    table: { key: 'applies', wrap: true },
    header: 'admin.settings.columns.applies',
    cell: (setting, { t }) => {
      const applies = appliesWords(setting.key);
      if (applies === null) return null;
      return (
        <span className="stack gap-half">
          <span>{t(applies.when)}</span>
          {applies.note === undefined ? null : (
            <span className="text-caption tone-muted">{t(applies.note)}</span>
          )}
        </span>
      );
    },
  },
  {
    table: { key: 'default' },
    header: 'admin.settings.columns.default',
    cell: (setting, { t, locale }) =>
      valueText(t, locale, { value: setting.default, unit: setting.unit }),
  },
  {
    table: { key: 'bounds', wrap: true },
    header: 'admin.settings.columns.bounds',
    // 006:T002 (Q-6): the setting's unit, so an amount's bound is written in pounds.
    cell: (setting, { t, locale }) => boundsText(t, locale, setting),
  },
  {
    table: { key: 'srsRow', wrap: true },
    header: 'admin.settings.columns.srsRow',
    cell: (setting) => <span className="text-caption tone-muted">{setting.srsRow}</span>,
  },
  {
    table: { key: 'action', end: true },
    header: 'admin.settings.columns.action',
    cell: (setting, { t, change }) => (
      <Button
        label={t('admin.settings.change')}
        accessibilityLabel={t('admin.settings.changeA11y', { setting: t(labelKey(setting.key)) })}
        variant="secondary"
        onPress={change}
      />
    ),
  },
];

/**
 * R1 T205 as amended (SRS FR-AUTH-11, DEC-143; the reviewer's refinements (2) and «the cap's reach»):
 * the Terms notice by `terms_version`: its day, the accounts mailed, those still to mail and the next
 * run (none while the mail is off), and a warning when those still to mail are above the daily cap ×
 * the days left, the numbers named.
 */
function TermsNoticeSection({ notice }: { readonly notice: TermsNotice }) {
  const t = useT();
  const locale = useLocale();
  const zone = panelTimeZone();
  const title = t('admin.settings.termsNotice.title');
  return (
    <section className="section stack gap-2" aria-label={title}>
      <h2 className="group-label">{title}</h2>
      <span>
        {t('admin.settings.termsNotice.lede', {
          version: notice.version,
          day: dayMonthYear(notice.effectiveOn, locale, zone),
        })}
      </span>
      <span>{t('admin.settings.termsNotice.mailed', { count: notice.mailed })}</span>
      <span>{t('admin.settings.termsNotice.toMail', { count: notice.toMail })}</span>
      <span>
        {notice.nextRunAt === null
          ? t('admin.settings.termsNotice.mailOff')
          : t('admin.settings.termsNotice.nextRun', {
              day: dayMonthYear(notice.nextRunAt, locale, zone),
              time: timeOfDay(notice.nextRunAt, locale, zone),
            })}
      </span>
      {notice.capWarning ? (
        <Banner icon={{ name: 'alert-circle' }} tone="warning">
          {t('admin.settings.termsNotice.capWarning', {
            toMail: notice.toMail,
            cap: notice.dailyCap,
            days: notice.daysLeft,
            reach: notice.dailyCap * notice.daysLeft,
          })}
        </Banner>
      ) : null}
    </section>
  );
}

export function AdminSettings() {
  const t = useT();
  const locale = useLocale();
  const navigate = useNavigate();
  const list = useSettings();
  const [changing, setChanging] = useState<SettingRow | null>(null);
  const [typed, setTyped] = useState('');

  const listed = list.data;
  const body = (() => {
    if (listed === undefined) {
      if (!list.isError) return <Skeleton shape="block" />;
      const failure = errorMessageKey(list.error, 'admin.common.loadError.text');
      return (
        <div className="stack gap-4">
          <Banner icon={{ name: 'alert-circle' }} tone="danger">
            <span className="stack gap-1">
              <strong>
                {t('admin.common.loadError.title', { page: t('admin.settings.title') })}
              </strong>
              <span>{t(failure.key, failure.values)}</span>
            </span>
          </Banner>
          <div className="row">
            <Button
              label={t('admin.common.action.retry')}
              variant="secondary"
              onPress={() => void list.refetch()}
            />
          </div>
        </div>
      );
    }
    const explainValues = explainValuesOf(listed.items);
    const search = nameSearch(typed);
    const found = (name: string) => search === null || search(name);
    const topKeys = listed.topSwitches ?? [];
    const switches = topKeys.flatMap((key) => {
      const row = listed.items.find((setting) => setting.key === key);
      return row === undefined ? [] : [row];
    });
    const foundSwitches = switches.filter((setting) => found(t(labelKey(setting.key))));
    const foundOffers =
      switches.length === 0
        ? []
        : FREE_OFFER_TRACKS.filter((track) => found(freeOfferName(t, track)));
    const top = foundSwitches.length > 0 || foundOffers.length > 0;
    const rest = listed.items.filter(
      (setting) => !topKeys.includes(setting.key) && found(t(labelKey(setting.key))),
    );
    if (!top && rest.length === 0 && search !== null) {
      return (
        <EmptyState
          icon={{ name: 'search' }}
          title={t('admin.settings.search.emptyTitle')}
          text={t('admin.settings.search.emptyText')}
        />
      );
    }
    const groups = GROUP_ORDER.map((group) => {
      const settings = rest.filter((setting) => setting.group === group);
      if (settings.length === 0) return null;
      return (
        <section key={group} className="section" aria-label={t(GROUP_LABEL[group])}>
          <h2 className="group-label">{t(GROUP_LABEL[group])}</h2>
          <DataTable
            columns={COLUMNS.map(({ table, header }) => ({ ...table, header: t(header) }))}
            rows={settings.map((setting) => ({
              key: setting.key,
              cells: Object.fromEntries(
                COLUMNS.map(({ table, cell }) => [
                  table.key,
                  cell(setting, {
                    t,
                    locale,
                    change: () => setChanging(setting),
                    explainValues,
                  }),
                ]),
              ),
            }))}
          />
        </section>
      );
    });
    // R1 T205 as amended: the Terms notice above the groups, when the list answers one.
    const notice =
      search !== null || listed.termsNotice === undefined || listed.termsNotice === null ? null : (
        <TermsNoticeSection notice={listed.termsNotice} />
      );
    return (
      <>
        {top ? <TopSwitchesSection switches={foundSwitches} offerTracks={foundOffers} /> : null}
        {top && (rest.length > 0 || notice !== null) ? <hr /> : null}
        {notice}
        {groups}
      </>
    );
  })();

  return (
    <Page
      title={t('admin.settings.title')}
      subtitle={t('admin.settings.lede')}
      actions={
        <TextLink
          label={t('admin.admins.title')}
          href={ADMINS_PATH}
          onPress={() => void navigate(ADMINS_PATH)}
        />
      }
    >
      <Banner icon={{ name: 'info' }} tone="info">
        {t('admin.settings.banner')}
      </Banner>
      {listed === undefined ? null : (
        <Toolbar
          search={{
            value: typed,
            onChangeText: setTyped,
            placeholder: t('admin.settings.search.placeholder'),
          }}
        />
      )}
      {body}
      {changing === null ? null : (
        <SettingDialog
          setting={changing}
          settings={listed?.items ?? []}
          onClose={() => setChanging(null)}
        />
      )}
    </Page>
  );
}

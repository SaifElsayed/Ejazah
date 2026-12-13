// R1 T205 as amended (SRS FR-AUTH-11, DEC-143; Terms §13 as amended; frame «قبول الشروط المحدّثة»
// without its blocking): while `account.me` answers `pending.termsToAccept`, a sheet over what is open
// says once that the Terms changed (the page opens with a summary of the changes) and the day the
// version takes effect in the person's zone, opens the Terms in the browser tab (T208), and «أوافق»
// accepts the version (`account.acceptTerms`), then reads `account.me` again. Closing it hides it for
// that version, kept on the phone (`closed.ts`). Nothing is refused for the Terms, so nothing waits on
// it; the root draws it only when no deletion is pending, whose landing wins (app/_layout.tsx).
import type { MeOutput } from '@ijazah/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { Banner, Button, Icon, List, ListRow, Sheet, Text } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { ME_QUERY_KEY } from '../../../../lib/account';
import { useApi } from '../../../../lib/api';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { useFormatters } from '../../../../lib/formatters';
import { useOpenLegalPage } from '../../../../lib/legal-pages';
import { closedVersion, keepClosed } from '../closed';

export function TermsNotice({
  account,
}: {
  readonly account: Pick<MeOutput, 'userId' | 'timezone' | 'pending'>;
}) {
  const t = useT();
  const format = useFormatters();
  const { client } = useApi();
  const queries = useQueryClient();
  const openLegalPage = useOpenLegalPage();
  const terms = account.pending?.termsToAccept;
  const [hidden, setHidden] = useState<string | null>(() => closedVersion(account.userId));
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);

  if (terms === undefined || hidden === terms.version) return null;
  const { version, effectiveOn } = terms;

  function close(): void {
    keepClosed(account.userId, version);
    setHidden(version);
  }

  async function agree(): Promise<void> {
    setFailure(null);
    setBusy(true);
    try {
      await client.api.account.acceptTerms.mutate({ termsVersion: version });
      setHidden(version);
      await queries.invalidateQueries({ queryKey: ME_QUERY_KEY });
    } catch (caught: unknown) {
      setFailure(genericErrorKey(caught, 'common.state.actionError'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open onClose={close} title={t('account.termsNotice.title')}>
      <Text variant="callout" tone="muted">
        {effectiveOn === undefined
          ? t('account.termsNotice.ledeNoDate')
          : t('account.termsNotice.lede', {
              date: format.fullDate(effectiveOn, account.timezone),
            })}
      </Text>
      <List>
        <ListRow
          label={t('account.termsNotice.read')}
          leading={<Icon name="file-text" size="sm" tone="subtle" />}
          trailing={<Icon name="chevron-right" size="sm" tone="subtle" />}
          onPress={() => void openLegalPage('terms')}
        />
      </List>
      {failure === null ? null : (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      )}
      <Button
        label={t('account.termsNotice.agree')}
        layout="block"
        loading={busy}
        disabled={busy}
        onPress={() => void agree()}
      />
    </Sheet>
  );
}

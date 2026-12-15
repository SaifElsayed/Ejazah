// 006:T064 (SRS DEC-147; FR-805; ADR 0031 D3): «بلد التجربة», the country a test build prices by,
// chosen by hand. Drawn only while the server's payment mode is `test`; in `live` a country chosen
// before is let go of, and the server would read it as none. «بلا» goes back to Google Play's own. The
// choice lives in lib/play-country.ts, in memory, and every price on the phone is read again after it.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { List, ListRow, Picker, Sheet } from '../../../../design/primitives';
import { type MessageKey, useT } from '../../../../i18n';
import { useApi } from '../../../../lib/api';
import { playCountry, useTrialCountry } from '../../../../lib/play-country';

/** The twenty countries a payment can be made in (FR-805), in ADR 0031 D1's order. */
const COUNTRIES = [
  'EG',
  'SA',
  'AE',
  'QA',
  'TR',
  'MA',
  'DZ',
  'SD',
  'PS',
  'KW',
  'BH',
  'OM',
  'JO',
  'LY',
  'TN',
  'IQ',
  'LB',
  'SY',
  'YE',
  'IR',
] as const;

type Choice = (typeof COUNTRIES)[number] | 'none';

const nameKey = (choice: Choice): MessageKey =>
  choice === 'none' ? 'account.trialCountry.none' : `money.country.${choice}`;

export function TrialCountry() {
  const t = useT();
  const { client } = useApi();
  const queries = useQueryClient();
  const chosen = useTrialCountry();
  const [open, setOpen] = useState(false);
  const config = useQuery({
    queryKey: ['platform', 'publicConfig'],
    queryFn: () => client.publicConfig(),
  });
  const mode = config.data?.paymentMode;
  useEffect(() => {
    if (mode === 'live') playCountry.chooseTrialCountry(null);
  }, [mode]);
  if (mode !== 'test') return null;
  const value: Choice = COUNTRIES.find((code) => code === chosen) ?? 'none';
  return (
    <>
      <List>
        <ListRow
          label={t('account.trialCountry.title')}
          value={t(nameKey(value))}
          onPress={() => setOpen(true)}
        />
      </List>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={t('account.trialCountry.title')}
        snapPoints={[0.9]}
      >
        <Picker<Choice>
          options={(['none', ...COUNTRIES] as const).map((choice) => ({
            value: choice,
            label: t(nameKey(choice)),
          }))}
          value={value}
          onChange={(next) => {
            setOpen(false);
            playCountry.chooseTrialCountry(next === 'none' ? null : next);
            void queries.invalidateQueries();
          }}
        />
      </Sheet>
    </>
  );
}

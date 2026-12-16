// 006:T065: the supported countries as one radio group, for a new discount and for a user's country;
// the countries are the server's own list, read while the dialog is open.
import { Banner, Choice, ChoiceGroup, Skeleton } from '../../design/components';
import { useT } from '../../i18n';
import { errorMessageKey } from '../../lib/error-message';
import { usePricingCountries } from './queries';
import { countryName } from './words';

export function CountryChoice({
  legend,
  value,
  onChange,
}: {
  readonly legend: string;
  readonly value: string | undefined;
  readonly onChange: (code: string) => void;
}) {
  const t = useT();
  const { data, isError, error } = usePricingCountries();
  if (data === undefined) {
    const failure = errorMessageKey(error, 'admin.common.loadError.text');
    return isError ? (
      <Banner icon={{ name: 'alert-circle' }} tone="danger">
        {t(failure.key, failure.values)}
      </Banner>
    ) : (
      <Skeleton shape="block" />
    );
  }
  return (
    <ChoiceGroup legend={legend}>
      <div className="grid-3 gap-2">
        {data.items.map(({ code }) => (
          <Choice
            key={code}
            label={countryName(code, t)}
            selected={code === value}
            onPress={() => onChange(code)}
          />
        ))}
      </div>
    </ChoiceGroup>
  );
}

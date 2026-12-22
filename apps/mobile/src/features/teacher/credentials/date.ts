// T059: an instant as the credentials date it: the full date in the account's zone.
import { useMe } from '../../../lib/account';
import { useFormatters } from '../../../lib/formatters';

export function useCredentialDate(): (instant: string) => string {
  const me = useMe();
  const format = useFormatters();
  return (instant) => format.fullDate(instant, me.data?.timezone ?? 'UTC');
}

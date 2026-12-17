// 005:T023 (B49; the note under T023, Q-R1 (a)): a person in the reports and gender flags pages,
// a link to their record on the users page (`/users?user=<id>`). The reads carry ids only, so the
// link reads the account's id, written left to right. 005:T041 (V2): a flag's own page has the
// flagged person's name, and the link reads it.
import { useNavigate } from 'react-router';

import { TextLink } from '../../design/components';

export function PersonLink({
  userId,
  name,
}: {
  readonly userId: string;
  /** Read in the id's place when known. */
  readonly name?: string;
}) {
  const navigate = useNavigate();
  const href = `/users?user=${userId}`;
  const link = <TextLink label={name ?? userId} href={href} onPress={() => void navigate(href)} />;
  return name === undefined ? <span className="ltr">{link}</span> : link;
}

// 004:T093 (SRS DEC-144, FR-517): the room is dark in both appearances, so a room spec draws each
// direction under the light and the dark appearance and checks both against the dark tokens.
import type { ReactElement } from 'react';

import {
  expectLogicalOnly,
  expectTokenColours,
  renderIn,
} from '../../../../design/primitives/__tests__/harness';
import type { Direction } from '../../../../lib/direction';

export async function inBothAppearances(
  make: () => ReactElement,
  check: (direction: Direction) => void | Promise<void> = () => undefined,
): Promise<void> {
  for (const direction of ['rtl', 'ltr'] as const) {
    const rendered = await renderIn(direction, make(), 'light');
    expectLogicalOnly(rendered);
    expectTokenColours(rendered, 'dark');
    await check(direction);
    await rendered.unmount();
    const again = await renderIn(direction, make(), 'dark');
    expectTokenColours(again, 'dark');
    await again.unmount();
  }
}

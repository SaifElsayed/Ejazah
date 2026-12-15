declare const piastersBrand: unique symbol;
type Piasters = number & { readonly [piastersBrand]: true };
// eslint-disable-next-line ijazah/money/require-piaster-suffix -- T139 the gate is probed on purpose
export const label = (price: Piasters): string => String(price);

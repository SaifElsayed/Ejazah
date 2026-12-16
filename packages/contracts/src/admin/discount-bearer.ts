// 006:T057, T065: who bears a country's discount. A file of its own, so `pricing.ts` and `sessions.ts`,
// which `pricing.ts` imports, both read it.
import { z } from 'zod';

/** ERD `discount_bearer`. */
export const discountBearer = z.enum(['teacher_and_platform', 'platform']);

// 002:T291: a setting is found by any words of its name, the way people type them.
import { describe, expect, it } from 'vitest';

import { nameSearch } from './search';

const REMINDER = 'برنامج الإجازة: التذكير بالدفع قبل نهاية مهلة دفع الباقي';
const finds = (typed: string, name: string) => nameSearch(typed)?.(name);

describe('the search by a setting’s name (002:T291)', () => {
  it('is off while nothing is typed', () => {
    expect(nameSearch('')).toBeNull();
    expect(nameSearch('  «» ')).toBeNull();
  });

  it.each([
    'التذكير',
    'تذكير',
    'الدفع',
    'دفع',
    'الاجازه',
    'الإِجازة',
    'الدفع التذكير',
    'مهلة  الباقي',
  ])('finds the reminder by «%s»', (typed) => {
    expect(finds(typed, REMINDER)).toBe(true);
  });

  it('asks for every word', () => {
    expect(finds('التذكير الغياب', REMINDER)).toBe(false);
  });

  it('reads English in any case', () => {
    expect(finds('PAY reminder', 'Payment reminder before the deadline')).toBe(true);
    expect(finds('refund', 'Payment reminder before the deadline')).toBe(false);
  });
});

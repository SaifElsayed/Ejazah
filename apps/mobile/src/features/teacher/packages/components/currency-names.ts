// 006:T058 (FR-804; ADR 0031 D1): the words of the 20 countries and their currencies, as the package
// editor names them. A country the server names and this app does not know has no line of its own.
import type { Currency } from '@ijazah/money';

import type { MessageKey } from '../../../../i18n';

export const CURRENCY_NAME: Readonly<Record<Currency, MessageKey>> = {
  EGP: 'money.currency.EGP',
  SAR: 'money.currency.SAR',
  AED: 'money.currency.AED',
  QAR: 'money.currency.QAR',
  KWD: 'money.currency.KWD',
  BHD: 'money.currency.BHD',
  OMR: 'money.currency.OMR',
  JOD: 'money.currency.JOD',
  ILS: 'money.currency.ILS',
  IQD: 'money.currency.IQD',
  LBP: 'money.currency.LBP',
  SYP: 'money.currency.SYP',
  YER: 'money.currency.YER',
  LYD: 'money.currency.LYD',
  TND: 'money.currency.TND',
  DZD: 'money.currency.DZD',
  MAD: 'money.currency.MAD',
  SDG: 'money.currency.SDG',
  TRY: 'money.currency.TRY',
  IRR: 'money.currency.IRR',
};

export const SHARED_COUNTRY_NAME: Readonly<Record<string, MessageKey>> = {
  EG: 'money.country.EG',
  SA: 'money.country.SA',
  AE: 'money.country.AE',
  QA: 'money.country.QA',
  KW: 'money.country.KW',
  BH: 'money.country.BH',
  OM: 'money.country.OM',
  JO: 'money.country.JO',
  PS: 'money.country.PS',
  IQ: 'money.country.IQ',
  LB: 'money.country.LB',
  SY: 'money.country.SY',
  YE: 'money.country.YE',
  LY: 'money.country.LY',
  TN: 'money.country.TN',
  DZ: 'money.country.DZ',
  MA: 'money.country.MA',
  SD: 'money.country.SD',
  TR: 'money.country.TR',
  IR: 'money.country.IR',
};

import { z } from 'zod';

/** Every country (ISO 3166-1, and XK for Kosovo) with the currency used there. */
const TABLE =
  'AD:EUR AE:AED AF:AFN AG:XCD AI:XCD AL:ALL AM:AMD AO:AOA AR:ARS AS:USD AT:EUR AU:AUD AW:AWG AX:EUR AZ:AZN ' +
  'BA:BAM BB:BBD BD:BDT BE:EUR BF:XOF BG:EUR BH:BHD BI:BIF BJ:XOF BL:EUR BM:BMD BN:BND BO:BOB BQ:USD BR:BRL BS:BSD BT:BTN BW:BWP BY:BYN BZ:BZD ' +
  'CA:CAD CC:AUD CD:CDF CF:XAF CG:XAF CH:CHF CI:XOF CK:NZD CL:CLP CM:XAF CN:CNY CO:COP CR:CRC CU:CUP CV:CVE CW:XCG CX:AUD CY:EUR CZ:CZK ' +
  'DE:EUR DJ:DJF DK:DKK DM:XCD DO:DOP DZ:DZD EC:USD EE:EUR EG:EGP EH:MAD ER:ERN ES:EUR ET:ETB ' +
  'FI:EUR FJ:FJD FK:FKP FM:USD FO:DKK FR:EUR GA:XAF GB:GBP GD:XCD GE:GEL GF:EUR GG:GBP GH:GHS GI:GIP GL:DKK GM:GMD GN:GNF GP:EUR GQ:XAF GR:EUR GT:GTQ GU:USD GW:XOF GY:GYD ' +
  'HK:HKD HN:HNL HR:EUR HT:HTG HU:HUF ID:IDR IE:EUR IL:ILS IM:GBP IN:INR IO:USD IQ:IQD IR:IRR IS:ISK IT:EUR JE:GBP JM:JMD JO:JOD JP:JPY ' +
  'KE:KES KG:KGS KH:KHR KI:AUD KM:KMF KN:XCD KP:KPW KR:KRW KW:KWD KY:KYD KZ:KZT LA:LAK LB:LBP LC:XCD LI:CHF LK:LKR LR:LRD LS:LSL LT:EUR LU:EUR LV:EUR LY:LYD ' +
  'MA:MAD MC:EUR MD:MDL ME:EUR MF:EUR MG:MGA MH:USD MK:MKD ML:XOF MM:MMK MN:MNT MO:MOP MP:USD MQ:EUR MR:MRU MS:XCD MT:EUR MU:MUR MV:MVR MW:MWK MX:MXN MY:MYR MZ:MZN ' +
  'NA:NAD NC:XPF NE:XOF NF:AUD NG:NGN NI:NIO NL:EUR NO:NOK NP:NPR NR:AUD NU:NZD NZ:NZD OM:OMR ' +
  'PA:PAB PE:PEN PF:XPF PG:PGK PH:PHP PK:PKR PL:PLN PM:EUR PN:NZD PR:USD PS:ILS PT:EUR PW:USD PY:PYG QA:QAR RE:EUR RO:RON RS:RSD RU:RUB RW:RWF ' +
  'SA:SAR SB:SBD SC:SCR SD:SDG SE:SEK SG:SGD SH:SHP SI:EUR SJ:NOK SK:EUR SL:SLE SM:EUR SN:XOF SO:SOS SR:SRD SS:SSP ST:STN SV:USD SX:XCG SY:SYP SZ:SZL ' +
  'TC:USD TD:XAF TG:XOF TH:THB TJ:TJS TK:NZD TL:USD TM:TMT TN:TND TO:TOP TR:TRY TT:TTD TV:AUD TW:TWD TZ:TZS UA:UAH UG:UGX US:USD UY:UYU UZ:UZS ' +
  'VA:EUR VC:XCD VE:VES VG:USD VI:USD VN:VND VU:VUV WF:XPF WS:WST XK:EUR YE:YER YT:EUR ZA:ZAR ZM:ZMW ZW:ZWG';

const CURRENCY_BY_COUNTRY = new Map(
  TABLE.split(' ').map((entry) => entry.split(':') as [string, string]),
);

export const COUNTRY_CODES: readonly string[] = [...CURRENCY_BY_COUNTRY.keys()];

export const isCountryCode = (value: unknown): value is string =>
  typeof value === 'string' && CURRENCY_BY_COUNTRY.has(value);

export const countryCurrency = (country: string | null | undefined): string | null =>
  (country && CURRENCY_BY_COUNTRY.get(country)) || null;

/** PUT /me/country: where the person lives. Used to read dates and currency signs on new bills. */
export const countrySchema = z.string().refine(isCountryCode, 'Choose a country from the list');
export const updateCountrySchema = z.object({ country: countrySchema }).strict();
export type UpdateCountryData = z.output<typeof updateCountrySchema>;

/** Who a bill or receipt is read for. What the document itself says always comes first. */
export interface ReaderPlace {
  /** Where the person lives; null when they have not said. */
  country: string | null;
  /** The currency of their own amounts. */
  currency: string | null;
}

export const NO_PLACE: ReaderPlace = { country: null, currency: null };

/** Currencies the rates cover (see the API's exchange rates), the denar included. */
export const RATE_CURRENCIES = [
  'AUD',
  'BRL',
  'CAD',
  'CHF',
  'CNY',
  'CZK',
  'DKK',
  'EUR',
  'GBP',
  'HKD',
  'HUF',
  'IDR',
  'ILS',
  'INR',
  'JPY',
  'KRW',
  'MKD',
  'MXN',
  'MYR',
  'NOK',
  'NZD',
  'PHP',
  'PLN',
  'RON',
  'RSD',
  'RUB',
  'SEK',
  'SGD',
  'THB',
  'TRY',
  'USD',
  'ZAR',
] as const;

/** GET /rates?day=YYYY-MM-DD: what one unit was worth on the day, all in the same unit. */
export interface RatesResponse {
  /** The day of the list: the one asked for, or the last one before it. */
  day: string;
  /** Worth of one unit of each currency; only the relation between two of them means anything. */
  worth: Record<string, number>;
}

export interface ConvertedAmount {
  amountMinor: number;
  /** What one unit of `from` was worth in `to`. */
  rate: number;
  rateDay: string;
}

/** Null when one of the currencies is not on the list. */
export function convertWith(
  rates: RatesResponse,
  amountMinor: number,
  from: string,
  to: string,
): ConvertedAmount | null {
  const [one, other] = [rates.worth[from], rates.worth[to]];
  if (!one || !other) return null;
  const rate = one / other;
  const converted = Math.round(amountMinor * rate);
  return converted > 0 ? { amountMinor: converted, rate, rateDay: rates.day } : null;
}

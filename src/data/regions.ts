/**
 * Countries and currencies for Settings → Language & region, named by the
 * browser (Intl.DisplayNames), so nothing here needs translating or updating.
 */

// ISO 3166-1 alpha-2, plus XK (Kosovo).
const COUNTRY_CODES =
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW'.split(' ');

/** The currencies most people here use, shown first. */
export const COMMON_CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'CAD', 'AUD', 'JPY'];

export interface Option {
  value: string;
  label: string;
}

function displayNames(type: 'region' | 'currency'): Intl.DisplayNames | null {
  try {
    return new Intl.DisplayNames(['en'], { type });
  } catch {
    return null;
  }
}

let countries: Option[] | null = null;
export function countryOptions(): Option[] {
  if (countries) return countries;
  const names = displayNames('region');
  countries = COUNTRY_CODES.map((code) => ({ value: code, label: names?.of(code) ?? code })).sort((a, b) => a.label.localeCompare(b.label));
  return countries;
}

export const countryLabel = (code: string) => countryOptions().find((c) => c.value === code)?.label ?? code;

let currencies: { common: Option[]; others: Option[] } | null = null;
/** Common currencies first, then every other one the browser knows. */
export function currencyOptions(): { common: Option[]; others: Option[] } {
  if (currencies) return currencies;
  const names = displayNames('currency');
  const all = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.('currency') ?? COMMON_CURRENCIES;
  const label = (code: string) => `${code} — ${names?.of(code) ?? code}`;
  currencies = {
    common: COMMON_CURRENCIES.map((code) => ({ value: code, label: label(code) })),
    others: all.filter((code) => !COMMON_CURRENCIES.includes(code)).map((code) => ({ value: code, label: label(code) })),
  };
  return currencies;
}

/** A first guess at where someone lives, from their browser's language (e.g. "pt-PT" → PT). */
export function guessCountry(): string {
  try {
    const region = new Intl.Locale(navigator.language).maximize().region ?? '';
    return COUNTRY_CODES.includes(region) ? region : '';
  } catch {
    return '';
  }
}

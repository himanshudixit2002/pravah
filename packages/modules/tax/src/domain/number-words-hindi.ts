/**
 * Integers to Hindi (Devanagari) words in the Indian system. Hindi numbers below one hundred are
 * irregular, so they are a table; hundreds, thousands, lakhs and crores compose.
 */
export const HINDI_BELOW_HUNDRED = [
  'शून्य',
  'एक',
  'दो',
  'तीन',
  'चार',
  'पाँच',
  'छह',
  'सात',
  'आठ',
  'नौ',
  'दस',
  'ग्यारह',
  'बारह',
  'तेरह',
  'चौदह',
  'पंद्रह',
  'सोलह',
  'सत्रह',
  'अठारह',
  'उन्नीस',
  'बीस',
  'इक्कीस',
  'बाईस',
  'तेईस',
  'चौबीस',
  'पच्चीस',
  'छब्बीस',
  'सत्ताईस',
  'अट्ठाईस',
  'उनतीस',
  'तीस',
  'इकतीस',
  'बत्तीस',
  'तैंतीस',
  'चौंतीस',
  'पैंतीस',
  'छत्तीस',
  'सैंतीस',
  'अड़तीस',
  'उनतालीस',
  'चालीस',
  'इकतालीस',
  'बयालीस',
  'तैंतालीस',
  'चौवालीस',
  'पैंतालीस',
  'छियालीस',
  'सैंतालीस',
  'अड़तालीस',
  'उनचास',
  'पचास',
  'इक्यावन',
  'बावन',
  'तिरपन',
  'चौवन',
  'पचपन',
  'छप्पन',
  'सत्तावन',
  'अट्ठावन',
  'उनसठ',
  'साठ',
  'इकसठ',
  'बासठ',
  'तिरसठ',
  'चौंसठ',
  'पैंसठ',
  'छियासठ',
  'सड़सठ',
  'अड़सठ',
  'उनहत्तर',
  'सत्तर',
  'इकहत्तर',
  'बहत्तर',
  'तिहत्तर',
  'चौहत्तर',
  'पचहत्तर',
  'छिहत्तर',
  'सतहत्तर',
  'अठहत्तर',
  'उनासी',
  'अस्सी',
  'इक्यासी',
  'बयासी',
  'तिरासी',
  'चौरासी',
  'पचासी',
  'छियासी',
  'सत्तासी',
  'अट्ठासी',
  'नवासी',
  'नब्बे',
  'इक्यानवे',
  'बानवे',
  'तिरानवे',
  'चौरानवे',
  'पंचानवे',
  'छियानवे',
  'सत्तानवे',
  'अट्ठानवे',
  'निन्यानवे',
] as const;

export const HINDI_SCALES = {
  hundred: 'सौ',
  thousand: 'हज़ार',
  lakh: 'लाख',
  crore: 'करोड़',
} as const;

const LAKH = 100_000n;
const CRORE = 10_000_000n;

function belowThousand(n: number): string {
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  const parts: string[] = [];
  if (hundreds > 0) parts.push(`${HINDI_BELOW_HUNDRED[hundreds] ?? ''} ${HINDI_SCALES.hundred}`);
  if (rest > 0) parts.push(HINDI_BELOW_HUNDRED[rest] ?? '');
  return parts.join(' ');
}

/** Words for a non-negative integer: 123456 -> "एक लाख तेईस हज़ार चार सौ छप्पन". */
export function hindiIndianWords(value: bigint): string {
  if (value < 0n) throw new RangeError('hindiIndianWords expects a non-negative integer');
  if (value === 0n) return HINDI_BELOW_HUNDRED[0];
  const parts: string[] = [];
  const crores = value / CRORE;
  let rest = value % CRORE;
  if (crores > 0n) parts.push(`${hindiIndianWords(crores)} ${HINDI_SCALES.crore}`);
  const lakhs = Number(rest / LAKH);
  rest %= LAKH;
  if (lakhs > 0) parts.push(`${HINDI_BELOW_HUNDRED[lakhs] ?? ''} ${HINDI_SCALES.lakh}`);
  const thousands = Number(rest / 1000n);
  rest %= 1000n;
  if (thousands > 0) parts.push(`${HINDI_BELOW_HUNDRED[thousands] ?? ''} ${HINDI_SCALES.thousand}`);
  const units = Number(rest);
  if (units > 0) parts.push(belowThousand(units));
  return parts.join(' ');
}

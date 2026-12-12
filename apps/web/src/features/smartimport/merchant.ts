/** Words that bank statements add to every card payment; they say nothing about who was paid. */
const NOISE = new Set([
  'pos',
  'card',
  'visa',
  'mastercard',
  'maestro',
  'debit',
  'credit',
  'payment',
  'purchase',
  'transaction',
  'txn',
  'ref',
  'nlb',
  'komercijalna',
  'stopanska',
  'plakanje',
  'uplata',
  'isplata',
  'плаќање',
  'картичка',
  'трансакција',
  'купување',
  'уплата',
  'исплата',
  'пос',
  'од',
  'до',
  'на',
  'the',
  'and',
  'for',
  'to',
  'from',
  'skopje',
  'скопје',
]);

/**
 * The merchant a bank line or bill belongs to, as a short stable key: lower case, no digits or
 * punctuation, no card words, the first three words. "POS 4412 TINEX MARKET 12 SKOPJE" and
 * "Tinex Market 7" both become "tinex market". Empty when nothing useful is left.
 */
export function merchantKey(text: string): string {
  const words = text
    .toLowerCase()
    .replace(/[\d_]+/g, ' ')
    .replace(/[^\p{L}\s]/gu, ' ')
    .split(/\s+/)
    .filter((word) => word.length >= 2 && !NOISE.has(word));
  return words.slice(0, 3).join(' ');
}

/** Lines that are cash withdrawals at a machine; they count as spending but are told apart. */
export function looksLikeCashWithdrawal(text: string): boolean {
  return /\b(atm|nlbtu|cash\s*(out|withdrawal)?)\b|банкомат|готовина|isplata\s+gotovina|gotovina/i.test(
    text,
  );
}

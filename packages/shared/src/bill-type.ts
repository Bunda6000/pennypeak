/** What a bill is for, as far as its sender and words say. */
export const BILL_TYPES = [
  'electricity',
  'water',
  'heating',
  'phone',
  'insurance',
  'streaming',
  'subscription',
] as const;
export type BillType = (typeof BILL_TYPES)[number];

/** The default category (categories.seed.ts) of each. */
export const BILL_TYPE_CATEGORY: Record<BillType, string> = {
  electricity: 'Electricity',
  water: 'Water',
  heating: 'Heating',
  phone: 'Phone & internet',
  insurance: 'Insurance',
  streaming: 'Streaming',
  subscription: 'Subscriptions',
};

/** Bills that usually come every month, in any country. */
export const BILLS_EVERY_MONTH: ReadonlySet<BillType> = new Set([
  'electricity',
  'water',
  'heating',
  'phone',
  'streaming',
  'subscription',
]);

/** Words in the subject or the sender's address. */
const IN_NAME: [BillType, RegExp][] = [
  ['streaming', /netflix|spotify|disney|hbo|youtube|deezer|audible|paramount/i],
  [
    'electricity',
    /electric|\bpower\b|energy|strom|stadtwerke|électricité|\bedf\b|\bevn|електричн|струја|struja|eléctric|elettric|eletricidade|elektr|prąd|電気/i,
  ],
  [
    'water',
    /water(?!stone|proof|mark|loo)|wasser|\beau\b|\beaux\b|водовод|vodovod|\bagua|\bacqua|água|\bwoda|\bvoda\b/i,
  ],
  [
    'heating',
    /\bgas\b|heating|heizung|fernwärme|\bgaz\b|chauffage|топлин|греење|toplina|toplifikaci/i,
  ],
  [
    'phone',
    /tele(?:kom|com|fon|phone)|\bmobile\b|mobilfunk|\bphone\b|broadband|internet|vodafone|t-mobile|verizon|téléphone|телефон|интернет|móvil/i,
  ],
  ['insurance', /insurance|versicherung|assurance|осигурување|seguro|assicurazione|osiguruvanje/i],
  ['subscription', /subscription|\bmembership\b|abonnement|suscripción|abbonamento|assinatura/i],
];

/** Words in the text itself, where "phone" or "internet" are usually only contact details. */
const IN_TEXT: [BillType, RegExp][] = [
  [
    'electricity',
    /electricity|електрична енергија|stromrechnung|électricité|energía eléctrica|energia elettrica|energia elétrica|energia elektryczna|električna energija|elektrik faturası/i,
  ],
  [
    'water',
    /water (?:bill|service|supply|charges)|wasserrechnung|facture d['’]eau|потрошена вода|servicio de agua/i,
  ],
  ['heating', /natural gas|gas bill|gasrechnung|топлинска енергија|gas natural/i],
];

export function billTypeOf(email: {
  from: string;
  subject: string;
  text: string;
}): BillType | null {
  const name = `${email.subject} ${email.from}`;
  const text = email.text.slice(0, 600);
  return (
    IN_NAME.find(([, words]) => words.test(name))?.[0] ??
    IN_TEXT.find(([, words]) => words.test(text))?.[0] ??
    null
  );
}

import { sameWord } from './similarMerchant';

/** Macedonian Cyrillic to Latin, so "ТИНЕКС" and "Tineks" are the same word. */
const LATIN: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  ѓ: 'g',
  е: 'e',
  ж: 'z',
  з: 'z',
  ѕ: 'dz',
  и: 'i',
  ј: 'j',
  к: 'k',
  л: 'l',
  љ: 'lj',
  м: 'm',
  н: 'n',
  њ: 'nj',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  ќ: 'k',
  у: 'u',
  ф: 'f',
  х: 'h',
  ц: 'c',
  ч: 'c',
  џ: 'dz',
  ш: 's',
  // Serbian and Croatian letters that appear on statements from other banks.
  ђ: 'dj',
  ћ: 'c',
};

/** A name as plain Latin words with single spaces, the form that keyword matching works on. */
export function matchForm(text: string): string {
  return plainWords(text).join(' ');
}

/** The words of a name in plain lower-case Latin letters and digits. */
export function plainWords(text: string): string[] {
  const latin = [...text.toLowerCase()].map((ch) => LATIN[ch] ?? ch).join('');
  return latin
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

interface Known {
  /** The default group, or '*' for a category the person makes themselves, found in any group. */
  group: string;
  category: string;
  /** Names the shop appears under, as plain Latin words. All words of one name must be present. */
  names: string[];
}

/**
 * Shops and services of North Macedonia (and a few international ones people pay every day) with
 * the default category they belong to. This is a head start, not a rule: it only fills in a
 * blue suggestion that the person can change, and a category they renamed or removed is skipped.
 */
const KNOWN: Known[] = [
  { group: '*', category: 'Overdraft', names: ['redovna kamata', 'precekoruvanje', 'overdraft'] },
  { group: 'Banks', category: 'Cash withdrawal', names: ['nlbtu', 'atm', 'bankomat'] },
  {
    group: 'Food',
    category: 'Groceries',
    names: [
      'tineks',
      'tinex',
      'vero',
      'ramstore',
      'ramstor',
      'stokomak',
      'zito',
      'kam market',
      'kam',
      'reptil',
      'tamaro',
      'kipper',
      'mercator',
      'spar',
      'lidl',
      'aldi',
    ],
  },
  {
    group: 'Food',
    category: 'Restaurants',
    names: [
      'patrija',
      'mcdonalds',
      'mekdonalds',
      'kfc',
      'burger king',
      'pizza hut',
      'dominos',
      'subway',
      'starbucks',
      'wolt',
      'glovo',
    ],
  },
  {
    group: 'Transport',
    category: 'Fuel',
    names: [
      'makpetrol',
      'bs',
      'bp',
      'zs',
      'okta',
      'lukoil',
      'eko',
      'shell',
      'omv',
      'mol',
      'hellenic petroleum',
    ],
  },
  {
    group: 'Health',
    category: 'Pharmacy',
    names: ['zegin', 'pzu farm', 'sistina', 'benu'],
  },
  {
    group: 'Home',
    category: 'Phone & internet',
    names: ['a1', 'a1 makedonija', 'makedonski telekom', 'telekom', 'one vip', 'blizoo', 'neotel'],
  },
  {
    group: 'Home',
    category: 'Electricity',
    names: ['evn', 'evn makedonija', 'elem', 'elektrodistribucija'],
  },
  { group: 'Home', category: 'Water', names: ['vodovod', 'vodovod i kanalizacija'] },
  {
    group: 'Home',
    category: 'Heating',
    names: ['toplifikacija', 'snabduvanje toplina', 'balkan energy'],
  },
  {
    group: 'Home',
    category: 'Insurance',
    names: [
      'sava osiguruvanje',
      'triglav',
      'euroins',
      'uniqa',
      'winner',
      'grawe',
      'croatia osiguruvanje',
    ],
  },
  {
    group: 'Entertainment',
    category: 'Streaming',
    names: ['netflix', 'spotify', 'hbo', 'disney', 'youtube premium', 'apple tv'],
  },
  {
    group: 'Entertainment',
    category: 'Subscriptions',
    names: [
      'icloud',
      'adobe',
      'microsoft',
      'openai',
      'chatgpt',
      'anthropic',
      'claude',
      'dropbox',
      'google one',
    ],
  },
  {
    group: 'Online',
    category: 'Online shopping',
    names: ['amazon', 'aliexpress', 'temu', 'ebay', 'shein', 'zalando', 'ananas', 'pazar3'],
  },
  { group: 'Online', category: 'Courses', names: ['udemy', 'coursera', 'skillshare'] },
  {
    group: 'Other',
    category: 'Clothing',
    names: [
      'zara',
      'waikiki',
      'reserved',
      'sinsay',
      'deichmann',
      'koton',
      'pull bear',
      'bershka',
      'stradivarius',
      'mango',
      'defacto',
      'intersport',
      'decathlon',
      'sportvision',
      'buzz',
    ],
  },
  {
    group: 'Household',
    category: 'Household goods',
    names: ['ikea', 'jysk', 'lesnina', 'neptun', 'setec', 'anhoch', 'dm', 'bauhaus', 'praktiker'],
  },
];

export interface KnownMerchant {
  group: string;
  category: string;
  /** The name that matched, shown as the reason. */
  name: string;
}

/** A word matches exactly, or (from five letters) with a different ending: "ramstor"/"ramstore". */
function hasWord(words: string[], word: string): boolean {
  return words.some((w) => w === word || (word.length >= 5 && sameWord(w, word)));
}

/**
 * The shop or service of the built-in list that a bank line or bill belongs to, or null. The
 * name with the most words wins, so "makedonski telekom" beats "telekom".
 */
export function knownMerchant(text: string): KnownMerchant | null {
  const words = plainWords(text);
  if (words.length === 0) return null;
  let best: (KnownMerchant & { size: number }) | null = null;
  for (const entry of KNOWN) {
    for (const name of entry.names) {
      const parts = name.split(' ');
      if (!parts.every((p) => hasWord(words, p))) continue;
      if (!best || parts.length > best.size)
        best = { group: entry.group, category: entry.category, name, size: parts.length };
    }
  }
  return best ? { group: best.group, category: best.category, name: best.name } : null;
}

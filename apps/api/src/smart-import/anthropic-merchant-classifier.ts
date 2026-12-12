import { Logger } from '@nestjs/common';
import type { ClassifierCategory, MerchantClassifier } from './merchant-classifier.js';

const URL = 'https://api.anthropic.com/v1/messages';
const VERSION = '2023-06-01';
const DEFAULT_MODEL = 'claude-haiku-5-5';
const BATCH = 100;
const TIMEOUT_MS = 25_000;

const SYSTEM = [
  'You sort shop names from bank statements into spending categories.',
  'The statements are mostly from North Macedonia and may be in Macedonian (Cyrillic or Latin letters), English or another language; names are often abbreviated and may include a town, a branch number or a legal form.',
  'You get a numbered list of categories and a numbered list of shop names.',
  'Reply with only a JSON object mapping the number of each shop name to the number of the best category, for example {"0": 3, "2": 7}.',
  'Leave a shop out when you are not reasonably sure what it is. Never invent numbers outside the lists.',
].join(' ');

/** Reads the model's reply into shop index to category index, ignoring anything out of range. */
export function parseAnswer(text: string, shops: number, categories: number): Map<number, number> {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  const found = new Map<number, number>();
  if (start < 0 || end <= start) return found;
  let data: unknown;
  try {
    data = JSON.parse(text.slice(start, end + 1));
  } catch {
    return found;
  }
  if (typeof data !== 'object' || data === null) return found;
  for (const [key, value] of Object.entries(data)) {
    const shop = Number(key);
    if (
      Number.isInteger(shop) &&
      shop >= 0 &&
      shop < shops &&
      typeof value === 'number' &&
      Number.isInteger(value) &&
      value >= 0 &&
      value < categories
    ) {
      found.set(shop, value);
    }
  }
  return found;
}

/**
 * Asks an Anthropic model, once per batch of up to 100 names. Only the shop names and the
 * category names are sent: no amounts, dates, account details or anything that identifies the person.
 */
export class AnthropicMerchantClassifier implements MerchantClassifier {
  readonly available = true;
  private readonly logger = new Logger(AnthropicMerchantClassifier.name);

  constructor(
    private readonly apiKey: string,
    private readonly model: string = DEFAULT_MODEL,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async classify(names: string[], categories: ClassifierCategory[]): Promise<Map<string, number>> {
    const result = new Map<string, number>();
    for (let from = 0; from < names.length; from += BATCH) {
      const batch = names.slice(from, from + BATCH);
      const answer = await this.ask(batch, categories);
      for (const [shop, category] of answer) result.set(batch[shop]!, category);
    }
    return result;
  }

  private async ask(batch: string[], categories: ClassifierCategory[]) {
    const prompt = [
      'Categories:',
      ...categories.map((c, i) => `${i}: ${c.group} / ${c.name}`),
      '',
      'Shop names:',
      ...batch.map((n, i) => `${i}: ${n}`),
    ].join('\n');
    const response = await this.fetchImpl(URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': VERSION,
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: 2000,
        system: SYSTEM,
        messages: [{ role: 'user', content: prompt }],
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      this.logger.warn(`Provider answered ${response.status}`);
      throw new Error(`Provider answered ${response.status}`);
    }
    const body = (await response.json()) as { content?: { type: string; text?: string }[] };
    const text = (body.content ?? [])
      .map((b) => (b.type === 'text' ? (b.text ?? '') : ''))
      .join('');
    return parseAnswer(text, batch.length, categories.length);
  }
}

/** The provider the API uses: Anthropic when a key is set, otherwise none. */
export function classifierFromEnv(env: NodeJS.ProcessEnv = process.env) {
  const key = env.ANTHROPIC_API_KEY?.trim();
  if (!key) return null;
  return new AnthropicMerchantClassifier(key, env.AI_SUGGESTIONS_MODEL?.trim() || DEFAULT_MODEL);
}

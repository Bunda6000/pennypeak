import { Logger } from '@nestjs/common';
import type { DetectLayoutData, LayoutGuess } from '@pennypeak/shared';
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
  'Give your best guess for every name that looks like a shop, restaurant, service or business, even when it is abbreviated or in Latin letters; the person checks every guess. Leave a name out only when it tells you nothing, such as a private person or random letters. Never invent numbers outside the lists.',
].join(' ');

const LAYOUT_SYSTEM = [
  'You read the layout of a bank statement table from North Macedonia or nearby, with headings in Macedonian, Serbian, English or similar.',
  'You get one line per column: its number, its heading, and the share of its cells that look like dates, money amounts and plain text.',
  'Reply with only a JSON object {"date": n, "description": n, "amount": n, "debit": n, "credit": n} using column numbers from the list.',
  'description is the shop or recipient name. Use amount for one signed money column, or debit (money out) and credit (money in) for two, and -1 for what is not there.',
  'Never pick a running-balance column. Never invent numbers outside the list.',
].join(' ');

/** Reads the model's layout reply, keeping only column numbers that were in the request. */
export function parseLayout(text: string, allowed: number[]): LayoutGuess | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let data: unknown;
  try {
    data = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  if (typeof data !== 'object' || data === null) return null;
  const record = data as Record<string, unknown>;
  const pick = (key: string): number => {
    const value = record[key];
    return typeof value === 'number' && allowed.includes(value) ? value : -1;
  };
  const layout = {
    date: pick('date'),
    description: pick('description'),
    amount: pick('amount'),
    debit: pick('debit'),
    credit: pick('credit'),
  };
  const money = layout.amount >= 0 || layout.debit >= 0 || layout.credit >= 0;
  return layout.date >= 0 && layout.description >= 0 && money ? layout : null;
}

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
  const inner = Object.values(data);
  const table =
    inner.length === 1 &&
    typeof inner[0] === 'object' &&
    inner[0] !== null &&
    !Array.isArray(inner[0])
      ? (inner[0] as object)
      : data;
  for (const [key, value] of Object.entries(table)) {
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

  async detectLayout(columns: DetectLayoutData['columns']): Promise<LayoutGuess | null> {
    const prompt = columns
      .map(
        (c) =>
          `${c.index}: "${c.heading}" dates ${Math.round(c.dates * 100)}% money ${Math.round(c.money * 100)}% text ${Math.round(c.text * 100)}%`,
      )
      .join('\n');
    const text = await this.send(LAYOUT_SYSTEM, prompt, 200);
    return parseLayout(
      text,
      columns.map((c) => c.index),
    );
  }

  private async ask(batch: string[], categories: ClassifierCategory[]) {
    const prompt = [
      'Categories:',
      ...categories.map((c, i) => `${i}: ${c.group} / ${c.name}`),
      '',
      'Shop names:',
      ...batch.map((n, i) => `${i}: ${n}`),
    ].join('\n');
    const text = await this.send(SYSTEM, prompt, 2000);
    const picks = parseAnswer(text, batch.length, categories.length);
    if (picks.size === 0) {
      // Shop names only, never amounts or dates, so the start of the reply is safe to keep.
      this.logger.warn(
        `AI placed none of ${batch.length} names. Reply started: ${text.slice(0, 300).replace(/\s+/g, ' ')}`,
      );
    }
    return picks;
  }

  private async send(system: string, prompt: string, maxTokens: number): Promise<string> {
    const response = await this.fetchImpl(URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': VERSION,
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: maxTokens,
        system,
        messages: [{ role: 'user', content: prompt }],
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      this.logger.warn(`Provider answered ${response.status}`);
      throw new Error(`Provider answered ${response.status}`);
    }
    const body = (await response.json()) as { content?: { type: string; text?: string }[] };
    return (body.content ?? []).map((b) => (b.type === 'text' ? (b.text ?? '') : '')).join('');
  }
}

/** The provider the API uses: Anthropic when a key is set, otherwise none. */
export function classifierFromEnv(env: NodeJS.ProcessEnv = process.env) {
  const key = env.ANTHROPIC_API_KEY?.trim();
  if (!key) return null;
  return new AnthropicMerchantClassifier(key, env.AI_SUGGESTIONS_MODEL?.trim() || DEFAULT_MODEL);
}

/**
 * The last answer to each question, in memory only and gone when the app closes or the person logs
 * out. A screen shows it at once while it asks again, so going back never means a blank page.
 */
const answers = new Map<string, unknown>();
const MOST = 80;

export function rememberAnswer(path: string, data: unknown): void {
  answers.delete(path);
  answers.set(path, data);
  if (answers.size > MOST) answers.delete(answers.keys().next().value!);
}

export function lastAnswer<T>(path: string): T | null {
  return (answers.get(path) as T | undefined) ?? null;
}

export function forgetAnswers(): void {
  answers.clear();
}

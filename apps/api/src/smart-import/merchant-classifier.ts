/** A category the model may choose, shown to it as "group / name". */
export interface ClassifierCategory {
  group: string;
  name: string;
}

/**
 * Places shop names into categories. Returns, for each name that was placed, the index of the
 * chosen category in the list it was given. Anything it cannot place is simply missing.
 */
export interface MerchantClassifier {
  /** False when no provider is set up; the app then hides the feature. */
  readonly available: boolean;
  classify(names: string[], categories: ClassifierCategory[]): Promise<Map<string, number>>;
}

export const MERCHANT_CLASSIFIER = Symbol('MERCHANT_CLASSIFIER');

/** Used while no provider key is set. */
export class DisabledMerchantClassifier implements MerchantClassifier {
  readonly available = false;
  classify(): Promise<Map<string, number>> {
    return Promise.resolve(new Map());
  }
}

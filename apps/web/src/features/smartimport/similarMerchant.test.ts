import { describe, expect, it } from 'vitest';
import { mostSimilar, similarity } from './similarMerchant';

describe('similarity', () => {
  it('joins a shop with extra words around its name', () => {
    expect(similarity('makpetrol', 'makpetrol ad')).toBe(1);
    expect(similarity('tineks mt', 'tineks mt pr br')).toBe(2);
    expect(similarity('stokomak novo', 'stokomak')).toBe(1);
  });

  it('allows one letter of difference in a longer word', () => {
    expect(similarity('tinex market', 'tineks market')).toBe(2);
    expect(similarity('tinex', 'tineks')).toBe(1);
  });

  it('does not join different shops or short words', () => {
    expect(similarity('vero market', 'tinex market')).toBe(0);
    expect(similarity('ad', 'makpetrol ad')).toBe(0);
    expect(similarity('mt', 'tineks mt')).toBe(0);
    expect(similarity('cafe', 'cafe')).toBe(0);
  });
});

describe('mostSimilar', () => {
  it('picks the item that shares the most words', () => {
    const rules = ['tineks', 'tineks mt pr', 'vero'];
    expect(mostSimilar('tineks mt pr br', rules, (r) => r)).toBe('tineks mt pr');
    expect(mostSimilar('ramstore', rules, (r) => r)).toBeNull();
  });
});

describe('shared place words', () => {
  it('does not join two different shops that only share an area', () => {
    expect(similarity('novo lisice', 'bp novo lisice')).toBe(0);
    expect(similarity('bp novo lisice', 'tineks novo lisice')).toBe(0);
  });
});

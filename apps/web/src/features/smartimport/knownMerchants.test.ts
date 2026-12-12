import type { CategoryGroupResponse } from '@pennypeak/shared';
import { describe, expect, it } from 'vitest';
import { knownMerchant, plainWords } from './knownMerchants';
import { suggestCategory } from './suggestCategory';

describe('plainWords', () => {
  it('writes Cyrillic and accented names in plain Latin', () => {
    expect(plainWords('ТИНЕКС МТ Жито')).toEqual(['tineks', 'mt', 'zito']);
    expect(plainWords('Café Šar-planina 12')).toEqual(['cafe', 'sar', 'planina', '12']);
  });
});

describe('knownMerchant', () => {
  it.each([
    ['SKOPJE TINEKS MT PR.BR.', 'Groceries'],
    ['ТИНЕКС МАРКЕТ 12', 'Groceries'],
    ['SKOPJE STOKOMAK NOVO LISICE', 'Groceries'],
    ['SKOPJE MAKPETROL AD', 'Fuel'],
    ['Макпетрол Аеродром', 'Fuel'],
    ['MCDONALDS SKOPJE', 'Restaurants'],
    ['A1 MAKEDONIJA', 'Phone & internet'],
    ['ZEGIN APTEKA 4', 'Pharmacy'],
    ['NETFLIX.COM', 'Streaming'],
    ['SKOPJE PATRIJA PLUS', 'Restaurants'],
    ['SKOPJE KAM 31-N.LISICHE 2', 'Groceries'],
    ['SKOPJE BP NOVO LISICE 143', 'Fuel'],
    ['ЗС бул. АСНОМ бр.40 Скопје', 'Fuel'],
    ['Skopje Snabduvanje so toplina', 'Heating'],
    ['SKOPJE PZU DNA ANNI FARM', 'Pharmacy'],
    ['РЕДОВНА КАМАТА', 'Overdraft'],
    ['SKOPJE BS 009 AERODROM', 'Fuel'],
    ['NOVO LISICE NLBTU V. SMILEVSKI 55', 'Cash withdrawal'],
  ])('%s is %s', (name, category) => {
    expect(knownMerchant(name)?.category).toBe(category);
  });

  it('prefers the longer name and ignores unknown shops', () => {
    expect(knownMerchant('Makedonski Telekom')?.name).toBe('makedonski telekom');
    expect(knownMerchant('Skopje UVMK')).toBeNull();
    expect(knownMerchant('binance.com')).toBeNull();
  });

  it('does not match inside another word', () => {
    expect(knownMerchant('Dimitrovgrad shop')).toBeNull();
    expect(knownMerchant('Kamenica')).toBeNull();
  });
});

describe('suggestCategory with the list', () => {
  const groups = [
    {
      id: 'g1',
      name: 'Transport',
      categories: [{ id: 'fuel', name: 'Fuel', archived: false }],
    },
  ] as unknown as CategoryGroupResponse[];

  it('suggests the category the shop belongs to when the person has it', () => {
    expect(suggestCategory('SKOPJE MAKPETROL AD', '', groups)).toEqual({
      categoryId: 'fuel',
      because: 'makpetrol',
    });
  });

  it('finds a category the person made themselves, in any group', () => {
    const own = [
      { id: 'g9', name: 'My bank', categories: [{ id: 'od', name: 'overdraft', archived: false }] },
    ] as unknown as CategoryGroupResponse[];
    expect(suggestCategory('РЕДОВНА КАМАТА', '', own)?.categoryId).toBe('od');
    expect(suggestCategory('РЕДОВНА КАМАТА', '', groups)).toBeNull();
  });

  it('suggests nothing when the person has no such category', () => {
    expect(suggestCategory('TINEKS MT', '', groups)).toBeNull();
  });
});

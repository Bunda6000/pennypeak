import type { CategoryGroupResponse } from '@pennypeak/shared';
import { describe, expect, it } from 'vitest';
import { suggestCategory } from './suggestCategory';

const group = (name: string, ...categories: string[]): CategoryGroupResponse => ({
  id: name,
  name,
  archived: false,
  categories: categories.map((c) => ({
    id: `${name}/${c}`,
    groupId: name,
    name: c,
    archived: false,
  })),
});
const groups = [
  group('Food', 'Groceries', 'Restaurants'),
  group('Home', 'Electricity', 'Phone & internet', 'Insurance'),
  group('Transport', 'Fuel', 'Insurance'),
  group('Health', 'Pharmacy'),
  group('Child', 'Other'),
];

describe('suggestCategory', () => {
  it('uses the shop name, in Cyrillic or Latin', () => {
    expect(suggestCategory('Тинекс Маркет 12', '', groups)?.categoryId).toBe('Food/Groceries');
    expect(suggestCategory('Makpetrol', '', groups)?.categoryId).toBe('Transport/Fuel');
    expect(suggestCategory('Македонски Телеком', '', groups)?.categoryId).toBe(
      'Home/Phone & internet',
    );
  });

  it('falls back on the items when the shop name says nothing', () => {
    const text = [
      'МЕГА ТРГОВИЈА',
      'ЛЕБ БЕЛ 1 x 35,00',
      'МЛЕКО 1л 1 x 60,00',
      'СИРЕЊЕ 1 x 250,00',
    ].join('\n');
    expect(suggestCategory('Мега трговија', text, groups)?.categoryId).toBe('Food/Groceries');
  });

  it('suggests toys and gifts as a child expense', () => {
    const text = 'ЗАБ. ИГРА ПОГОДИ КОЈ - АВ 350,00\nКАРТОЛИНИ - РОД. 120/1 15,00';
    expect(suggestCategory('ВЕДЕМА', text, groups)?.categoryId).toBe('Child/Other');
  });

  it('makes no guess from a single weak hint, or without a match', () => {
    expect(suggestCategory('Shop', 'Mleko 60,00', groups)).toBeNull();
    expect(suggestCategory('XYZ', 'abc 10,00', groups)).toBeNull();
  });

  it('only suggests categories the person still has', () => {
    expect(suggestCategory('Makpetrol', '', [group('Food', 'Groceries')])).toBeNull();
  });

  it('does not take a short word from inside another word', () => {
    expect(suggestCategory('Baracuda Studio', '', groups)).toBeNull();
  });

  it('says which word it went by', () => {
    expect(suggestCategory('Аптека Центар', '', groups)?.because).toBe('аптека');
  });

  it('reads Macedonian written in Latin letters', () => {
    expect(suggestCategory('SKOPJE RESTORAN GET TREJD', '', groups)?.categoryId).toBe(
      'Food/Restaurants',
    );
    expect(suggestCategory('Kafe Blok', '', groups)?.categoryId).toBe('Food/Restaurants');
    expect(suggestCategory('Apteka Centar', '', groups)?.categoryId).toBe('Health/Pharmacy');
    expect(suggestCategory('SKOPJE SUPERMARKET 5', '', groups)?.categoryId).toBe('Food/Groceries');
  });

  it('knows German and French shops', () => {
    expect(suggestCategory('REWE Markt', '', groups)?.categoryId).toBe('Food/Groceries');
    expect(suggestCategory('Apotheke am Markt', '', groups)?.categoryId).toBe('Health/Pharmacy');
    expect(suggestCategory('Pharmacie du Centre', '', groups)?.categoryId).toBe('Health/Pharmacy');
    expect(suggestCategory('Station-service Total', '', groups)?.categoryId).toBe('Transport/Fuel');
  });
});

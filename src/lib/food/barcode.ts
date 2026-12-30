import type { FoodItem } from './meal';

/**
 * Packaged food by its barcode, from Open Food Facts (openfoodfacts.org: open data under the ODbL, credited wherever
 * it's shown; no key). Only the barcode is sent. Pure but for the fetch.
 */

export const OFF_CREDIT = 'Food data from Open Food Facts (openfoodfacts.org), under the Open Database Licence.';

export interface Product {
  barcode: string;
  name: string;
  brand?: string;
  /** Per 100 g (or 100 ml). */
  per100: { kcal: number; protein: number; carbs: number; fat: number; fibre?: number; sugar?: number };
  /** The pack's own serving, when it says. */
  serving?: { grams: number; label: string };
  /** A drink that counts as water (Open Food Facts files it under beverages, and not alcoholic ones). */
  drink?: boolean;
}

const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) ? Number(v) : undefined);

/** Open Food Facts' answer as a product, or null when it doesn't have one with calories. */
export function productOf(barcode: string, json: unknown): Product | null {
  const p = (json as { status?: number; product?: Record<string, unknown> } | null)?.product;
  if (!p || typeof p !== 'object') return null;
  const nut = (p.nutriments ?? {}) as Record<string, unknown>;
  const kcal = n(nut['energy-kcal_100g']) ?? (n(nut['energy_100g']) !== undefined ? n(nut['energy_100g'])! / 4.184 : undefined);
  if (kcal === undefined) return null;
  const name = String(p.product_name ?? p.generic_name ?? '').trim();
  const grams = n(p.serving_quantity);
  const fibre = n(nut['fiber_100g']);
  const sugar = n(nut['sugars_100g']);
  const tags = Array.isArray(p.categories_tags) ? p.categories_tags.map(String) : [];
  const drink = tags.includes('en:beverages') && !tags.some((x) => x.startsWith('en:alcoholic'));
  return {
    barcode,
    name: name || 'A packaged food',
    ...(typeof p.brands === 'string' && p.brands.trim() ? { brand: p.brands.split(',')[0]!.trim() } : {}),
    per100: { kcal: Math.round(kcal), protein: n(nut['proteins_100g']) ?? 0, carbs: n(nut['carbohydrates_100g']) ?? 0, fat: n(nut['fat_100g']) ?? 0, ...(fibre !== undefined ? { fibre } : {}), ...(sugar !== undefined ? { sugar } : {}) },
    ...(grams && grams > 0 && grams < 5000 ? { serving: { grams, label: String(p.serving_size ?? `${grams} g`).slice(0, 40) } } : {}),
    ...(drink ? { drink: true } : {}),
  };
}

/** A product as an item of the amount eaten (its serving, or 100 g). */
export function itemOf(product: Product, grams = product.serving?.grams ?? 100): FoodItem {
  const k = grams / 100;
  const r = (v: number) => Math.round(v * k * 10) / 10;
  return {
    name: product.brand ? `${product.name} (${product.brand})` : product.name,
    grams,
    ...(product.serving && grams === product.serving.grams ? { serving: product.serving.label } : {}),
    kcal: Math.round(product.per100.kcal * k),
    protein: r(product.per100.protein),
    carbs: r(product.per100.carbs),
    fat: r(product.per100.fat),
    ...(product.per100.fibre !== undefined ? { fibre: r(product.per100.fibre) } : {}),
    ...(product.per100.sugar !== undefined ? { sugar: r(product.per100.sugar) } : {}),
    barcode: product.barcode,
    ...(product.drink ? { drink: true } : {}),
  };
}

export async function lookupBarcode(barcode: string, fetcher: typeof fetch = fetch): Promise<Product | null> {
  const code = barcode.replace(/\D/g, '');
  if (!/^\d{6,14}$/.test(code)) throw new Error('A barcode is 8 to 14 digits.');
  let response: Response;
  try {
    response = await fetcher(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=product_name,generic_name,brands,nutriments,serving_size,serving_quantity,categories_tags`);
  } catch {
    throw new Error('Open Food Facts couldn’t be reached: this device seems to be offline.');
  }
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Open Food Facts answered ${response.status}. Try again in a while.`);
  return productOf(code, await response.json());
}

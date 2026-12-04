// Units a seller can sell in (Shuhrat, 2026-11-30): the price is always "so'm per one unit", so the card reads
// «100 000 so'm / kg», never a price next to a portion size. Keys are what is stored on the product.
export const UNITS = [
  { key: 'kg', uz: 'kg', ru: 'кг', en: 'kg', min: 0.5, step: 0.5 },
  { key: 'gramm', uz: 'gramm', ru: 'г', en: 'g', min: 100, step: 50 },
  { key: 'litr', uz: 'litr', ru: 'л', en: 'L', min: 1, step: 0.5 },
  { key: 'dona', uz: 'dona', ru: 'шт.', en: 'pcs', min: 1, step: 1 },
  { key: "bog'lam", uz: 'dasta', ru: 'пучок', en: 'bunch', min: 1, step: 1 },
  { key: "to'plam", uz: "to'plam", ru: 'набор', en: 'set', min: 1, step: 1 },
  { key: 'quti', uz: 'quti', ru: 'коробка', en: 'box', min: 1, step: 1 },
  { key: 'qop', uz: 'qop', ru: 'мешок', en: 'sack', min: 1, step: 1 },
  { key: 'metr', uz: 'metr', ru: 'м', en: 'm', min: 1, step: 0.5 },
  { key: 'm2', uz: 'm²', ru: 'м²', en: 'm²', min: 1, step: 1 },
];

// Older products carry free-form units («to'plam (сет)», «кг», «штук»): map them onto the list above
function known(unit) {
  const u = String(unit || '').toLowerCase().trim();
  if (!u) return null;
  const exact = UNITS.find((x) => x.key === u);
  if (exact) return exact;
  const by = (key) => UNITS.find((x) => x.key === key);
  if (u === 'кг') return by('kg');
  if (u === 'г' || u === 'gr' || u === 'грамм') return by('gramm');
  if (u === 'литр' || u === 'l') return by('litr');
  if (u.includes('dona') || u.includes('штук') || u === 'шт.' || u === 'шт') return by('dona');
  if (u.includes("bog'lam") || u.includes('boglam') || u.includes('dasta') || u.includes('пучок')) return by("bog'lam");
  if (u.includes("to'plam") || u.includes('to`plam') || u.includes('сет') || u.includes('set')) return by("to'plam");
  if (u === 'm²' || u === 'м²' || u === 'kv.m' || u === 'м2') return by('m2');
  if (u === 'м' || u === 'm') return by('metr');
  return null;
}

// The list key for any stored unit («to'plam (сет)» -> «to'plam»), so the edit form shows the right one
export function unitKey(unit) {
  return known(unit)?.key || unit || 'kg';
}

export function formatUnit(unit, language) {
  const k = known(unit);
  if (!k) return unit || '';
  return k[language === 'ru' ? 'ru' : (language === 'en' ? 'en' : 'uz')];
}

// The first tap adds `min`, each further tap `step`: whole pieces for dona, 100 g for gramm
export function unitDefaults(unit) {
  const k = known(unit) || UNITS[0];
  return { min_weight: k.min, step_weight: k.step };
}

export function fmtQty(q, unitLabel) {
  const n = Number(q) || 0;
  const s = Number.isInteger(n) ? n.toLocaleString() : (+n.toFixed(2)).toString();
  return `${s} ${unitLabel}`.trim();
}

export function currencyLabel(language) {
  return language === 'ru' ? 'сум' : (language === 'en' ? 'UZS' : "so'm");
}

// «Rastada: 12 kg» for products the seller counts; null when the seller does not count it
export function stockLine(product, language) {
  const left = product?.available_quantity;
  if (left === null || left === undefined) return null;
  const q = fmtQty(left, formatUnit(product.unit, language));
  return language === 'ru' ? `На прилавке: ${q}` : (language === 'en' ? `At the stall: ${q}` : `Rastada: ${q}`);
}

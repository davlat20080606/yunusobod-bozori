import React from 'react';
import { ArrowRight } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { triggerHaptic } from '../services/telegram';

const NAMES = {
  vegetables: { uz: 'Sabzavotlar', ru: 'Овощи и зелень', en: 'Vegetables' },
  fruits: { uz: 'Mevalar', ru: 'Фрукты', en: 'Fruits' },
  meat: { uz: "Go'sht va qazi", ru: 'Мясо и казы', en: 'Meat' },
  bakery: { uz: 'Non va tandir', ru: 'Хлеб и выпечка', en: 'Bakery' },
  dairy: { uz: 'Sut mahsulotlari', ru: 'Молочное', en: 'Dairy' },
  dry_fruits: { uz: 'Quruq mevalar', ru: 'Сухофрукты', en: 'Dried fruits' },
  combos: { uz: "To'plamlar", ru: 'Наборы', en: 'Sets' },
  poliz: { uz: 'Poliz: qovun, tarvuz', ru: 'Бахча: дыни, арбузы', en: 'Melons' },
  shop: { uz: 'Magazin', ru: 'Магазин', en: 'Grocery' },
  confectionery: { uz: 'Qandolat mahsulotlari', ru: 'Кондитерские изделия', en: 'Confectionery' },
  sweets: { uz: 'Shirinliklar', ru: 'Сладости', en: 'Sweets' },
  household: { uz: 'Maishiy buyumlar', ru: 'Хозтовары', en: 'Household goods' },
};

const COUNT_WORD = { uz: 'mahsulot', ru: 'товаров', en: 'items' };

// Big photo cards for bazaar sections; the photo and the count come from the real products
export default function CategoryGrid({ categories = [], products = [], onSelectCategory }) {
  const { getLocalized, language } = useLanguage();
  const lang = language === 'en' ? 'en' : (language === 'ru' ? 'ru' : 'uz');

  const cards = categories
    .map((cat) => {
      const items = products.filter((p) => p.category_slug === cat.slug);
      const photo = items.find((p) => p.image_url)?.image_url;
      return { cat, count: items.length, photo };
    })
    .filter((c) => c.count > 0);

  if (!cards.length) return null;

  return (
    <section style={{ marginTop: 24 }}>
      <h2 className="med-section-title" style={{ marginBottom: 12 }}>
        {lang === 'ru' ? 'Разделы базара' : (lang === 'en' ? 'Bazaar sections' : "Bozor bo'limlari")}
      </h2>
      {/* Two tiles per row on phones, more on wide screens. auto-fill keeps the empty columns, so a tile is the same
          size whether the bazaar has one section or twelve: with auto-fit a lone «Go'sht» tile grew to the whole page
          width and its photo filled the screen (Shuhrat, 2026-12-15) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, max(136px, 15%)), 1fr))', gap: 12 }}>
        {cards.map(({ cat, count, photo }) => (
          <button
            key={cat.slug}
            type="button"
            onClick={() => { triggerHaptic('light'); onSelectCategory(cat.slug); }}
            style={{
              position: 'relative', aspectRatio: '1 / 1.05', borderRadius: 22, overflow: 'hidden',
              border: '3px solid #e9c46a', padding: 0, cursor: 'pointer', background: '#f5efe2', textAlign: 'left'
            }}
          >
            {photo && <img src={photo} alt="" loading="lazy" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />}
            <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(0,0,0,0.35) 0%, rgba(0,0,0,0) 35%, rgba(0,0,0,0) 50%, rgba(0,0,0,0.65) 100%)' }} />
            {/* Solid pill so the count stays readable on any photo */}
            <span style={{ position: 'absolute', top: 12, left: 12, padding: '5px 10px', borderRadius: 999, background: 'rgba(255,255,255,0.92)', color: '#12355b', fontSize: 12, fontWeight: 800 }}>
              {cat.icon} {count} {COUNT_WORD[lang]}
            </span>
            <span style={{ position: 'absolute', left: 12, right: 46, bottom: 12, color: '#ffffff', fontSize: 'clamp(14px, 4.3vw, 17px)', fontWeight: 800, lineHeight: 1.2, textShadow: '0 1px 6px rgba(0,0,0,0.35)' }}>
              {NAMES[cat.slug]?.[lang] || getLocalized(cat, 'name')}
            </span>
            <span style={{ position: 'absolute', right: 8, bottom: 8, width: 34, height: 34, borderRadius: '50%', background: '#12355b', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <ArrowRight size={18} color="#e9c46a" />
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

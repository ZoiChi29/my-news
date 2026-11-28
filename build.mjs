// Collects the last 24 hours' top headlines per category (English + Arabic) into site/news.json.
// Google News picks the stories; Bing News supplies each story's picture, summary and direct link.
// shortcut: both feeds' terms allow personal, non-commercial readers only — fine for family use; switch to a paid news API if this ever goes public.
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

// To add a topic: one line here. id, icon, English name, Arabic name, English search, Arabic search (Google search syntax).
const CATEGORIES = [
  ['world', '🌍', 'World & conflicts', 'العالم والنزاعات', 'war OR ceasefire OR military', 'حرب OR نزاع OR هدنة'],
  ['local', '📍', 'Saudi Arabia', 'السعودية', 'Saudi Arabia', 'السعودية'], // her country
  ['ai', '🤖', 'AI', 'الذكاء الاصطناعي', 'artificial intelligence', 'الذكاء الاصطناعي'],
  ['tips', '💡', 'Tech tips & AI tools', 'نصائح تقنية', '"how to" OR tips OR vs ChatGPT OR Gemini OR Claude OR iPhone when:7d', 'حيل OR ميزات OR نصائح آيفون OR واتساب OR ChatGPT OR جيميني when:7d'],
  ['business', '💰', 'Business & money', 'الاقتصاد والمال', 'economy OR markets', 'اقتصاد'],
  ['gold', '🪙', 'Gold & prices', 'الذهب والأسعار', '"gold price" OR "oil price" OR "petrol price"', '"أسعار الذهب" OR "أسعار النفط" OR "أسعار البنزين"'],
  ['health', '🩺', 'Health', 'الصحة', 'health', 'صحة'],
  ['family', '👨‍👩‍👧', 'Parenting & family', 'الأسرة والأطفال', 'parenting OR children', 'الأطفال OR الأسرة'],
  ['education', '🎓', 'Education & schools', 'التعليم والمدارس', 'schools OR education OR students', 'التعليم OR المدارس OR الطلاب'],
  ['faith', '🕌', 'Hajj & Umrah', 'الحج والعمرة', '"Grand Mosque" OR Umrah OR Hajj OR "Prophet\'s Mosque"', 'الحرمين OR العمرة OR الحج OR رمضان'],
  ['fashion', '👗', 'Fashion & beauty', 'الموضة والجمال', 'fashion', 'موضة OR أزياء'],
  ['home', '🛋️', 'Home & decor', 'المنزل والديكور', '"home decor" OR "interior design"', 'ديكور OR "تصميم داخلي"'],
  ['deals', '🛍️', 'Shopping & deals', 'التسوق والعروض', 'Saudi OR UAE deals OR shopping', 'عروض OR تخفيضات OR خصومات'],
  ['food', '🍲', 'Food & recipes', 'الطبخ والوصفات', 'recipes', 'طريقة عمل OR وصفة'],
  ['travel', '✈️', 'Travel', 'السفر والسياحة', 'travel', 'سياحة OR سفر'],
  ['events', '🎉', 'Events & outings in Saudi', 'الفعاليات والترفيه', '"Riyadh Season" OR concert OR festival Saudi', '"موسم الرياض" OR فعاليات OR حفل'],
  ['series', '📺', 'TV series & streaming', 'المسلسلات والمنصات', '"TV series" OR Netflix OR "new show"', 'مسلسل OR مسلسلات OR نتفليكس'],
  ['celebs', '🎬', 'Movies & celebrities', 'الفن والمشاهير', 'celebrity OR film', 'فن OR مشاهير'],
  ['sports', '⚽', 'Sports', 'الرياضة', 'football OR sport', 'كرة القدم'],
  ['gaming', '🎮', 'Video games', 'ألعاب الفيديو', '"video games" OR PlayStation OR Nintendo OR Xbox', '"ألعاب الفيديو" OR بلايستيشن OR نينتندو OR "الألعاب الإلكترونية"'],
  ['science', '🔭', 'Science & space', 'العلوم والفضاء', 'science OR space', 'علوم OR فضاء'],
  ['tech', '📱', 'Tech & gadgets', 'التقنية', 'technology OR smartphone', 'تقنية OR هواتف'],
  ['cars', '🚗', 'Cars', 'السيارات', '"new car" OR "electric car" OR "car review"', '"سيارات جديدة" OR "السيارات الكهربائية" OR "سيارة جديدة"'],
];
const PER_CATEGORY = 6;
const CANDIDATES = 9; // look a little further down Google's list so more of the 6 have pictures
const GOOGLE = { en: 'hl=en-GB&gl=GB&ceid=GB:en', ar: 'hl=ar&gl=SA&ceid=SA:ar' }; // UK English is more international than US; Arabic is the Saudi edition
const BING = { en: 'setmkt=en-GB&setlang=en-GB&cc=GB', ar: 'setmkt=ar-SA&setlang=ar&cc=SA' };
// News looks back one day; a topic can set its own window (tips stay useful for a week).
const googleUrl = (q, lang) => `https://news.google.com/rss/search?q=${encodeURIComponent(q.includes('when:') ? q : `${q} when:1d`)}&${GOOGLE[lang]}`;
const bingUrl = (q, lang) => `https://www.bing.com/news/search?q=${encodeURIComponent(q)}&format=rss&${BING[lang]}`;

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = s => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, n) => ENTITIES[n])
  .replace(/<\/?[a-z][^>]*>/gi, '')
  .replace(/\s+/g, ' ').trim();
const tag = (xml, name) => decode(xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`))?.[1] ?? '');
const items = xml => [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(m => m[1]);

export function parseGoogle(xml) {
  return items(xml).map(it => {
    const source = tag(it, 'source'), title = tag(it, 'title');
    return {
      title: source && title.endsWith(` - ${source}`) ? title.slice(0, -source.length - 3) : title,
      desc: '', source, time: Date.parse(tag(it, 'pubDate')) || null, url: tag(it, 'link'), img: '',
    };
  }).filter(a => a.title && /^https:\/\//.test(a.url));
}

export function parseBing(xml) {
  return items(xml).map(it => {
    const link = tag(it, 'link');
    let url = link;
    try { url = new URL(link).searchParams.get('url') || link; } catch {} // Bing wraps the real article URL in ?url=
    return {
      title: tag(it, 'title'), desc: tag(it, 'description'), source: tag(it, 'News:Source'),
      time: Date.parse(tag(it, 'pubDate')) || null, url, img: tag(it, 'News:Image').replace(/^http:/, 'https:'),
    };
  }).filter(a => a.title && /^https?:\/\//.test(a.url));
}

// Share of words two headlines have in common (0..1), measured against the shorter one.
const words = t => new Set(t.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 2));
export const overlap = (a, b) => {
  const wa = words(a), wb = words(b);
  return [...wa].filter(x => wb.has(x)).length / (Math.min(wa.size, wb.size) || 1);
};

// Drops stories that mostly repeat one already kept (several outlets covering one event).
export function dedupe(list, max) {
  const kept = [];
  for (const a of list) {
    if (!kept.some(k => k.url === a.url || overlap(k.title, a.title) > 0.5)) kept.push(a);
    if (kept.length === max) break;
  }
  return kept;
}

const get = async url => {
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
};
const pause = ms => new Promise(r => setTimeout(r, ms));

// Looks the headline up on Bing; takes its picture only when Bing clearly has the same story, so no wrong photos.
async function addPicture(a, lang) {
  try {
    const same = parseBing(await get(bingUrl(a.title, lang))).find(b => b.img && overlap(a.title, b.title) >= 0.7);
    if (same) Object.assign(a, { img: same.img, desc: same.desc, url: same.url, source: same.source || a.source });
  } catch {} // a story without a picture is fine
}

// Self-check, runs on every build so a broken parser fails loudly instead of publishing junk.
{
  const [g] = parseGoogle(`<item><title>Big news &amp; more - BBC</title><link>https://news.google.com/rss/articles/abc?oc=5</link><pubDate>Fri, 27 Nov 2026 19:21:00 GMT</pubDate><description>x</description><source url="https://www.bbc.co.uk">BBC</source></item>`);
  assert.deepEqual(g, { title: 'Big news & more', desc: '', source: 'BBC', time: Date.parse('2026-11-27T19:21:00Z'), url: 'https://news.google.com/rss/articles/abc?oc=5', img: '' });
  const [b] = parseBing(`<item><title>A &amp; B &#171;x&#187;</title><link>http://www.bing.com/news/apiclick.aspx?ref=FexRss&amp;url=https%3a%2f%2fex.com%2fa%3fb%3d1&amp;mkt=en-us</link><description>d &lt;b&gt;bold&lt;/b&gt;</description><pubDate>Fri, 27 Nov 2026 07:06:18 GMT</pubDate><News:Source>Src</News:Source><News:Image>http://www.bing.com/th?id=X&amp;pid=News</News:Image></item>`);
  assert.deepEqual(b, { title: 'A & B «x»', desc: 'd bold', source: 'Src', time: Date.parse('2026-11-27T07:06:18Z'), url: 'https://ex.com/a?b=1', img: 'https://www.bing.com/th?id=X&pid=News' });
  const t = title => ({ title, url: title });
  assert.equal(dedupe([t('Big fashion show opens in Cairo'), t('Fashion show opens in Cairo today'), t('Storm hits coast')], 9).length, 2);
  assert.ok(overlap('Black Friday Fashion - The deals worth shopping for', '80 best Black Friday 2026 deals, tested by our shopping experts') < 0.7);
}

const OUT = new URL('./site/news.json', import.meta.url);
const old = await readFile(OUT, 'utf8').then(JSON.parse).catch(() => ({ cats: [] }));
const cats = [];
let failed = 0;
for (const [id, icon, en, ar, qEn, qAr] of CATEGORIES) {
  const stories = {};
  for (const [lang, q] of [['en', qEn], ['ar', qAr]]) {
    try {
      const top = dedupe(parseGoogle(await get(googleUrl(q, lang))), CANDIDATES);
      if (!top.length) throw new Error('no stories');
      for (const a of top) { await addPicture(a, lang); await pause(250); } // be polite to Bing
      const keep = [...top.filter(a => a.img), ...top.filter(a => !a.img)].slice(0, PER_CATEGORY);
      stories[lang] = top.filter(a => keep.includes(a)); // Google's order, pictured stories preferred
      console.log(`${id}/${lang}: ${stories[lang].length} stories, ${stories[lang].filter(a => a.img).length} with pictures`);
    } catch (e) {
      failed++;
      stories[lang] = old.cats.find(c => c.id === id)?.items[lang] ?? [];
      console.warn(`${id}/${lang}: ${e.message}, keeping ${stories[lang].length} older stories`);
    }
  }
  cats.push({ id, icon, en, ar, items: stories });
}
if (failed === CATEGORIES.length * 2) throw new Error('Every feed failed; leaving the old news.json alone');
await writeFile(OUT, JSON.stringify({ updated: Date.now(), cats }));
console.log(`Wrote ${cats.length} categories, ${failed} feeds failed`);

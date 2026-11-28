// My News relay (Google Apps Script): finds news for a topic the reader types into the app.
// A phone's browser isn't allowed to read Google News directly, so this script fetches it on the app's behalf.
// Deployed as a web app: Execute as "Me", access "Anyone". Returns the same story shape as site/news.json.
// It mirrors the Google + Bing logic in build.mjs; change both together.
const GOOGLE = { en: 'hl=en-GB&gl=GB&ceid=GB:en', ar: 'hl=ar&gl=SA&ceid=SA:ar' };
const BING = { en: 'setmkt=en-GB&setlang=en-GB&cc=GB', ar: 'setmkt=ar-SA&setlang=ar&cc=SA' };

function doGet(e) {
  const q = String(e.parameter.q || '').trim().slice(0, 60);
  const lang = e.parameter.lang === 'ar' ? 'ar' : 'en';
  const cache = CacheService.getScriptCache(), key = lang + ':' + q.toLowerCase();
  let out = q ? cache.get(key) : '[]';
  if (!out) {
    out = JSON.stringify(find(q, lang));
    cache.put(key, out, 1800); // 30 minutes, so opening the app again doesn't search again
  }
  return ContentService.createTextOutput(out).setMimeType(ContentService.MimeType.JSON);
}

function find(q, lang) {
  const rss = UrlFetchApp.fetch('https://news.google.com/rss/search?q=' + encodeURIComponent(q + ' when:3d') + '&' + GOOGLE[lang], { muteHttpExceptions: true }).getContentText();
  const stories = dedupe(items(rss).map(parseGoogle).filter(a => a.title && /^https:\/\//.test(a.url)), 12);
  // Borrow each story's picture from Bing (all lookups at once), only when Bing clearly has the same story.
  const found = UrlFetchApp.fetchAll(stories.map(s => ({ url: 'https://www.bing.com/news/search?q=' + encodeURIComponent(s.title) + '&format=rss&' + BING[lang], muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } })));
  found.forEach((r, i) => {
    const same = items(r.getContentText()).map(parseBing).find(b => b.img && /^https?:\/\//.test(b.url) && overlap(stories[i].title, b.title) >= 0.7);
    if (same) Object.assign(stories[i], { img: same.img, desc: same.desc, url: same.url, source: same.source || stories[i].source });
  });
  const keep = stories.filter(a => a.img).concat(stories.filter(a => !a.img)).slice(0, 8);
  return stories.filter(a => keep.includes(a)); // Google's order, stories with pictures preferred
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = s => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, n) => ENTITIES[n])
  .replace(/<\/?[a-z][^>]*>/gi, '')
  .replace(/\s+/g, ' ').trim();
const tag = (xml, name) => { const m = xml.match(new RegExp('<' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + name + '>')); return m ? decode(m[1]) : ''; };
const items = xml => xml.match(/<item>[\s\S]*?<\/item>/g) || [];

function parseGoogle(it) {
  const source = tag(it, 'source'), title = tag(it, 'title');
  return { title: source && title.endsWith(' - ' + source) ? title.slice(0, -source.length - 3) : title, desc: '', source, time: Date.parse(tag(it, 'pubDate')) || null, url: tag(it, 'link'), img: '' };
}
function parseBing(it) {
  const link = tag(it, 'link'), m = link.match(/[?&]url=([^&]+)/); // Bing wraps the real article URL in ?url=
  return { title: tag(it, 'title'), desc: tag(it, 'description'), source: tag(it, 'News:Source'), url: m ? decodeURIComponent(m[1]) : link, img: tag(it, 'News:Image').replace(/^http:/, 'https:') };
}

const words = t => new Set(t.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 2));
const overlap = (a, b) => { const wa = words(a), wb = words(b); return [...wa].filter(x => wb.has(x)).length / (Math.min(wa.size, wb.size) || 1); };
function dedupe(list, max) {
  const kept = [];
  for (const a of list) {
    if (!kept.some(k => k.url === a.url || overlap(k.title, a.title) > 0.5)) kept.push(a);
    if (kept.length === max) break;
  }
  return kept;
}

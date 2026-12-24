// Reads the councils' own words for when and where a road is shut. Used by build-filters.mjs, checked by test-filters.mjs. When it can't read something, that means shut.
const DAY = [['mon', 1], ['tue', 2], ['wed', 4], ['thu', 8], ['fri', 16], ['sat', 32], ['sun', 64]], D = '(mon|tue|wed|thu|fri|sat|sun)[a-z]*', CLOCK = '(\\d{1,2})(?:[:.](\\d\\d))?\\s*(am|pm)?';
/* "8.30am to 9.15am and 3.15pm to 4pm during term-time, Mon-Fri" -> [[31, 510, 555], [31, 915, 960]]. 0 = always, or not clear. School holidays and bank holidays count as shut too.
   plain: the days to use when none are given (School Streets: Monday to Friday) */
export function hours(text, plain = 127){
  const s = String(text || '').toLowerCase().replace(/[–—]/g, '-').replace(/\ba\.m\.?/g, 'am').replace(/\bp\.m\.?/g, 'pm').replace(/exc(?:ept|l(?:uding)?|\b)?\.? (?:christmas|good friday|bank|public)[a-z, ]*/g, ' ').replace(/\s+/g, ' ').trim();
  if(!s || /any ?time|all times|24 hours|exception|each|following|suspended|permanent|other/.test(s)) return 0;
  const T = [...s.matchAll(new RegExp(CLOCK + '\\s*(?:-|to|and|until)\\s*' + CLOCK, 'g'))].filter(m => m[3] || m[6] || m[2] || m[5]).map(m => { const at = (h, n, p) => (p ? +h % 12 + (p === 'pm' ? 12 : 0) : +h) * 60 + +(n || 0); let a = at(m[1], m[2], m[3] || (m[6] && at(m[1], m[2], m[6]) < at(m[4], m[5], m[6]) ? m[6] : m[6] === 'pm' ? 'am' : '')), b = at(m[4], m[5], m[6]); return {i:m.index, a, b} });
  if(!T.length || T.some(t => !(t.b > t.a) || t.b > 1440 || t.b - t.a < 10)) return 0;
  const days = [...s.matchAll(new RegExp('\\b' + D + '(?:\\s*(?:-|to|and)\\s*' + D + ')?\\b', 'g'))].map(m => { const x = DAY.findIndex(d => d[0] === m[1]), y = m[2] ? DAY.findIndex(d => d[0] === m[2]) : x; return {i:m.index, bits:DAY.slice(x, y + 1).reduce((v, d) => v | d[1], 0)} }); // "Mondays and Fridays inclusive" is read as Monday to Friday
  if(days.some(d => !d.bits)) return 0; if(/daily|every day/.test(s) && !days.length) return T.map(t => [127, t.a, t.b]);
  if(!days.length) return T.map(t => [plain, t.a, t.b]); if(days.length === 1) return T.map(t => [days[0].bits, t.a, t.b]);
  if(days.length === T.length && T[0].i < days[0].i) return T.map((t, i) => [days[i].bits, t.a, t.b]); return 0; // "7am to 7pm Mondays to Fridays and 7am to 11am Saturdays"
}
export const key = s => String(s || '').toLowerCase().replace(/&#39;|['’.]/g, '').replace(/&amp;/g, 'and').replace(/\bsaint\b/g, 'st').replace(/\brd\b/g, 'road').replace(/\bav\b/g, 'avenue').replace(/\bpl\b/g, 'place').replace(/\bgr\b/g, 'grove').replace(/[^a-z0-9]+/g, ' ').trim();
/* the street at the start of "Howard Road by j/w Cowper Road" */
export const first = s => key(String(s || '').replace(/^outside\s+(no\.?\s*\d+\s*)?/i, '').replace(/^.*\(LN\):\s*/, '').split(/\s+(?:at|near|by|between|junction|j\/w|jct|outside|from|under|just|filter|southbound|northbound|no motor vehicles)\b|\s+-|\s+(?:north|south|east|west)(?:\s+(?:side|end))?\s+of\b|\s*\(|,|&(?!#)|\//i)[0]);
/* may she go in to get to a door there? */
export const forAccess = s => /(^|,|\bexcept)\s*access(\s+to\s+(land\s+(or|and)\s+)?premises)?\s*(,|$)/i.test(String(s || '').trim());
/* "north to south" -> [east, north], or null */
export function heading(s){ const v = {north:[0, 1], south:[0, -1], east:[1, 0], west:[-1, 0]}, one = w => { const m = String(w).toLowerCase().match(/north|south|east|west/g); return m && m.reduce((a, k) => [a[0] + v[k][0], a[1] + v[k][1]], [0, 0]) }, m = /^\s*([a-z -]+?)\s+to\s+([a-z -]+?)\s*(,|$|except)/i.exec(String(s || '')), a = m && one(m[1]), b = m && one(m[2]); if(!a || !b) return null; const d = [b[0] - a[0], b[1] - a[1]], L = Math.hypot(...d); return L ? [d[0] / L, d[1] / L] : null }

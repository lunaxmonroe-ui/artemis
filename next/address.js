/* Artemis's address brain. Turns messy text (pasted, or read off a screenshot) into one exact address, by checking every
   guess against real postcodes, street names, house numbers and blocks in the zone, then finds that building on the map.
   Used by index.html; also loads in Node for testing (module.exports). */
(function(root){
'use strict';
const A = {};
let D = null;
const ABBR = {rd:'road', st:'street', str:'street', ave:'avenue', av:'avenue', ln:'lane', cl:'close', cls:'close', gdns:'gardens', gdn:'garden', gns:'gardens', sq:'square', sqr:'square', pl:'place', plc:'place', cres:'crescent', cr:'crescent', cresc:'crescent', ter:'terrace', terr:'terrace', dr:'drive', gr:'grove', gro:'grove', grv:'grove', ct:'court', crt:'court', pk:'park', hl:'hill', wy:'way', mws:'mews', est:'estate', bldgs:'buildings', bldg:'building', hse:'house', ho:'house', mans:'mansions', twr:'tower', saint:'st', upr:'upper', lwr:'lower', nth:'north', sth:'south'};
const words = s => String(s || '').toLowerCase().replace(/[.'’`]/g, '').replace(/&/g, ' and ').split(/[^a-z0-9]+/).filter(Boolean);
const key = s => words(s).map((w, i) => i === 0 && w === 'st' ? 'st' : ABBR[w] || w).join(''); // "St John St" = "stjohnstreet"
const M = (a, b) => Math.hypot((a.lon - b.lon) * Math.cos(a.lat * Math.PI / 180) * 111320, (a.lat - b.lat) * 110540);
const STREETY = /(road|street|lane|avenue|close|grove|gardens?|way|place|terrace|crescent|square|hill|park|rise|mews|walk|row|drive|green|parade|yard|vale|view|approach|court|passage|villas|broadway|wharf|quay|end|gate|circus|path|alley|bank|corner|embankment|estate|buildings)$/;
const BLOCKY = /(house|court|lodge|mansions|tower|towers|point|building|buildings|heights|apartments|wharf|works|studios|villas|block|estate)$/;

/* addr: pack/addr.json. names: every street name on the map (from pack/graph.json). lines(name): that street's shape */
A.load = function(addr, names, lines){
  const street = new Map(), pc = new Map(), blocks = [], bkey = new Map();
  const st = n => { const k = key(n); let s = street.get(k); if(!s) street.set(k, s = {k, name:n, rows:[]}); return s };
  for(const n of names || []) if(/[a-z]{3}/i.test(n)) st(n);
  for(const [n, rows] of Object.entries(addr.streets)){ const s = st(n); for(const [num, lat, lon, p] of rows){ const r = {num:String(num), lat, lon, pc:p < 0 ? '' : addr.pcs[p], street:s.name, k:s.k}; s.rows.push(r); if(r.pc){ if(!pc.has(r.pc)) pc.set(r.pc, []); pc.get(r.pc).push(r) } } }
  for(const [name, lat, lon, p] of addr.blocks){ const b = {name, k:key(name), lat, lon, pc:p < 0 ? '' : addr.pcs[p]}; blocks.push(b); if(b.k.length >= 5){ if(!bkey.has(b.k)) bkey.set(b.k, []); bkey.get(b.k).push(b) } }
  const byLen = new Map(); for(const k of street.keys()){ const l = k.length; if(!byLen.has(l)) byLen.set(l, []); byLen.get(l).push(k) }
  const bLen = new Map(); for(const k of bkey.keys()){ const l = k.length; if(!bLen.has(l)) bLen.set(l, []); bLen.get(l).push(k) }
  // any postcode missing from the official list: the middle of its mapped addresses
  const pcc = {...(addr.pcc || {})}; for(const [p, L] of pc) if(!pcc[p]) pcc[p] = [L.reduce((t, r) => t + r.lat, 0) / L.length, L.reduce((t, r) => t + r.lon, 0) / L.length]; for(const b of blocks) if(b.pc && !pcc[b.pc]) pcc[b.pc] = [b.lat, b.lon];
  D = {street, pc, blocks, bkey, byLen, bLen, pcc, flats:(addr.flats || []).map(([f, lat, lon]) => ({f, lat, lon})), lines:lines || (() => [])};
  return {streets:street.size, postcodes:Object.keys(D.pcc).length, blocks:blocks.length};
};
/* doors you've really delivered to: [{adr:'27C Denmark Grove', lat, lon}], newest first. Beats the map's own position when the
   two are within 25 m, and fills in houses nobody has mapped when the spot is on that street. A few visits are averaged, and one stray reading is outvoted */
A.learn = function(list){ if(!D) return 0; for(const s of D.street.values()) if(s.got){ s.rows = s.rows.filter(r => !r.mine); s.got = s.mine = false }
  const by = new Map(); for(const x of list || []){ const m = String(x.adr || '').match(/^(\d{1,4}[a-z]?)\s+([^,]+)/i); if(!m || !Number.isFinite(x.lat) || !Number.isFinite(x.lon)) continue; const s = D.street.get(key(m[2])); if(!s) continue; const k = m[1].toUpperCase() + '|' + s.k; if(!by.has(k)) by.set(k, {num:m[1].toUpperCase(), s, at:[]}); by.get(k).at.push(x) }
  let n = 0; for(const {num, s, at} of by.values()){ let best = []; for(const a of at.slice(0, 12)){ const g = at.slice(0, 12).filter(b => M(a, b) < 40); if(g.length > best.length) best = g }
    const p = {lat:best.reduce((t, b) => t + b.lat, 0) / best.length, lon:best.reduce((t, b) => t + b.lon, 0) / best.length};
    const known = s.rows.filter(r => !r.mine && A.covers(r.num, num) && M(r, p) < 400).sort((x, y) => (y.num.toUpperCase() === num) - (x.num.toUpperCase() === num) || M(x, p) - M(y, p))[0]; // that very number before a "1-12"
    if(known){ if(M(known, p) > 25) continue; // logged too far from the mapped house: a bad GPS reading, or tapped somewhere else
      s.rows.push({num, lat:p.lat, lon:p.lon, pc:known.pc, street:s.name, k:s.k, mine:true}); s.got = true; n++; continue } // your own door beats the map's
    if(!D.lines(s.name).some(l => l.some((q, i) => i && offLine(p, l[i-1], q) < 45))) continue;
    const e = onStreet(s, bare(num), null, s.rows.filter(r => !r.mine && M(r, p) < 500)); if(e && e.off < 60 && M(e, p) > 150) continue; // the known numbers say it's further along: tapped somewhere else
    s.rows.push({num, lat:p.lat, lon:p.lon, pc:'', street:s.name, k:s.k, mine:true}); s.mine = s.got = true; n++ } return n };
/* does this street name exist in more than one part of town? Hops along its own pieces from one end and sees whether any are left far behind */
const twice = s => { if(s.twice != null) return s.twice; const P = D.lines(s.name).flat().map(q => ({lon:q[0], lat:q[1]})); let left = P.slice(1), todo = P.slice(0, 1); const got = todo.slice();
  while(todo.length){ const p = todo.pop(), rest = []; for(const q of left) if(M(p, q) < 300){ todo.push(q); got.push(q) } else rest.push(q); left = rest } return s.twice = left.some(q => got.every(p => M(p, q) > 1000)) };
/* are these two spots by the same piece of this street, or by two different streets that share a name ("North Road" N7 and N6)? */
const samePiece = (s, a, b) => { let left = D.lines(s.name).flat().map(q => ({lon:q[0], lat:q[1]})); const by = r => p => M(p, a) < r, todo = left.filter(by(300)); left = left.filter(p => !by(300)(p));
  while(todo.length){ const p = todo.pop(); if(M(p, b) < 300) return true; const rest = []; for(const q of left) (M(p, q) < 300 ? todo : rest).push(q); left = rest } return false };
const offLine = (p, a, b) => { const x = (a[0] - p.lon) * 69200, y = (a[1] - p.lat) * 110540, dx = (b[0] - a[0]) * 69200, dy = (b[1] - a[1]) * 110540, q = dx * dx + dy * dy, t = q ? Math.max(0, Math.min(1, -(x * dx + y * dy) / q)) : 0; return Math.hypot(x + t * dx, y + t * dy) };
A._rows = s => D.street.get(key(s)).rows;
/* which side of the road this number is on: 1 = right of the road's own direction (q.brg), -1 = left, 0 = can't tell.
   Goes by the mapped houses nearby with the same odd or even numbers, and only when they agree */
A.sideOf = function(street, num, q){ const s = D && street && D.street.get(key(street)), n = parseInt(num); if(!s || !n || !q) return 0;
  const b = q.brg * Math.PI / 180, ux = Math.sin(b), uy = Math.cos(b); let odd = [0, 0], even = [0, 0];
  for(const r of s.rows){ const k = parseInt(r.num); if(!k || r.mine) continue; const x = (r.lon - q.lon) * 69200, y = (r.lat - q.lat) * 110540, along = Math.abs(x * ux + y * uy), side = x * uy - y * ux; if(along > 110 || Math.abs(side) < 3 || Math.abs(side) > 40) continue; (k % 2 ? odd : even)[side > 0 ? 0 : 1]++ }
  const pick = c => c[0] + c[1] >= 2 && Math.max(...c) / (c[0] + c[1]) >= 0.8 ? (c[0] > c[1] ? 1 : -1) : 0, me = pick(n % 2 ? odd : even), them = pick(n % 2 ? even : odd); return me && them === me ? 0 : me || -them || 0 };
/* nobody mapped the numbers: a postcode's centre is always at a real address in it, so it shows which side of the road those houses are on */
A.sidePc = function(street, pc, q, spot){ const c = D && pc && D.pcc[pc]; if(!c || !q || !spot) return 0; const C = {lat:c[0], lon:c[1], street}, r = spot(C); if(!r || r.d < 5 || r.d > 35 || M(r, q) > 160) return 0;
  const b = r.brg * Math.PI / 180, side = (C.lon - r.lon) * 69200 * Math.cos(b) - (C.lat - r.lat) * 110540 * Math.sin(b), turn = Math.cos((r.brg - q.brg) * Math.PI / 180); return Math.abs(turn) < 0.5 ? 0 : (side > 0) === (turn > 0) ? 1 : -1 };
// The street a place most likely fronts, when nobody gave one: the street of the nearest numbered address.
let nearG = null;
A.streetNear = function(p){ if(!D) return '';
  if(!nearG){ nearG = new Map(); for(const v of D.street.values()) for(const r of v.rows){ if(!r.lat) continue; const c = Math.floor(r.lat * 1000) + ',' + Math.floor(r.lon * 700); (nearG.get(c) || nearG.set(c, []).get(c)).push([r.lat, r.lon, v.name]) } }
  const a = Math.floor(p.lat * 1000), b = Math.floor(p.lon * 700); let best = '', bd = 45;
  for(let i = -1; i < 2; i++) for(let j = -1; j < 2; j++) for(const y of nearG.get((a + i) + ',' + (b + j)) || []){ const d = Math.hypot((y[0] - p.lat) * 110540, (y[1] - p.lon) * 69200); if(d < bd){ bd = d; best = y[2] } }
  return best };
A.ready = () => !!D;
/* where our own list has every number the open map has, so asking the public map servers again can't find more (tools/build-addr.mjs) */
A.inBox = p => !!p && p.lat >= 51.515 && p.lat <= 51.618 && p.lon >= -0.170 && p.lon <= -0.035;
A.has = street => !!(D && street && D.street.has(key(street)));
/* "2 Station Road, N11": half a postcode still says which one. '' if there's none, or a whole postcode */
A.area = function(text, a){ const t = String(text || '').trim(); if(!D || /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/i.test(t)) return ''; const m = t.replace(/[\s,]+(london|uk|united kingdom)\b/gi, '').match(/[\s,]([A-Z]{1,2}\d)([A-Z\d]?)(?:\s+\d)?[\s,.]*$/i); return m ? areaPick(m[1].toUpperCase(), m[2].toUpperCase(), a && fitsStreet(a.street)) : '' };
const areaPts = o => { if(!D.areas){ D.areas = new Map(); for(const p in D.pcc){ const k = p.split(' ')[0]; if(!D.areas.has(k)) D.areas.set(k, []); D.areas.get(k).push({lat:D.pcc[p][0], lon:D.pcc[p][1]}) } } return D.areas.get(o) || [] };
A.inArea = (p, o) => p.pc ? p.pc.split(' ')[0] === o : areaPts(o).some(c => M(c, p) < 200);
A.key = key;
A.flats = () => D ? D.flats : [];
A.inPostcode = p => D && D.pc.get(p) || [];
A.centre = p => { const c = D && D.pcc[p]; if(c) return {lat:c[0], lon:c[1]}; const L = D && D.pc.get(p); return L ? {lat:L.reduce((s, r) => s + r.lat, 0) / L.length, lon:L.reduce((s, r) => s + r.lon, 0) / L.length} : null };

/* edit distance, stopping once it's over the limit; swaps that text readers make (0/o, 1/l/i, 5/s, 8/b, rn/m) count half */
const LOOK = {'0':'o', 'o':'o', '1':'l', 'l':'l', 'i':'l', '5':'s', 's':'s', '8':'b', 'b':'b', '6':'g', 'g':'g', '2':'z', 'z':'z', 'u':'v', 'v':'v', 'e':'c', 'c':'c', 't':'f', 'f':'f'};
function edits(a, b, max){
  if(Math.abs(a.length - b.length) > max) return 99; let prev = Array.from({length:b.length + 1}, (_, i) => i);
  for(let i = 1; i <= a.length; i++){ const cur = [i]; let lo = i; for(let j = 1; j <= b.length; j++){ const same = a[i-1] === b[j-1], near = !same && LOOK[a[i-1]] && LOOK[a[i-1]] === LOOK[b[j-1]];
      cur[j] = Math.min(prev[j] + 1, cur[j-1] + 1, prev[j-1] + (same ? 0 : near ? 0.5 : 1)); if(cur[j] < lo) lo = cur[j] } if(lo > max) return 99; prev = cur }
  return prev[b.length];
}
A.edits = edits;
const fuzzCache = new Map();
function fuzzy(k, idx, id){ // closest real names to a misread one
  if(k.length < 6) return []; const ck = id + k; if(fuzzCache.has(ck)) return fuzzCache.get(ck);
  const max = k.length < 9 ? 1 : k.length < 14 ? 2 : 3, out = [];
  for(let l = k.length - Math.floor(max); l <= k.length + max; l++) for(const c of idx.get(l) || []){ const e = edits(k, c, max); if(e <= max) out.push([c, e]) }
  out.sort((a, b) => a[1] - b[1]); if(fuzzCache.size > 4000) fuzzCache.clear(); fuzzCache.set(ck, out); return out;
}

/* ---------- postcodes: every way a reader garbles them, kept only if the postcode really exists ---------- */
const toD = c => ({O:'0', Q:'0', D:'0', I:'1', L:'1', '|':'1', T:'1', J:'1', Z:'2', S:'5', G:'6', B:'8', A:'4'})[c] || c, toL = c => ({'0':'O', '1':'I', '5':'S', '8':'B', '6':'G', '2':'Z', '4':'A', '|':'I'})[c] || c;
const OUT = /^(EC[1-4][A-Z]?|WC[12][A-Z]?|[NEW]\d{1,2}[A-Z]?|NW\d{1,2}|SW\d{1,2}[A-Z]?|SE\d{1,2}[A-Z]?|[A-Z]{1,2}\d[A-Z\d]?)$/;
function pcFix(out, inn){ // [postcode, how many letters had to be corrected]
  out = out.toUpperCase(); inn = inn.toUpperCase(); if(inn.length !== 3 || out.length < 2 || out.length > 4) return null;
  const tries = new Map(), add = (o, i) => { const p = o + ' ' + i, n = [...(out + inn)].reduce((s, c, j) => s + (c !== (o + i)[j] ? 1 : 0), 0); if(OUT.test(o) && /^\d[ABD-HJLNP-UW-Z]{2}$/.test(i) && !(tries.get(p) <= n)) tries.set(p, n) };
  const i2 = toD(inn[0]) + toL(inn[1]) + toL(inn[2]);
  for(const n of [1, 2]){ if(out.length <= n) continue; const a = [...out.slice(0, n)].map(toL).join(''), r = out.slice(n), all = [...r].map(toD).join(''); add(a + all, i2); if(r.length > 1) add(a + all.slice(0, -1) + toL(r[r.length-1]), i2); add(a + r, i2); if(/Q/.test(r)) add(a + r.replace(/Q/g, '9'), i2) }
  const L = [...tries]; if(!L.length) return null; const real = L.filter(([p]) => D && D.pcc[p]);
  const best = (real.length ? real : L).sort((x, y) => x[1] - y[1])[0]; return {pc:best[0], fixes:best[1], real:!!real.length};
}

/* ---------- reading ---------- */
const SKIP = new Set(['london', 'england', 'uk', 'gb', 'emea', 'united', 'kingdom', 'greater', 'greaterlondon']);
const FLAT = /^(flat|flt|fiat|apt|apartment|unit|studio|room|suite)$/i;
/* a house number, allowing for misread digits: "l2" = 12, "3O" = 30 */
function asNum(t, strict){
  let m = t.match(/^(\d{1,4})([a-z]?)$/i); if(m) return {num:String(+m[1]) + m[2].toUpperCase(), fix:0};
  m = t.match(/^(\d{1,4})[-–](\d{1,4})$/); if(m) return {num:t.replace('–', '-'), fix:0};
  if(strict || t.length > 4 || !/\d/.test(t)) return null;
  const f = [...t.toUpperCase()].map(toD).join(''); m = f.match(/^(\d{1,4})$/); return m ? {num:String(+m[1]), fix:1} : null;
}
A.parse = function(text, typed){ const L = A.parseAll(text, typed); return L[0] || null };
/* what text readers and Uber's maps do to an address, undone: "Woburn PI" = Pl, "366 - 368" and "251/252" = one building, and road signs off the map (E15, A503) aren't postcodes */
/* Russian and Greek letters the iPhone's text reader sometimes puts in an English word or postcode ("ECIR ЗАP" = EC1R 3AP). Only inside a word that has English letters or digits too, or a short one */
const LIKE = {'А':'A', 'В':'B', 'Е':'E', 'К':'K', 'М':'M', 'Н':'H', 'О':'O', 'Р':'P', 'С':'C', 'Т':'T', 'Х':'X', 'У':'Y', 'І':'I', 'Ѕ':'S', 'З':'3', 'а':'a', 'е':'e', 'о':'o', 'р':'p', 'с':'c', 'х':'x', 'у':'y', 'і':'i', 'ѕ':'s', 'з':'3', 'Α':'A', 'Β':'B', 'Ε':'E', 'Ζ':'Z', 'Η':'H', 'Ι':'I', 'Κ':'K', 'Μ':'M', 'Ν':'N', 'Ο':'O', 'Ρ':'P', 'Τ':'T', 'Υ':'Y', 'Χ':'X'};
const latin = A.latin = s => String(s || '').replace(/[^\s,]+/g, w => /[\u0370-\u03ff\u0400-\u04ff]/.test(w) && (/[A-Za-z0-9]/.test(w) || w.length <= 4) && [...w].every(c => !/[\u0370-\u03ff\u0400-\u04ff]/.test(c) || LIKE[c]) ? [...w].map(c => LIKE[c] || c).join('') : w);
const tidy = A.tidy = text => { const L = latin(text).split('\n'); return L.map((l, i) => { if(/^\W*(?:E15|A\d{1,4}(?:\(M\))?|LIMIT)\W*$/.test(l) && !/london\W*$/i.test(L[i-1] || '')) return '';
  return l.replace(/([A-Za-z]{3,}) P[I1|](?=\s*(?:[,.]|$))/g, '$1 Pl').replace(/(^|[\s,])(\d{1,4})\s+[-–]\s+(\d{1,4})(?=\s+[A-Z][a-z])/g, (m, a, x, y) => +y > +x && y - x <= 40 ? `${a}${x}-${y}` : m).replace(/(^|[\s,])(\d{2,4})\/(\d{2,4})(?=\s+[A-Z][a-z])/g, (m, a, x, y) => +x >= 20 && +y > +x && y - x <= 8 ? `${a}${x}-${y}` : m) }).join('\n') };
/* every address that could be in this text, best first: {num, flat, street, block, name, pc, score, line}. typed: she wrote the building's name herself, so it's never swapped for a similar one */
A.parseAll = function(text, typed){
  if(!D) return [];
  const labelled = /\bf[li1]at\s*\/\s*(?:unit\s*\/\s*floor|suite)\b/i.test(text || ''); // Uber's own label for the flat: what's typed there can be all small letters
  text = tidy(text).replace(/\bbuilding name\s*[:;]\s*/gi, '').replace(/\bf[li1]at\s*\/\s*(?:unit\s*\/\s*floor|suite)\s*[:;]?\s*(?:(?:flat|unit|apartment|apt)\s+)?/gi, 'Flat ').replace(/\bstreet number and name\s*[:;]\s*/gi, ''); // the labels on Uber's drop-off screen
  const lines = String(text || '').replace(/[‘’]/g, "'").split(/\n+/).map(l => l.replace(/[|•·®©™_*~]+/g, ' ').trim()).filter(Boolean), toks = [];
  lines.forEach((l, li) => { for(const m of l.matchAll(/[A-Za-z0-9][A-Za-z0-9'.]*(?:[-–][A-Za-z0-9']+)*|[,;:]/g)){ const raw = m[0]; if(/^[,;:]$/.test(raw)){ if(toks.length) toks[toks.length-1].cut = true } else toks.push({raw:raw.replace(/\.+$/, ''), li, cut:false}) } });
  const n = toks.length, pcs = [], out = [];
  // postcodes, joined, split by a space, or wrapped onto the next line
  for(let i = 0; i < n; i++){ const a = toks[i].raw.replace(/[^A-Za-z0-9|]/g, '');
    if(a.length >= 5 && a.length <= 7 && /\d/.test(a)){ const r = pcFix(a.slice(0, -3), a.slice(-3)); if(r && r.fixes <= 1) pcs.push({...r, i, j:i}) }
    if(i + 1 < n && a.length >= 2 && a.length <= 4 && toks[i+1].li - toks[i].li <= 2){ const b = toks[i+1].raw.replace(/[^A-Za-z0-9|]/g, ''); if(b.length === 3 && /[\dOQILSBZGT]/i.test(b[0]) && /^[A-Za-z]/.test(a) ){ const r = pcFix(a, b), dig = /\d/.test(a) || /\d/.test(b); if(r && (dig || (r.real && a + b === (a + b).toUpperCase())) && r.fixes <= (r.real ? 3 : 1)) pcs.push({...r, i, j:i+1}) } } }
  const used = new Set(pcs.flatMap(p => [p.i, p.j]));
  const runs = []; // every run of 1 to 6 words, as a possible street or block
  for(let i = 0; i < n; i++){ let k = ''; for(let j = i; j < Math.min(n, i + 6); j++){ if(used.has(j) || toks[j].li - toks[i].li > 1) break; const w = words(toks[j].raw); if(!w.length || (j > i && SKIP.has(w[0]))) break; k = key(toks.slice(i, j + 1).map(t => t.raw).join(' ')); if(k.length >= 4) runs.push({i, j, k}); if(toks[j].cut) break } }
  const hits = [], bh = [];
  for(const r of runs){
    if(/^\d/.test(r.k) && !/^\d+(st|nd|rd|th)/.test(r.k)) continue;
    if(D.street.has(r.k)) hits.push({...r, s:D.street.get(r.k), e:0}); else if(r.k.length >= 7 && /[a-z]{5}/.test(r.k)) for(const [c, e] of fuzzy(r.k, D.byLen, 's').slice(0, 6)) hits.push({...r, s:D.street.get(c), e});
    if(D.bkey.has(r.k)) bh.push({...r, b:D.bkey.get(r.k), e:0}); else if(!typed && r.k.length >= 9 && BLOCKY.test(r.k)) for(const [c, e] of fuzzy(r.k, D.bLen, 'b').slice(0, 4)) bh.push({...r, b:D.bkey.get(c), e});
  }
  const pcFor = h => { let best = null; for(const p of pcs){ const gap = p.i - h.j, dl = toks[p.i].li - toks[h.j].li; if(gap < 1 || gap > 14 || dl > 3) continue; if(!best || gap < best.gap) best = {...p, gap} } return best };
  const flatNear = (i, j) => { // "Flat 3" before or after the street, or a bare "3/24"
    for(let q = Math.max(0, i - 6); q < Math.min(n - 1, j + 6); q++) if(FLAT.test(toks[q].raw) && Math.abs(toks[q].li - toks[i].li) <= 2 && !(q > i && pcs.some(p => p.i < q && p.i > j))){ const t = toks[q+1].raw; if(/^[A-Za-z]$/.test(t)) return {f:t.toUpperCase(), q:q+1}; if(q + 1 === i - 1 && !toks[q+1].cut && toks[q+1].li === toks[i].li && !/^(flat|flt|fiat)/i.test(toks[q].raw)) {} const v = asNum(t); if(v && !/-/.test(v.num)) return {f:v.num, q:q+1} } return null }; // "Unit 23-39" is a shop's unit, not somebody's flat
  const near = (s, c, r) => s.rows.some(x => M(x, c) < r) || D.lines(s.name).some(l => l.some(q => M({lon:q[0], lat:q[1]}, c) < r));
  const taken = (h, c) => hits.some(x => x.s !== h.s && !x.e && near(x.s, c, 260) && x.i > 0 && asNum(toks[x.i-1].raw, true) && (pcFor(x) || {gap:99}).gap <= 4); // that postcode is written right after another address
  for(const h of hits){
    const fl = flatNear(h.i, h.j); let num = null, at = h.i - 1;
    if(at >= 0 && toks[h.i].li - toks[at].li <= 1 && !(fl && fl.q === at) && !pcs.some(p => p.j === at && p.real && !p.fixes)){ /* never the end of a postcode: "N16 8SL / Nevill Rd" isn't number 851 */ num = asNum(toks[at].raw) ; if(!num && at > 0 && /^[A-Za-z]$/.test(toks[at].raw)){ const v = asNum(toks[at-1].raw, true); if(v && !/[A-Z]$/.test(v.num)){ num = {num:v.num + toks[at].raw.toUpperCase(), fix:0} } } }
    let pc = pcFor(h);
    if(!pc && !num){ const p = pcs.find(p => p.j === h.i - 1 && p.real && !p.fixes && toks[h.i].li - toks[p.j].li === 1 && near(h.s, A.centre(p.pc), 260)); if(p) pc = {...p, gap:1} } // "N16 8SL / Nevill Rd, London": Uber's screen at the door has the postcode above the street
    if(!pc && num){ const one = [...new Set(pcs.filter(p => p.real).map(p => p.pc))], c1 = one.length === 1 && A.centre(one[0]); if(c1 && pcs.some(p => p.pc === one[0] && !p.fixes) && near(h.s, c1, 260) && !h.s.rows.some(r => A.covers(r.num, num.num) && M(r, c1) > 400 && (taken(h, c1) || samePiece(h.s, c1, r)))) pc = {...pcs.find(p => p.pc === one[0]), gap:8, far:true} } // "Street number and name: 25 / north road … Postcode: N7 9PY": the one postcode on the card, further down or above, and right by this street. A house with that number on another street of the same name doesn't matter
    if(pc && num && !(pc.real && near(h.s, A.centre(pc.pc), 700))){ // the postcode doesn't go with this street: was one character misread?
      const alt = h.s.rows.filter(r => r.pc && A.covers(r.num, num.num)).map(r => [r.pc, edits(r.pc.replace(' ', '').toLowerCase(), pc.pc.replace(' ', '').toLowerCase(), 2)]).sort((x, y) => x[1] - y[1])[0]; if(alt && alt[1] <= 1) pc = {...pc, pc:alt[0], real:true, fixes:pc.fixes + 1} }
    if(pc && pc.real && num){ const cc = A.centre(pc.pc), mine = cc ? h.s.rows.filter(r => !r.mine && A.covers(r.num, num.num) && M(r, cc) < 1500 && (M(r, cc) <= 400 || samePiece(h.s, cc, r))) : []; if(mine.length && mine.every(r => M(r, cc) > 400 && r.pc !== pc.pc)) pc = null } // "2 Holloway Road" above a drop-off's "667 Holloway Road, N19 5SE": that postcode is the other end of the street
    const c = pc && A.centre(pc.pc), tail = STREETY.test(h.s.k); let score = 0;
    if(num) score += 4 - num.fix; if(tail) score += 1; score -= h.e * 1.2;
    if(pc){ score += pc.real ? 3 : 1; score -= pc.fixes * 0.3 + Math.max(0, pc.gap - 4) * 0.15; if(c){ if(near(h.s, c, 260)) score += 4; else if(h.s.rows.length || D.lines(h.s.name).length) score -= near(h.s, c, 700) ? 1 : 5 } }
    if(num && h.s.rows.some(r => A.covers(r.num, num.num))) score += 1.5;
    if(!num && !pc) score -= 4; score += Math.min(1.5, h.k.length * 0.06);
    const o = {num:num ? num.num : '', flat:fl ? fl.f : '', street:h.s.name, block:'', pc:pc ? pc.pc : '', score, line:toks[h.i].li, i:h.i, j:h.j, e:h.e}; out.push(o);
    if(pc && pc.far && !fl) for(let q = h.j + 1; q < Math.min(n - 2, h.j + 30); q++){ if(!FLAT.test(toks[q].raw)) continue; const v = asNum(toks[q+1].raw, true); if(!v || /-/.test(v.num)) continue; o.flat = v.num; // the card's own "Flat/Suite: 12 Ashgrove house", further down
      const w = []; for(let e = q + 2; e < Math.min(n, q + 6) && toks[e].li - toks[q].li <= 1 && /^[A-Za-z][A-Za-z'’-]+$/.test(toks[e].raw) && !SKIP.has(toks[e].raw.toLowerCase()); e++){ w.push(toks[e].raw); if(BLOCKY.test(toks[e].raw.toLowerCase()) || toks[e].cut) break }
      if(w.length > 1 && BLOCKY.test(w[w.length-1].toLowerCase())) o.name = w.map(x => x[0].toUpperCase() + x.slice(1)).join(' '); break }
  }
  for(const h of bh){
    const pc = pcFor(h), c = pc && A.centre(pc.pc), ar = c ? '' : pc ? areaPick(pc.pc.split(' ')[0], '') : areaAt(lines, toks[h.i].li), hb = ar ? h.b.filter(x => A.inArea(x, ar)) : h.b; if(!hb.length || (!c && !ar && h.e >= 1)) continue; /* a name that's a letter out, with nothing on the page to say where: asked about, not guessed */ // "12 Ecton House, London, N51" is in N5: never Acton House in E8
    const b = c ? hb.slice().sort((x, y) => M(x, c) - M(y, c))[0] : hb[0]; if(c && M(b, c) > 450) continue; if(!pc && hb.some(x => M(x, hb[0]) > 150)) continue; // two places of that name: asked about. Two points of one building ("Finsbury Court" is on the map twice, 20 m apart) are one
    if(!c && hits.some(x => !x.e && x.i > h.j && x.i - h.j <= 4 && (x.s.rows.length || D.lines(x.s.name).length) && !near(x.s, b, 600))) continue; // a block of that name, but nowhere near the street it's written with
    if(!BLOCKY.test(h.k) && h.k.length < 9) continue;
    if(hits.some(x => !x.e && x.i <= h.i && x.j > h.j)) continue; // "116B Farringdon Rd": the street, never a building called Farringdon
    const fl = flatNear(h.i, h.j), p0 = h.i > 0 && !fl ? asNum(toks[h.i-1].raw, true) : null, p = p0 && !/-/.test(p0.num) ? p0 : null; // "12 Kestrel House" = flat 12
    if(!pc && !ar && !fl && !p && !BLOCKY.test(h.k) && out.some(o => o.num && o.street && o.score >= 4)) continue; // a place's name with nothing of an address round it, beside a real address: a label on Uber's map ("Moorfields Eye Hospital")
    let score = 3.5 - h.e * 1.2 + (pc ? (pc.real ? 4 : 1) : 0) + (fl || p ? 2 : 0) + (BLOCKY.test(h.k) ? 1.5 : -2) + Math.min(1.5, h.k.length * 0.06);
    const st = out.filter(o => o.num && o.j !== h.j && Math.abs(o.i - h.j) <= 6 && o.pc === (pc ? pc.pc : '')).sort((x, y) => y.score - x.score)[0]; if(st) score = Math.max(score, st.score + 0.5);
    out.push({num:st ? st.num : '', flat:fl ? fl.f : p ? p.num : '', street:st ? st.street : '', block:b.name, pc:pc ? pc.pc : b.pc, score, line:toks[h.i].li, i:h.i, j:h.j, e:h.e, at:b});
  }
  // a number and street that isn't on our map at all (new streets, outside the zone), next to a postcode
  for(const p of pcs){ if(out.some(o => o.pc === p.pc && o.score > 6)) continue; let best = null;
    for(let i = Math.max(0, p.i - 12); i < p.i; i++){ const v = asNum(toks[i].raw, true); if(!v || (i > 0 && FLAT.test(toks[i-1].raw))) continue; const w = []; for(let j = i + 1; j < p.i && w.length < 5; j++){ if(SKIP.has(toks[j].raw.toLowerCase()) || !/^[A-Za-z]/.test(toks[j].raw)) break; w.push(toks[j].raw); if(toks[j].cut) break } if(w.length && STREETY.test(key(w.join(' ')))){ best = {num:v.num, street:w.join(' '), i, j:i + w.length}; } }
    if(best){ const fl = flatNear(best.i, best.j); out.push({num:best.num, flat:fl ? fl.f : '', street:best.street, block:'', pc:p.pc, score:5 + (p.real ? 1 : 0), line:toks[best.i].li, i:best.i, j:best.j, e:0, unknown:true}) }
    else out.push({num:'', flat:'', street:'', block:'', pc:p.pc, score:1.5 + (p.real ? 1 : 0) - p.fixes * 0.4, line:toks[p.i].li, i:p.i, j:p.j, e:0}) }
  out.sort((a, b) => b.score - a.score);
  // one per place on the page: overlapping guesses and weaker readings of the same postcode drop out
  const keep = []; for(const o of out) if(o.score > 1 && !keep.some(k => (o.i <= k.j && k.i <= o.j) || (o.pc && o.pc === k.pc && Math.abs(o.line - k.line) <= 2))){
    const k = o.num && o.street && keep.find(k => k.num === o.num && k.street === o.street && (!o.pc || !k.pc || o.pc === k.pc)); if(k){ if(!k.flat && o.flat) k.flat = o.flat; continue } keep.push(o) } // the same house again in the customer's note ("Flat 4b in 52 Arthur road"): one stop, with the flat
  // a building name that isn't on the map is still kept, so you can see it at the door
  for(const o of keep) if(!o.block) for(let q = Math.max(1, o.i - 8); q < Math.min(n, o.i); q++){ if(!BLOCKY.test(toks[q].raw.toLowerCase()) || toks[o.i].li - toks[q].li > 2) continue;
    let b = q; while(b > 0 && q - b < 3 && toks[b-1].li === toks[q].li && !toks[b-1].cut && /^[A-Z][A-Za-z'’-]+$/.test(toks[b-1].raw) && !FLAT.test(toks[b-1].raw)) b--;
    if(b < q && !/^(public|coffee|steak|pizza|tea|ale|curry)$/i.test(toks[q-1].raw)){ o.name = toks.slice(b, q + 1).map(t => t.raw).join(' '); if(!o.flat){ const f = flatNear(b, q), v = !f && !o.num && b > 0 && toks[b-1].li === toks[q].li && asNum(toks[b-1].raw, true); if(f) o.flat = f.f; else if(v && !/-/.test(v.num)) o.flat = v.num } } }
  // "6 Gough Street / Flat 14 Ipswich House": the building named after the flat
  for(const o of keep) if(!o.block && !o.name && o.flat) for(let q = o.j + 1; q < Math.min(n - 2, o.j + 7); q++){ if(!FLAT.test(toks[q].raw) || toks[q+1].raw.toUpperCase() !== String(o.flat).toUpperCase()) continue;
    const w = []; for(let e = q + 2; e < Math.min(n, q + 6) && toks[e].li - toks[q].li <= 1 && (labelled ? /^[A-Za-z][A-Za-z'’-]+$/ : /^[A-Z][A-Za-z'’-]+$/).test(toks[e].raw) && !SKIP.has(toks[e].raw.toLowerCase()); e++){ w.push(toks[e].raw); if(BLOCKY.test(toks[e].raw.toLowerCase())) break } if(w.length > 1 && BLOCKY.test(w[w.length-1].toLowerCase())) o.name = w.map(x => x[0].toUpperCase() + x.slice(1)).join(' '); break }
  // "Flat 15 Didbin House" and nothing else on screen: a building that isn't on the map, with no street or postcode. Kept, so the check card shows it and only the postcode needs adding
  // Also "21 Eton House / London, N51" beside another drop-off on a Trip Guide: there the half postcode under it shows it's an address
  const alone = !keep.length; for(let q = 0; q + 1 < n; q++){ const isF = FLAT.test(toks[q].raw), f0 = isF ? q + 1 : q; if(f0 + 1 >= n || (!isF && q > 0 && toks[q-1].li === toks[q].li)) continue;
    const t = toks[f0].raw, v = asNum(t, true), fl = v && !/-/.test(v.num) ? v.num : isF && /^[A-Za-z]$/.test(t) ? t.toUpperCase() : ''; if(!fl) continue;
    const w = []; for(let e = f0 + 1; e < n && w.length < 4 && toks[e].li - toks[f0].li <= 1; e++){ const r = toks[e].raw; if(!/^[A-Za-z][A-Za-z'’-]+$/.test(r) || SKIP.has(r.toLowerCase())) break; w.push(r); if(BLOCKY.test(r.toLowerCase()) || toks[e].cut) break }
    if(w.length < 2 || !BLOCKY.test(w[w.length-1].toLowerCase()) || !/^[A-Z]/.test(w[0]) || /^(public|coffee|steak|pizza|tea|ale|curry)$/i.test(w[0])) continue;
    const j = f0 + w.length, ar = areaAt(lines, toks[j].li), name = w.map(x => x[0].toUpperCase() + x.slice(1)).join(' ');
    if(!(alone && isF) && (!ar || keep.some(k => (q <= k.j && k.i <= j) || Math.abs(k.line - toks[q].li) <= 1 || (k.name || k.block) === name))) continue;
    keep.push({num:'', flat:fl, street:'', block:'', name, pc:'', area:ar, score:2, line:toks[q].li, i:q, j, e:0}); if(alone && isF) break }
  // "14 Wells Square / London, WC1X 0": Uber cut the postcode short, but half of it still says which area (and that it's an address)
  for(let x = keep.length - 1; x >= 0; x--){ const o = keep[x], f = o.e > 0 && !o.pc && o.street && fitsStreet(o.street), ar = f && areaAt(lines, o.line); if(ar && !f(ar)) keep.splice(x, 1) } // a street read from a near spelling that isn't in the half postcode under it ("Tisbury Court" for Finsbury Court, N7): not that street
  /* "7 Ashby Court / London, N5": spelt exactly like a Court or House somewhere else in London, but not in the half postcode under it. That's a block that isn't on the map, not that far-off street: kept as a named building, so the card asks for the postcode */
  for(const o of keep){ const f = !o.e && !o.pc && !o.name && !o.block && o.num && !/-/.test(o.num) && o.street && BLOCKY.test(key(o.street)) && fitsStreet(o.street), ar = f && areaAt(lines, o.line); if(ar && !f(ar)){ o.name = o.street; o.flat = o.flat || o.num; o.num = ''; o.street = ''; o.area = ar } }
  for(const o of keep) if(!o.pc && o.street){ let ar = areaAt(lines, o.line, fitsStreet(o.street)); if(!ar){ const k = key(o.street); for(let i = o.line + 1; i < lines.length && !ar; i++) if(key(lines[i]).includes(k)) ar = areaAt(lines, i, fitsStreet(o.street)) } /* read more than once: a later look may have got it */ if(ar){ o.area = ar; o.score += 1 } }
  return keep;
};
/* the half postcode on an address's own line or the two below it: "WC1X 0", "WCIX O", "N7". '' if none, or a whole postcode is there */
function areaAt(lines, li, fits){
  for(let k = li; k < Math.min(lines.length, li + 3); k++){ const l = lines[k].replace(/[\s,]+(london|uk|gb|united kingdom|england)\b/gi, '').trim();
    if(/\b[A-Z]{1,2}[0-9IO][A-Z\d]?\s*[0-9O][A-Z]{2}\b/.test(l)) return '';
    const m = l.match(/(?:^|[\s,])([A-Z]{1,2})([0-9IO])([0-9A-Z]?)(?:\s+[0-9O])?[\s,.]*$/); if(!m) continue;
    const o = areaPick(m[1] + m[2].replace('I', '1').replace('O', '0'), m[3], fits); if(o) return o }
  return '' }
/* "N51" or "N19": Uber can run the half postcode's sector digit into the area ("N5 1", "N1 9"). The area the street really is in wins */
function areaPick(head, tail, fits){
  const L = [head + tail]; if(/^\d$/.test(tail)) L.push(head); const real = L.filter(o => OUT.test(o) && areaPts(o).length);
  return (fits && real.find(fits)) || real[0] || '' }
const fitsStreet = name => { const s = name && D.street.get(key(name)); return s ? o => s.rows.some(r => A.inArea(r, o)) || D.lines(s.name).some(l => l.some((q, i) => i % 3 === 0 && A.inArea({lon:q[0], lat:q[1]}, o))) : null };
/* which end the screen files this address under: Uber's lists say "Pick-up +1 order" or "Drop-off · 1 order" above each one. '' if no heading */
const HEAD = /^\W*(?:(pick[\s-]?up|collect(?:ion)?)|(drop[\s-]?off|deliver(?:y)?(?: to)?))\b/i;
/* the "Expected by 18:38" Uber puts under this address's own heading -> '18:38', or '' */
A.byIn = function(text, a){ const L = tidy(text).split(/\n+/).map(l => l.trim()).filter(Boolean), head = l => HEAD.test(l) && !/\bby\b|\bin store\b/i.test(l), at = whereIn(L, a), T = l => { const m = /\bexpected\s*(?:by|at)?\W*([\dOo]{1,2})\s*[:.]\s*([\dOo]{2})\s*([ap])?/i.exec(l); if(!m) return ''; let h = +m[1].replace(/o/gi, '0'); const n = +m[2].replace(/o/gi, '0'); if(m[3]) h = h % 12 + (/p/i.test(m[3]) ? 12 : 0); return h < 24 && n < 60 ? String(h).padStart(2, '0') + ':' + String(n).padStart(2, '0') : '' };
  if(at >= 0) for(let i = at; i >= Math.max(0, at - 8); i--){ const t = T(L[i]); if(t) return t; if(head(L[i])) return '' }
  const all = [...new Set(L.map(T).filter(Boolean))]; return all.length === 1 && L.filter(head).length < 2 ? all[0] : '' }; // one stop on its own screen
const whereIn = (L, a) => { const flat = x => x.toUpperCase().replace(/[^A-Z0-9]/g, ''), st = a.street ? key(a.street) : '', bk = a.block ? key(a.block) : '', pc = a.pc ? flat(a.pc) : '';
  const K = L.map(l => key(l)), num = a.num ? new RegExp('(^|[^0-9])' + String(a.num).replace(/[^0-9A-Za-z-]/g, '').replace('-', '\\s*[-–]\\s*') + '([^0-9]|$)', 'i') : null, first = f => { for(let i = 0; i < L.length; i++) if(f(i)) return i; return -1 };
  const isPc = i => pc && flat(L[i]).replace(/(?<=[A-Z])I(?=\d|[A-Z]?\d)/g, '1').includes(pc);
  for(const f of [i => st && num && K[i].includes(st) && num.test(L[i]), isPc, i => st && K[i].includes(st), i => bk && K[i].includes(bk)]){ const i = first(f); if(i >= 0) return i } return -1 }; // the number and street together first: a street can be on the page twice, and a block can share its name with the area
/* the same test as O.atDoor in offer.js: Uber's screen at the customer's door, by "Meet at door" or "Leave at door" with the customer's message, a flat or a PIN by it */
const atDoor = L => L.some(l => /^\W*(?:(?:meet|leave)(?: it)? at (?:my |the )?door|meet outside|hand it to (?:me|customer))\b/i.test(l)) && L.some(l => /^\W*message from\b|^you'?ve arrived\b|^\W*pin (?:code )?requir|\bflat\/suite\s*:|^additional details\s*:/i.test(l)) && !L.some(l => /^merchant note|\bto verify\b|^\W*pick[\s-]?up\b/i.test(l));
A.roleIn = function(text, a){
  const L = tidy(text).replace(/[‘’]/g, "'").split(/\n+/).map(l => l.trim()).filter(Boolean), at = whereIn(L, a); if(at < 0) return '';
  for(let i = at; i >= Math.max(0, at - 8); i--){ const m = L[i].match(HEAD); if(m && !/\bby\b|\bin store\b/i.test(L[i])) return m[1] ? 'pickup' : 'drop' }
  if(!A.heads(text)) for(let i = at + 1; i < Math.min(L.length, at + 17); i++){ if(/^deliver(?:ing)? to\b/i.test(L[i])) return 'drop'; const m = /^\W*(?:(pick)[\s-]?up|drop[\s-]?off)\s+(?:\d+\s+)?orders?\b/i.exec(L[i]); if(m) return m[1] ? 'pickup' : 'drop' } /* riding to a drop-off: "Deliver to Alex B." under the address */ // one stop's own screen says it underneath: "Drop off 1 order". Never on a list, where the next heading down is the next stop's
  return !A.heads(text) && atDoor(L) ? 'drop' : '' };
/* how many stops Uber's list shows, by their headings with an address under them. More than were read = one was missed */
A.heads = function(text){ const L = tidy(text).split(/\n+/).map(l => l.trim()).filter(Boolean); return L.filter((l, i) => HEAD.test(l) && /\border/i.test(l) && L.slice(i + 1, i + 7).some(x => /^address\b/i.test(x))).length };
/* the addresses worth using, top to bottom: whole ones, and any with a street and postcode under its own heading, even with no house number ("NW1 8EU / Ferdinand Street") */
A.stops = function(best, text){ const top = Math.max(0, ...best.map(a => a.score)), whole = a => (a.pc || (a.area && a.street)) && (a.num || a.block), real = a => !!(a.pc && D && D.pcc[a.pc]), L = [];
  for(const a of best.filter(a => whole(a) && a.score >= top - 6)){ const k = L.findIndex(b => b.num && b.num === a.num && b.street === a.street && (!real(a) || !real(b))); if(k < 0) L.push(a); else { const line = Math.min(a.line, L[k].line); if(real(a) && !real(L[k])) L[k] = a; L[k].line = line } } // the same house read twice, once with the postcode misread
  if(A.heads(text) > 1) for(const a of best) if(!L.includes(a) && !a.block && real(a) && A.roleIn(text, a) && !L.some(b => b.pc === a.pc || Math.abs(b.line - a.line) <= 1 || (a.street && b.street === a.street))){ if(!a.street){ const Z = tidy(text).split(/\n+/).map(l => l.trim()).filter(Boolean), at = whereIn(Z, a), m = /^([A-Z][A-Za-z'’. -]{3,30}?),?\s*London\b/.exec(Z[at+1] || ''); if(m && STREETY.test(key(m[1]))) a.street = m[1].trim() } L.push(a) } // "NW1 8EU / Ferdinand Street, London"
  return L.length ? L.sort((a, b) => a.line - b.line) : best.slice(0, 1) };
/* the street a building's way in is on, when it isn't the address's own: "Entrance on Killick Street" in the customer's note, or the
   street written after a block's name ("Bonington House, Killick Street"). Only a real street that runs right by the building (q) counts. '' if none */
const CUE = /^(entrance|entry|enter|access|door|doors|gate|gates|buzzer|intercom)$/, PREP = /^(on|from|via|off|in|through|along|facing|onto|at)$/, NOT = /^(not|no|dont|isnt|never|avoid|closed|locked|blocked|opposite|wrong)$/;
A.viaStreet = function(text, a, q){
  if(!D || !a || !q || q.ambiguous || q.how === 'postcode' || !Number.isFinite(q.lat)) return '';
  const own = key(a.street), by = (k, r) => { const s = k.length >= 7 && k !== own && D.street.get(k); return s && D.lines(s.name).some(l => l.some((p, i) => i && offLine(q, l[i-1], p) < r)) ? s.name : '' };
  const L = String(text || '').replace(/[‘’]/g, "'").split(/\n+/).map(l => l.trim()).filter(Boolean), found = new Set();
  L.forEach((l, li) => { const first = words(l).length, w = words(l + ' ' + (L[li+1] || '')); // a note can wrap onto the next line
    w.forEach((c, i) => { if(!CUE.test(c) || i >= first || w.slice(Math.max(0, i - 4), i).some(x => NOT.test(x))) return;
      for(let j = i + 1; j < Math.min(w.length, i + 8); j++){ if(NOT.test(w[j])) break; if(!PREP.test(w[j])) continue; const b = w[j+1] === 'the' ? j + 2 : j + 1; for(let n = 5; n > 1; n--){ const s = b + n <= w.length && by(key(w.slice(b, b + n).join(' ')), 130); if(s){ found.add(s); return } } }
      for(let n = 5; n > 1; n--){ const e = w[i-1] === 'side' ? i - 1 : i, s = e - n >= 0 && !w.slice(Math.max(0, e - n - 4), e - n).some(x => NOT.test(x)) && by(key(w.slice(e - n, e).join(' ')), 130); if(s){ found.add(s); return } } }) }); // "the Killick Street entrance"
  if(found.size) return found.size === 1 ? [...found][0] : ''; // two different streets: no telling which
  if(!a.block || a.street) return '';
  const bk = key(a.block), at = L.findIndex(l => key(l).includes(bk)); if(at < 0) return '';
  for(const l of [L[at], L[at+1] || '']) for(const part of l.split(/[,;]/)){ const s = by(key(part.replace(/^\s*\d+[a-z]?(\s*-\s*\d+[a-z]?)?\s+/i, '')), 90); if(s) return s }
  return '' };
A.text = a => [a.flat && 'Flat ' + a.flat, a.block || a.name, a.num && a.street ? a.num + ' ' + a.street : a.block ? '' : a.street, a.pc || a.area].filter(Boolean).join(', ');

/* does "12", "12-16", "12;14" or "1-9" (a mapped label) cover this number? Ranges with both ends odd or both even are one side of the street */
A.covers = function(label, num){
  const n = parseInt(num, 10), want = String(num).toLowerCase().replace(/\s/g, '');
  return String(label).toLowerCase().split(/[;,]/).some(part => { const p = part.replace(/\s/g, ''); if(p === want) return true;
    const m = p.match(/^(\d+)[a-z]?[-–](\d+)[a-z]?$/); return !!m && n >= +m[1] && n <= +m[2] && !(m[1] % 2 === m[2] % 2 && n % 2 !== m[1] % 2) });
};
const bare = x => { const m = String(x).match(/^(\d+)/); return m ? +m[1] : 0 }, single = x => /^\d+[a-z]?$/i.test(String(x).trim());

/* ---------- where it is: {lat, lon, how:'exact'|'building'|'block'|'between'|'street'|'postcode', off: likely error in metres} ---------- */
A.locate = function(a, here){
  if(!D) return null; const c = a.pc ? A.centre(a.pc) : null;
  if(a.block){ const L = (D.bkey.get(key(a.block)) || []).filter(b => !c || b.pc === a.pc || M(b, c) < 450); if(L.length && (c || L.every(b => M(b, L[0]) < 300))){ const b = L.sort((x, y) => (y.pc === a.pc) - (x.pc === a.pc) || (c ? M(x, c) - M(y, c) : 0))[0]; return {lat:b.lat, lon:b.lon, how:'block', off:15, pc:a.pc || b.pc} } }
  const s = a.street && D.street.get(key(a.street));
  if(s && a.num){
    const inA = !c && a.area ? s.rows.filter(r => A.inArea(r, a.area)) : null;
    if(inA && !inA.length){ // no number known there: the stretch of the street that's in that area, if it's short enough to be any use
      const P = D.lines(s.name).flat().map(q => ({lon:q[0], lat:q[1]})).filter(p => A.inArea(p, a.area)); if(!P.length) return null; const m = P.reduce((b, p) => { const w = Math.max(...P.map(q => M(p, q))); return !b || w < b.w ? {p, w} : b }, null); if(m.w > 250) return null;
      const e = onStreet(s, 0, m.p, []); return e && {...e, off:Math.max(e.off, Math.round(m.w)), pc:''} }
    if(!c && !inA && s.mine && twice(s)) return {ambiguous:true}; // one drop on a Station Road doesn't mean every Station Road is that one
    let rows = (inA || s.rows).map(r => ({...r, d:c ? M(r, c) : 0})).filter(r => !c || r.pc === a.pc || r.d < (r.pc ? 260 : 500));
    if(!c && rows.length && rows.some(r => M(r, rows[0]) > 1500)){ if(!here) return {ambiguous:true}; // same street name in two boroughs and no postcode
      const q = rows.filter(r => A.covers(r.num, a.num)); if(q.length > 1 && q.some(r => M(r, q[0]) > 1500)) return {ambiguous:true}; if(q.length) rows = rows.filter(r => M(r, q[0]) < 1500); else return {ambiguous:true} }
    const rank = (x, y) => (y.pc === a.pc) - (x.pc === a.pc) || x.d - y.d, n = bare(a.num);
    const ex = rows.filter(r => r.num.toLowerCase() === a.num.toLowerCase()).sort((x, y) => (a.pc && !!x.pc && !!y.pc ? (y.pc === a.pc) - (x.pc === a.pc) : 0) || !!y.mine - !!x.mine || rank(x, y))[0]; if(ex) return {lat:ex.lat, lon:ex.lon, how:'exact', off:ex.mine ? 12 : 6, mine:!!ex.mine, pc:a.pc || ex.pc};
    const same = rows.filter(r => single(r.num) && bare(r.num) === n).sort(rank)[0]; if(same) return {lat:same.lat, lon:same.lon, how:'building', off:15, like:same.num.toUpperCase(), pc:a.pc || same.pc}; // 31 or 31A for 31C: close, but not the same door, and it says so
    const between = () => { // neighbours either side, on the same side of the street
      const side = rows.filter(r => single(r.num) && bare(r.num) % 2 === n % 2).map(r => ({...r, h:bare(r.num)})).sort((x, y) => x.h - y.h); let best = null;
      for(const lo of side) if(lo.h < n) for(const hi of side) if(hi.h > n && hi.h - lo.h <= 24 && M(lo, hi) < 40 + (hi.h - lo.h) * 9 && (!best || hi.h - lo.h < best.w)) best = {lo, hi, w:hi.h - lo.h};
      if(best){ const t = (n - best.lo.h) / best.w; return {lat:best.lo.lat + (best.hi.lat - best.lo.lat) * t, lon:best.lo.lon + (best.hi.lon - best.lo.lon) * t, how:'between', off:Math.max(8, Math.round(M(best.lo, best.hi) / 5)), est:`between ${best.lo.num} and ${best.hi.num}`, pc:a.pc || best.lo.pc} } return null };
    const b = between(); if(b && b.off <= 15) return b;
    const rg = rows.filter(r => A.covers(r.num, a.num)).sort(rank)[0]; if(rg) return {lat:rg.lat, lon:rg.lon, how:'building', off:15, pc:a.pc || rg.pc};
    if(b) return b;
    const e = onStreet(s, n, c, rows); if(e) return {...byPostcode(countTo(s, n, c, rows, e) || e, c, s), pc:a.pc};
    if(!c && !rows.length && !s.rows.length){ // no numbers mapped and no postcode: only a short street that exists once is any use
      const P = D.lines(s.name).flat().map(q => ({lon:q[0], lat:q[1]})); if(P.length){ const m = P.reduce((b, p) => { const w = Math.max(...P.map(q => M(p, q))); return !b || w < b.w ? {p, w} : b }, null);
        if(m.w <= 200){ const f = onStreet(s, 0, m.p, []); if(f) return {...f, off:Math.max(f.off, Math.round(m.w)), est:'nearest part of the street', pc:''} } } }
  }
  if(s && !a.num && c){ const e = onStreet(s, 0, c, []); if(e) return M(e, c) < 120 ? {...e, lat:c.lat, lon:c.lon, off:50, est:'around the postcode', pc:a.pc} : {...e, pc:a.pc} } // no house number: the postcode says which building better than the road does (a block set back from it)
  return c ? {lat:c.lat, lon:c.lon, how:'postcode', off:60, pc:a.pc} : null;
};
/* a guess that slid well away from the postcode, with no number known by the postcode to back it up: the postcode's centre is the better clue */
const SLID = 70, BACKED = 40;
const byPostcode = (e, c, s) => c && M(e, c) > SLID && !s.rows.some(r => bare(r.num) && M(r, c) < BACKED) ? {lat:c.lat, lon:c.lon, how:'street', off:60, est:'around the postcode'} : e;
/* what a half-typed address could be, for the list under the search box: {a, q} each, nearest first. "27 denm" finds 27 Denmark Grove,
   and a street name found in several places gives one of each instead of asking */
A.options = function(text, here, max = 5){
  if(!D) return []; const out = [], add = (a, q) => { if(!q || q.ambiguous || q.how === 'postcode' || out.some(o => M(o.q, q) < 40)) return; out.push({a, q}) };
  const a = A.parse(text), ar = A.area(text); if(a && !a.pc) a.area = ar; const full = a && ((a.num && a.street) || a.block), q = full && A.locate(a); if(q && !q.ambiguous){ add(a, q); return out }
  const m = String(text).trim().match(/^(?:(?:flat|apt|apartment|unit)\s*(\w{1,4})[\s,]+)?(\d{1,4}[a-z]?)[\s,]+([a-z].{2,})$/i); if(!m) return out;
  const num = m[2].toUpperCase(), k = full && a.street ? key(a.street) : key(m[3].split(',')[0]); if(k.length < 4) return out;
  for(const s of D.street.values()){ if(full ? s.k !== k : !s.k.startsWith(k)) continue;
    const L = s.rows.filter(r => A.covers(r.num, num) && (!ar || A.inArea(r, ar))).sort((x, y) => (y.num.toUpperCase() === num) - (x.num.toUpperCase() === num) || !!y.mine - !!x.mine), got = [];
    for(const r of L){ if(got.some(g => M(g, r) < 300)) continue; got.push(r); const ex = r.num.toUpperCase() === num; add({num, flat:m[1] || '', street:s.name, block:'', name:'', pc:r.pc}, {lat:r.lat, lon:r.lon, how:ex ? 'exact' : 'building', off:ex ? r.mine ? 12 : 6 : 15, mine:!!r.mine, pc:r.pc}) } 
    if(full && !got.length){ const g = []; for(const r of s.rows.slice().sort((x, y) => Math.abs(bare(x.num) - bare(num)) - Math.abs(bare(y.num) - bare(num)))){ if(g.some(x => M(x, r) < 1500)) continue; g.push(r); // that number isn't mapped on any of them: one of each street, so the right one can be picked
      const e = onStreet(s, bare(num), null, s.rows.filter(x => M(x, r) < 1500).sort((x, y) => Math.abs(bare(x.num) - bare(num)) - Math.abs(bare(y.num) - bare(num)))); if(e) add({num, flat:m[1] || '', street:s.name, block:'', name:'', pc:''}, {...e, by:r.pc}) } } }
  return (here ? out.sort((x, y) => M(x.q, here) - M(y.q, here)) : out).slice(0, max);
};
/* number not mapped: slide along the street to where the number should be. Two clues, weighed together: the postcode's centre
   (a postcode is about 15 doors), and how many doors away the numbers we do know are, measured along the road itself */
// metres of road per house number, both sides counted (7 m of terrace is two numbers); how far, in metres, a door usually is from its postcode's centre; how much a known number counts against that
const STEP_M = 3.6, SIG = 45, KW = 0.8;
function onStreet(s, n, c, rows){
  const L = D.lines(s.name); if(!L.length) return null; const ref = c || rows.slice().sort((x, y) => Math.abs(bare(x.num) - n) - Math.abs(bare(y.num) - n))[0]; if(!ref) return null;
  const k = Math.cos(ref.lat * Math.PI / 180) * 111320, K = 110540, xy = p => [(p.lon - ref.lon) * k, (p.lat - ref.lat) * K];
  // the street as joined-up pieces, only the stretch round here (the same name can exist twice in town)
  const id = new Map(), P = [], E = [], node = q => { const h = q[0] + ',' + q[1]; if(!id.has(h)){ id.set(h, P.length); P.push(xy({lon:q[0], lat:q[1]})); E.push([]) } return id.get(h) }, seg = [];
  for(const l of L) for(let i = 0; i < l.length - 1; i++){ const a = xy({lon:l[i][0], lat:l[i][1]}); if(Math.hypot(a[0], a[1]) > 1500) continue; const u = node(l[i]), v = node(l[i+1]), w = Math.hypot(P[u][0] - P[v][0], P[u][1] - P[v][1]); if(!w) continue; E[u].push([v, w]); E[v].push([u, w]); seg.push([u, v, w]) }
  const snap = (x, y) => { let b = null; for(const [u, v, w] of seg){ const dx = P[v][0] - P[u][0], dy = P[v][1] - P[u][1], t = Math.max(0, Math.min(1, ((x - P[u][0]) * dx + (y - P[u][1]) * dy) / (w * w))), X = P[u][0] + t * dx, Y = P[u][1] + t * dy, d = Math.hypot(x - X, y - Y); if(!b || d < b.d) b = {u, v, w, t, d, x:X, y:Y, side:Math.sign((x - X) * dy - (y - Y) * dx)} } return b };
  const home = snap(...xy(ref)); if(!home || home.d > 400) return null;
  const from = q => { const g = new Array(P.length).fill(Infinity), todo = [[q.t * q.w, q.u], [(1 - q.t) * q.w, q.v]]; while(todo.length){ let m = 0; for(let i = 1; i < todo.length; i++) if(todo[i][0] < todo[m][0]) m = i; const [d, u] = todo.splice(m, 1)[0]; if(d >= g[u]) continue; g[u] = d; for(const [v, w] of E[u]) if(d + w < g[v]) todo.push([d + w, v]) } return g };
  // the known numbers nearest to this one; "11,13,15" counts as 13
  const known = !n ? [] : rows.map(r => { const m = String(r.num).match(/\d+/g) || [], h = m.length && /^\d/.test(r.num) ? (+m[0] + +m[m.length-1]) / 2 : 0; return {r, h, gap:Math.abs(h - n)} }).filter(x => x.h && x.gap <= 60 && M(x.r, ref) < 500).sort((x, y) => x.gap - y.gap).slice(0, 8)
    .map(x => ({...x, q:snap(...xy(x.r))})).filter(x => x.q.d < 45).map(x => ({...x, g:from(x.q)}));
  const cost = (sg, t) => { const [u, v, w] = sg, x = P[u][0] + t * (P[v][0] - P[u][0]), y = P[u][1] + t * (P[v][1] - P[u][1]); let z = c ? (x * x + y * y) / (2 * SIG * SIG) : 0;
    for(const o of known){ const g = o.q.u === u && o.q.v === v ? Math.abs(o.q.t - t) * w : Math.min(o.g[u] + t * w, o.g[v] + (1 - t) * w), sd = 12 + o.gap * 1.1, e = (g - o.gap * STEP_M) / sd; z += Math.min(4, e * e / 2) * KW } return z };
  let best = {z:cost([home.u, home.v, home.w], home.t), sg:[home.u, home.v, home.w], t:home.t};
  if(known.length) for(const sg of seg){ const m = Math.max(1, Math.ceil(sg[2] / 4)); for(let i = 0; i <= m; i++){ const z = cost(sg, i / m); if(z < best.z - 1e-9) best = {z, sg, t:i / m} } }
  const [u, v, w] = best.sg, dx = P[v][0] - P[u][0], dy = P[v][1] - P[u][1], X = P[u][0] + best.t * dx, Y = P[u][1] + best.t * dy;
  // which side of the road: where the known odd or even numbers are, or else the side the postcode's own centre is on
  let side = 0; for(const o of known){ if(o.q.d < 3 || !single(o.r.num) || o.r.mine) continue; const ux = P[o.q.v][0] - P[o.q.u][0], uy = P[o.q.v][1] - P[o.q.u][1], same = Math.sign(ux * dx + uy * dy) || 1; side += o.q.side * same * (o.h % 2 === n % 2 ? 1 : -1) }
  if(!side && c && home.d > 4 && home.d < 35){ const ux = P[home.v][0] - P[home.u][0], uy = P[home.v][1] - P[home.u][1]; side = home.side * (Math.sign(ux * dx + uy * dy) || 1) }
  const off = side ? 11 * Math.sign(side) : 0, x = X + dy / w * off, y = Y - dx / w * off, near = known[0];
  return {lat:ref.lat + y / K, lon:ref.lon + x / k, how:'street', off:near && near.gap <= 20 ? Math.round(40 + near.gap * 2) : Math.round(70 + home.d / 3), est:near && near.gap <= 20 ? `a few doors from ${near.r.num}` : 'nearest part of the street'};
}
/* ---------- counting doors ----------
   Ordnance Survey's open list has a point on every address, but not which number it is. With some numbers on the street known, count the
   doors from them, on the right side, to the one that isn't. Tried on known houses hidden from it, with one run of 5 numbers known on the
   street: usually 8 m out, was 18. It steps aside (the estimate stays as it was) with no numbers known, where nearly all are, or when the count disagrees with them */
let UP = null; const GAP = 2, FULL = 0.25, FIT = 0.25; // tuned on hidden houses: how close a known number makes counting pointless, how much of the stretch may already be mapped, how well the count must agree with the numbers we know
/* only the other side's numbers known (Tollington Way, 28 Dec: only even ones mapped, an odd one ~75 m out): count this side's doors from the point opposite them; 1 is opposite 2. At least 2 of them, and a close fit.
   Tried on known houses hidden from it, only the other side's numbers left: median 21 to 18 m, 9 in 10 within 55 m (was 60), better 2 for every 1 worse. With one number known it didn't help, so it isn't used */
const CROSS = {on:true, min:2, a:3, b:0.4, fit:0.1}; A._cross = CROSS;
A.points = d => { UP = d && d.streets || null; return UP ? Object.keys(UP).length : 0 };
function countTo(s, n, c, rows, est){
  const raw = UP && Object.hasOwn(UP, s.k) && UP[s.k]; if(!raw || !n) return null; const near = rows.filter(r => single(r.num) && bare(r.num) !== n && M(r, est) < 500); if(!near.length) return null;
  const pts = []; for(let i = 0, u = 0, v = 0; i < raw.length; i += 2) pts.push({lat:51 + (u += raw[i]) / 1e6, lon:(v += raw[i+1]) / 1e6});
  const k = Math.cos(est.lat * Math.PI / 180) * 111320, xy = p => [(p.lon - est.lon) * k, (p.lat - est.lat) * 110540], id = new Map(), P = [], E = [], seg = [];
  const node = q => { const h = q[0] + ',' + q[1]; if(!id.has(h)){ id.set(h, P.length); P.push(xy({lon:q[0], lat:q[1]})); E.push([]) } return id.get(h) };
  for(const l of D.lines(s.name)) for(let i = 1; i < l.length; i++){ if(Math.hypot(...xy({lon:l[i][0], lat:l[i][1]})) > 900) continue; const u = node(l[i-1]), v = node(l[i]), w = Math.hypot(P[u][0] - P[v][0], P[u][1] - P[v][1]); if(!w) continue; E[u].push([v, w]); E[v].push([u, w]); seg.push([u, v, w]) }
  if(!seg.length) return null;
  const snap = ([x, y]) => { let b = null; for(const [u, v, w] of seg){ const dx = P[v][0] - P[u][0], dy = P[v][1] - P[u][1], t = Math.max(0, Math.min(1, ((x - P[u][0]) * dx + (y - P[u][1]) * dy) / (w * w))), X = x - P[u][0] - t * dx, Y = y - P[u][1] - t * dy, d = Math.hypot(X, Y); if(!b || d < b.d) b = {u, v, w, t, d, side:Math.sign(X * dy - Y * dx)} } return b };
  const walk = from => { const g = new Array(P.length).fill(Infinity), todo = [[0, from]]; while(todo.length){ let m = 0; for(let i = 1; i < todo.length; i++) if(todo[i][0] < todo[m][0]) m = i; const [d, u] = todo.splice(m, 1)[0]; if(d >= g[u]) continue; g[u] = d; for(const [v, w] of E[u]) if(d + w < g[v]) todo.push([d + w, v]) } return g };
  const h = snap([0, 0]), g0 = walk(h.u); let end = h.u; g0.forEach((d, i) => { if(d < Infinity && d > g0[end]) end = i }); const g = walk(end); // metres along the street from its far end
  const at = p => { const q = snap(xy(p)), a = g[q.u], b = g[q.v]; return a === Infinity || q.d > 40 ? null : {p, d:q.d, pos:Math.min(a + q.t * q.w, b + (1 - q.t) * q.w), side:a <= b ? q.side : -q.side} };
  const known = near.map(r => { const x = at(r); return x && {...x, h:bare(r.num), num:r.num} }).filter(Boolean); let sd = 0; for(const o of known) if(o.d > 3) sd += o.side * (o.h % 2 === n % 2 ? 1 : -1) / (1 + Math.abs(o.h - n) / 20); sd = Math.sign(sd);
  let same = known.filter(o => o.h % 2 === n % 2 && (!sd || o.side === sd)).sort((a, b) => Math.abs(a.h - n) - Math.abs(b.h - n)).slice(0, 6), cross = false;
  if(!same.length && sd && CROSS.on){ same = known.filter(o => o.h % 2 !== n % 2 && o.side === -sd).sort((a, b) => Math.abs(a.h - n) - Math.abs(b.h - n)).slice(0, 6); cross = same.length >= CROSS.min }
  if(!same.length || (!cross && (Math.abs(same[0].h - n) <= GAP || same[0].h % 2 !== n % 2))) return null; // right by a number we know: the estimate is already as good
  const by = pts.filter(p => M(p, est) < 150); if(by.filter(p => near.some(r => M(r, p) < 6)).length > by.length * FULL) return null; // nearly all mapped, and still not this one: the numbers do something odd here, so counting would mislead
  const S = pts.filter(p => M(p, est) < 500).map(at).filter(x => x && (!sd || x.side === sd)), e0 = at(est); if(!e0) return null; let best = null;
  for(const x of S){ if(known.some(o => M(o.p, x.p) < 4)) continue; let z = (c ? M(x.p, c) ** 2 / (2 * SIG * SIG) : 0) + Math.abs(x.pos - e0.pos) / 60, miss = 0;
    for(const o of same){ const lo = Math.min(o.pos, x.pos) + 1.5, hi = Math.max(o.pos, x.pos) - 1.5; let doors = 1; for(const y of S) if(y !== x && y.pos > lo && y.pos < hi && M(y.p, o.p) > 4) doors++; const want = (Math.abs(o.h - n) + (cross ? 1 : 0)) / 2, e = (doors - want) / (cross ? CROSS.a + want * CROSS.b : 0.8 + want * 0.12); const m = Math.min(4, e * e / 2); z += m; miss += m }
    for(let i = 0; i < same.length; i++) for(let j = i + 1; j < same.length; j++){ const a = same[i], b = same[j]; if(a.h === b.h || Math.abs(a.pos - b.pos) < 3) continue; const up = (b.pos - a.pos) * (b.h - a.h) > 0 ? 1 : -1; for(const o of [a, b]) if((x.pos - o.pos) * (n - o.h) * up < 0) { z += 3 / same.length; miss += 3 / same.length } } // numbers keep running the same way
    if(!best || z < best.z) best = {z, miss:miss / same.length, p:x.p} }
  return best && best.miss <= (cross ? CROSS.fit : FIT) && {...est, lat:best.p.lat, lon:best.p.lon, off:cross ? 40 : 30, est:`counted along from ${same[0].num}${cross ? ' across the road' : ''}`, counted:true, ...(cross ? {cross:true} : {})} }
if(typeof module !== 'undefined' && module.exports) module.exports = A; else root.ArtemisAddress = A;
})(typeof window !== 'undefined' ? window : globalThis);

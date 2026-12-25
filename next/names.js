/* Finds restaurants, takeaways and shops by name. Words in any order, small typos, and a street, area or postcode after the
   name ("McDonald's - Holloway Road"). Used by index.html and tools/build-food.mjs; also loads in Node for testing. */
(function(root){
'use strict';
const N = {}, AD = typeof module !== 'undefined' && module.exports ? require('./address.js') : root.ArtemisAddress;
const plain = v => String(v || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ');
/* apostrophes and punctuation don't matter: "McDonald’s", "mcdonalds" and "McDonald's" all match */
N.key = v => plain(v).replace(/[^a-z0-9]+/g, '');
N.words = v => plain(v).replace(/['’‘`´.]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
const NOISE = new Set(['the', 'and', 'of', 'at', 'in', 'on', 'by', 'a', 'ltd', 'limited', 'uk', 'london']);
// words people add that often aren't in the shop's own name ("dominos pizza" is mapped as "Domino's")
const EXTRA = new Set(['restaurant', 'takeaway', 'pizza', 'burger', 'burgers', 'chicken', 'kebab', 'kebabs', 'cafe', 'coffee', 'kitchen', 'grill', 'bar', 'pub', 'food', 'shop', 'store', 'supermarket', 'express', 'delivery', 'shell', 'bp', 'esso', 'texaco']); // the last four: "Shell Little Waitrose" is the Little Waitrose at the petrol station
// middles of the areas she works in, so "nandos camden" needs no signal. A result within 1.5 km counts
const AREAS = {archway:[51.5653, -0.1349], angel:[51.5322, -0.1058], islington:[51.5380, -0.1030], camden:[51.5390, -0.1426], camdentown:[51.5390, -0.1426], kentishtown:[51.5503, -0.1404], tufnellpark:[51.5567, -0.1382], holloway:[51.5540, -0.1165], finsburypark:[51.5642, -0.1065], highbury:[51.5520, -0.0970], stokenewington:[51.5617, -0.0738], crouchend:[51.5790, -0.1230], hornsey:[51.5870, -0.1180], muswellhill:[51.5900, -0.1430], highgate:[51.5710, -0.1460], woodgreen:[51.5970, -0.1100], boundsgreen:[51.6070, -0.1240], newsouthgate:[51.6140, -0.1430], dalston:[51.5460, -0.0750], kingscross:[51.5300, -0.1230], shoreditch:[51.5265, -0.0780], hackney:[51.5450, -0.0550], farringdon:[51.5200, -0.1050], tottenham:[51.5880, -0.0720]};
const M = (a, b) => Math.hypot((a.lon - b.lon) * 69200, (a.lat - b.lat) * 110540);

/* rows of pack/names.json or pack/food.json, ready to search */
N.index = rows => rows.map(x => ({x, k:N.key(x[0]), kb:N.key(x[1])}));
const wordsOf = n => n.w || (n.w = [N.words(n.x[0]), N.words(n.x[1])]);

const streetOf = n => n.s ?? (n.s = n.x[5] ? AD.key(n.x[5]) : '');
const same = (q, w, typo) => q === w || (q.length >= 3 && /\D/.test(q) && w.startsWith(q)) || (typo && q.length >= 5 && w.length >= 4 && !/\d/.test(q) && AD.edits(q, w, q.length < 8 ? 1 : 2) <= (q.length < 8 ? 1 : 2));
/* does this place go by that name? how: 0 = every word you typed, or all but a "pizza" on the end, 1 = a word like "burger" at the front may be missing too, 2 = small typos */
function hit(n, q, k, how){
  if(!q.length) return false; const typo = how > 1;
  if(k.length <= 3) return wordsOf(n).some(w => w.includes(k)); // "pho" is not every phone shop
  if(n.k.includes(k) || (n.kb && n.kb.includes(k))) return true;
  return wordsOf(n).some(w => { if(!w.length) return false; const left = q.filter(t => !w.some(x => same(t, x, typo))); if(!left.length) return true;
    return (how > 0 || left.every((t, i) => t === q[q.length - left.length + i])) && left.length < q.length && left.every(t => EXTRA.has(t)) && w.every(x => NOISE.has(x) || q.some(t => same(t, x, typo))) && w.some(x => !NOISE.has(x) && !EXTRA.has(x)) }); // all of "Domino's" is in "dominos pizza"
}
/* "name, then where": the ways to read the last words as a street, an area or a postcode. at(p) = metres from there, r = how near counts as there */
function places(text, q, L, o){
  const out = [], up = String(text).toUpperCase(), pc = up.match(/\b([A-Z]{1,2}\d[A-Z\d]?)\s*(\d[A-Z]{2})\b/), near = (c, r, len, more) => out.push({q:q.slice(0, q.length - len), r, at:p => M(p, c), ...more});
  if(pc && o.centre){ const c = o.centre(pc[1] + ' ' + pc[2]), len = q.slice(-2).join('') === (pc[1] + pc[2]).toLowerCase() ? 2 : 1; if(c && q.slice(-len).join('') === (pc[1] + pc[2]).toLowerCase()) near(c, 350, len); if(out.length) return out }
  const oc = q[q.length-1]; // "starbucks n1": the shops with that postcode, and unlabelled ones close to the middle of them
  if(q.length > 1 && /^[a-z]{1,2}\d[a-z\d]?$/.test(oc)){ const z = oc.toUpperCase() + ' ', R = L.filter(n => String(n.x[6]).startsWith(z)); if(R.length) near({lat:R.reduce((t, n) => t + n.x[2], 0) / R.length, lon:R.reduce((t, n) => t + n.x[3], 0) / R.length}, 1000, 1, {on:n => n.x[6] ? String(n.x[6]).startsWith(z) : null}) }
  for(let len = Math.min(4, q.length - 1); len > 0; len--){ const tail = q.slice(-len), a = AREAS[tail.join('')];
    if(a){ near({lat:a[0], lon:a[1]}, 1500, len); continue }
    if(len > 1 || tail[0].length > 5){ let st = AD.key(tail.join(' ')), S = o.lines && o.lines(tail.join(' ')) || [], P = S.length ? S.flat() : L.filter(n => streetOf(n) === st).map(n => [n.x[3], n.x[2]]); if(!P.length && len > 1 && o.lines){ S = o.lines(tail.join(' ') + ' road') || []; if(S.length){ st = AD.key(tail.join(' ') + ' road'); P = S.flat() } } /* "McDonald's - Seven Sisters" is the one on Seven Sisters Road */ // a street past the edge of the street map: go by the shops on it
      if(P.length){ const w = {r:180, street:st, at:p => { let b = 1e9; for(const c of P) b = Math.min(b, M(p, {lon:c[0], lat:c[1]})); return b }};
      const name = q.slice(0, -len), num = name[name.length-1]; out.push({...w, q:name}); if(name.length > 1 && /^\d{1,4}[a-z]?$/.test(num)) out.push({...w, q:name.slice(0, -1), num}) } } } // "KFC, 12 Holloway Road"
  return out;
}
/* rows whose name matches, best first: the branch on the street or in the area that was named, else the nearest. o: {from:{lat,lon}, lines:street name -> its shape,
   centre:postcode -> {lat,lon}}. Each result: {n, d} with d = metres from o.from. The list has .there when
   they're at the place you named, .far when none are and these are just the closest to it */
N.find = function(text, L, o = {}){
  const all = N.words(text), q = all.filter(t => !NOISE.has(t)); if(!q.length) q.push(...all); const k = N.key(text); if(k.length < 3) return [];
  const P = n => ({lat:n.x[2], lon:n.x[3]}), flag = (k, R) => { R[k] = true; return R }, res = n => ({n, d:o.from ? M(P(n), o.from) : 0}), where = places(text, q, L, o);
  for(const how of [0, 1, 2]){
    const whole = L.filter(n => hit(n, q, k, how)); if(whole.length) return whole.map(res).sort((a, b) => a.d - b.d);
    let far = [];
    for(const w of where){ const kk = w.q.join(''); if(kk.length < 3) continue; const R = L.filter(n => hit(n, w.q, kk, how)).map(n => ({...res(n), m:w.at(P(n)), s:w.street && streetOf(n) === w.street ? (w.num && AD.covers(n.x[4], w.num) ? 2 : 1) : w.street && streetOf(n) ? -1 : 0})); // -1: it says it's on another street
      const on = R.filter(x => w.on && w.on(x.n) != null ? w.on(x.n) : x.s || x.m <= w.r); if(on.length) return flag('there', on.sort((a, b) => b.s - a.s || (w.street && a.s > 0 ? a.d - b.d : a.m - b.m)) /* none has that street written on it: the one closest to it, not to her */.map(({n, d}) => ({n, d})));
      if(!far.length) far = R.sort((a, b) => a.m - b.m).slice(0, 4).map(({n, d}) => ({n, d})) } // none right there: the closest to it, and the list says how far
    if(far.length) return flag('far', far);
  }
  return [];
};
if(typeof module !== 'undefined' && module.exports) module.exports = N; else root.ArtemisNames = N;
})(typeof window !== 'undefined' ? window : globalThis);

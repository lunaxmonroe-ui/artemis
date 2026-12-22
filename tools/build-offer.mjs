// Builds pack/offer/: a slim copy of the maps for the offer function, which only gets about 2 seconds of computing per question.
// base.json: ways a bike may use, heights, food shops and the postcode areas that touch her zone or the area just outside it. a_N19.json etc: addresses, one file per postcode area.
import {createRequire} from 'node:module'; import {readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync} from 'node:fs';
const need = createRequire(import.meta.url), O = need('../next/offer.js'), J = f => JSON.parse(readFileSync(f, 'utf8'));
const g = J('pack/graph-next.json'), ad = J('pack/addr.json'), DROP = 1024; // not checked for cycling
const ways = g.ways.filter(w => !(w[1] & DROP) && w[0] !== 7), id = new Map(), nodes = [], names = [], nid = new Map();
const node = v => { let i = id.get(v); if(i == null){ id.set(v, i = nodes.length / 2); nodes.push(g.nodes[2*v], g.nodes[2*v+1]) } return i }, name = n => { if(n < 0) return n; let i = nid.get(n); if(i == null){ nid.set(n, i = names.length); names.push(g.names[n]) } return i };
const W = ways.map(w => [w[0], w[1], name(w[2]), ...w.slice(3).map(node)]), on = L => (L || []).filter(v => id.has(v)).map(v => id.get(v));
const graph = {...g, nodes, ways:W, names, sig:on(g.sig), bar:on(g.bar), blk:on(g.blk), res:(g.res || []).filter(r => id.has(r[1]) && id.has(r[2]) && id.has(r[3])).map(r => [r[0], id.get(r[1]), id.get(r[2]), id.get(r[3])])};
const SELLS = /^(restaurant|fast_food|cafe|catering|takeaway|ice_cream|supermarket|convenience|bakery|pastry|alcohol|greengrocer|deli|butcher|seafood|confectionery|chocolate|coffee|tea|newsagent|florist|pharmacy|chemist|pet|pub|bar|food_court|department_store|variety_store)$/;
const shops = [...J('pack/names.json'), ...J('pack/food.json').places].filter(x => SELLS.test(x[7] || '')).map(x => [x[0], x[1], x[2], x[3], x[4], x[5], x[6]]);
// postcode areas: every address goes with its own postcode, and with any other area that has a postcode within 250 m
const out = p => p.split(' ')[0], GS = 0.004, grid = new Map(), cell = (lat, lon) => Math.floor(lat / GS) + ':' + Math.floor(lon / GS), M = (a, b, c, d) => Math.hypot((b - d) * 69200, (a - c) * 110540);
for(const [p, [lat, lon]] of Object.entries(ad.pcc)){ const k = cell(lat, lon); (grid.get(k) || grid.set(k, []).get(k)).push([out(p), lat, lon]) }
const near = (lat, lon, own) => { const S = new Set(own ? [own] : []), y = Math.floor(lat / GS), x = Math.floor(lon / GS); let b = null, bd = 1e9; for(let i = -1; i < 2; i++) for(let j = -1; j < 2; j++) for(const [o, a, c] of grid.get((y + i) + ':' + (x + j)) || []){ const d = M(lat, lon, a, c); if(d < 250) S.add(o); if(d < bd){ bd = d; b = o } } if(!S.size && b) S.add(b); return S };
const areas = {}, area = o => areas[o] || (areas[o] = {pcs:[], pi:new Map(), streets:{}, blocks:[], pcc:{}}), pi = (a, p) => { if(p < 0) return -1; const s = ad.pcs[p]; if(!a.pi.has(s)){ a.pi.set(s, a.pcs.length); a.pcs.push(s) } return a.pi.get(s) };
for(const [p, c] of Object.entries(ad.pcc)) area(out(p)).pcc[p] = c;
for(const [s, L] of Object.entries(ad.streets)) for(const [n, lat, lon, p] of L) for(const o of near(lat, lon, p < 0 ? '' : out(ad.pcs[p]))){ const a = area(o); (a.streets[s] || (a.streets[s] = [])).push([n, lat, lon, pi(a, p)]) }
for(const [n, lat, lon, p] of ad.blocks) for(const o of near(lat, lon, p < 0 ? '' : out(ad.pcs[p]))){ const a = area(o); a.blocks.push([n, lat, lon, pi(a, p)]) }
for(const w of W) if(w[2] >= 0) for(let i = 3; i < w.length; i++) for(const o of near(g.lat0 + nodes[2*w[i]+1] / g.scale, nodes[2*w[i]] / g.scale, '')){ const a = area(o); if(!Object.hasOwn(a.streets, names[w[2]])) a.streets[names[w[2]]] = [] } // streets with no mapped houses
const zone = [...new Set(Object.entries(ad.pcc).filter(([, c]) => O.zoneOf({lat:c[0], lon:c[1]})).map(([p]) => out(p)))].sort();
mkdirSync('pack/offer', {recursive:true}); for(const f of readdirSync('pack/offer')) if(/^a_\w+\.json$/.test(f)) rmSync('pack/offer/' + f);
const base = JSON.stringify({built:g.built, graph, height:J('pack/height.json'), shops, zone, areas:Object.keys(areas).sort()}); if(W.length < 15000 || shops.length < 5000 || zone.length < 8) throw new Error('too little data, nothing saved');
writeFileSync('pack/offer/base.json', base); let big = 0, tot = 0; for(const [o, a] of Object.entries(areas)){ const {pi:_, ...x} = a, s = JSON.stringify(x); big = Math.max(big, s.length); tot += s.length; writeFileSync(`pack/offer/a_${o}.json`, s) }
console.log(`${W.length} of ${g.ways.length} ways, ${nodes.length / 2} points, base ${(base.length / 1e6).toFixed(1)} MB, ${Object.keys(areas).length} areas (largest ${(big / 1e3).toFixed(0)} KB, all ${(tot / 1e6).toFixed(1)} MB), zone: ${zone.join(' ')}`);

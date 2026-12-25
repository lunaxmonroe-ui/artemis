/* The offer Shortcut's answer: card text + where she is -> pay, minutes, zone, hill, side of the road, take it or skip it.
   Uses the same files as the app (router, address, names, doors, offer). No network and no secrets in here, so tools/test-offer.mjs can test it in Node. */
(function(root){
'use strict';
const B = {}, WAIT = 240; // seconds at a restaurant when there's nothing to go on yet
const M = (a, b) => Math.hypot((a.lon - b.lon) * 69200, (a.lat - b.lat) * 110540), med = L => { const s = L.slice().sort((a, b) => a - b), m = s.length >> 1; return s.length ? s.length % 2 ? s[m] : (s[m-1] + s[m]) / 2 : null };
const fin = v => v != null && v !== '' && Number.isFinite(+v), okAt = p => p && fin(p.lat) && fin(p.lon) && +p.lat > 51.28 && +p.lat < 51.70 && +p.lon > -0.52 && +p.lon < 0.34; // Greater London, like next/coord.js
// same as pkKey and normAddr in next/index.html
const pkKey = B.pkKey = n => String(n || '').toLowerCase().replace(/\(.*?\)/g, '').replace(/['’]/g, '').replace(/\b(rd|road)\b/g, 'rd').replace(/[^a-z0-9]+/g, ' ').trim();

/* base: pack/offer/base.json. The addresses come separately, one postcode area at a time (pack/offer/a_N19.json) */
B.load = ({R, N}, d) => { R.load(d.graph); R.heights(d.height); B.near = new Set(d.zone); B.known = new Set(d.areas); B.shops = N.index(d.shops); B.byKey = new Map(); for(const n of B.shops) for(const k of new Set([n.k, n.kb])) if(k) (B.byKey.get(k) || B.byKey.set(k, []).get(k)).push(n) };
B.areaOf = ({O}, text) => { const c = O.read(text), m = (c.part ? /, ([A-Z]{1,2}\d[A-Z\d]?)$/ : /\b([A-Z]{1,2}\d[A-Z\d]?)\s+\d[A-Z]{2}$/i).exec(c.drop); return m ? m[1].toUpperCase() : '' };
B.setArea = ({R, A}, name, d) => { if(B.area !== name){ A.load(d, [], R.lines); B.area = name } };

/* the ways a shop's name on the card may be written on the map: without the branch, the brackets, or an extra word on the end */
B.nameWays = name => { const s = String(name).replace(/[®™©]/g, '').replace(/[^\x00-\u024f’‘]+/g, ' ').replace(/\s+/g, ' ').trim(), out = [s], add = v => { v = v.replace(/[\s\-–,]+$/, '').trim(); if(v.replace(/[^a-z0-9]/gi, '').length >= 3 && !out.includes(v)) out.push(v) };
  add(s.replace(/\(.*?\)/g, ' ').replace(/\s+/g, ' ')); add(s.split(/\s+[-–|]\s+|\s*\(/)[0]); const w = out[out.length-1].split(' '); if(w.length > 2) add(w.slice(0, -1).join(' ')); return out };

/* the branch on the card: "McDonald's® - Seven Sisters" or "Sam's Chicken (Holloway)" is the one on that road, whichever is nearer */
const road = s => pkKey(s).replace(/ (rd|street|st|lane|avenue|ave)$/, '');
B.branch = (name, L) => { const s = String(name), tags = [...s.matchAll(/\(([^)]+)\)/g)].map(m => m[1]).concat(s.split(/\s+[-–|]\s+/).slice(1).map(v => v.replace(/\(.*/, ''))).map(road).filter(t => t.length >= 4 && t !== 'london');
  const T = tags.length ? L.filter(p => tags.some(t => road(p.street) === t || (road(p.street).length >= 4 && t.endsWith(' ' + road(p.street))) || (p.mine && (' ' + pkKey(p.name) + ' ').includes(' ' + t + ' ')))) : []; return T.length ? T.map(p => ({...p, named:true})) : L };

/* two branches on the same long road ("Tesco Express - Archway Holloway Rd"): the one by the place named first. Not when the road itself has that name: Seven Sisters Road is mostly nowhere near Seven Sisters */
const placeIn = (O, name) => { const t = pkKey((/(?:\s[-–|]\s+|\()([^)]+)/.exec(String(name)) || [])[1] || ''); return t && [...O.TOWN, ...O.STATION].filter(p => (t + ' ').startsWith(pkKey(p[0]) + ' ')).sort((a, b) => b[0].length - a[0].length)[0] || null };
B.oneOf = (O, name, L) => { const p = L.length > 1 && placeIn(O, name); if(!p) return L; const by = L.filter(b => M(b, {lat:p[1], lon:p[2]}) < 1000 && road(b.street) !== road(p[0])); return by.length === 1 ? [{...by[0], named:true}] : L };

/* the pickups, short enough to hear: "Tesco Express and Co-op, Archway" */
B.start = (O, names) => { const L = names.map(n => { let s = String(n).split(/\s*•/)[0].replace(/[®™©]/g, '').trim(); const p = placeIn(O, s), m = p && /^(.*?)(?:\s[-–|]\s+|\s*\()/.exec(s); if(m) s = m[1] + ' ' + p[0]; return s.replace(/\s+[-–|]\s+|[()]/g, ' ').replace(/\s+/g, ' ').trim() }).filter(s => /[a-z]{2}/i.test(s)).slice(0, 2), p = L.length > 1 && placeIn(O, names[0]), end = p && ' ' + p[0]; return (end && L.every(s => s.length > end.length && s.endsWith(end)) ? L.map(s => s.slice(0, -end.length)).join(' and ') + ',' + end : L.join(' and ')).slice(0, 80) };
/* the drop-off, the same way: "Durham Road, probably Finsbury Park" */
B.heard = at => at.replace(/^(.+?),( probably)? (?:near|by) (.+) station$/, (m, a, maybe, s) => a.startsWith(s) ? a : `${a},${maybe || ''} ${/ (Road|Street)$/.test(s) ? 'near ' : ''}${s}`);

/* where the pickup is: [{name, lat, lon, mine}], nearest first. Her own saved doors and past pickups come before the map's */
B.pickups = ({N, O}, name, me, doors, jobs) => { const ways = B.nameWays(name), keys = ways.map(pkKey), out = [], add = p => { if(!okAt(p)) return; const o = out.find(o => M(o, p) < 40); if(!o) out.push(p); else if(!o.street) o.street = p.street }, done = () => B.oneOf(O, name, B.branch(name, out));
  for(const d of doors) if(d.name && keys.includes(pkKey(d.name))) add({name:d.name, lat:+d.eLat, lon:+d.eLon, mine:true});
  for(const j of jobs) if(j.restaurant && fin(j.pickup_door_lat) && keys.includes(pkKey(j.restaurant))) add({name:j.restaurant, lat:+j.pickup_door_lat, lon:+j.pickup_door_lon, mine:true});
  const from = me || {lat:51.555, lon:-0.115}, first = L => { const all = L.map(r => ({name:r.n.x[0], lat:r.n.x[2], lon:r.n.x[3], street:r.n.x[5]})), tag = B.branch(name, all); return tag !== all ? tag.slice(0, 8) : all.slice(0, 8) }; // the branch on the card, however many others are nearer
  for(const w of ways){ const L = (B.byKey.get(N.key(w)) || []).map(n => ({n, d:M({lat:n.x[2], lon:n.x[3]}, from)})).filter(r => r.d < 6000).sort((a, b) => a.d - b.d); for(const p of first(L)) add(p); if(L.length) return done() } // exactly that name: quick
  const close = B.shops.filter(n => M({lat:n.x[2], lon:n.x[3]}, from) < 5000); for(const w of ways){ const L = N.find(w, close, {from}).sort((a, b) => a.d - b.d); for(const p of first(L)) add(p); if(L.length) break }
  return done() };

/* a drop-off with only its street on the card ("Durham Rd, London"). The street is on the map, but the name can be in two parts of town: only ones Uber's miles can reach from
   the pickup, then the one by the places named on the card's own map. {drop, zone, unsure}: unsure = what to say when it can't be told, never a guess */
B.byStreet = (lib, card, text, from, doors, jobs, own, out) => { const {R, A, O} = lib, name = card.drop.split(',')[0].replace(/^\s*(?:flat\s+\w+\s+)?\d+[a-z]?(?:\s*-\s*\d+[a-z]?)?\s+/i, '').trim(), k = A.key(name), real = k.length >= 5 && R.names().find(n => A.key(n) === k); if(!real) return null;
  let P = R.lines(real).flat().map(q => ({lon:q[0], lat:q[1]})), G = []; while(P.length){ const got = [P.pop()]; for(let i = 0; i < got.length; i++) P = P.filter(q => M(got[i], q) >= 400 || !got.push(q)); G.push(got) } // each street of that name
  if(out && B.area === out) G = G.map(g => g.filter(p => A.inArea(p, out))).filter(g => g.length); const all = G.length, gap = (g, L) => Math.min(...L.map(p => Math.min(...g.map(q => M(p, q)))));
  const pk = card.pickups.map(n => B.pickups(lib, n, null, doors, jobs)).filter(L => L.length && L.every(p => p.named || p.mine)), far = card.mi * 1609 + 250; if(far > 250) G = G.filter(g => pk.length ? pk.every(L => gap(g, L) < far) : !from || gap(g, [from]) < far); if(!G.length) return null;
  if(G.length > 1){ const L = O.marks(text), S = L.length ? G.map(g => ({g, d:gap(g, L)})).sort((a, b) => a.d - b.d) : []; if(S.length && S[0].d < 1500 && S[1].d > S[0].d * 2 + 1000) G = [S[0].g] }
  const zones = g => { const z = g.map(p => O.zoneOf(p, own)), y = z.filter(Boolean).length / z.length; return y > 0.85 ? (z.includes(true) ? z.filter(v => v === true).length * 2 >= z.length ? true : 'edge' : 'edge') : y < 0.15 ? false : null }, Z = G.map(zones);
  if(G.length > 1){ const t = [...new Set(G.map(g => O.town(g[g.length >> 1])).filter(Boolean))]; return Z.every(z => z === false) ? {drop:null, zone:false, unsure:''} : {drop:null, zone:null, unsure:`there's more than one ${real}` + (t.length > 1 ? ': ' + t.slice(0, 3).join(' or ') : '') + ', check the map'} }
  const g = G[0], c = {lat:g.reduce((s, p) => s + p.lat, 0) / g.length, lon:g.reduce((s, p) => s + p.lon, 0) / g.length}, m = g.reduce((a, b) => M(b, c) < M(a, c) ? b : a), wide = Math.max(...g.map(p => M(p, m))) > 450;
  return {drop:{title:real, lat:m.lat, lon:m.lon, pc:'', num:'', street:real, how:'street', wide, likely:all > 1}, zone:Z[0], unsure:Z[0] == null ? `${real} is partly outside your zone` : ''} };

/* usual wait in seconds. waits: {pkKey: seconds} from her phone's timer; jobs: the drop log */
B.wait = (name, waits, jobs) => { const keys = B.nameWays(name).map(pkKey), J = jobs.filter(j => j.wait_min > 0 && j.wait_min < 180).map(j => ({k:pkKey(j.restaurant), s:j.wait_min * 60}));
  for(const k of keys) if(waits && waits[k] > 0) return +waits[k]; const own = J.filter(j => keys.includes(j.k)).map(j => j.s); if(own.length) return med(own);
  const all = [...Object.values(waits || {}).map(Number).filter(v => v > 0), ...J.map(j => j.s)]; return all.length >= 20 ? med(all) : WAIT };

/* the wait for O.predict, in seconds: this restaurant's own timings, else that kind of place's, each leaning on her usual 2.6 minutes until there are plenty. Timings from a real moped would be its own */
const KINDS = [/\b(tesco|co-?op|sainsbury|waitrose|morrisons|asda|iceland|aldi|lidl|m&s|londis|spar|nisa|gopuff|off licen[cs]e|local store|supermarket|pharmacy|boots)\b/i, /\b(mcdonald'?s?|kfc|burger king|subway|morley'?s|greggs|popeyes|five guys|wingstop|taco bell|domino'?s)\b/i];
B.kind = name => KINDS.findIndex(k => k.test(String(name || '').replace(/[®™’]/g, m => m === '’' ? "'" : '')));
/* a block takes longer: buzzers, lifts, finding the way in. 'yes' when the card itself says so, 'likely' when the map does (tools/flats.mjs), else ''. d: pack/offer/f_N19.json, or nothing when it didn't load.
   A pinned address is judged by its own spot, one that isn't by its postcode. A street called Tower Court isn't a block */
B.setFlats = (name, d) => { B.flatsOf = name; B.flatAt = new Set(d && d.at || []); B.flatPc = new Set(d && d.pc || []) };
B.block = ({A}, drop, q, area) => { const a = drop ? A.parse(drop) : null, name = a && (a.block || a.name) || '', first = String(drop || '').split(',')[0]; if(a && a.flat || /\b(flats?|apartments?|apts?|estate)\b/i.test(drop || '') || /\b(house|court|tower|point|mansions|lodge|heights|buildings?|block)$/i.test(name.trim()) || !(a && a.street) && /\b(house|tower|mansions|heights)$/i.test(first.trim())) return 'yes';
  if(!area || B.flatsOf !== area) return ''; if(q && okAt(q) && /^(exact|building|block)$/.test(q.how)) return B.flatAt.has(Math.round(q.lat * 1e5) + ',' + Math.round(q.lon * 1e5)) ? 'likely' : ''; return a && a.pc && B.flatPc.has(a.pc) ? 'likely' : '' };
/* minutes, when this restaurant has kept her 8 or more: the middle one of at least 2 waits there, so one bad night doesn't brand it. Else 0 */
B.slow = (name, jobs, vehicle = 'bicycle') => { const keys = B.nameWays(name || '').map(pkKey), L = jobs.filter(j => j.restaurant && j.wait_min > 0 && j.wait_min < 60 && keys.includes(pkKey(j.restaurant)) && (Date.parse(j.created_at) < Date.UTC(2026, 11, 25) ? 'bicycle' : j.vehicle || 'bicycle') === vehicle).map(j => +j.wait_min), m = L.length > 1 ? med(L) : 0; return m >= 8 ? Math.round(m) : 0 };
B.waitReal = ({REAL}, name, waits, jobs, vehicle = 'bicycle') => { const keys = B.nameWays(name || '').map(pkKey), J = jobs.filter(j => (Date.parse(j.created_at) < Date.UTC(2026, 11, 25) ? 'bicycle' : j.vehicle || 'bicycle') === vehicle).filter(j => j.restaurant && j.wait_min != null && j.wait_min >= 0 && j.wait_min < 60), own = J.filter(j => keys.includes(pkKey(j.restaurant))).map(j => j.wait_min * 60); // 24 Dec 2026 was logged as Moped but ridden on the bicycle
  if(!own.length) for(const k of keys) if(waits && waits[k] > 0 && waits[k] < 3600){ own.push(+waits[k]); break }
  const kd = B.kind(name), L = own.length ? own : J.filter(j => B.kind(j.restaurant) === kd).map(j => j.wait_min * 60); return L.length ? (L.length * med(L) + 5 * REAL.wait) / (L.length + 5) : REAL.wait };

/* same routing choices as the app on a job */
B.opts = (R, now, ms) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {timeZone:'Europe/London', hour:'2-digit', minute:'2-digit', month:'numeric', hourCycle:'h23'}).formatToParts(now).map(x => [x.type, +x.value])), h = p.hour + p.minute / 60, up = t => { const s = R.sun(new Date(t)); return t > s.rise && t < s.set }, t = +now;
  const dusk = [16.2, 17, 18, 19.8, 20.6, 21.2, 21.2, 20.5, 19.4, 18.3, 16.3, 15.9][p.month - 1], late = p.hour >= 23 || p.hour < 6;
  return {shift:true, ms:Math.max(3.5, Math.min(7.5, +ms || 6)), sig:late ? 4 : 10, mainSig:late ? 12 : 30, mainSave:0, alts:0, lean:true, dark:!up(t), shut:h < 8 || h > dusk - 0.25, offroad:up(t) && up(t + 9e5)} };

/* the ride home from where she'd be without this job and from its drop-off, only near the end of a shift: x.shift = {end, win, vehicle, home:{lat,lon}} from her phone. Bicycle only until the function has the moped's own roads */
B.home = ({R, O}, x, now, from, end, drop) => { const s = x.shift, h = s && s.home; if(!okAt(h) || (s.vehicle || 'bicycle') !== 'bicycle' || !O.homeward({end:Date.parse(s.end), win:Math.min(90, +s.win || 0)}, +now)) return null;
  const o = B.opts(R, now, x.ms), at = {lat:+h.lat, lon:+h.lon}, go = p => { if(!okAt(p)) return null; if(M(p, at) < 60) return 0; const L = x.ready && R.covers(p) && R.covers(at) ? R.routes({lat:+p.lat, lon:+p.lon}, at, o) : null; return L && L.length ? R.pick(L, o).duration / 60 : M(p, at) * 1.35 / o.ms / 60 };
  return O.homeward({end:Date.parse(s.end), win:Math.min(90, +s.win)}, +now, go(from), go(drop && drop.wide ? null : end)) };

/* x: {text, me:{lat,lon}|null, doors:[saved_doors rows], jobs:[rows], waits, ms, rules, now, ready: the map is loaded} */
B.answer = (lib, x) => { if(!lib.O.seen(x.text)) return {ok:null, code:'none', why:'No offer on the screen', say:"Check it yourself. I can't see an offer on the screen"};
  const {R, A, D, O} = lib, card = O.read(x.text), me = okAt(x.me) ? {lat:+x.me.lat, lon:+x.me.lon} : null, doors = []; D.merge(doors, x.doors || [], () => '', () => {}, {}, okAt); const jobs = x.jobs || [], own = O.clean(x.rules), rules = {...O.RULES, ...own};
  let drop = null, door = null, side = '', zone = null, climb = null, unsure = '', ride1 = null, ride2 = null, metres = 0, pick = null, wait = card.pickups[0] ? B.wait(card.pickups[0], x.waits, jobs) : null;
  const now = x.now || new Date(), z = x.busy, age = z ? now - Date.parse(z.at) : NaN, busy = okAt(z) && age > -6e4 && age < 45 * 6e4 && (!me || M(me, z) < 8000) ? {lat:+z.lat, lon:+z.lon} : null, from = busy || me; // on a job: the new one starts where that one ends, not where she is now
  if(x.ready && card.pay && card.min){ const out = B.areaOf(lib, x.text), a = out && !card.part && B.area === out ? A.parse(card.drop) : null, q = a && A.locate(a); if(out && !own.zone && !B.near.has(out)) zone = false; // a postcode area that never touches the zone or the area just outside it
    if(q && !q.ambiguous && okAt(q)){ drop = {title:[a.num, a.street].filter(Boolean).join(' ') || a.block || a.pc, lat:q.lat, lon:q.lon, pc:a.pc || q.pc || '', num:a.num || '', street:a.street || '', how:q.how};
      const num = String(a.num || '').toLowerCase().replace(/\s/g, ''), k = a.pc && num ? a.pc.replace(/\s/g, '') + '|' + num : ''; door = k && doors.find(m => m.key === k) || null; // only a door saved for this very address
      zone = O.zoneOf(door ? D.at(door) : drop, own) }
    if(card.part && zone !== false){ const s = B.byStreet(lib, card, x.text, from, doors, jobs, own, out); if(s){ drop = s.drop; zone = s.zone; unsure = s.unsure } }
    const to = door ? {...D.at(door), street:drop.street, block:true} : drop && !drop.wide ? drop : null, o = B.opts(R, now, x.ms), one = (f, t) => { const L = R.covers(f) && R.covers(t) ? R.routes(f, t, o) : null; return L && L.length ? {L, r:R.pick(L, o)} : null };
    if(card.orders === 1 && !card.extra && card.pickups[0]){ const P = B.pickups(lib, card.pickups[0], from, doors, jobs), far = card.mi * 1609;
      const len = p => (from ? Math.min(M(from, p), me ? M(me, p) : Infinity) : 0) + (to ? M(p, to) : 0), five = P.slice(0, 5); if(to && far && from) five.sort((a, b) => (len(a) > far) - (len(b) > far)); // even in a straight line further than Uber's miles: only if no other branch fits
      for(const p of five){ const line = len(p); if(to && far && (line > far * (p.named ? 1.5 : 1.15) + (p.named ? 800 : 250) || (me && !busy && !p.named && line * 1.7 + 700 < far))) continue; pick = p; break } // the branch has to fit Uber's own miles
      if(pick && to){ const b = one(pick, to); if(b){ let r = b.r; const mark = door ? D.sidePoint(door) : drop.how === 'exact' ? {lat:drop.lat, lon:drop.lon} : null;
          if(mark){ r.side = r.side || R.arriveSide(r, mark); if(r.side === 'right'){ const L = D.leftOnes([...b.L.map(v => { v.side = v.side || R.arriveSide(v, mark); return v }), ...(R.routes(pick, {...to, side:{lat:mark.lat, lon:mark.lon, sec:D.LOOP_S}}, o) || [])], r); if(L.length) r = R.pick(L, o) } side = r.side || '' }
          ride2 = r.duration; metres = r.distance; climb = O.climb(r.geometry.coordinates, R.heightAt) } }
      if(pick && from){ if(M(from, pick) < 60) ride1 = 0; else { const b = one(from, pick); if(b){ ride1 = b.r.duration; metres += b.r.distance } } }
      if(pick && me && !busy && far && metres > far * 1.4 + 500){ ride1 = ride2 = climb = null; side = ''; pick = null } } } // much further than Uber says: the wrong branch, so Uber's own minutes
  // too far from her to be timed (an old offer scanned again somewhere else), but there's only one it can be: known by its branch or her own pickups, else just a likely one. The answer itself still goes by Uber's time
  const end = door ? D.at(door) : drop; let seen = pick, maybe = null; if(!pick && end && from && card.mi && card.orders === 1 && card.pickups[0]){ const L = B.pickups(lib, card.pickups[0], null, doors, jobs).filter(p => M(p, end) <= card.mi * 1609 * 1.15 + 250); if(L.length === 1){ if(L[0].named || L[0].mine) seen = L[0]; else maybe = L[0] } }
  if(!seen && card.orders > 1 && card.pickups[0]){ const L = B.pickups(lib, card.pickups[0], null, doors, jobs); if(L.length === 1 && (L[0].named || L[0].mine)) seen = L[0] } // a double: only when it's certain which branch
  const flat = v => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, ''), going = busy && Array.isArray(z.pk) ? z.pk.map(flat).filter(v => v.length > 3) : [], same = !!card.extra && !!card.pickups.length && card.pickups.every(n => { const k = flat(n); return k.length > 3 && going.some(g => g.startsWith(k) || k.startsWith(g)) }); // an add-on from the restaurant she's on her way to, or standing in
  // where the drop is, out loud. The street only when its name is on the card: a near match on the map can be another street (Lower John Street was Upper John Street)
  const town = O.town(end), bustle = end && x.ready ? O.bustle(B.shops.filter(n => M({lat:n.x[2], lon:n.x[3]}, end) < 600).length) : '', street = drop && drop.street && pkKey(drop.street).split(' ').slice(0, -1).every(w => (' ' + pkKey(card.drop) + ' ').includes(' ' + w + ' ')) ? drop.street : '', at = O.place(end, street), place = [drop && drop.likely ? at.replace(', ', ', probably ') : at, bustle].filter(Boolean).join(', '), t = O.minutes({ride1, wait, ride2, uber:card.min, orders:card.orders}), ride = O.riding({ride1, ride2, mi:card.mi, ms:x.ms, orders:card.orders}), after = !!busy && !card.extra && card.orders === 1 && ride1 != null && ride2 > 0, real = card.min ? O.predict({ride1, wait:B.waitReal(O, card.pickups[0], x.waits, jobs, x.vehicle), ride2, mi:card.mi, orders:card.orders, drops:1 + (card.hidden || 0), extra:!!card.extra, same, uber:card.min, k:x.k}) : null, home = B.home(lib, x, now, from, end, drop), v = O.decide({pay:card.pay, min:t.min, ride, mi:card.mi, zone, climb, side, after, extra:card.extra, same, town:B.heard(drop && drop.likely ? at.replace(', ', ', probably ') : at), start:B.start(O, card.pickups), orders:card.orders, unsure, real, home}, rules); // after: the riding is counted from the end of the job she's on
  // warnings, never part of the decision: a kitchen her own timings say is slow, and a block, which she may turn down when it's busy. Out loud, except that its door isn't saved
  const slow = v.ok !== false && card.pickups[0] ? B.slow(card.pickups[0], jobs, x.vehicle) : 0, area = B.areaOf(lib, x.text), at1 = v.ok !== false && x.ready && area && B.area === area && !card.part ? A.parse(card.drop) : null, block = v.ok !== false ? B.block(lib, card.drop, at1 && A.locate(at1), area) : '', flat1 = block === 'yes' ? 'Block of flats' : block ? 'Looks like a block of flats' : '';
  const note = [slow ? `Slow kitchen, usually ${slow} min` : '', flat1 && flat1 + (drop && !door ? ', no saved door' : '')].filter(Boolean).join(' · ');
  return {...(note ? {note} : {}), after, extra:!!card.extra, same, town, place, unsure, ok:v.ok, code:v.code, say:v.say + (slow ? `. Slow kitchen, usually ${slow} minutes` : '') + (flat1 ? '. ' + flat1 : ''), ...(block ? {block} : {}), why:v.why, pay:card.pay, min:t.min == null ? null : Math.round(t.min * 10) / 10, per_hour:v.perHour == null ? null : Math.round(v.perHour * 100) / 100, ride:ride == null ? null : Math.round(ride * 10) / 10, per_10:ride > 0 && card.pay ? Math.round(card.pay / ride * 1000) / 100 : null, timed_by:t.from, real, ...(home ? {home} : {}), uber_min:card.min, mi:card.mi || null, orders:card.orders, zone, climb:climb == null ? null : Math.round(climb), side,
    pickup:card.pickups[0] ? {name:card.pickups[0], ...(seen ? {lat:seen.lat, lon:seen.lon, street:seen.street || ''} : maybe ? {maybe:{lat:maybe.lat, lon:maybe.lon, street:maybe.street || ''}} : {}), wait:wait && Math.round(wait), all:card.pickups} : null, drop:card.drop ? {text:card.drop, hidden:card.hidden, ...(drop ? {lat:drop.lat, lon:drop.lon, street:drop.street || '', exact:drop.how === 'exact', ...(drop.likely ? {likely:true} : {})} : {})} : null} };

/* the row kept for good in offer_log. Only from the answer, never the card: no address, no customer. sig: the same card in the same week is the same row; one that couldn't be read keeps the reason and nothing else */
B.logRow = ({O}, a, out, now, from) => { const t = +now, week = Math.floor((t / 864e5 + 3) / 7), k = a.pickup, d = a.drop; if(!(a.pay > 0)) return {sig:'x' + t, at:new Date(t).toISOString(), code:a.code || 'none'};
  const town = d && okAt(d) ? O.town(d) : '', name = k && k.name ? String(k.name).split(/\s*•/)[0].slice(0, 80) : null;
  return {sig:[week, a.pay, a.uber_min || '', a.mi || '', pkKey(name || ''), out || ''].join('|').slice(0, 200), at:new Date(t).toISOString(), code:a.code, pay:a.pay, uber_min:a.uber_min || null, miles:a.mi || null, orders:a.orders || 1, extra:!!a.extra, pickup:name, pickup_town:k && okAt(k) ? O.town(k) || null : null, drop_town:town || null, drop_out:out || null, zone:a.zone === true ? 'in' : a.zone === 'edge' ? 'edge' : a.zone === false ? 'out' : null, ride_min:a.ride ?? null, est_min:a.min ?? null, pred_min:a.real ? a.real.min : null, pred:a.real ? {...(({min, ...p}) => p)(a.real), ...(a.home ? {home:a.home.extra, home_w:a.home.w} : {})} : null, climb:a.climb ?? null, from_town:from && okAt(from) ? O.town(from) || null : null} };

/* where the job starts and ends, in words, for the offer page */
B.ends = a => { const names = (a.pickup && a.pickup.all || []).map(n => String(n).split(/\s*•/)[0].trim()).filter(Boolean).slice(0, 2), d = a.drop, h = d && d.hidden ? ` + ${d.hidden} more hidden by Uber` : '';
  return {from:names.join(' + ').slice(0, 90), to:d ? ((a.unsure ? d.text.split(',')[0] + ': ' + a.unsure : (a.place || d.text)) + h).slice(0, 140) : 'Not on the offer' } };

/* the two pictures for the green screen. photos: her door_photos rows. -> {pickup, drop}, each {path} (her own photo), {lat, lon, h, f} (stand here, face this way) or null */
const norm = s => String(s || '').toLowerCase().replace(/\b(?:flat|apartment|apt|unit)\s*([a-z0-9]{1,3})\b[\s,]+(\d+)\b/g, '$2$1').replace(/\b[a-z]{1,2}\d[a-z\d]?\s*\d[a-z]{2}\b/g, '').replace(/\b(flat|apartment|apt|unit|london|uk|united kingdom)\b/g, '').replace(/[^a-z0-9]/g, '');
const face = (a, b) => Math.round((Math.atan2((b.lon - a.lon) * Math.cos(a.lat * Math.PI / 180), b.lat - a.lat) * 180 / Math.PI + 360) % 360);
B.pics = ({R, A}, a, photos, ready) => { const own = L => { const x = L.find(r => r.photo_path) || L.find(r => r.view && fin(r.view.lat) && fin(r.view.lon) && fin(r.view.h)); return !x ? null : x.photo_path ? {path:x.photo_path} : {lat:+x.view.lat, lon:+x.view.lon, h:+x.view.h, f:+x.view.f || 75} };
  const aim = (at, street) => { const q = ready ? R.spot({...at, street}) : null; return q && q.d > 5 && q.d < 60 ? {lat:q.lat, lon:q.lon, h:face(q, at), f:75} : null }, by = (at, street) => { const q = ready ? R.spot({...at, street}) : null; return q && q.d < 60 ? {lat:q.lat, lon:q.lon, h:q.d > 5 ? face(q, at) : Math.round(q.brg), f:90, near:true} : null }, P = photos || [], k = a.pickup, d = a.drop; let pickup = null, drop = null; // on the road itself: which way to face isn't known, so no picture
  const at = k && (okAt(k) ? k : okAt(k.maybe) ? k.maybe : null); if(at){ const names = B.nameWays(k.name).map(norm); pickup = own(P.filter(r => names.includes(norm(r.label) || r.match_address) && M(r, at) < 60)) || aim({lat:at.lat, lon:at.lon}, at.street || ''); if(pickup && at !== k) pickup.maybe = true }
  if(d && d.text && okAt(d)){ const q = A.parse(d.text), n = q && q.num ? norm(q.num + ' ' + (q.street || '')) : '', key = q && q.pc && q.num ? q.pc.replace(/\s/g, '') + '|' + String(q.num).toLowerCase().replace(/\s/g, '') : '';
    drop = own(P.filter(r => M(r, d) < 200 && ((key && r.match_key === key) || (n && r.match_address === n)))) || (d.exact ? aim({lat:d.lat, lon:d.lon}, d.street) : d.street ? by({lat:d.lat, lon:d.lon}, d.street) : null) } // house not on the map: the street it's on, and the page says so
  return {pickup, drop} };
if(typeof module !== 'undefined' && module.exports) module.exports = B; else root.ArtemisBrain = B;
})(typeof window !== 'undefined' ? window : globalThis);

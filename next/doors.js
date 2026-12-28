/* Saved doors: how they're matched, searched, kept in step with the cloud, and which side of you they're on.
   Doors live on the phone first and work with no signal; the cloud (table saved_doors) is a copy. Used by index.html; also loads in Node. */
(function(root){
'use strict';
const AD = typeof module !== 'undefined' && module.exports ? require('./address.js') : root.ArtemisAddress;
const D = {}, KY = 110540, kx = lat => Math.cos(lat * Math.PI / 180) * 111320;
const M = (p, q) => Math.hypot((p.lat - q.lat) * KY, (p.lon - q.lon) * kx(p.lat));
const turn = (a, b) => ((a - b + 540) % 360 + 360) % 360 - 180;
const r7 = v => Math.round(v * 1e7) / 1e7;
const nk = D.nk = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '');
const at = D.at = m => ({lat:+m.eLat, lon:+m.eLon}), pcOf = m => String(m.pc || String(m.key || '').split('|')[0] || '').replace(/\s/g, '').toUpperCase();
const STREET = /\b(road|rd|street|st|lane|ln|avenue|ave|close|grove|gardens|gdns|way|place|terrace|crescent|square|hill|rise|mews|walk|row|drive|parade|vale|approach)$/i;

/* a restaurant's, shop's or building's own name; '' when the title is only an address */
D.nameOf = p => { const t = String(p.pickup || p.title || '').trim(); if(p.pickup || p.food) return t;
  if(nk(t).length < 3 || /^(dropped pin|tapped spot|at your stop|on your route)$/i.test(t) || /^[a-z]{1,2}\d[a-z\d]?(\s*\d[a-z]{2})?$/i.test(t)) return '';
  if(nk(t) === nk(p.street) || STREET.test(t) || /\d+[a-z]?,?\s+.*\b(road|rd|street|st|lane|avenue|ave|close|grove|gardens|way|place|terrace|crescent|square|hill|rise|mews|walk|row|drive|court|house)\b/i.test(t)) return '';
  return t };

/* the building a place or saved door is in ("Ashgrove House"), as a key; '' if none is named. bld: the name on Uber's card when the map doesn't have it.
   Saved doors keep it in front of their address ("Ashgrove House, 12 Example Road"), so it goes to the cloud with them */
const BLOCK = /\b(house|court|lodge|mansions?|tower|point|building|estate|heights|apartments)$/i;
D.bld = x => { if(!x || x.food || x.pickup) return ''; for(const v of [x.bld, x.name, x.title, x.label, ...String(x.addr || '').split(',')]){ const t = String(v || '').trim(); if(t && !/\d/.test(t) && BLOCK.test(t)) return nk(t) } return '' };
/* two different blocks can share a street number. A letter or two misread is still the same one */
const clash = (a, b) => !!a && !!b && a !== b && AD.edits(a, b, 2) > 2;
/* the saved door of a building by its name, for any flat in it. null when it isn't saved, or two far apart have that name */
D.block = (doors, name, pc) => { const b = nk(name), p = String(pc || '').replace(/\s/g, '').toUpperCase(), L = b ? doors.filter(d => D.bld(d) === b && (!p || !pcOf(d) || pcOf(d) === p)) : []; return L.length && L.every(d => M(at(d), at(L[0])) < 600) ? L[L.length-1] : null };

/* the saved door for a place. k: postcode|number, a: the address in lower case with no spaces */
D.match = (doors, p, k, a) => {
  const n = nk(D.nameOf(p)), pb = D.bld(p), pc = String(p.pc || '').replace(/\s/g, '').toUpperCase(), near = (d, m) => Math.min(M(d, p), M(at(d), p)) < m;
  const same = n && doors.find(d => nk(d.name) === n && near(d, 150)); if(same) return same;
  const other = d => pc && pcOf(d) && pcOf(d) !== pc && !near(d, 600); // the same number and street name, in another part of London
  const byName = doors.filter(d => !clash(pb, D.bld(d)) && ((k && d.key === k) || (a.length >= 6 && d.aKey && d.aKey === a && !other(d) && (/\d/.test(a) || M(at(d), p) < 600))));
  if(byName.length) return (pb && byName.find(d => D.bld(d) === pb)) || byName.find(d => !d.name) || byName[0];
  const same2 = pb && doors.find(d => D.bld(d) === pb && ((pc && pcOf(d) === pc) || near(d, 600))); if(same2) return same2; // another flat in a building you've saved
  // by distance only for doors saved WITHOUT an address (pins), and only very close: in a terrace, next door is 5-10 m away
  const hasAddr = !!k || (a.length >= 6 && /\d/.test(p.title || '')); let best = null, bd = Infinity;
  for(const d of doors){ if(hasAddr && (d.key || d.aKey)) continue; if(n && d.name && nk(d.name) !== n) continue; const m = Math.min(M(d, p), M(at(d), p)); if(m < bd){ bd = m; best = d } } // the shop next door is not this shop
  return best && bd <= (hasAddr ? 12 : 25) ? best : null };

/* your saved doors by name or address, for search with no signal */
D.find = (doors, text, norm) => {
  const q = nk(text), a = norm(text), pc = (String(text).toUpperCase().match(/\b([A-Z]{1,2}\d[A-Z\d]?)\s*(\d[A-Z]{2})\b/) || []).slice(1).join(''); if(q.length < 3) return [];
  const words = String(text).toLowerCase().replace(/['’‘`]/g, '').split(/[^a-z0-9]+/).filter(Boolean), out = [];
  const fm = String(text).match(/^\s*(?:flat|flt|apartment|apt|unit)?\s*(\d{1,4}[a-z]?|(?<=[a-z]\s)[a-z])[\s,]+(?=[a-z])/i), flat = fm ? fm[1].toUpperCase() : '', tb = D.bld({addr:String(text).slice(fm ? fm[0].length : 0)}); // "Flat 7, Ashgrove House"
  for(const d of doors){ const n = nk(d.name), full = nk([d.name || d.label, d.addr, d.pc].join(' ')); let s = 0;
    if(n && n === q) s = 5; else if(a.length >= 4 && d.aKey === a && (!pc || !pcOf(d) || pcOf(d) === pc)) s = 4; else if(n && n.startsWith(q)) s = 3;
    else if(a.length >= 5 && /\d/.test(a) && d.aKey && d.aKey.startsWith(a) && (!pc || !pcOf(d) || pcOf(d) === pc)) s = 2;
    else if(n && words.length && words.every(w => full.includes(w)) && words.some(w => w.length > 2 && n.includes(w))) s = 1;
    const inB = tb && s < 5 && D.bld(d) === tb && (!pc || !pcOf(d) || pcOf(d) === pc); if(inB) s = Math.max(s, 4);
    if(s) out.push({d, ...(inB ? {bld:true, flat} : {}), s:s + (d.auto ? 0 : 0.5), exact:s >= 4, pc:!!pc && pcOf(d) === pc}) }
  return out.sort((x, y) => y.s - x.s) };

/* ---------- phone <-> cloud ---------- */
D.LOCK = {safe:'Safe', lock:'Lock it', high_risk:'High risk'}; // leaving the bike
/* the warning on a door picture before Apple Maps takes over: '' when the pin can be trusted (her own door, a mapped house).
   far = metres a Google or online pin is from its postcode's middle (0 when fine) */
D.pinTag = (p, far = 0) => { if(!p) return ''; const k = p.door && p.door.kind; if(k === 'mine' || k === 'hist' || p.been) return '';
  if(p.rough) return 'POSTCODE ONLY'; if(far > 0) return 'CHECK PIN';
  if(p.like) return 'NEAR No. ' + String(p.like).toUpperCase(); if(p.how === 'fsa' || p.near) return 'ROUGH PIN ±' + Math.ceil((+p.off || 30) / 10) * 10 + ' m';
  return p.how === 'street' || p.how === 'postcode' ? 'ROUGH PIN' : '' };
const cut = (s, n) => { s = String(s ?? '').trim().slice(0, n); return s || null }, has = v => v != null && v !== '' && Number.isFinite(+v);
D.row = (m, note) => { const s = m.side === 'left' || m.side === 'right' ? m.side : null, b = s && has(m.brg) ? (Math.round(+m.brg) % 360 + 360) % 360 : null;
  return {client_id:String(m.id), label:cut(m.label, 200), name:cut(m.name, 200), address:cut(m.addr, 200), num:cut(m.num, 20), street:cut(m.street, 120), postcode:cut(m.pc, 10), match_key:cut(m.key, 60), match_address:cut(m.aKey, 200), is_pickup:!!m.food,
    lat:r7(+m.eLat), lon:r7(+m.eLon), pin_lat:has(m.lat) ? r7(+m.lat) : null, pin_lon:has(m.lon) ? r7(+m.lon) : null, access_notes:cut(m.tip, 500), note:cut(note, 1000), verified:!m.auto, approach_side:b == null ? null : s, preferred_approach_bearing:b, gate_code:cut(m.gate, 60), lock_risk:D.LOCK[m.lock] ? m.lock : null} };
const hash = s => { let h = 5381, g = 52711; for(let i = 0; i < s.length; i++){ const c = s.charCodeAt(i); h = (h * 33 ^ c) >>> 0; g = (g * 31 + c) >>> 0 } return h.toString(36) + g.toString(36) };
const NEW = ['gate_code', 'lock_risk'], KEYS = Object.keys(D.row({id:'', eLat:0, eLon:0})).filter(k => !NEW.includes(k));
/* what was last sent. The newer fields only count once they're filled in, so adding them didn't make every door look changed */
D.sig = r => hash(JSON.stringify([...KEYS.map(k => r[k] ?? null), ...(NEW.some(k => r[k]) ? NEW.map(k => r[k] || null) : [])]));
const born = (m, now) => { const t = parseInt(String(m.id).slice(0, 8), 36); return t > 1.6e12 && t <= now ? t : 0 }; // a door's id starts with the time it was made
/* notes when each door was last changed, however it was changed (the main app shares this list and knows nothing about the cloud) */
D.stamp = (doors, noteOf, synced, now) => { let n = 0; for(const m of doors){ if(!m.id) continue; const s = D.sig(D.row(m, noteOf(m))); if(m.sg === s) continue; m.up = !m.sg && !synced[m.id] ? born(m, now) : synced[m.id] === s && m.up ? m.up : now; m.sg = s; n++ } return n };
D.waiting = (doors, noteOf, synced, ok) => doors.filter(m => m.id && ok(at(m))).map(m => { const r = D.row(m, noteOf(m)); return {id:String(m.id), sig:D.sig(r), row:{...r, changed_at:new Date(m.up || born(m, Date.now()) || 0).toISOString()}} }).filter(x => synced[x.id] !== x.sig);
const put = (m, r) => { Object.assign(m, {label:r.label || '', name:r.name || '', addr:r.address || '', num:r.num || '', street:r.street || '', pc:r.postcode || '', key:r.match_key || '', aKey:r.match_address || '', food:!!r.is_pickup, eLat:+r.lat, eLon:+r.lon, lat:has(r.pin_lat) ? +r.pin_lat : +r.lat, lon:has(r.pin_lon) ? +r.pin_lon : +r.lon,
    tip:r.access_notes || '', gate:r.gate_code || '', lock:D.LOCK[r.lock_risk] ? r.lock_risk : '', auto:!r.verified, side:r.approach_side || '', brg:has(r.preferred_approach_bearing) ? +r.preferred_approach_bearing : null}); m.kf = m.side ? D.spot(m) : ''; return m };
D.spot = m => (+m.eLat).toFixed(6) + ',' + (+m.eLon).toFixed(6);
/* Where to aim Apple Maps for a door Artemis only guessed: Apple rides to the road nearest the point it's given, so a house set back from its own street,
   with another street's road nearer, would be reached round the back. Then aim at the kerb of the address's own street (or the entrance street in the note).
   null: the point is fine as it is. spot: the router's R.spot. Doors she marked or used before, and mapped entrances, are never moved (index.html) */
D.appleAt = (t, street, spot) => { if(!t || !street || typeof spot !== 'function') return null; const a = spot({lat:t.lat, lon:t.lon, street}), b = spot({lat:t.lat, lon:t.lon});
  return a && b && a.d <= 60 && M(a, b) > 20 && b.d < a.d - 3 ? {lat:a.lat, lon:a.lon} : null };
/* cloud rows into the phone's list. A door you saved by hand always beats one learned by itself; after that the newest change wins. Never removes a door */
D.merge = (doors, rows, noteOf, setNote, synced, ok) => { let n = 0; const t = r => Date.parse(r.changed_at) || 0;
  for(const r of rows.slice().sort((x, y) => t(x) - t(y))){ if(!r.client_id || !ok({lat:r.lat, lon:r.lon})) continue; const sig = D.sig(r);
    let m = doors.find(d => String(d.id) === r.client_id), own = !!m;
    if(!m) m = doors.find(d => (nk(d.name) === nk(r.name)) && !clash(D.bld(d), D.bld({name:r.name, label:r.label, addr:r.address, food:r.is_pickup})) && ((r.match_key && d.key === r.match_key) || (r.match_address && d.aKey === r.match_address && M(at(d), r) < 600) || (r.name && M(at(d), r) < 150)));
    if(!m){ m = put({id:r.client_id}, r); m.up = t(r); doors.push(m); if(r.note) setNote(m, r.note); m.sg = D.sig(D.row(m, noteOf(m))); synced[m.id] = sig; n++; continue }
    if(!own && !synced[m.id]){ m.id = r.client_id; own = true } // the same door, saved on another phone: one copy from now on
    const mine = D.sig(D.row(m, noteOf(m))); if(own) synced[m.id] = sig; if(mine === sig) { m.sg = mine; continue }
    const newer = !!m.auto === !r.verified ? t(r) > (m.up || 0) : !!m.auto; if(!newer) continue;
    put(m, r); m.up = t(r); if(r.note) setNote(m, r.note); m.sg = D.sig(D.row(m, noteOf(m))); n++ }
  return n };

/* doors that were in the cloud and have been taken out of it: they go from this phone too. Only ones Artemis saved by itself, not touched since. rows: every row in the cloud */
D.gone = (doors, rows, noteOf, synced) => { if(!rows.length) return []; const there = new Set(rows.map(r => r.client_id)); return doors.filter(m => m.auto && m.id && !there.has(String(m.id)) && synced[m.id] && synced[m.id] === D.sig(D.row(m, noteOf(m)))) };

/* ---------- said out loud ---------- */
/* a code is read digit by digit; a buzzer or flat number up to 999 is read as a number */
D.sayCode = g => { g = String(g || '').trim(); if(!g) return ''; const named = /[a-z]{3,}/i.test(g);
  const t = g.replace(/\b(buzzer|flat|bell|button|block)(\s*)(\d{1,3})(?!\d)/gi, (x, w, s, n) => w + ' \u0001' + n + '\u0002').replace(/\u0001(\d+)\u0002|\d+/g, (x, n) => n || x.split('').join(', ')).replace(/#/g, ' hash ').replace(/\*/g, ' star ').replace(/\s+/g, ' ').replace(/ ,/g, ',').trim();
  return named ? t : 'Gate code ' + t };
/* one line for the last 50 m: side, bike, code, notes. Anything not set is left out */
D.say = ({side, what = 'Door', lock, gate, tip, note}) => { const same = nk(tip) && nk(tip) === nk(note);
  return [side === 'left' ? what + ' on your left' : side === 'right' ? what + ' on your right, watch to cross' : side === 'ahead' ? 'Door ahead' : '', lock === 'high_risk' ? 'High risk, lock your bike' : lock === 'lock' ? 'Lock your bike' : '', D.sayCode(gate), tip, same ? '' : note].map(x => String(x || '').replace(/\s+/g, ' ').trim().replace(/[.\s]+$/, '')).filter(Boolean).join('. ') };

/* ---------- which side ---------- */
/* does the end of a route turn back on itself, even over two quick corners? c = [[lon, lat], ...] */
D.turnsBack = c => { const S = []; let left = 0; for(let i = c.length - 1; i > 0 && left < 800; i--){ const x = (c[i][0] - c[i-1][0]) * kx(c[i][1]), y = (c[i][1] - c[i-1][1]) * KY, len = Math.hypot(x, y); if(len < 1) continue; left += len; S.push({b:Math.atan2(x, y) * 180 / Math.PI, len}) }
  return S.some((s, i) => { let m = 0; for(let j = i + 1; j < S.length && m < 45; j++){ if(Math.abs(turn(s.b, S[j].b)) > 155) return true; m += S[j].len } return false }) };
/* the ways that bring you in with the door on your left for at most `max` seconds more than the one you'd ride anyway */
D.LOOP_S = 90;
D.leftOnes = (L, best, max = D.LOOP_S) => L.filter(r => r.side === 'left' && !r.unproven && r.duration <= best.duration + max && !D.turnsBack(r.geometry.coordinates));
/* a spot well inside the door's side of the road, so a GPS fix a few metres out can't flip it */
D.sidePoint = m => { if(!has(m.brg) || !m.side) return null; const a = (m.brg + (m.side === 'left' ? 270 : 90)) * Math.PI / 180; return {lat:+m.eLat + 12 * Math.cos(a) / KY, lon:+m.eLon + 12 * Math.sin(a) / kx(+m.eLat)} };
/* the side it's on for the way you're really riding: only when you're on its own road, going along it. '' = can't tell */
D.live = (m, me) => { if(!m || !has(m.brg) || !m.side || !(me.speed > 1.5) || me.course == null) return ''; const a = m.brg * Math.PI / 180, x = (me.lon - m.eLon) * kx(+m.eLat), y = (me.lat - m.eLat) * KY;
  if(Math.abs(x * Math.cos(a) - y * Math.sin(a)) > 28) return ''; const d = Math.abs(turn(me.course, m.brg)); return d < 40 ? m.side : d > 140 ? (m.side === 'left' ? 'right' : 'left') : '' };
/* how far to zoom so you and the door both show. up/down/side: screen pixels free around your arrow */
D.zoom = (me, door, brg, up, down, side) => { const a = (brg || 0) * Math.PI / 180, x = (door.lon - me.lon) * kx(me.lat), y = (door.lat - me.lat) * KY, ahead = x * Math.sin(a) + y * Math.cos(a), over = Math.abs(x * Math.cos(a) - y * Math.sin(a));
  const px = Math.min(up / Math.max(4, ahead), down / Math.max(4, -ahead), side / Math.max(4, over)); return Math.max(16, Math.min(19.4, Math.log2(px * 40075016.7 * Math.cos(me.lat * Math.PI / 180) / 512))) };
if(typeof module !== 'undefined' && module.exports) module.exports = D; else root.ArtemisDoors = D;
})(typeof window !== 'undefined' ? window : globalThis);

/* Your real speed on each street, by time of day. Learned from rides with directions on (and past drops), with nothing to tap.
   Works on plain rows, {seg, win, m, s, n, at}: metres and seconds ridden, and how many rides count. No storage and no network in here
   (index.html does that), so tools/test-learn.mjs can test it in Node. */
(function(root){
'use strict';
const V = {};
V.WINS = ['Morning 5-9', 'Evening 4:30-8:30', 'Off-peak'];
const clock = new Intl.DateTimeFormat('en-GB', {timeZone:'Europe/London', hour:'2-digit', minute:'2-digit', hourCycle:'h23'});
/* which part of the day: 0 morning (05:00-09:00), 1 evening peak (16:30-20:30), 2 the rest. London time */
V.win = t => { const [h, m] = clock.format(new Date(t)).split(':').map(Number), x = h * 60 + m; return x >= 300 && x < 540 ? 0 : x >= 990 && x < 1230 ? 1 : 2 };
const FADE = 0.9; // each new ride makes the older ones count a bit less, so a street that changes is relearned
/* add one ride's streets (from ArtemisRouter.times) to the rows, a Map of 'win:seg' -> row. Gives back the rows that changed */
V.add = function(rows, times, now = Date.now()){ const changed = new Set();
  for(const x of times || []){ if(!x.seg || !(x.m > 0) || !(x.s > 0)) continue; const win = V.win(x.t), k = win + ':' + x.seg, r = rows.get(k) || {seg:x.seg, win, m:0, s:0, n:0, at:0};
    r.m = +(r.m * FADE + x.m).toFixed(1); r.s = +(r.s * FADE + x.s).toFixed(1); r.n = +(r.n * FADE + 1).toFixed(2); r.at = now; rows.set(k, r); changed.add(r) }
  return [...changed] };
/* rows from the cloud: the newest of each wins. Gives back the ones that were taken */
V.merge = (rows, L) => (L || []).filter(r => { const k = r.win + ':' + r.seg, o = rows.get(k); if(!r.seg || !(r.m > 0) || !(r.s > 0) || (o && o.at >= r.at)) return false; rows.set(k, r); return true });
/* past drops that were also recorded as rides are only counted once */
V.once = (drops, rides) => { const span = p => [p[0][2], p[p.length-1][2]], R = rides.filter(p => p.length > 1).map(span); return drops.filter(p => { if(p.length < 2) return false; const [a, b] = span(p); return !R.some(([x, z]) => Math.min(b, z) - Math.max(a, x) > (b - a) * 0.3) }) };
V.toRow = r => ({seg:r.seg, win:r.win, metres:r.m, seconds:r.s, passes:r.n, updated_at:new Date(r.at).toISOString()});
V.fromRow = r => ({seg:r.seg, win:r.win, m:+r.metres, s:+r.seconds, n:+r.passes, at:Date.parse(r.updated_at)});
/* for "What Artemis has learned": streets and speed in each part of the day */
V.sums = rows => V.WINS.map((name, w) => { const L = [...rows.values()].filter(r => r.win === w), m = L.reduce((a, r) => a + r.m, 0), s = L.reduce((a, r) => a + r.s, 0); return {name, streets:L.length, kmh:s ? m / s * 3.6 : 0} });
/* blocked "for the rest of today": until 4 in the morning, London time */
V.till4 = (t = Date.now()) => { const [h, m] = clock.format(new Date(t)).split(':').map(Number), left = ((h < 4 ? 240 : 1680) - h * 60 - m) * 60000; let end = t - t % 60000 + left; const [h2] = clock.format(new Date(end)).split(':').map(Number); return end + (4 - h2) * 3600000 }; // the last step is for the nights the clocks change
/* ---------- your shortcuts and blocked streets: {id, kind:'link'|'block', a:[lon, lat], b, seg, name, until (0 = until you clear it), del, t, up} ---------- */
V.live = (L, now = Date.now()) => L.filter(x => !x.del && (!x.until || x.until > now));
V.overRow = x => ({client_id:x.id, kind:x.kind, a_lat:x.a[1], a_lon:x.a[0], b_lat:x.b ? x.b[1] : null, b_lon:x.b ? x.b[0] : null, seg:x.seg || null, name:x.name || null, expires_at:x.until ? new Date(x.until).toISOString() : null, deleted_at:x.del ? new Date(x.del).toISOString() : null, changed_at:new Date(x.t).toISOString()});
V.overFrom = r => { const t = Date.parse(r.changed_at), x = {id:r.client_id, kind:r.kind, a:[r.a_lon, r.a_lat], until:r.expires_at ? Date.parse(r.expires_at) : 0, del:r.deleted_at ? Date.parse(r.deleted_at) : 0, t, up:t}; if(r.b_lat != null) x.b = [r.b_lon, r.b_lat]; if(r.seg) x.seg = r.seg; if(r.name) x.name = r.name; return x };
/* from the cloud: the newest wins, and ones that are over and were never on this phone are left out. Also tidies away old ones that the cloud has */
V.overMerge = (L, rows, now = Date.now()) => { const by = new Map(L.map(x => [x.id, x])); for(const r of rows || []){ const n = V.overFrom(r), o = by.get(n.id); if(o ? n.t > o.t : V.live([n], now).length) by.set(n.id, n) }
  return [...by.values()].filter(x => V.live([x], now).length || x.up !== x.t || now - x.t < 30 * 864e5) };
if(typeof module !== 'undefined' && module.exports) module.exports = V; else root.ArtemisSpeeds = V;
})(typeof window !== 'undefined' ? window : globalThis);

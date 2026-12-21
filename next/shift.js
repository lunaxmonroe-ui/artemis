/* Shift helpers: slow kitchens, where to wait for the next job, and the Uber Pro points counter.
   Used by index.html; also loads in Node for testing. */
(function(root){
'use strict';
const SLOW = 600; // a 10-minute wait counts as slow
const PER_ORDER = 10; // points Uber gives for one order (a double is two orders)
const TIERS = [['Gold', 400], ['Platinum', 800], ['Diamond', 1200]];
const M = (a, b) => Math.hypot((a.lon - b.lon) * 69200, (a.lat - b.lat) * 110540); // metres, near London

// waits in seconds, oldest first: the usual (median) of the last 10
function kitchen(waits){
  const W = (waits || []).filter(x => x > 0 && x < 3 * 3600).slice(-10); if(!W.length) return null;
  const s = W.slice().sort((a, b) => a - b), mid = s.length >> 1, med = s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  return {n:W.length, med, max:s[s.length - 1], slow:med >= SLOW};
}

// points so far this month -> the next tier, and orders a day to reach it by the end of the month
function pro(points, now){
  const d = new Date(now), last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(), daysLeft = last - d.getDate() + 1;
  const p = Math.max(0, Math.floor(+points || 0)); let tier = 'Green', next = null;
  for(const [name, at] of TIERS){ if(p >= at) tier = name; else { next = {name, at}; break } }
  if(!next) return {points:p, tier, next:null, need:0, orders:0, perDay:0, daysLeft};
  const need = next.at - p, orders = Math.ceil(need / PER_ORDER);
  return {points:p, tier, next:next.name, at:next.at, need, orders, perDay:Math.ceil(orders / daysLeft), daysLeft};
}

// past pickups [{lat, lon, t, name}] -> the busiest spots for this time of day
// pins [{lat, lon, name}] = her own waiting spots; o = {me, home, homeward}
function spots(pickups, pins, now, o = {}){
  const d = new Date(now), mins = d.getHours() * 60 + d.getMinutes(), wkend = d.getDay() === 0 || d.getDay() === 6, groups = [];
  for(const p of pickups || []){
    if(!(p.lat && p.lon)) continue;
    let g = groups.find(x => M(x, p) < 250);
    if(!g){ g = {lat:p.lat, lon:p.lon, n:0, score:0, names:{}}; groups.push(g) }
    g.n++; g.lat += (p.lat - g.lat) / g.n; g.lon += (p.lon - g.lon) / g.n; if(p.name) g.names[p.name] = (g.names[p.name] || 0) + 1;
    let w = 0.15; // any time
    if(p.t){ const q = new Date(p.t), gap = Math.abs(q.getHours() * 60 + q.getMinutes() - mins), near = Math.min(gap, 1440 - gap), we = q.getDay() === 0 || q.getDay() === 6;
      if(near <= 90) w = we === wkend ? 1 : 0.6 }
    g.score += w;
  }
  const learned = groups.filter(g => g.n >= 2).map(g => { const top = Object.entries(g.names).sort((a, b) => b[1] - a[1])[0];
    return {lat:g.lat, lon:g.lon, name:top ? 'Near ' + top[0] : 'Busy pickup strip', pickups:g.n, score:g.score, kind:'learned'} });
  const mine = (pins || []).map(p => ({lat:p.lat, lon:p.lon, name:p.name || 'My waiting spot', pickups:0, score:0, kind:'pin'}));
  const all = [...learned, ...mine];
  for(const s of all){ s.away = o.me ? M(o.me, s) : null; s.home = o.home ? M(o.home, s) : null }
  let L = all;
  if(o.homeward && o.home && o.me){ const now0 = M(o.me, o.home); L = all.filter(s => s.home < now0 - 150) } // only spots that bring you closer to home
  L.sort((a, b) => o.homeward && o.home ? a.home - b.home || b.score - a.score
    : (b.score - a.score) || (a.away ?? 0) - (b.away ?? 0));
  const best = L.filter(s => s.kind === 'learned').slice(0, 3), pinned = L.filter(s => s.kind === 'pin').sort((a, b) => o.homeward ? a.home - b.home : (a.away ?? 0) - (b.away ?? 0));
  return {busiest:best, mine:pinned};
}

const api = {kitchen, pro, spots, SLOW, PER_ORDER, TIERS};
if(typeof module === 'object' && module.exports) module.exports = api; else root.ArtemisShift = api;
})(this);

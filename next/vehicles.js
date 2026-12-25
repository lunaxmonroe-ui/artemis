/* What Artemis can ride, and everything that differs between them, in one place. To add Motorcycle later: copy moped, change the numbers.
   Bicycle is what Artemis has always been: its map, saved rides and speeds keep the names they had.
   Also reads the times on road signs ("Mo-Fr 07:00-19:00"). Used by index.html, router.js and tools/build-moped.mjs; loads in Node too. */
(function(root){
'use strict';
const V = {};
// mile: what a mile costs in £ (nothing on her own bicycle; not known yet for the moped, so its pay is shown before costs)
// home: minutes before the finish time when offers start counting the ride home
V.LIST = {
  bicycle: {id:'bicycle', name:'Bicycle', motor:false, home:45, mile:0, start:'Starting cycling route'},
  moped: {id:'moped', name:'Moped', motor:true, home:30, mile:null, start:'Starting moped route',
    top:14.3,                    // m/s: 32 mph, never timed any faster
    pace:11.4, paceMin:7, paceMax:14.3, // m/s it averages between junctions on an open road, until her own rides say better
    lights:15, night:7,          // usual wait at traffic lights, and after 11 at night
    graph:'moped.json'}          // pack/moped.json, made by tools/build-moped.mjs
};
V.get = id => V.LIST[id] || V.LIST.bicycle;
/* phone storage: Bicycle keeps the plain names (so everything saved before Moped is Bicycle's), any other vehicle gets its own */
V.OWN = new Set(['rides1', 'avoid1', 'droptr1', 'droptrT', 'tl1', 'cruiseMs', 'bikeMs', 'over1', 'spdSeen', 'spdPull', 'spdUp', 'ofReal']);
V.key = (id, k) => V.get(id).id !== 'bicycle' && V.OWN.has(k) ? V.get(id).id + '.' + k : k;

/* ---------- times on signs ----------
   "Mo-Fr 07:00-10:00,16:00-19:00; Sa 09:00-12:00" -> [[days, from, to], ...]: days is a bit for each day (Monday 1), minutes after midnight, to can be past 1440.
   null = can't be sure, so the road counts as shut all the time. Bank holidays are never treated as open */
const DAY = {mo:0, tu:1, we:2, th:3, fr:4, sa:5, su:6}, ALL = 127;
V.times = s => { s = String(s || '').trim().toLowerCase().replace(/^\(|\)$/g, '').replace(/\s*[–—]\s*/g, '-').trim(); if(s === '24/7') return [[ALL, 0, 1440]]; if(!s) return null; const out = [];
  let days = null; for(let p of s.split(/\s*[;,]\s*/)){ p = p.trim(); if(!p) continue; if(/^(ph|sh)(\s+off)?$/.test(p)) continue; // shut on ordinary days still counts as shut on holidays
    const m = /^((?:(?:mo|tu|we|th|fr|sa|su)(?:\s*-\s*(?:mo|tu|we|th|fr|sa|su))?)?)\s*((?:\d{1,2}:\d\d\s*-\s*\d{1,2}:\d\d)?)$/.exec(p); if(!m || (!m[1] && !m[2])) return null;
    if(m[1]){ const [a, b = a] = m[1].split('-').map(x => DAY[x.trim()]); let d = 0; for(let i = a; ; i = (i + 1) % 7){ d |= 1 << i; if(i === b) break } days = days && days.open ? {d:days.d | d, open:true} : {d, open:true} } // "Mo,We 09:00-10:00": days add up until a time is given
    if(m[2]){ const t = m[2].split('-').map(x => { const [h, n] = x.trim().split(':').map(Number); return h > 24 || n > 59 ? NaN : h * 60 + n }); if(t.some(x => !(x >= 0))) return null; out.push([days ? days.d : ALL, t[0], t[1] <= t[0] ? t[1] + 1440 : t[1]]); if(days) days.open = false } }
  if(days && days.open) out.push([days.d, 0, 1440]); return out.length ? out : null };
/* "no @ (Mo-Fr 07:00-19:00); destination @ ..." -> [[value, condition], ...] */
V.conds = s => { const out = [], re = /([a-z_|\-0-9. ]+?)\s*@\s*(\((?:[^()]|\([^()]*\))*\)|[^;]+)\s*(?:;|$)/gi; let m; while((m = re.exec(String(s || '')))) out.push([m[1].trim().toLowerCase(), m[2].trim()]); return out };
const clock = new Intl.DateTimeFormat('en-GB', {timeZone:'Europe/London', weekday:'short', hour:'2-digit', minute:'2-digit', hourCycle:'h23'});
/* London day (0 = Monday) and minutes after midnight */
V.london = t => { const p = Object.fromEntries(clock.formatToParts(new Date(t)).map(x => [x.type, x.value])); return [DAY[p.weekday.slice(0, 2).toLowerCase()], +p.hour * 60 + +p.minute] };
/* do the times cover any moment between now + a and now + b minutes? at = V.london(now) */
V.during = (R, [day, min], a = 0, b = 0) => R.some(([d, f, t]) => { for(let k = -1; k < 2; k++) if(d & (1 << ((day + k + 7) % 7)) && min + a < t + k * 1440 && min + b >= f + k * 1440) return true; return false });
if(typeof module !== 'undefined' && module.exports) module.exports = V; else root.ArtemisVehicles = V;
})(typeof window !== 'undefined' ? window : globalThis);

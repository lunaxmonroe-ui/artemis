/* One check for every coordinate that becomes a pin, a saved door or a cached lookup. Bad values are refused with a reason and never
   quietly swapped or guessed. Used by index.html; also loads in Node for testing (module.exports). */
(function(root){
'use strict';
const C = {}, AREA = C.AREA = {minLat:51.28, maxLat:51.70, minLon:-0.52, maxLon:0.34}; // Greater London
const num = v => typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN; // null, undefined, '' and true are not 0 or 1
const inside = (lat, lon) => lat >= AREA.minLat && lat <= AREA.maxLat && lon >= AREA.minLon && lon <= AREA.maxLon;
/* '' = fine, else why not: 'missing' | 'zero' | 'swapped' | 'range' | 'outside' */
C.why = function(p){
  const lat = num(p && p.lat), lon = num(p && p.lon);
  if(!Number.isFinite(lat) || !Number.isFinite(lon)) return 'missing';
  if(Math.abs(lat) < 0.01 && Math.abs(lon) < 0.01) return 'zero';
  if(inside(lon, lat)) return 'swapped';
  if(Math.abs(lat) > 90 || Math.abs(lon) > 180) return 'range';
  return inside(lat, lon) ? '' : 'outside';
};
C.ok = p => C.why(p) === '';
C.real = p => { const w = C.why(p); return w === '' || w === 'outside' }; // a real place on Earth, wherever it is (for GPS)
C.SAY = {missing:"Couldn't find a location for that", zero:"Couldn't find a location for that", swapped:'That location came back the wrong way round, so no pin was dropped', range:"That location isn't valid, so no pin was dropped", outside:'That location is outside London, so no pin was dropped'};
C.r6 = v => Math.round(v * 1e6) / 1e6; // about 0.1 m

/* ---------- looked-up addresses, kept so the same one isn't asked for again ----------
   Google's terms allow a position to be kept for 30 days at most; OpenStreetMap's have no limit, but the map does change */
C.DAYS = {google:30, online:180};
const sq = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
/* only full addresses: without a postcode the same words can mean two streets */
C.key = a => a && a.num && a.street && a.pc ? [sq(a.num), sq(a.street), sq(a.pc)].join('|') : '';
C.entry = (a, src, p, now) => { const k = C.key(a); return k && C.DAYS[src] && C.ok(p) ? {key:k, source:src, lat:C.r6(+p.lat), lon:C.r6(+p.lon), postcode:p.pc || a.pc, like:p.like || null, fetched_at:new Date(now).toISOString(), expires_at:new Date(now + C.DAYS[src] * 864e5).toISOString()} : null };
C.live = (r, now) => !!r && !!C.DAYS[r.source] && C.ok(r) && Date.parse(r.expires_at) > now && Date.parse(r.fetched_at) + C.DAYS[r.source] * 864e5 > now;

/* "asked, and it isn't there": remembered for a week, so a house nobody has mapped isn't asked for every time. Only after a real answer, never after an error */
C.NO_DAYS = 7;
C.noLive = (t, now) => Number.isFinite(t) && t <= now && now - t < C.NO_DAYS * 864e5;

/* Google's answers -> the house, or null. Rooftop only, on the right street, in the right postcode. A different letter (31 for 31C) is kept
   but says so in `like` */
C.google = function(res, a, streetOk){
  const comp = (x, t) => ((x.address_components || []).find(c => c.types.includes(t)) || {}).long_name || '', n = String(a.num || '').toLowerCase().replace(/\s+/g, ''), bare = s => (String(s).match(/^\d+/) || [''])[0];
  const L = (res || []).filter(x => x.geometry && x.geometry.location_type === 'ROOFTOP').map(x => { const l = x.geometry.location, g = k => typeof l[k] === 'function' ? l[k]() : l[k]; return {lat:g('lat'), lon:g('lng'), pc:comp(x, 'postal_code'), num:comp(x, 'street_number').toLowerCase().replace(/\s+/g, ''), street:comp(x, 'route')} })
    .filter(x => C.ok(x) && bare(n) && bare(x.num) === bare(n) && /^\d+[a-z]?$/.test(x.num) && streetOk(x.street, a.street) && (!a.pc || !x.pc || sq(x.pc) === sq(a.pc)));
  const same = L.filter(x => x.num === n), h = same[0] || L[0]; if(!h) return null;
  const far = (p, q) => Math.hypot((p.lat - q.lat) * 110540, (p.lon - q.lon) * 69200) > 400;
  if(!a.pc && (same.length ? same : L).some(x => far(x, h))) return null; // two streets of that name: don't pick one
  return {lat:h.lat, lon:h.lon, pc:h.pc || a.pc || '', like:h.num === n ? '' : h.num.toUpperCase()};
};
if(typeof module !== 'undefined' && module.exports) module.exports = C; else root.ArtemisCoord = C;
})(typeof window !== 'undefined' ? window : globalThis);

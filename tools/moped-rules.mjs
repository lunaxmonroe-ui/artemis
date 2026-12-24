// Which roads a moped or motorcycle may use, worked out from the tags on the map. Used by build-moped.mjs, checked by test-moped.mjs.
// When in doubt a road is shut: a missed short cut costs a minute, a wrong turn costs a fine.
import {createRequire} from 'node:module';
const V = createRequire(import.meta.url)('../next/vehicles.js');
const ROAD = /^(trunk|primary|secondary|tertiary|unclassified|residential|living_street)(_link)?$/;
const OPEN = /^(yes|designated|permissive|official)$/, DEST = /^(destination|customers)$/;
const MINE = ['motorcycle', 'motor_vehicle', 'vehicle', 'access']; // the most exact sign wins. Over 28 mph it's a motorcycle in law, whatever it's called
const kind = v => !v ? '' : OPEN.test(v) ? 'open' : DEST.test(v) ? 'dest' : 'shut'; // private, permit, delivery, bus, "no;destination"...: shut
const worst = (a, b) => ({shut:3, dest:2, open:1, '':0})[a] >= ({shut:3, dest:2, open:1, '':0})[b] ? a : b;
/* one side of the road: {k:'open'|'dest'|'shut', T:[times it's shut] or null} */
function side(t, dir){
  let k = '', T = [];
  for(const m of MINE){ const v = kind(t[m + ':' + dir] ?? t[m]); if(v){ k = v; break } }
  if(t.moped === 'no') k = 'shut';
  for(const m of MINE){ const c = [t[m + ':conditional'], t[m + ':' + dir + ':conditional']].filter(Boolean); if(!c.length) continue;
    for(const s of c){ const L = V.conds(s); if(!L.length) return {k:'shut', T:null};
      for(const [v, when] of L){ const x = kind(v), R = V.times(when);
        if(x === 'open' || x === 'dest'){ // open at times. Shut the rest of the time only if the plain sign says so
          if(x === 'dest' && k !== 'shut') k = 'dest'; continue }
        if(/^\(?\s*(weight|maxweight|width|height|length|axles|trailer|hgv)\b/i.test(when)) continue; // about lorries
        if(R) T.push(...R); else return {k:'shut', T:null} } }
    break }
  return {k, T:T.length ? T : null};
}
/* {no:'' or why not, f:bits (1 one-way, 2 one-way backwards), dest:only to get to a door, fT, bT:times each direction is shut} */
export function road(t){
  const h = t.highway || '', out = {no:'', f:0, dest:false, fT:null, bT:null}, no = w => ({...out, no:w});
  if(!ROAD.test(h) && h !== 'service') return no(h === 'motorway' || h === 'motorway_link' ? 'motorway' : 'not a road'); // cycle paths, parks, towpaths, footpaths, pedestrian streets: whatever else the tags say
  if(t.motorroad === 'yes') return no('motorway'); if(t.area === 'yes' || t.construction || t.indoor === 'yes') return no('not a road');
  if(/^(parking_aisle|drive-through|emergency_access)$/.test(t.service || '')) return no('car park'); if(t.towpath === 'yes' || /towpath/i.test(t.name || '')) return no('towpath');
  if(t.bus === 'designated' && !MINE.slice(0, 3).some(m => t[m])) { if(h === 'service') return no('bus only') }
  if(t.bicycle_road === 'yes' || t.cyclestreet === 'yes') return no('cycle street');
  const F = side(t, 'forward'), B = side(t, 'backward'), rb = t.junction === 'roundabout' || t.junction === 'circular', ow = t['oneway:motorcycle'] || t['oneway:motor_vehicle'] || t.oneway;
  let f = F.k !== 'shut', b = B.k !== 'shut';
  if(['yes', '1', 'true'].includes(ow) || (rb && ow !== 'no')) b = false; else if(ow === '-1' || ow === 'reverse') f = false; else if(ow === 'reversible' || ow === 'alternating' && h === 'service') return no('changes direction');
  const oc = t['oneway:conditional']; if(oc && b) for(const [v, when] of V.conds(oc)) if(v === 'yes'){ const R = V.times(when); if(R) B.T = [...(B.T || []), ...R]; else b = false } else if(v === '-1') f = false;
  if(!f && !b) return no('closed to motors');
  out.f = f && b ? 0 : f ? 1 : 2; out.fT = f ? F.T : null; out.bT = b ? B.T : null;
  const k = worst(f ? F.k : '', b ? B.k : ''); out.dest = k === 'dest' || (h === 'service' && k !== 'open') || (h === 'service' && /^(alley|driveway)$/.test(t.service || ''));
  return out;
}
/* a bollard, planter or gate: can a moped legally and really get past? */
const PAST = /^(cattle_grid|entrance|toll_booth|border_control|kerb|height_restrictor|width_restrictor|sally_port|city_wall|ditch|retaining_wall|guard_rail|wall|fence|hedge|bridge|traffic_island)$/;
export function nodeShut(t){
  let k = ''; for(const m of MINE){ k = kind(t[m]); if(k) break }
  if(t.locked === 'yes' || t.moped === 'no') return true;
  if(MINE.some(m => t[m + ':conditional'])) return true; // a gate that's open at times: which times is rarely on the map
  if(t.barrier && !PAST.test(t.barrier)) return k !== 'open' && k !== 'dest';
  return k === 'shut';
}
/* does this banned turn apply? {rule, T:times or null = always}, or null */
export function turn(t){
  if(/motorcycle|motor_vehicle/.test(t.except || '')) return null; const T = /^(no|only)_/, own = t['restriction:motorcycle'];
  if(own) return T.test(own) ? {rule:own, T:null} : null; if(T.test(t.restriction || '')) return {rule:t.restriction, T:null};
  const c = V.conds(t['restriction:conditional'] || t['restriction:motorcycle:conditional']).filter(x => T.test(x[0])); if(!c.length) return null;
  if(/^\(?\s*(weight|maxweight|width|height|length)\b/i.test(c[0][1])) return null; return {rule:c[0][0], T:V.times(c[0][1])};
}
/* speed limit in mph, 0 = not on the map */
export function limit(t){
  const s = String(t.maxspeed || t['maxspeed:forward'] || '').trim().toLowerCase(), m = /^(\d{1,3}(?:\.\d+)?)\s*(mph|km\/h|kmh)?$/.exec(s);
  if(m) return Math.round(m[2] === 'mph' ? +m[1] : +m[1] / 1.609344); const z = /^gb:(?:zone|urban)?:?(20|30)$/.exec(s); if(z) return +z[1];
  return {'gb:nsl_single':60, 'gb:nsl_dual':70, national:60, 'gb:nsl_restricted':30, 'gb:urban':30}[s] || 0;
}
/* fast dual carriageways: the North Circular and anything like it. Crossing one is fine */
export const fast = t => /^(trunk|primary)(_link)?$/.test(t.highway || '') && (limit(t) >= 50 || /\b(A406|A12|A102|A1\(M\))\b/.test(t.ref || '') || (/\bA10\b/.test(t.ref || '') && /great cambridge/i.test(t.name || '')) || (/^(north circular road|pinkham way|great cambridge road|angel road)$/i.test(t.name || '')) || (limit(t) >= 40 && t.oneway === 'yes' && /^trunk/.test(t.highway)));

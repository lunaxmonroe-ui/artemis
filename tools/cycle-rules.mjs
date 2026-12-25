// Which ways the test app (next/) may send a push bike down, worked out from the tags on the map. Used by build-graph.mjs, checked by tools/test-router.mjs.
// Ordinary public streets rarely carry a bicycle tag and are fine to ride. Anything else (paths, alleys, service roads, pedestrian streets) needs one that says yes.
export const BIKE = /^(yes|designated|permissive|official)$/;
const BIKE_NO = /^(no|dismount|use_sidepath|private|customers)$/;
const NEVER = /^(private|customers)$/;                                  // a bicycle tag doesn't open these
const SHUT = /^(no|permit|permits|residents|delivery|employees|staff|military|agricultural|forestry|emergency|official|unknown)$/; // only with a bicycle tag
const STREET = /^(trunk|primary|secondary|tertiary|unclassified|residential|living_street)(_link)?$/;

/* '' = fine to ride, otherwise why not */
export function whyNot(t){
  const b = t.bicycle || '', yes = BIKE.test(b), h = t.highway;
  if(h === 'steps') return 'steps';
  if(BIKE_NO.test(b) || t.motorroad === 'yes') return 'no cycling';
  if(/\b(no|dismount|private)\b/.test(t['bicycle:conditional'] || '')) return 'no cycling at times';
  if(NEVER.test(t.access || '') || (NEVER.test(t.vehicle || '') && !yes)) return 'private';
  if((SHUT.test(t.access || '') || SHUT.test(t.vehicle || '')) && !yes) return 'closed';
  if(STREET.test(h) || h === 'cycleway' || yes) return '';
  return h === 'service' ? 'unchecked service road' : 'unchecked path';
}
/* may a bike use this one-way street the other way? 1 = one-way forward, 2 = one-way backward, 4 = both ways for bikes */
export function oneWay(t){
  const rb = t.junction === 'roundabout' || t.junction === 'circular', ow = t.oneway, ob = t['oneway:bicycle'];
  if(ob === 'yes' || ob === '1') return 1;
  if(ob === '-1') return 2;
  let f = ow === 'yes' || ow === '1' || ow === 'true' || (rb && ow !== 'no') ? 1 : ow === '-1' || ow === 'reverse' ? 2 : 0;
  const cw = [t.cycleway, t['cycleway:left'], t['cycleway:right'], t['cycleway:both']].join(' ');
  if(f && (ob === 'no' || /opposite/.test(cw) || ['left', 'right', 'both'].some(s => t[`cycleway:${s}:oneway`] === 'no'))) f |= 4;
  return f;
}
/* a bollard, planter or gate on the way: can a bike get through without getting off? Plain bollards and planters: yes */
export function barrierShut(t){
  const b = t.bicycle || '', yes = BIKE.test(b);
  if(BIKE_NO.test(b) || t.locked === 'yes' || NEVER.test(t.access || '')) return true;
  if(yes) return false;
  return SHUT.test(t.access || '') || SHUT.test(t.vehicle || '') || /^(stile|turnstile|full-height_turnstile|kissing_gate|wall|fence|hedge|debris)$/.test(t.barrier || '');
}
/* does this banned turn apply to bikes? gives the rule, or '' */
export function turnRule(t){
  const own = t['restriction:bicycle']; if(own) return /^(no|only)_/.test(own) ? own : '';
  return /^(no|only)_/.test(t.restriction || '') && !/bicycle/.test(t.except || '') ? t.restriction : '';
}
/* a crossing (or the island in the middle of one) the map says bikes may ride over: often the only link between a cycle path and the road it leads to.
   One that doesn't say so is for walking, and pavements stay out */
export const bikeCrossing = t => /^(crossing|traffic_island)$/.test(t.footway || '') && t.highway !== 'steps' && !whyNot(t);

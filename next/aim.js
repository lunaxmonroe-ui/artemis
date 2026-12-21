/* Which way the arrow points. Moving: the way you're really going (or the road you're on, when it agrees).
   Slowed or stopped on the bike: the compass, corrected by how far out it was while you were riding, so lights and mounts
   don't swing the arrow round. On foot: the plain compass. Used by index.html; also loads in Node for testing. */
(function(root){
'use strict';
const diff = (a, b) => ((a - b + 540) % 360) - 180, turn = (a, b) => (a + b + 720) % 360;
const FRESH = 4000, KEEP = 90000; // a GPS direction is good for 4 s; the compass correction for a minute and a half after riding
function make(){
  let cmp = null, cmpT = 0, off = null, offT = 0, last = null, lastT = 0, prev = null;
  return {
    // h: degrees from north, acc: how far out the phone thinks it is (iPhone: negative = not working)
    compass(h, acc, t){ if(h == null || !isFinite(h) || (acc != null && (acc < 0 || acc > 60))) return false; cmp = (h + 360) % 360; cmpT = t; return true },
    // course: GPS direction or null, road: direction of the route where you are (null when you're not on it)
    fix({speed, course, road, t}){
      if(course == null || speed < 1.5){ prev = null; return }
      last = road != null && Math.abs(diff(course, road)) < 45 ? road : course; lastT = t;
      if(speed > 3 && cmp != null && t - cmpT < 2000 && prev != null && Math.abs(diff(course, prev)) < 12){ // riding steadily: see how far out the compass is
        const d = diff(course, cmp); off = off == null || t - offT > KEEP || Math.abs(diff(d, off)) > 60 ? d : turn(off, diff(d, off) * 0.3); off = diff(off, 0); offT = t }
      prev = course;
    },
    heading(t, walking){
      if(last != null && t - lastT < FRESH) return last;
      if(walking) return cmp ?? last;
      if(cmp != null && off != null && t - offT < KEEP) return turn(cmp, off);
      if(last != null && t - lastT < KEEP) return last; // compass not trusted yet: stay put rather than swing round
      return cmp ?? last;
    }};
}
const Aim = {make, diff};
if(typeof module !== 'undefined' && module.exports) module.exports = Aim; else root.ArtemisAim = Aim;
})(typeof window !== 'undefined' ? window : globalThis);

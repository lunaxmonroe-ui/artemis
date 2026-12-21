/* Where a photo was taken, if the phone left the location in it: photo.where(ArrayBuffer) -> {lat, lon} or null.
   Screenshots never have one. The photo itself never leaves the phone. Used by index.html; also loads in Node for testing. */
(function(root){
'use strict';
function where(buf){
  try{
    const v = new DataView(buf); if(v.byteLength < 12 || v.getUint16(0) !== 0xFFD8) return null; let p = 2;
    while(p + 4 < v.byteLength){ const m = v.getUint16(p), len = v.getUint16(p + 2); if((m & 0xFF00) !== 0xFF00 || m === 0xFFDA) return null;
      if(m === 0xFFE1 && v.getUint32(p + 4) === 0x45786966) return gps(v, p + 10); p += 2 + len }
  }catch(e){} return null;
}
function gps(v, t){ // t: where the photo's own tags start
  const le = v.getUint16(t) === 0x4949, u16 = o => v.getUint16(o, le), u32 = o => v.getUint32(o, le);
  const find = (dir, tag) => { const n = u16(dir); for(let i = 0; i < n; i++){ const e = dir + 2 + i * 12; if(u16(e) === tag) return e } return 0 };
  const g0 = find(t + u32(t + 4), 0x8825); if(!g0) return null; const g = t + u32(g0 + 8);
  const ref = tag => { const e = find(g, tag); return e ? String.fromCharCode(v.getUint8(e + 8)) : '' }, deg = tag => { const e = find(g, tag); if(!e || u32(e + 4) < 3) return NaN; const o = t + u32(e + 8); return [0, 1, 2].reduce((s, i) => s + u32(o + i * 8) / (u32(o + i * 8 + 4) || NaN) / 60 ** i, 0) };
  const lat = deg(2) * (ref(1) === 'S' ? -1 : 1), lon = deg(4) * (ref(3) === 'W' ? -1 : 1);
  return Number.isFinite(lat) && Number.isFinite(lon) && (lat || lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? {lat, lon} : null;
}
const Photo = {where};
if(typeof module !== 'undefined' && module.exports) module.exports = Photo; else root.ArtemisPhoto = Photo;
})(typeof window !== 'undefined' ? window : globalThis);

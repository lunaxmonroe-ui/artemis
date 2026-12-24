// British National Grid to GPS: [lat, lon]. The same sums as build-addr.mjs
export function toLatLon(E, N){ // British National Grid to GPS
  const a = 6377563.396, b = 6356256.909, F0 = 0.9996012717, p0 = 49 * Math.PI / 180, l0 = -2 * Math.PI / 180, N0 = -100000, E0 = 400000, e2 = 1 - b*b / (a*a), n = (a - b) / (a + b);
  let p = p0, M = 0; do{ p = (N - N0 - M) / (a * F0) + p; const d = p - p0, s = p + p0;
    M = b * F0 * ((1 + n + 1.25*n*n + 1.25*n**3) * d - (3*n + 3*n*n + 2.625*n**3) * Math.sin(d) * Math.cos(s) + (1.875*n*n + 1.875*n**3) * Math.sin(2*d) * Math.cos(2*s) - 35/24 * n**3 * Math.sin(3*d) * Math.cos(3*s)) }while(N - N0 - M >= 0.00001);
  const sp = Math.sin(p), cp = Math.cos(p), tp = Math.tan(p), nu = a * F0 / Math.sqrt(1 - e2*sp*sp), rho = a * F0 * (1 - e2) / (1 - e2*sp*sp) ** 1.5, eta = nu / rho - 1, d = E - E0;
  const la = p - tp / (2*rho*nu) * d**2 + tp / (24*rho*nu**3) * (5 + 3*tp**2 + eta - 9*tp**2*eta) * d**4, lo = l0 + d / (cp*nu) - d**3 / (6*cp*nu**3) * (nu/rho + 2*tp**2) + d**5 / (120*cp*nu**5) * (5 + 28*tp**2 + 24*tp**4);
  const N1 = a / Math.sqrt(1 - e2 * Math.sin(la)**2), x = N1 * Math.cos(la) * Math.cos(lo), y = N1 * Math.cos(la) * Math.sin(lo), z = (1 - e2) * N1 * Math.sin(la);
  const S = 1 - 20.4894e-6, sec = Math.PI / 648000, rx = 0.1502*sec, ry = 0.2470*sec, rz = 0.8421*sec;
  const X = 446.448 + S*x - rz*y + ry*z, Y = -125.157 + rz*x + S*y - rx*z, Z = 542.060 - ry*x + rx*y + S*z;
  const A = 6378137, E2 = 0.00669437999014, q = Math.hypot(X, Y); let L = Math.atan2(Z, q * (1 - E2)); for(let i = 0; i < 6; i++){ const v = A / Math.sqrt(1 - E2 * Math.sin(L)**2); L = Math.atan2(Z + E2 * v * Math.sin(L), q) }
  return [L * 180 / Math.PI, Math.atan2(Y, X) * 180 / Math.PI];
}

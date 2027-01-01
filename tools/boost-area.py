# Uber's Boost+ area, traced from Luna's screenshots of the Boost+ map (1 Jan 2027). Prints B.BOOST_AREA for supabase/functions/offer/brain.js: [[[lon, lat], ...]]
# python3 tools/boost-area.py <zoomed-in screenshot> [<zoomed-out screenshot>]   (needs numpy, opencv; the screenshots stay out of this public repo)
# Each screenshot is laid on the real main roads (pack/graph-next.json): a sweep of scales with phase correlation, then a closer fit. The blue shading is the area; the zoomed-in picture wins where both show it.
# Check the printed places, and look at boost-*-fit.png (red: the real roads) before using it. The map part of an iPhone screenshot is y 340 to 1825 (under the title bar, above the bottom sheet)
import json, math, sys, numpy as np, cv2
HERE = __file__.rsplit('/', 2)[0] if '/' in __file__ else '..'; Y0, Y1 = 340, 1825
G = json.load(open(HERE + '/pack/graph-next.json')); N = np.array(G['nodes'], dtype=np.float64).reshape(-1, 2); SC, L0 = G['scale'], G['lat0']
LON = np.radians(N[:, 0] / SC); MY = np.log(np.tan(math.pi / 4 + np.radians(L0 + N[:, 1] / SC) / 2)); WAYS = [np.array(W[3:]) for W in G['ways'] if W[0] <= 1]
CLON, CMY = np.radians(-0.1115), math.log(math.tan(math.pi / 4 + math.radians(51.5635) / 2))
def roads(im):
    g = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY); r = ((cv2.medianBlur(g, 15).astype(np.float32) - g) > 6).astype(np.float32); r[:Y0] = 0; r[Y1:] = 0; return r
def render(shape, k, x0, y0, th=3):
    c = np.zeros(shape, np.uint8)
    for W in WAYS: cv2.polylines(c, [np.stack([k * LON[W] + x0, -k * MY[W] + y0], 1).astype(np.int32)], False, 1, th)
    return c.astype(np.float32)
def fit(im, name):
    h, w = im.shape[:2]; r = roads(im); A = cv2.GaussianBlur(r, (0, 0), 3); win = cv2.createHanningWindow((w, h), cv2.CV_32F); best = None
    for k in range(100000, 600001, 4000):
        x0, y0 = w / 2 - k * CLON, (Y0 + Y1) / 2 + k * CMY; (dx, dy), s = cv2.phaseCorrelate(cv2.GaussianBlur(render((h, w), k, x0, y0), (0, 0), 3), A, win)
        if best is None or s > best[0]: best = (s, k, x0 + dx, y0 + dy)
    _, k, x0, y0 = best; dist = cv2.distanceTransform((1 - r).astype(np.uint8), cv2.DIST_L2, 3)
    def cost(p):  # mean distance from the real roads to the picture's, a point off the picture counting as far
        m = render((h, w), *p, 1) > 0; return float(np.minimum(dist[m], 12).mean()) if m.sum() > 500 else 1e9
    p = [k, x0, y0]; c = cost(p)
    for step in [(k * 0.01, 4), (k * 0.003, 2), (k * 0.001, 1)]:
        for _ in range(20):
            moved = False
            for i, d in enumerate([step[0], step[1], step[1]]):
                for sgn in (1, -1):
                    q = list(p); q[i] += sgn * d; cq = cost(q)
                    if cq < c: p, c, moved = q, cq, True
            if not moved: break
    ov = im.copy(); ov[render((h, w), *p, 2) > 0] = (0, 0, 255); cv2.imwrite(f'boost-{name}-fit.png', ov)
    print(f'{name}: {1 / (p[0] / (6378137 * math.cos(math.radians(51.56)))):.1f} m a pixel, roads {c:.1f} px apart on average', file=sys.stderr); return p
def blue(im):
    b, g, r = [im[:, :, i].astype(np.int16) for i in range(3)]; m = (((b - r) > 22) & ((b - g) > 20)).astype(np.uint8); m[:Y0] = 0; m[Y1:] = 0
    return cv2.morphologyEx(cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8)), cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
dlat, dlon = 0.0004, 0.00064; lats = np.arange(51.66, 51.42, -dlat); lons = np.arange(-0.34, 0.08, dlon); LO, LA = np.meshgrid(lons, lats); out = np.zeros(LO.shape, np.uint8)
for n, f in reversed(list(enumerate(sys.argv[1:3]))):  # the zoomed-out one first, so the zoomed-in one is laid over it
    im = cv2.imread(f); h, w = im.shape[:2]; k, x0, y0 = fit(im, 'zoomed-out' if n else 'zoomed-in'); m = blue(im)
    x = k * np.radians(LO) + x0; y = -k * np.log(np.tan(math.pi / 4 + np.radians(LA) / 2)) + y0; inn = (x >= 4) & (x < w - 4) & (y >= Y0 + 5) & (y < Y1 - 5)
    out[inn] = m[y[inn].astype(int), x[inn].astype(int)]
_, lab, st, _ = cv2.connectedComponentsWithStats(out, 8); out = (lab == 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA]))).astype(np.uint8)  # the one big area: not street names or road lines
ff = out.copy(); cv2.floodFill(ff, None, (0, 0), 1); out |= 1 - ff  # holes under the "+£/active hour" pills
cs, _ = cv2.findContours(out, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE); P = [[[round(float(lons[i]), 5), round(float(lats[j]), 5)] for i, j in cv2.approxPolyDP(c, 1.0, True)[:, 0, :]] for c in cs if cv2.contourArea(c) >= 30]
for name, la, lo in [('Highbury', 51.552, -0.097), ('Holloway Road', 51.5526, -0.1131), ('Finsbury Park', 51.5642, -0.1065), ('Archway', 51.5653, -0.1353), ('Harringay', 51.5774, -0.1052), ('Crouch End', 51.5797, -0.1235), ('Wood Green', 51.5975, -0.1097), ('Soho', 51.5136, -0.1365)]:
    print(f'{name:14s} {"in" if out[int(round((51.66 - la) / dlat)), int(round((lo + 0.34) / dlon))] else "out"}', file=sys.stderr)
print(json.dumps(P, separators=(',', ':')))

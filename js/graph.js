// Compact reverse graph (pipeline/graphs.py) and a grid index for snapping.
const MAGIC = 0x57494731, X0 = 402000, Y0 = 5505000, STEP = 2, GRID = 500;
export const MAX_SNAP_M = 1000;

export function parse(buf) {
  const h = new Uint32Array(buf, 0, 4);
  if (h[0] !== MAGIC) throw new Error("not a graph file");
  const n = h[1], m = h[2];
  let o = 16;
  const offsets = new Uint32Array(buf, o, n + 1); o += 4 * (n + 1);
  const src = new Uint32Array(buf, o, m); o += 4 * m;
  const t = new Uint16Array(buf, o, m); o += 2 * m + ((4 - ((2 * m) % 4)) % 4);
  const qx = new Uint16Array(buf, o, n); o += 2 * n;
  const qy = new Uint16Array(buf, o, n); o += 2 * n;
  // bit 1: per node, may a place join the road here (no motorway-only nodes); older files: everywhere
  const access = h[3] & 1 ? new Uint8Array(buf, o, n) : null;
  const x = new Float64Array(n), y = new Float64Array(n);
  for (let i = 0; i < n; i++) { x[i] = X0 + qx[i] * STEP; y[i] = Y0 + qy[i] * STEP; }
  return { n, m, offsets, src, t, x, y, access };
}

function index(g) {
  if (g._grid) return g._grid;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < g.n; i++) {
    x0 = Math.min(x0, g.x[i]); x1 = Math.max(x1, g.x[i]); y0 = Math.min(y0, g.y[i]); y1 = Math.max(y1, g.y[i]);
  }
  const cols = Math.floor((x1 - x0) / GRID) + 1, rows = Math.floor((y1 - y0) / GRID) + 1;
  const cell = i => Math.floor((g.y[i] - y0) / GRID) * cols + Math.floor((g.x[i] - x0) / GRID);
  const start = new Uint32Array(rows * cols + 1);
  for (let i = 0; i < g.n; i++) start[cell(i) + 1]++;
  for (let c = 0; c < rows * cols; c++) start[c + 1] += start[c];
  const fill = start.slice(0, -1), items = new Uint32Array(g.n);
  for (let i = 0; i < g.n; i++) items[fill[cell(i)]++] = i;
  return (g._grid = { x0, y0, x1, y1, cols, rows, start, items });
}

// nearest node within MAX_SNAP_M, else {node: -1, dist: Infinity}
export function nearest(g, x, y) {
  const G = index(g), best = { node: -1, dist: Infinity };
  if (x < G.x0 - MAX_SNAP_M || x > G.x1 + MAX_SNAP_M || y < G.y0 - MAX_SNAP_M || y > G.y1 + MAX_SNAP_M) return best;
  const c0 = Math.floor((x - G.x0) / GRID), r0 = Math.floor((y - G.y0) / GRID), R = Math.ceil(MAX_SNAP_M / GRID);
  for (let r = Math.max(0, r0 - R); r <= Math.min(G.rows - 1, r0 + R); r++)
    for (let c = Math.max(0, c0 - R); c <= Math.min(G.cols - 1, c0 + R); c++) {
      const k = r * G.cols + c;
      for (let j = G.start[k]; j < G.start[k + 1]; j++) {
        const i = G.items[j];
        if (g.access && !g.access[i]) continue;
        const d = Math.hypot(g.x[i] - x, g.y[i] - y);
        if (d < best.dist) { best.dist = d; best.node = i; }
      }
    }
  if (best.dist > MAX_SNAP_M) return { node: -1, dist: Infinity };
  return best;
}

// WGS84 -> ETRS89 / UTM 32N (EPSG:25832), Krüger series to n^4 (sub-mm in zone)
const A_ = 6378137, F_ = 1 / 298.257222101, K0 = 0.9996, LON0 = 9 * Math.PI / 180;
const N_ = F_ / (2 - F_), N2 = N_ * N_, N3 = N2 * N_, N4 = N3 * N_;
const AA = A_ / (1 + N_) * (1 + N2 / 4 + N4 / 64);
const AL = [N_ / 2 - 2 * N2 / 3 + 5 * N3 / 16 + 41 * N4 / 180, 13 * N2 / 48 - 3 * N3 / 5 + 557 * N4 / 1440,
  61 * N3 / 240 - 103 * N4 / 140, 49561 * N4 / 161280];
const E2 = 2 * Math.sqrt(N_) / (1 + N_);
export function toUtm32(lat, lon) {
  const p = lat * Math.PI / 180, l = lon * Math.PI / 180 - LON0;
  const t = Math.sinh(Math.atanh(Math.sin(p)) - E2 * Math.atanh(E2 * Math.sin(p)));
  const xi0 = Math.atan(t / Math.cos(l)), eta0 = Math.atanh(Math.sin(l) / Math.sqrt(1 + t * t));
  let xi = xi0, eta = eta0;
  for (let j = 1; j <= 4; j++) {
    xi += AL[j - 1] * Math.sin(2 * j * xi0) * Math.cosh(2 * j * eta0);
    eta += AL[j - 1] * Math.cos(2 * j * xi0) * Math.sinh(2 * j * eta0);
  }
  return [500000 + K0 * AA * eta, K0 * AA * xi];
}

// Timetable routing ported unchanged from frankfurt-transit-delays explore/pipeline/template.html
// (b64, grid/stop setup, transfers, chunk, reverse); timetable only (qi = -1).
const WALK = 80 / 60 / 1.3;                       // m/s along the street: 4.8 km/h on a 1.3x detour
const ACCESS_M = 1000, TRANSFER_M = 400, BUFFER_S = 120;
const b64 = (s, Type) => { const u = Uint8Array.from(atob(s), c => c.charCodeAt(0)); return new Type(u.buffer); };
const range = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);

export function createTransit(M, loadChunk) {
  const [S, W, N, E] = M.box, DLAT = M.dlat, DLON = M.dlon, ROWS = M.rows, COLS = M.cols;
  const LAT0 = 50.1, KX = Math.cos(LAT0 * Math.PI / 180) * 111320, KY = 110574;
  const sLat = b64(M.stop_lat, Float32Array), sLon = b64(M.stop_lon, Float32Array), NS = sLat.length;
  const sx = new Float64Array(NS), sy = new Float64Array(NS);
  for (let i = 0; i < NS; i++) { sx[i] = sLon[i] * KX; sy[i] = sLat[i] * KY; }
  const NCELL = ROWS * COLS;
  const cx = c => (W + (c % COLS + .5) * DLON) * KX, cy = c => (S + (Math.floor(c / COLS) + .5) * DLAT) * KY;

  const dr = Math.ceil(ACCESS_M / (DLAT * KY)) + 1, dc = Math.ceil(ACCESS_M / (DLON * KX)) + 1;
  const scStart = new Int32Array(NS + 1), scCell = [], scWalk = [];
  for (let i = 0; i < NS; i++) {
    const r0 = Math.floor((sLat[i] - S) / DLAT), c0 = Math.floor((sLon[i] - W) / DLON);
    for (let r = Math.max(0, r0 - dr); r <= Math.min(ROWS - 1, r0 + dr); r++)
      for (let c = Math.max(0, c0 - dc); c <= Math.min(COLS - 1, c0 + dc); c++) {
        const cell = r * COLS + c, d = Math.hypot(cx(cell) - sx[i], cy(cell) - sy[i]);
        if (d <= ACCESS_M) { scCell.push(cell); scWalk.push(d / WALK); }
      }
    scStart[i + 1] = scCell.length;
  }
  const SC_CELL = Int32Array.from(scCell), SC_WALK = Float32Array.from(scWalk);
  const bucket = new Map(), key = (x, y) => Math.floor(x / TRANSFER_M) + "," + Math.floor(y / TRANSFER_M);
  for (let i = 0; i < NS; i++) { const k = key(sx[i], sy[i]); (bucket.get(k) || bucket.set(k, []).get(k)).push(i); }
  const fp = Array.from({ length: NS }, () => []);
  for (let i = 0; i < NS; i++) {
    const bx = Math.floor(sx[i] / TRANSFER_M), by = Math.floor(sy[i] / TRANSFER_M);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++)
      for (const j of bucket.get((bx + a) + "," + (by + b)) || []) {
        const d = Math.hypot(sx[i] - sx[j], sy[i] - sy[j]);
        if (d <= TRANSFER_M) fp[i].push(j, d / WALK);
      }
  }

  const chunks = new Map();
  function chunk(h) {
    if (!chunks.has(h)) {
      chunks.set(h, M.hours.includes(h) ? Promise.resolve(loadChunk(h)).then(J => ({
        u: b64(J.u, Uint16Array), v: b64(J.v, Uint16Array), dep: b64(J.dep, Uint16Array), arr: b64(J.arr, Uint16Array),
        trip: b64(J.trip, Uint16Array) })) : Promise.resolve(null));
    }
    return chunks.get(h);
  }

  const onTrip = new Uint8Array(65536), Aat = new Float64Array(NS), Ldep = new Float64Array(NS);
  function reverseScan(parts, A, dest, horizon) {
    Aat.fill(-Infinity); Ldep.fill(-Infinity); onTrip.fill(0);
    const dx = dest[1] * KX, dy = dest[0] * KY;
    for (let i = 0; i < NS; i++) {
      const d = Math.hypot(sx[i] - dx, sy[i] - dy);
      if (d <= ACCESS_M) Aat[i] = A - d / WALK;
    }
    const from = A - horizon, idx = [];
    parts.forEach((P, pi) => { if (P) for (let k = 0; k < P.u.length; k++) {
      if (P.dep[k] * 10 >= from && P.arr[k] * 10 <= A) idx.push(pi * 1e6 + k);
    } });
    const arrOf = x => parts[Math.floor(x / 1e6)].arr[x % 1e6];
    idx.sort((a, b) => arrOf(b) - arrOf(a));          // latest arrival first
    for (const x of idx) {
      const P = parts[Math.floor(x / 1e6)], k = x % 1e6, t = P.trip[k];
      const a = P.arr[k] * 10;
      if (!onTrip[t]) { if (a > Aat[P.v[k]]) continue; onTrip[t] = 1; }
      const u = P.u[k], td = P.dep[k] * 10;
      if (td <= Ldep[u]) continue;
      Ldep[u] = td;
      const f = fp[u];
      for (let j = 0; j < f.length; j += 2) {
        const r = td - f[j + 1] - BUFFER_S;
        if (r > Aat[f[j]]) Aat[f[j]] = r;
      }
    }
    const latest = new Float64Array(NCELL).fill(-Infinity);
    for (let i = 0; i < NS; i++) {
      if (Ldep[i] === -Infinity) continue;
      for (let k = scStart[i]; k < scStart[i + 1]; k++) {
        const v = Ldep[i] - SC_WALK[k];
        if (v > latest[SC_CELL[k]]) latest[SC_CELL[k]] = v;
      }
    }
    const r0 = Math.floor((dest[0] - S) / DLAT), c0 = Math.floor((dest[1] - W) / DLON);
    const wr = Math.ceil(horizon * WALK / (DLAT * KY)), wc = Math.ceil(horizon * WALK / (DLON * KX));
    for (let r = Math.max(0, r0 - wr); r <= Math.min(ROWS - 1, r0 + wr); r++)
      for (let c = Math.max(0, c0 - wc); c <= Math.min(COLS - 1, c0 + wc); c++) {
        const cell = r * COLS + c, v = A - Math.hypot(cx(cell) - dx, cy(cell) - dy) / WALK;
        if (v > latest[cell]) latest[cell] = v;
      }
    const tt = new Float32Array(NCELL);
    for (let c = 0; c < NCELL; c++) tt[c] = latest[c] === -Infinity ? Infinity : A - latest[c];
    return tt;
  }

  const cellOf = (lat, lon) => { const r = Math.floor((lat - S) / DLAT), c = Math.floor((lon - W) / DLON);
    return r >= 0 && r < ROWS && c >= 0 && c < COLS ? r * COLS + c : -1; };

  async function reverse(lat, lon, arriveSec, horizonSec = 7200) {
    if (!(lat >= S && lat <= N && lon >= W && lon <= E)) throw new Error("outside");
    const hours = range(Math.floor((arriveSec - horizonSec) / 3600), Math.floor(arriveSec / 3600));
    const parts = await Promise.all(hours.map(chunk));
    return reverseScan(parts, arriveSec, [lat, lon], horizonSec);
  }
  return { reverse, cellOf, ncell: NCELL };
}

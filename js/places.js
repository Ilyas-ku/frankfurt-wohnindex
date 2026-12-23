// Door-to-door minutes from every cell to the user's 1-2 places (spec 5.6).
export const MODE_CODE = { bike: 0, pt: 1, car: 2 };
export const CAP_MIN = 120;
let seq = 0;

// makes any running compute() resolve to null
export function cancel() { seq++; }

const parseTime = s => +s.slice(0, 2) * 3600 + +s.slice(2, 4) * 60;

// times in seconds per cell for one mode, or null when the place is outside that mode's area
async function modeSec(kind, cols, place, workers, transit) {
  try {
    if (kind === "pt") {
      const tt = await transit.reverse(place.lat, place.lon, parseTime(place.time));
      const tc = cols.tcell, out = new Float32Array(tc.length);
      for (let i = 0; i < tc.length; i++) out[i] = Number.isNaN(tc[i]) || tc[i] < 0 ? Infinity : tt[tc[i]];
      return out;
    }
    const r = await workers.route({ kind, lat: place.lat, lon: place.lon });
    return r.ok ? r.cellSec : null;
  } catch (e) {
    if (/outside/.test(String(e && e.message))) return null;
    throw e;
  }
}

export async function compute(cols, places, workers, transit) {
  const my = ++seq;
  try {
    return await run(my, cols, places, workers, transit);
  } catch (e) {
    if (my !== seq) return null;                      // a newer request replaced this one
    throw e;
  }
}

async function run(my, cols, places, workers, transit) {
  const n = cols.tcell.length, perPlaceMin = [], best = [], outside = [], valid = [];
  for (let p = 0; p < places.length; p++) {
    const pl = places[p], kinds = pl.mode === "best" ? ["bike", "pt", "car"] : [pl.mode];
    const res = await Promise.all(kinds.map(k => modeSec(k, cols, pl, workers, transit)));
    if (my !== seq) return null;
    const min = new Float32Array(n).fill(CAP_MIN), win = new Uint8Array(n).fill(255);
    if (res.every(r => r === null)) { outside.push(p); perPlaceMin.push(null); best.push(null); continue; }
    res.forEach((r, j) => {
      if (!r) return;
      const code = MODE_CODE[kinds[j]];
      for (let i = 0; i < n; i++) {
        const m = r[i] / 60;
        if (m < min[i]) { min[i] = m; win[i] = code; }
      }
    });
    perPlaceMin.push(min); best.push(win); valid.push(p);
  }
  if (my !== seq) return null;
  let tripMeanMin = null, weekMin = null;
  if (valid.length) {
    const tw = valid.reduce((s, p) => s + places[p].trips, 0);
    tripMeanMin = new Float32Array(n); weekMin = new Float32Array(n);
    for (const p of valid) {
      const w = places[p].trips, m = perPlaceMin[p];
      for (let i = 0; i < n; i++) { tripMeanMin[i] += (w * m[i]) / tw; weekMin[i] += w * 2 * m[i]; }
    }
  }
  return { perPlaceMin, best, outside, tripMeanMin, weekMin };
}

// promise wrapper around route.worker.js
export function workerClient(worker) {
  let id = 0;
  const wait = new Map();
  worker.onmessage = e => { const r = wait.get(e.data.id); if (r) { wait.delete(e.data.id); r(e.data); } };
  return {
    init: cells => worker.postMessage({ init: true, ...cells }),
    route: req => new Promise(res => { const k = ++id; wait.set(k, res); worker.postMessage({ ...req, id: k }); }),
  };
}

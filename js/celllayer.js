// One canvas over the map with a ±50 m square per cell, coloured by a 0-100 value.
// viridis stops (sequential, light = better)
const STOPS = [[68, 1, 84], [72, 40, 120], [62, 74, 137], [49, 104, 142], [38, 130, 142],
  [31, 158, 137], [53, 183, 121], [109, 205, 89], [180, 222, 44], [253, 231, 37]];
export const NAN_COLOR = "rgb(120,124,132)";

export function scoreColor(s) {
  if (!(s >= 0)) return NAN_COLOR;
  const f = Math.min(1, s / 100) * (STOPS.length - 1), i = Math.min(STOPS.length - 2, Math.floor(f)), t = f - i;
  const c = STOPS[i].map((v, k) => Math.round(v + (STOPS[i + 1][k] - v) * t));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}
// five steps for people who do not read colour ramps: each step is a fifth of the inhabited cells
// (within budget), so every setting shows where it fits best and worst in the region
// keep (optional): 1 for cells in the visible map area; fewer than 50 such cells -> null (caller falls back)
export function quintileBreaks(total, mask, keep = null, minKeep = 50) {
  const v = [];
  for (let i = 0; i < total.length; i++) if (!Number.isNaN(total[i]) && !(mask && mask[i] === 0) && !(keep && !keep[i])) v.push(total[i]);
  if (keep && v.length < minKeep) return null;
  if (!v.length) return [20, 40, 60, 80];
  v.sort((a, b) => a - b);
  return [0.2, 0.4, 0.6, 0.8].map(q => v[Math.min(v.length - 1, Math.floor(q * v.length))]);
}
export function scoreClass(s, breaks) {
  if (!(s >= 0)) return -1;
  let k = 0;
  while (k < 4 && s >= breaks[k]) k++;
  return k;
}
export const classColor = k => (k < 0 ? NAN_COLOR : scoreColor(10 + 20 * k));
// minutes to the user's places: 0 min = lightest, 60 min and more = darkest
export const TIME_MAX = 60;
export const timeColor = m => (Number.isNaN(m) ? NAN_COLOR : scoreColor(100 * (1 - Math.min(m, TIME_MAX) / TIME_MAX)));
// fastest mode per cell: 0 bike, 1 transit, 2 car (places.MODE_CODE)
export const MODE_COLORS = { bike: "#35b779", pt: "#4ea3ff", car: "#f28e2b" };
const MODE_BY_CODE = [MODE_COLORS.bike, MODE_COLORS.pt, MODE_COLORS.car];
export const modeColor = c => MODE_BY_CODE[c] || NAN_COLOR;
export const legendGradient = () => `linear-gradient(90deg, ${STOPS.map(c => `rgb(${c})`).join(",")})`;

export function makeCellLayer(L) {
  return L.Layer.extend({
    initialize(lat, lon) {
      this._lat = lat; this._lon = lon; this._values = null; this._alpha = null; this._color = scoreColor;
    },
    // values: Float32Array per cell; alpha: optional Float32Array (0-1); color: value -> css colour
    setData(values, alpha = null, color = scoreColor) {
      this._values = values; this._alpha = alpha; this._color = color;
      if (this._map) this._redraw();
    },
    onAdd(map) {
      this._canvas = L.DomUtil.create("canvas", "cell-canvas");
      this._canvas.style.pointerEvents = "none";
      map.getPanes().overlayPane.appendChild(this._canvas);
      const n = this._lat.length;
      this._p0 = new Float64Array(2 * n); this._half = new Float64Array(2 * n);
      for (let i = 0; i < n; i++) {
        const c = map.project([this._lat[i], this._lon[i]], 0);
        const dLat = 50 / 111320, dLon = 50 / (111320 * Math.cos(this._lat[i] * Math.PI / 180));
        const a = map.project([this._lat[i] + dLat, this._lon[i] + dLon], 0);
        this._p0[2 * i] = c.x; this._p0[2 * i + 1] = c.y;
        this._half[2 * i] = Math.abs(a.x - c.x); this._half[2 * i + 1] = Math.abs(a.y - c.y);
      }
      map.on("moveend zoomend resize", this._redraw, this);
      map.on("zoomstart", this._hide, this);
      this._redraw();
    },
    onRemove(map) {
      map.off("moveend zoomend resize", this._redraw, this);
      map.off("zoomstart", this._hide, this);
      this._canvas.remove();
    },
    _hide() { this._canvas.style.visibility = "hidden"; },
    _redraw() {
      const map = this._map, cv = this._canvas, size = map.getSize(), dpr = window.devicePixelRatio || 1;
      cv.width = size.x * dpr; cv.height = size.y * dpr; cv.style.width = size.x + "px"; cv.style.height = size.y + "px";
      L.DomUtil.setPosition(cv, map.containerPointToLayerPoint([0, 0]));
      cv.style.visibility = "visible";
      const ctx = cv.getContext("2d");
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size.x, size.y);
      if (!this._values) return;
      const z = 2 ** map.getZoom(), origin = map.getPixelBounds().min, v = this._values, a = this._alpha;
      const cache = new Map();
      for (let i = 0; i < v.length; i++) {
        const x = this._p0[2 * i] * z - origin.x, y = this._p0[2 * i + 1] * z - origin.y;
        const hx = Math.max(0.6, this._half[2 * i] * z), hy = Math.max(0.6, this._half[2 * i + 1] * z);
        if (x + hx < 0 || y + hy < 0 || x - hx > size.x || y - hy > size.y) continue;
        const key = Number.isNaN(v[i]) ? -1 : Math.round(v[i]);
        let col = cache.get(key);
        if (!col) { col = this._color(key < 0 ? NaN : key); cache.set(key, col); }
        ctx.globalAlpha = a ? a[i] : 0.85;
        ctx.fillStyle = col;
        ctx.fillRect(x - hx, y - hy, 2 * hx, 2 * hy);
      }
      ctx.globalAlpha = 1;
    },
  });
}

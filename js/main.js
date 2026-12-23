import { load } from "./colstore.js";
import { score, budgetMask, strictMask, components, topDistricts, budgetLimit, unitRents, unitMeans, unitReasons } from "./scoring.js";
import { decode, sanitize, writeUrl } from "./state.js";
import { makeT, catLabel } from "./i18n.js";
import { makeCellLayer, legendGradient, scoreColor, timeColor, modeColor, MODE_COLORS, TIME_MAX, scoreClass, classColor, quintileBreaks } from "./celllayer.js";
import { render, esc } from "./ui.js";
import { addOverlay } from "./overlay.js";
import { addLandmarks } from "./landmarks.js";
import { verdictLists, plainLine, rentLine, typicalRent } from "./card.js";
import { sheetTop, snapSheet, nextSheet, focusY } from "./sheet.js";
import { compute as computePlaces, cancel as cancelPlaces, workerClient, CAP_MIN } from "./places.js";
import { createTransit } from "./transit.js";

const $ = id => document.getElementById(id);
const DATA = new URL("../data", import.meta.url).href;
const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/";

let state = decode(location.search);
let t = makeT(state.lang);
let store, cols, meta, layer, last = null, overlayLayer = null, frame = 0;
const placeLayer = L.layerGroup(), rankLayer = L.layerGroup(), safetyLayer = L.layerGroup();
const DISTRICT_ZOOM = 13;          // below: one colour per district, from here on: 100 m cells
let centroid = null, rents = null;

const map = L.map("map", { zoomControl: false, minZoom: 9, maxZoom: 16, preferCanvas: true });
L.control.zoom({ position: "topright" }).addTo(map);
L.tileLayer(ESRI + "World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}", {
  attribution: 'Basemap © <a href="https://www.esri.com">Esri</a>, HERE, Garmin, © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  maxZoom: 16 }).addTo(map);
L.tileLayer(ESRI + "World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}", { maxZoom: 16, pane: "shadowPane", opacity: .9 }).addTo(map);
const phone = () => innerWidth <= 720;
// like setView, but on a phone the point is not hidden behind the panel
function centerOn(latlng, zoom) {
  const p = map.project(latlng, zoom);
  if (phone()) p.y += map.getSize().y / 2 - focusY(innerHeight);
  map.setView(map.unproject(p, zoom), zoom);
}
centerOn([50.11, 8.68], phone() ? 10 : 11);
const drawLandmarks = addLandmarks(map, L, () => state.lang);

function texts() {
  document.documentElement.lang = state.lang;
  $("panel").setAttribute("aria-label", t("ariaPanel")); $("grab").setAttribute("aria-label", t("ariaGrab"));
  document.title = $("title").textContent = t("title");
  $("sub").textContent = t("sub");
  $("toph").textContent = t("top");
  document.querySelectorAll(".lang button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.lang === state.lang)));
  $("sources").innerHTML = `${t("sources")}: Zensus 2022, Stadt Frankfurt am Main (<a href="https://www.govdata.de/dl-de/by-2-0" target="_blank" rel="noopener">dl-de/by-2-0</a>) · © OpenStreetMap contributors (ODbL) · DELFI / gtfs.de (CC BY 4.0) · © HLNUG · BORIS Hessen · Statistik der Bundesagentur für Arbeit · Polizeipräsidium Frankfurt, PKS-Jahrbuch 2025 · Basemap © Esri. ${t("changed")}<br>${t("hlnugNote")}<br><a href="https://www.frankfurt-main.ihk.de/blueprint/servlet/resource/blob/7009608/4a09b0096d28c8ab5a9c9019ca80ee1a/wohnungsmarktbericht-2025-2026-data.pdf" target="_blank" rel="noopener">${t("ihkNote")}</a><br>${t("railGap")}.<br>${t("asOf")}: ${esc(meta ? meta.built : "")}`;
}

function update(next, rerender = false) {
  const langChanged = next.lang !== state.lang;
  state = next;
  if (langChanged) { t = makeT(state.lang); texts(); drawLandmarks(); }
  const key = JSON.stringify(state.places);
  if (key !== places.key) { places.key = key; runPlaces(); }
  if (rerender || langChanged) drawPanel();
  if (!frame) frame = requestAnimationFrame(() => { frame = 0; refresh(); });
}

function drawPanel() { render($("controls"), () => state, meta, t, update, { places }); }

function refresh() {
  writeUrl(history, state);                       // once per frame, not per slider event
  const res = score(cols, state, { tripMeanMin: places.result && places.result.tripMeanMin ? places.result.tripMeanMin : undefined });
  const mask = budgetMask(cols, state.budget);
  last = { res, mask, districts: unitMeans(res.total, cols.unit, meta.units.length, mask), breaks: quintileBreaks(res.total, mask) };
  const classed = s => classColor(scoreClass(s, last.breaks));
  const none = !res.total.some(v => !Number.isNaN(v));
  $("banner").hidden = !none;
  $("banner").innerHTML = none ? `<b>${t("noScore")}</b> · ${t("noScoreHint")}` : "";
  const top = none ? [] : topDistricts(res.total, cols, meta.units, rents, state.budget);
  const limit = budgetLimit(state.budget);
  const n2 = v => v.toLocaleString(state.lang === "en" ? "en-GB" : "de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  $("tophint").textContent = limit === null ? t("topHint") : t(top.length ? "topHintBudget" : "topNone").replace("{l}", n2(limit));
  $("toplist").replaceChildren(...top.map(u => {
    const li = document.createElement("li"), why = unitReasons(res.parts, cols.unit, strictMask(mask), u.index);
    const name = sign => id => esc(id === "so" ? t(`so_${sign}`) : partLabel(id));
    const reasons = [why.plus.length ? `+ ${why.plus.map(name("few")).join(", ")}` : "", why.minus.length ? `− ${why.minus.map(name("many")).join(", ")}` : ""]
      .filter(Boolean).join(" · ");
    li.innerHTML = `<span class="tn">${esc(u.name)}</span><span class="v" style="background:${classed(u.mean)}">${u.mean.toFixed(0)}</span>` +
      (u.rent ? `<div class="why rent">${esc(typicalRent(u.rent, limit === null ? null : state.budget, t, state.lang))}</div>` : "") +
      (reasons ? `<div class="why">${reasons}</div>` : "");
    li.title = `${u.kreis} · ${t("flyHint")}`;
    li.onclick = () => zoomToUnit(u.index);
    return li;
  }));
  rankLayer.clearLayers();
  if (!mapView() && $("topbox").open) top.forEach((u, r) => L.marker(centroid[u.index], { interactive: false, keyboard: false,
    icon: L.divIcon({ className: "rank", html: String(r + 1), iconSize: [22, 22] }) }).addTo(rankLayer));
  safetyLayer.clearLayers();
  if (state.w.si > 0) L.polygon(meta.areas.safety, { color: "#ff5c5c", weight: 2, dashArray: "6 5", fill: false, interactive: false }).addTo(safetyLayer);
  paint();
  overlay();
  drawPlaces();
}

// colours only: zoom decides districts vs cells
function paint() {
  if (!last) return;
  const { res, mask, districts } = last;
  const alpha = mask ? Float32Array.from(mask, m => (m === 0 ? 0.15 : m === 3 ? 0.5 : 0.85)) : null;
  const view = mapView();
  if (view) { layer.setData(view.values, alpha, view.color); $("legend").innerHTML = view.legend; return; }
  const zoomedOut = map.getZoom() < DISTRICT_ZOOM;
  const values = zoomedOut ? Float32Array.from(cols.unit, (j, i) => (Number.isNaN(res.total[i]) ? NaN : districts[j])) : res.total;
  // steps are fifths of what is on screen, so zooming into the city still separates good from very good
  const b = map.getBounds().pad(-0.02), inView = new Uint8Array(store.n);
  for (let i = 0; i < store.n; i++) inView[i] = b.contains([cols.lat[i], cols.lon[i]]) ? 1 : 0;
  let breaks;
  if (zoomedOut) {          // one vote per district on screen, so the dense city centre does not fill the top fifth alone
    const vis = new Uint8Array(districts.length);
    for (let i = 0; i < store.n; i++) if (inView[i] && !(mask && mask[i] === 0)) vis[cols.unit[i]] = 1;
    breaks = quintileBreaks(districts, null, vis, 10) || quintileBreaks(districts, null);
  } else breaks = quintileBreaks(values, mask, inView) || quintileBreaks(values, mask);
  last.breaks = breaks;
  layer.setData(values, alpha, s => classColor(scoreClass(s, breaks)));
  $("legend").innerHTML = `<b>${t("score")}</b> <span class="muted">${t("lg_zoom")}</span>` +
    [4, 3, 2, 1, 0].map(k => `<div><span class="sw" style="background:${classColor(k)}"></span>${t(`cls_${k}`)}</div>`).join("") +
    `<div><span class="sw" style="background:${scoreColor(NaN)}"></span>${t("noData")}</div>` +
    (state.w.si > 0 ? `<div><span class="sw dash"></span>${t("lg_si")}</div><div class="muted scale-note">${t("lg_si_note")}</div>` : "") +
    (mask ? `<div class="muted">${t("outBudget")}: ${state.lang === "en" ? "faded" : "blass"}<br>${t("maybeBudget")}: ${state.lang === "en" ? "half faded" : "halb blass"}</div>` : "") +
    `<div class="muted scale-note">${t("scaleNote")}</div>`;
}

function partLabel(id) {
  if (!id.startsWith("c:")) return t(`c_${id}`);
  return catLabel(meta.categories.find(x => x.key === id.slice(2)) || { key: id.slice(2) }, state.lang);
}

function zoomToUnit(j) {
  let s = 90, w = 180, n = -90, e = -180;
  for (let i = 0; i < store.n; i++) if (cols.unit[i] === j) {
    s = Math.min(s, cols.lat[i]); n = Math.max(n, cols.lat[i]); w = Math.min(w, cols.lon[i]); e = Math.max(e, cols.lon[i]);
  }
  setSheet("peek");
  map.fitBounds([[s, w], [n, e]], { maxZoom: 14, paddingTopLeft: [30, 30], paddingBottomRight: [30, 30 + sheetCover()] });
}

async function overlay() {
  map.getContainer().classList.toggle("dim-cells", !!state.overlay);   // lines stay readable over the score colours
  if (!state.overlay) { if (overlayLayer) { overlayLayer.remove(); overlayLayer = null; } return; }
  if (overlayLayer) return;
  const grp = overlayLayer = L.layerGroup().addTo(map);
  const fc = await fetch(`${DATA}/overlay_oepnv.geojson`).then(r => r.json());
  if (grp !== overlayLayer) return;                                  // toggled off (or on again) while loading
  addOverlay(L, fc, grp, t, esc);
}

// ---------------------------------------------------------------- personal places
const places = {
  key: "[]", result: null, status: { computing: false, outside: new Set(), names: [], picking: false, searchMsg: "" },
  pick() { places.status.picking = !places.status.picking; places.status.searchMsg = "";
    $("map").classList.toggle("picking", places.status.picking); drawPanel(); },
  async search(q) {
    if (Date.now() - places.lastSearch < 1000) return;            // Nominatim: at most 1 request per second
    places.lastSearch = Date.now();
    const url = "https://nominatim.openstreetmap.org/search?format=json&limit=1&bounded=1&countrycodes=de" +
      `&viewbox=8.2,50.35,9.0,49.85&accept-language=${state.lang}&q=${encodeURIComponent(q)}`;
    try {
      const res = await (await fetch(url)).json();
      if (!res.length) throw new Error("none");
      setSheet("half");
      centerOn([+res[0].lat, +res[0].lon], Math.max(map.getZoom(), 12));
      addPlace(+res[0].lat, +res[0].lon, res[0].display_name.split(",").slice(0, 2).join(","));
    } catch (e) { places.status.searchMsg = t("notFound"); drawPanel(); }
  },
  removed(k) { places.status.names.splice(k, 1); },
  lastSearch: 0,
};
let router = null, transitP = null;
function getRouter() {
  if (!router) {
    router = workerClient(new Worker(new URL("./route.worker.js", import.meta.url), { type: "module" }));
    router.init({ node_bike: cols.node_bike.slice(), snap_bike_m: cols.snap_bike_m.slice(), node_car: cols.node_car.slice(), snap_car_m: cols.snap_car_m.slice() });
  }
  return router;
}
const transit = { reverse: async (...a) => {
  transitP ||= fetch(`${DATA}/transit/meta.json`).then(r => r.json())
    .then(M => createTransit(M, h => fetch(`${DATA}/transit/c/${String(h).padStart(2, "0")}.json`).then(r => r.json())));
  return (await transitP).reverse(...a);
} };

function addPlace(lat, lon, name) {
  places.status.picking = false; places.status.searchMsg = "";
  $("map").classList.remove("picking");
  if (state.places.length >= 2) { drawPanel(); return; }
  places.status.names[state.places.length] = name;
  const w = { ...state.w, tp: state.w.tp ?? 30 };
  update({ ...state, w, places: [...state.places, { lat, lon, mode: "best", trips: 5, time: "0800" }] }, true);
}

async function runPlaces() {
  places.result = null; places.status.outside = new Set();          // never show the previous place set
  if (!state.places.length) { cancelPlaces(); places.status.computing = false; refresh(); return; }
  places.status.computing = true; drawPanel(); refresh();
  const t0 = performance.now();
  try {
    const r = await computePlaces(cols, state.places, getRouter(), transit);
    if (!r) return;                                                  // a newer request is running
    window.__routeMs = performance.now() - t0;
    places.result = r; places.status.outside = new Set(r.outside);
  } catch (e) {
    console.error(e); places.result = null;
  }
  places.status.computing = false;
  drawPanel(); refresh();
}

function drawPlaces() {
  placeLayer.clearLayers();
  state.places.forEach((p, k) => L.marker([p.lat, p.lon], { title: `${t("placeN")} ${k + 1}` })
    .bindTooltip(String(k + 1), { permanent: true, direction: "top", offset: [-15, -12] }).addTo(placeLayer));
  if (!map.hasLayer(placeLayer)) placeLayer.addTo(map);
}

const MODE_NAMES = ["bike", "pt", "car"];
function mapView() {
  const r = places.result;
  if (state.view === "time" && r && r.tripMeanMin) {
    return { values: r.tripMeanMin, color: timeColor,
      legend: `<b>${t("v_time")}</b><div class="bar" style="background:${legendGradient()};transform:scaleX(-1)"></div>` +
        `<div class="ends"><span>0</span><span>${TIME_MAX / 2}</span><span>${TIME_MAX}+ min</span></div><div class="muted">${t("timeLegend")}</div>` };
  }
  const k = r ? r.best.findIndex(b => b) : -1;
  if (state.view === "mode" && k >= 0) {
    const values = Float32Array.from(r.best[k], c => (c === 255 ? NaN : c));
    return { values, color: modeColor, legend: `<b>${t("v_mode")} · ${t("placeN")} ${k + 1}</b>` +
      MODE_NAMES.map(m => `<div><span class="sw" style="background:${MODE_COLORS[m]}"></span>${t(`m_${m}`)}</div>`).join("") +
      `<div><span class="sw" style="background:${scoreColor(NaN)}"></span>&gt; ${CAP_MIN} min</div>` +
      `<div class="muted" style="max-width:220px">${t("carNote")}</div>` };
  }
  return null;
}

function placesCard(i, sec, row) {
  const r = places.result;
  if (!r || !state.places.length) return "";
  let h = sec(t("places"));
  state.places.forEach((p, k) => {
    if (!r.perPlaceMin[k]) { h += row(`${t("placeN")} ${k + 1}`, `<span class="flag">${t("outside")}</span>`); return; }
    const m = r.perPlaceMin[k][i], code = r.best[k][i];
    const how = code === 255 ? "" : ` <span class="muted">(${t(`m_${MODE_NAMES[code]}`)})</span>`;
    h += row(`${t("placeN")} ${k + 1}${how}`, m >= CAP_MIN ? `≥ ${CAP_MIN} ${t("minOneWay")}` : `${Math.round(m)} ${t("minOneWay")}`);
  });
  if (state.places.some((p, k) => r.best[k] && MODE_NAMES[r.best[k][i]] === "car")) h += `<div class="muted small">${t("carNote")}</div>`;
  if (r.weekMin) h += row(t("minWeek"), Math.round(r.weekMin[i]).toLocaleString(state.lang === "en" ? "en-GB" : "de-DE"));
  return h;
}

// ---------------------------------------------------------------- cell card
const fmtM = (d, lang) => (Number.isNaN(d) ? t("far") : `${Math.round(d / 10) * 10} m`);
const fmtN = (v, d = 0) => (Number.isNaN(v) ? t("noData") : v.toLocaleString(state.lang === "en" ? "en-GB" : "de-DE", { maximumFractionDigits: d }));

function nearestCell(lat, lon, radius = 80) {
  const kx = Math.cos(lat * Math.PI / 180) * 111320, ky = 110574;
  let best = -1, bd = radius;
  for (let i = 0; i < store.n; i++) {
    const dy = (cols.lat[i] - lat) * ky;
    if (dy > bd || dy < -bd) continue;
    const d = Math.hypot((cols.lon[i] - lon) * kx, dy);
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

function card(i) {
  const c = cols, L_ = state.lang, row = (a, b, cls = "") => `<tr${cls}><td>${a}</td><td class="n">${b}</td></tr>`;
  const sec = s => `<tr><td colspan="2" class="sec">${s}</td></tr>`;
  const res = last.res, total = res.total[i];
  const verdict = Number.isNaN(total) ? t("noScore") : `${total.toFixed(0)} · ${t(`cls_${scoreClass(total, last.breaks)}`)}`;
  const tm = places.result && places.result.tripMeanMin ? places.result.tripMeanMin[i] : null;
  const { pro, con } = verdictLists(res.parts, i);
  const li = id => `<li>${esc(plainLine(id, i, c, state, t, partLabel, { tripMin: tm }))}</li>`;
  let h = `<div class="cell-card"><h3>${esc(meta.units[c.unit[i]].name)} · ${verdict}</h3>` +
    `<div class="pc"><b>${t("pro")}</b><ul class="pro">${pro.length ? pro.map(li).join("") : `<li class="muted">${t("nothingStands")}</li>`}</ul>` +
    `<b>${t("con")}</b><ul class="con">${con.length ? con.map(li).join("") : `<li class="muted">${t("nothingStands")}</li>`}</ul></div>`;
  if (last.mask && last.mask[i] !== 1) h += `<p class="flag">${t({ 0: "outBudget", 2: "unknownPrice", 3: "maybeBudget" }[last.mask[i]])}</p>`;
  const rent = rentLine(c.rent[i], meta.rent_zones[c.rent_zone[i]], t, L_);
  if (rent) h += `<p class="rent">${esc(rent.text)}${rent.note ? `<br><span class="muted small">${esc(rent.note)}</span>` : ""}</p>`;
  h += placesCard(i, s => `<p class="sec">${s}</p>`, (a, b) => `<div class="pr"><span>${a}</span><span>${b}</span></div>`);
  h += `<details><summary>${t("allValues")}</summary><table>`;
  h += sec(`${t("score")} (${t("card_weight")})`);
  for (const k of components(state)) {
    const label = k.id.startsWith("c:") ? catLabel(meta.categories.find(x => x.key === k.id.slice(2)) || { key: k.id.slice(2) }, L_) : t(`c_${k.id}`);
    if (k.id === "si" && Number.isNaN(res.parts.si[i])) { h += row(label, t("notAssessed")); continue; }
    const u = res.parts[k.id][i], coarse = k.coarse(i, c);
    h += row(`${label} <span class="muted">(${coarse ? k.weight / 2 : k.weight})</span>`, Number.isNaN(u) ? t("noData") : u.toFixed(0));
  }
  h += sec(t("card_raw"));
  const chains = state.sm.length ? state.sm : ["sm_any"];
  const dsm = Math.min(...chains.map(k => (Number.isNaN(c[`d_${k}`][i]) ? Infinity : c[`d_${k}`][i])));
  h += row(`${t("c_sm")}: ${t("r_nearest")}`, fmtM(dsm === Infinity ? NaN : dsm));
  h += row(`${t("c_sm")}: ${t("r_in500")}`, fmtN(c.n500_sm_any[i]));
  for (const k of [...state.sch, ...Object.keys(state.cats)]) {
    const cat = meta.categories.find(x => x.key === k);
    if (cat) h += row(`${catLabel(cat, L_)}: ${t("r_nearest")}`, fmtM(c[`d_${k}`][i]));
  }
  h += row(t("r_deps"), fmtN(c.deps[i], 1)) + row(t("r_ew30"), fmtN(c.ew30_pt[i])) + row(t("r_ew15w"), fmtN(c.ew15_walk[i])) + row(t("r_ew15b"), fmtN(c.ew15_bike[i])) + row(t("r_ew15c"), fmtN(c.ew15_car[i]));
  h += row(t("r_green"), fmtM(c.d_green[i])) + row(t("r_greenha"), `${fmtN(c.green_ha[i], 1)} ha`);
  h += row(t("r_road"), `${fmtN(c.road_db[i])} / ${fmtN(c.road_db_max[i])} dB`);
  h += row(t("r_air"), Number.isNaN(c.air_db[i]) ? "< 55 dB" : `${fmtN(c.air_db[i])} dB`);
  h += row(t("r_night"), Number.isNaN(c.night_db[i]) ? t("noData") : `${fmtN(c.night_db[i])} dB`);
  h += row(t("r_venue"), fmtN(c.venue_w[i], 1));
  const src = c.sgb2_src[i], coarse = src === 2 || src === 3;
  h += row(`${t("c_so")} <span class="muted">(${t(`src${src}`)})</span>`, `${fmtN(c.sgb2[i])}${coarse ? ` <span class="flag">${t("coarse")}</span>` : ""}`);
  h += row(t("r_rent"), Number.isNaN(c.rent[i]) ? t("noData") : `${fmtN(c.rent[i], 2)} €/m²${meta.rent_zones[c.rent_zone[i]].src === 1 ? ` <span class="flag">${t("estimated")}</span>` : ""}`);
  h += row(t("r_brw"), Number.isNaN(c.brw[i]) ? t("noData") : `${fmtN(c.brw[i])} €/m²`);
  h += `</table><p class="small muted">${t("railGap")}.</p></details></div>`;
  return h;
}

map.on("click", e => {
  if (!cols) return;
  if (places.status.picking) { addPlace(e.latlng.lat, e.latlng.lng, ""); return; }
  const i = nearestCell(e.latlng.lat, e.latlng.lng, map.getZoom() < DISTRICT_ZOOM ? 500 : 80);   // zoomed out a pixel spans ~75 m
  if (i >= 0) L.popup({ maxWidth: 340, autoPanPaddingBottomRight: [10, sheetCover()] }).setLatLng([cols.lat[i], cols.lon[i]]).setContent(card(i)).openOn(map);
  else L.popup({ maxWidth: 260 }).setLatLng(e.latlng).setContent(`<p class="small">${t("nobody")}</p>`).openOn(map);
  setSheet("peek");
});

document.querySelectorAll(".lang button").forEach(b => b.addEventListener("click", () => update({ ...state, lang: b.dataset.lang })));
// ---------------------------------------------------------------- phone bottom sheet
function setSheet(pos) {
  if (!phone()) return;
  const p = $("panel");
  p.dataset.sheet = pos; p.style.transform = "";
  if (pos !== "full") p.scrollTop = 0;
}
function sheetCover() { return phone() ? Math.max(0, innerHeight - $("panel").getBoundingClientRect().top) : 0; }
{
  const g = $("grab"), p = $("panel");
  let y0 = null, top0 = 0, moved = false;
  g.addEventListener("pointerdown", e => { if (!phone()) return; y0 = e.clientY; top0 = p.getBoundingClientRect().top; moved = false; g.setPointerCapture(e.pointerId); p.style.transition = "none"; });
  g.addEventListener("pointermove", e => {
    if (y0 === null) return;
    const dy = e.clientY - y0; if (Math.abs(dy) > 6) moved = true;
    p.style.transform = `translateY(${Math.max(sheetTop("full", innerHeight), top0 + dy)}px)`;
  });
  g.addEventListener("pointerup", e => {
    if (y0 === null) return;
    p.style.transition = "";
    setSheet(moved ? snapSheet(top0 + e.clientY - y0, innerHeight) : nextSheet(p.dataset.sheet));
    y0 = null;
  });
  g.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSheet(nextSheet(p.dataset.sheet)); } });
}

texts();
$("busy").textContent = t("loading");
window.__t0 = performance.now();
store = await load(DATA);
cols = store.cols; meta = store.meta;
state = sanitize(state, meta.categories);
const CellLayer = makeCellLayer(L);
layer = new CellLayer(cols.lat, cols.lon).addTo(map);
rankLayer.addTo(map); safetyLayer.addTo(map);
rents = unitRents(cols.unit, cols.rent_zone, meta.rent_zones, meta.units.length);
centroid = meta.units.map(() => [0, 0, 0]);
for (let i = 0; i < store.n; i++) { const c = centroid[cols.unit[i]]; c[0] += cols.lat[i]; c[1] += cols.lon[i]; c[2]++; }
centroid = centroid.map(([a, b, n]) => (n ? [a / n, b / n] : [0, 0]));
map.on("moveend", paint);
$("topbox").addEventListener("toggle", () => refresh());
texts();
drawPanel();
refresh();
$("busy").textContent = "";
window.__firstDrawMs = performance.now() - window.__t0;
if (state.places.length) { places.key = JSON.stringify(state.places); runPlaces(); }

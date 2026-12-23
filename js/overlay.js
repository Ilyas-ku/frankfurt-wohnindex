// Planned transit projects drawn as continuations of the existing S-/U-Bahn lines (display only).
export const DASH = { build: "10 7", db: "2 8", gvp: "2 8" };

export function lineStyle(p) {
  if (p._layer === "netz") return { color: p.farbe, weight: { s: 3.5, u: 3, tram: 1.8 }[p.art] ?? 3, opacity: p.art === "tram" ? 0.75 : 0.9, dashArray: null };
  return { color: p.farbe, weight: 5, opacity: 1, dashArray: DASH[p.status] || DASH.gvp, lineCap: "round" };
}

export function addOverlay(L, fc, group, t, esc) {
  const net = fc.features.filter(f => f.properties._layer === "netz");
  const lines = fc.features.filter(f => f.properties._layer === "oepnv_linien");
  const points = fc.features.filter(f => f.properties._layer === "oepnv_punkte");
  L.geoJSON({ type: "FeatureCollection", features: net }, {
    style: f => lineStyle(f.properties), interactive: true,
    onEachFeature: (f, l) => l.bindTooltip(f.properties.linie, { sticky: true }),
  }).addTo(group);
  // dark casing so planned sections stand out from the solid network
  L.geoJSON({ type: "FeatureCollection", features: lines }, { style: { color: "#15171c", weight: 9, opacity: 0.55 }, interactive: false }).addTo(group);
  const popup = p => {
    const src = /^https?:\/\//.test(p.quelle || "") ? `<br><a href="${esc(p.quelle)}" target="_blank" rel="noopener">${t("sources")}</a>` : "";
    const ext = p.art === "extension" ? `<br>${t("extOf")} ${esc(p.linie)}` : "";
    return `<b>${esc(p.name)}</b><br>${esc(p.typ || "")} · ${t(`st_${p.status}`)}${ext}<br><span class="small">${t("overlayDisclaimer")}</span>${src}`;
  };
  L.geoJSON({ type: "FeatureCollection", features: lines }, {
    style: f => lineStyle(f.properties),
    onEachFeature: (f, l) => { l.bindPopup(() => popup(f.properties)); l.bindTooltip(f.properties.name, { sticky: true }); },
  }).addTo(group);
  L.geoJSON({ type: "FeatureCollection", features: points }, {
    pointToLayer: (f, ll) => L.circleMarker(ll, { radius: 6, color: f.properties.farbe, weight: 3, fillColor: "#ffffff",
      fillOpacity: 1, dashArray: f.properties.status === "build" ? null : "2 3" }),
    onEachFeature: (f, l) => { l.bindPopup(() => popup(f.properties)); l.bindTooltip(f.properties.name, { sticky: true }); },
  }).addTo(group);
}

const svgLine = (dash, color = "#e7e8ec") =>
  `<svg width="34" height="10" aria-hidden="true"><line x1="2" y1="5" x2="32" y2="5" stroke="${color}" stroke-width="4"${dash ? ` stroke-dasharray="${dash}"` : ""} stroke-linecap="round"/></svg>`;

export function legendHtml(t) {
  return [
    [svgLine(null), t("ov_existing")], [svgLine(DASH.build), t("ov_build")], [svgLine(DASH.gvp), t("ov_planned")],
    [svgLine(null, "#e7e8ec").replace('stroke-width="4"', 'stroke-width="2"'), t("ov_tram")], [svgLine(null, "#008d4f"), t("ov_newS")],
  ].map(([s, l]) => `<div class="ov-leg">${s}<span>${l}</span></div>`).join("");
}

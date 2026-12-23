// Names of well-known places and streets for orientation (user 2026-12-23): at most 20, more of them the closer
// the zoom, never on top of each other. Positions from OpenStreetMap; "angle" = direction of a street (CSS degrees);
// "by" = pixels aside, clear of the names on the base map;
// "to" = last zoom, where the base map names the place itself from the next one on.
export const LANDMARKS = [
  { id: "airport", from: 11, to: 11, lat: 50.0515, lon: 8.5733, de: "Flughafen", en: "Airport (Flughafen)" },
  { id: "hbf", from: 12, lat: 50.10665, lon: 8.66258, by: [-6, 0], de: "Hauptbahnhof", en: "Hauptbahnhof" },
  { id: "sued", from: 12, lat: 50.09936, lon: 8.6863, de: "Südbahnhof", en: "Südbahnhof" },
  { id: "cbd", from: 13, lat: 50.1121, lon: 8.6718, by: [-18, 0], de: "Bankenviertel (CBD)", en: "CBD" },
  { id: "europa", from: 12, lat: 50.10798, lon: 8.63285, by: [0, -12], de: "Europaviertel", en: "Europaviertel" },
  { id: "stadium", from: 14, lat: 50.06859, lon: 8.64542, de: "Stadion", en: "Stadium" },
  { id: "dom", from: 13, lat: 50.11067, lon: 8.68535, by: [0, 18], de: "Kaiserdom", en: "Kaiserdom" },
  { id: "zeil", from: 14, lat: 50.11478, lon: 8.68484, angle: -7, de: "Zeil", en: "Zeil" },
  { id: "uas", from: 13, lat: 50.13059, lon: 8.69249, de: "Campus Frankfurt UAS", en: "Frankfurt UAS campus" },
  { id: "goethe", from: 13, lat: 50.12725, lon: 8.66728, de: "Goethe-Uni Westend", en: "Goethe University" },
  { id: "messe", from: 13, lat: 50.11159, lon: 8.64457, de: "Messe", en: "Trade fair (Messe)" },
  { id: "ecb", from: 14, lat: 50.10893, lon: 8.70319, de: "EZB", en: "ECB" },
  { id: "mainzer", from: 14, lat: 50.10292, lon: 8.64243, angle: -12, de: "Mainzer Landstraße", en: "Mainzer Landstraße" },
  { id: "hanauer", from: 14, lat: 50.1133, lon: 8.71729, angle: -28, de: "Hanauer Landstraße", en: "Hanauer Landstraße" },
  { id: "palmen", from: 15, lat: 50.12368, lon: 8.65567, de: "Palmengarten", en: "Palmengarten" },
  { id: "berger", from: 15, lat: 50.12421, lon: 8.70397, angle: -37, de: "Berger Straße", en: "Berger Straße" },
  { id: "eschersheimer", from: 15, lat: 50.13281, lon: 8.67221, angle: 85, de: "Eschersheimer Landstraße", en: "Eschersheimer Landstraße" },
  { id: "schweizer", from: 15, lat: 50.10352, lon: 8.67942, angle: 62, de: "Schweizer Straße", en: "Schweizer Straße" },
];

export const H = 14, PAD = 3;                  // height of a label and its padding left and right, as in style.css
const GAP = 4;

// Greedy in the order of the list, so a label seen from afar is never pushed out by one that joins later.
// A name is centred on its place, or moved a little if that spot is taken; street names lie along the street.
export function placeLabels(list, zoom, lang, project, measure) {
  const out = [];
  for (const l of [...list].sort((a, b) => a.from - b.from)) {
    if (zoom < l.from || zoom > (l.to ?? 99)) continue;
    const p = project(l.lat, l.lon, zoom), w = Math.ceil(measure(l[lang])) + 2 * PAD;
    let spots;
    if (l.angle !== undefined) {
      const a = l.angle * Math.PI / 180, bw = Math.abs(w * Math.cos(a)) + Math.abs(H * Math.sin(a)), bh = Math.abs(w * Math.sin(a)) + Math.abs(H * Math.cos(a));
      spots = [{ dx: 0, dy: 0, box: [-bw / 2, -bh / 2, bw / 2, bh / 2] }];
    } else {
      const [bx, by] = l.by || [0, 0];
      spots = [[bx, by], [bx, by + H], [bx, by - H]].map(([dx, dy]) => ({ dx, dy, box: [dx - w / 2, dy - H / 2, dx + w / 2, dy + H / 2] }));
    }
    for (const s of spots) {
      const box = { x0: p.x + s.box[0], y0: p.y + s.box[1], x1: p.x + s.box[2], y1: p.y + s.box[3] };
      if (out.some(o => box.x0 < o.box.x1 + GAP && box.x1 + GAP > o.box.x0 && box.y0 < o.box.y1 + GAP && box.y1 + GAP > o.box.y0)) continue;
      out.push({ id: l.id, lat: l.lat, lon: l.lon, text: l[lang], angle: l.angle, dx: s.dx, dy: s.dy, box });
      break;
    }
  }
  return out;
}

// draws them; clicks go through to the map
export function addLandmarks(map, L, lang) {
  const pane = map.createPane("landmarks");
  pane.style.zIndex = 550; pane.style.pointerEvents = "none";        // above the base map names, below pins and cards
  const group = L.layerGroup().addTo(map), ctx = document.createElement("canvas").getContext("2d");
  const draw = () => {
    ctx.font = `400 11px ${getComputedStyle(document.body).fontFamily}`;
    group.clearLayers();
    for (const s of placeLabels(LANDMARKS, map.getZoom(), lang(), (a, o, z) => map.project([a, o], z), x => ctx.measureText(x).width)) {
      const move = `translate(-50%,-50%) translate(${s.dx}px,${s.dy}px)` + (s.angle === undefined ? "" : ` rotate(${s.angle}deg)`);
      L.marker([s.lat, s.lon], { pane: "landmarks", interactive: false, keyboard: false, icon: L.divIcon({ className: "lm", iconSize: [0, 0],
        html: `<span${s.angle === undefined ? "" : ' class="st"'} style="transform:${move}">${s.text}</span>` }) }).addTo(group);
    }
  };
  map.on("zoomend", draw);
  draw();
  return draw;
}

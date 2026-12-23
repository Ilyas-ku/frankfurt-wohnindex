// The grey map behind the scores: OpenStreetMap data cut for our region (pipeline/basemap.py), drawn in the browser by
// protomaps-leaflet (site/vendor, BSD-3). No key, no account, no foreign server (user 2026-12-23).
import { LANDMARKS } from "./landmarks.js";

export const ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors · <a href="https://protomaps.com">Protomaps</a>';
export const BOUNDS = [[49.4, 7.4], [50.8, 10]];               // the area the file covers from zoom 10 on
export const COLORS = { land: "#454547", green: "#414442", airport: "#4c4c4f", water: "#2a2b2f", minor: "#525255", major: "#606064",
  highway: "#6d6d72", rail: "#3a3a3d", text: "#b4b4b8", halo: "#333335", street: "#a4a4a9" };

// line widths in px at zoom 9 to 16
const WIDTH = { highway: [.8, 1, 1.4, 1.8, 2.4, 3.4, 5, 8], major_road: [.4, .5, .8, 1.1, 1.8, 2.8, 4.4, 7], minor_road: [0, 0, 0, .4, .8, 1.5, 2.8, 5] };
export const roadWidth = (kind, z) => (WIDTH[kind] || WIDTH.minor_road)[Math.max(0, Math.min(7, z - 9))];

const is = (...kinds) => (z, f) => kinds.includes(f.props.kind);
const road = (kind, color, minzoom) => ({ dataLayer: "roads", minzoom, filter: is(...kind), line: { color, width: z => roadWidth(kind[0], z) } });
export const lineRules = [
  { dataLayer: "landuse", minzoom: 10, filter: is("forest", "wood", "park", "cemetery"), fill: COLORS.green },
  { dataLayer: "landuse", filter: is("aerodrome"), fill: COLORS.airport },
  { dataLayer: "water", filter: (z, f) => f.geomType === 3, fill: COLORS.water },
  { dataLayer: "water", minzoom: 11, filter: (z, f) => f.geomType === 2, line: { color: COLORS.water, width: z => (z < 13 ? 1 : 1.6) } },
  { dataLayer: "roads", minzoom: 11, filter: is("rail"), line: { color: COLORS.rail, width: z => (z < 14 ? .7 : 1.2) } },
  { dataLayer: "roads", minzoom: 11, filter: is("aeroway"), line: { color: COLORS.major, width: z => 2 ** (z - 11) } },
  road(["minor_road", "path"], COLORS.minor, 12), road(["major_road"], COLORS.major, 9), road(["highway"], COLORS.highway, 9),
];

// which names at which zoom; inside Frankfurt the districts take over from the city's name
export function showPlace(z, f) {
  const { kind, kind_detail: d, population: n = 0, name } = f.props;
  if (!name) return false;
  if (kind === "neighbourhood") return z >= 13;
  if (name === "Frankfurt am Main") return z < 12;             // from 12 on it would lie on the landmarks
  return d === "city" ? true : d === "town" ? z >= 11 || (z === 10 && n > 40000) : z >= 12;
}

// landmarks.js already writes some street names along the street
const OWN = new Set(LANDMARKS.map(l => l.de));
export const nameStreet = f => !!f.props.name && !OWN.has(f.props.name);

export function addBasemap(map, L, P) {
  const url = new URL("../data/basemap.pmtiles", import.meta.url).href, font = getComputedStyle(document.body).fontFamily;
  const label = (size, fill, extra = {}) => ({ labelProps: ["name"], font: (z, f) => `400 ${typeof size === "function" ? size(z, f) : size}px ${font}`,
    fill, stroke: COLORS.halo, width: 1.5, ...extra });
  const paintRules = lineRules.map(({ fill, line, ...r }) => ({ ...r, symbolizer: fill ? new P.PolygonSymbolizer({ fill }) : new P.LineSymbolizer(line) }));
  const byPopulation = (a, b) => (b.population || 0) - (a.population || 0);
  const place = (filter, size, fill) => ({ dataLayer: "places", filter: (z, f) => showPlace(z, f) && filter(f.props), sort: byPopulation,
    symbolizer: new P.CenteredTextSymbolizer(label(size, fill, { lineHeight: 1.1, maxLineChars: 18 })) });
  const labelRules = [
    place(p => p.kind_detail === "city", 13, COLORS.text),
    place(p => p.kind_detail === "town", 11, COLORS.text),
    place(p => p.kind === "neighbourhood", 11, COLORS.text),
    place(p => p.kind_detail === "village", 10, COLORS.street),
    { dataLayer: "roads", minzoom: 14, filter: (z, f) => is("major_road")(z, f) && nameStreet(f), symbolizer: new P.LineLabelSymbolizer(label(10, COLORS.street)) },
    { dataLayer: "roads", minzoom: 15, filter: (z, f) => is("minor_road", "path")(z, f) && nameStreet(f), symbolizer: new P.LineLabelSymbolizer(label(10, COLORS.street)) },
  ];
  const common = { url, maxDataZoom: 14, minZoom: 9, maxZoom: 16, attribution: ATTRIBUTION };
  P.leafletLayer({ ...common, paintRules, labelRules: [], backgroundColor: COLORS.land }).addTo(map);
  P.leafletLayer({ ...common, paintRules: [], labelRules, pane: "shadowPane", opacity: .9 }).addTo(map);      // names above the score colours
}

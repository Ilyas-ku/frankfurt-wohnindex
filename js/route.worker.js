// Module worker: bike/car times from every cell to one place.
import { parse, nearest, toUtm32 } from "./graph.js";
import { reverseTimes } from "./dijkstra.js";

const WALK_MS = 4.8 / 3.6;

export function createRouter(cells, loadGraph) {
  const graphs = {};
  const graph = kind => (graphs[kind] ||= Promise.resolve(loadGraph(kind)).then(parse));
  return async ({ id, kind, lat, lon, x, y }) => {
    const g = await graph(kind);
    if (x === undefined) [x, y] = toUtm32(lat, lon);
    const near = nearest(g, x, y);
    if (near.node < 0) return { id, ok: false, reason: "outside" };
    const t = reverseTimes(g, near.node), node = cells[`node_${kind}`], snap = cells[`snap_${kind}_m`];
    const cellSec = new Float32Array(node.length), tail = near.dist / WALK_MS;
    for (let i = 0; i < node.length; i++) cellSec[i] = t[node[i]] + snap[i] / WALK_MS + tail;
    return { id, ok: true, cellSec };
  };
}

if (typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope) {
  let handle = null;
  const base = new URL("../data/", import.meta.url);
  self.onmessage = async e => {
    const m = e.data;
    if (m.init) {
      handle = createRouter(m, kind => fetch(new URL(`graph_${kind}.bin`, base)).then(r => r.arrayBuffer()));
      return;
    }
    try {
      const r = await handle(m);
      self.postMessage(r, r.cellSec ? [r.cellSec.buffer] : []);
    } catch (err) {
      self.postMessage({ id: m.id, ok: false, reason: String(err && err.message) });
    }
  };
}

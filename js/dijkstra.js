// Travel time from every node to `target` over a reverse CSR graph (incoming edges per node).
export function reverseTimes(g, target, maxSec = 7200) {
  const n = g.n, dist = new Float64Array(n).fill(Infinity);
  let hk = new Float64Array(1024), hn = new Int32Array(1024), size = 0;
  const push = (k, v) => {
    if (size === hk.length) { const a = new Float64Array(size * 2); a.set(hk); hk = a; const b = new Int32Array(size * 2); b.set(hn); hn = b; }
    let i = size++;
    while (i > 0) { const p = (i - 1) >> 1; if (hk[p] <= k) break; hk[i] = hk[p]; hn[i] = hn[p]; i = p; }
    hk[i] = k; hn[i] = v;
  };
  const pop = () => {
    const k = hk[--size], v = hn[size];
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= size) break;
      if (c + 1 < size && hk[c + 1] < hk[c]) c++;
      if (hk[c] >= k) break;
      hk[i] = hk[c]; hn[i] = hn[c]; i = c;
    }
    hk[i] = k; hn[i] = v;
  };
  dist[target] = 0; push(0, target);
  while (size) {
    const d = hk[0], v = hn[0];
    pop();
    if (d > dist[v]) continue;
    for (let e = g.offsets[v]; e < g.offsets[v + 1]; e++) {
      const u = g.src[e], nd = d + g.t[e] / 10;
      if (nd < dist[u] && nd <= maxSec) { dist[u] = nd; push(nd, u); }
    }
  }
  return new Float32Array(dist);
}

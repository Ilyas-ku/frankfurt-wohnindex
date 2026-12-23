// Columnar cell store written by pipeline/colfmt.py: value = raw*scale+offset, raw == nodata -> NaN.
const TYPES = { u8: Uint8Array, u16: Uint16Array, u32: Uint32Array, f32: Float32Array };

export function fromBuffers(meta, buffer) {
  const n = meta.n, cols = {};
  for (const c of meta.columns) {
    const raw = new TYPES[c.dtype](buffer, c.byteOffset, n);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const r = raw[i];
      out[i] = c.nodata !== null && r === c.nodata ? NaN : r * c.scale + c.offset;
    }
    cols[c.name] = out;
  }
  return { n, cols, meta };
}

export async function load(baseUrl) {
  const [meta, buf] = await Promise.all([
    fetch(`${baseUrl}/cells.json`).then(r => r.json()),
    fetch(`${baseUrl}/cells.bin`).then(r => r.arrayBuffer()),
  ]);
  return fromBuffers(meta, buf);
}

// Kleines ZIP ohne Kompression, denn Fotos sind schon komprimiert. So lassen sich die Bilder auch ohne die App öffnen.
const CRC = Uint32Array.from({length: 256}, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n; });
const crc32 = u => { let c = -1; for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
const bytes = l => { const v = new DataView(new ArrayBuffer(l.reduce((s, [n]) => s + n, 0))); let p = 0; for (const [n, x] of l) { n === 2 ? v.setUint16(p, x, true) : v.setUint32(p, x, true); p += n; } return v.buffer; };
async function zip(files) { // [[Name, Blob oder Text], …]
  const parts = [], dir = []; let pos = 0, len = 0;
  for (const [name, data] of files) {
    const n = new TextEncoder().encode(name), b = new Blob([data]), c = crc32(new Uint8Array(await b.arrayBuffer()));
    const meta = [[2, 20], [2, 0x800], [2, 0], [2, 0], [2, 33], [4, c], [4, b.size], [4, b.size], [2, n.length], [2, 0]];
    dir.push(bytes([[4, 0x02014b50], [2, 20], ...meta, [2, 0], [2, 0], [2, 0], [4, 0], [4, pos]]), n); len += 46 + n.length;
    parts.push(bytes([[4, 0x04034b50], ...meta]), n, b); pos += 30 + n.length + b.size;
  }
  return new Blob([...parts, ...dir, bytes([[4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, len], [4, pos], [2, 0]])], {type: "application/zip"});
}
async function unzip(file) { // {Name: Blob}, auch wenn die Datei neu gepackt wurde
  const at = async (a, n) => new DataView(await file.slice(a, a + n).arrayBuffer()), out = {}, tail = Math.min(file.size, 66000), t = await at(file.size - tail, tail);
  let e = tail - 22; while (e >= 0 && t.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw Error("kein ZIP");
  const d = await at(t.getUint32(e + 16, true), t.getUint32(e + 12, true));
  for (let p = 0; p < d.byteLength;) {
    const method = d.getUint16(p + 10, true), size = d.getUint32(p + 20, true), nl = d.getUint16(p + 28, true), pos = d.getUint32(p + 42, true), h = await at(pos, 30), from = pos + 30 + h.getUint16(26, true) + h.getUint16(28, true);
    let b = file.slice(from, from + size); if (method) b = await new Response(b.stream().pipeThrough(new DecompressionStream("deflate-raw"))).blob();
    out[new TextDecoder().decode(new Uint8Array(d.buffer, p + 46, nl))] = b; p += 46 + nl + d.getUint16(p + 30, true) + d.getUint16(p + 32, true);
  }
  return out;
}

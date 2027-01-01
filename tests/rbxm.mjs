// Writes a small Roblox build file by hand, for tests. Things are [class, name, script text].
const num = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; }, str = (t) => { const b = Buffer.from(t); return Buffer.concat([num(b.length), b]); };
// Packs like Studio does: anything seen before is a step back to it instead of the text again.
const lz4 = (d) => {
  const out = [], more = (n) => { const b = []; for (n -= 15; n >= 255; n -= 255) b.push(255); return Buffer.from([...b, n]); };
  let from = 0;
  const put = (to, back, len) => { const lit = d.subarray(from, to); out.push(Buffer.from([(Math.min(15, lit.length) << 4) | (back ? Math.min(15, len - 4) : 0)]), lit.length > 14 ? more(lit.length) : Buffer.alloc(0), lit); if (back) out.push(Buffer.from([back & 255, back >> 8]), len - 4 > 14 ? more(len - 4) : Buffer.alloc(0)); from = to + (len || 0); };
  for (let i = 4; i + 4 < d.length; ) { const at = d.lastIndexOf(d.subarray(i, i + 4), i - 1); if (at < 0 || i - at > 65000) { i++; continue; } let n = 4; while (i + n < d.length - 1 && d[at + n] === d[i + n]) n++; put(i, i - at, n); i += n; }
  put(d.length); return Buffer.concat(out);
};
let packed = false;
const chunk = (name, ...parts) => { const d = Buffer.concat(parts), z = packed && lz4(d); return Buffer.concat([Buffer.from(name), num(z ? z.length : 0), num(d.length), num(0), z || d]); };
const ids = (list) => { const b = Buffer.alloc(list.length * 4); let was = 0; list.forEach((v, i) => { const d = v - was, z = ((d << 1) ^ (d >> 31)) >>> 0; was = v; for (let k = 0; k < 4; k++) b[k * list.length + i] = (z >>> (24 - 8 * k)) & 255; }); return b; };
export function rbxm(things, pack = false) {
  packed = pack;
  const kinds = [...new Set(things.map((t) => t[0]))], out = [];
  const of = (k) => things.map((t, i) => [t, i]).filter(([t]) => t[0] === k);
  kinds.forEach((k, n) => out.push(chunk("INST", num(n), str(k), Buffer.from([0]), num(of(k).length), ids(of(k).map((x) => x[1])))));
  kinds.forEach((k, n) => {
    out.push(chunk("PROP", num(n), str("Name"), Buffer.from([1]), ...of(k).map(([t]) => str(t[1]))));
    if (of(k).some(([t]) => t[2] !== undefined)) out.push(chunk("PROP", num(n), str("Source"), Buffer.from([1]), ...of(k).map(([t]) => str(t[2] ?? ""))));
  });
  out.push(chunk("PRNT", Buffer.from([0]), num(things.length), ids(things.map((_, i) => i)), ids(things.map((_, i) => (i ? 0 : -1)))));
  return Buffer.concat([Buffer.from("<roblox!"), Buffer.from([0x89, 0xff, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]), num(kinds.length), num(things.length), Buffer.alloc(8), ...out, chunk("END\0", Buffer.from("</roblox>"))]);
}

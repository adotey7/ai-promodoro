// Generates public/icon-192.png + icon-512.png: a thin white timer ring on
// black — the brand mark. Dependency-free PNG encoder (zlib only).
// Run: bun scripts/gen-icons.mjs
import { deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const out = Buffer.alloc(8 + data.length + 4);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
};

function png(size, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (stride + 1)] = 0; // filter none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([sig, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

function ringIcon(size) {
  const rgba = Buffer.alloc(size * size * 4); // transparent black bg? No — solid black for maskable safety
  for (let i = 0; i < size * size; i++) rgba.writeUInt32BE(0x000000ff, i * 4);
  const cx = size / 2, cy = size / 2;
  const rOuter = size * 0.32, thickness = size * 0.035, rInner = rOuter - thickness;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      // soft anti-aliased band between rInner and rOuter
      const a = Math.min(1, Math.max(0, Math.min(d - rInner, rOuter - d) / (size * 0.004)));
      if (a > 0) {
        const o = (y * size + x) * 4, w = Math.round(255 * a);
        rgba[o] = w; rgba[o + 1] = w; rgba[o + 2] = w; rgba[o + 3] = 255;
      }
    }
  }
  return png(size, rgba);
}

for (const size of [192, 512]) {
  writeFileSync(`public/icon-${size}.png`, ringIcon(size));
  console.log(`public/icon-${size}.png written`);
}

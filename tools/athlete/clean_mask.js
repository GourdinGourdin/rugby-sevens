// Clean stray texels out of the baked athlete textures in src/data/athlete.js.
//
// The 2026-10-27 AAA rebuild baked the mask with a seam-dilation band whose barycentrics were
// extrapolated outside their triangles, so scattered single texels carry garbage regions /
// face-mask values: they render as isolated wrong-colour speckles over the players (a black boot
// pixel in the middle of a cheek, a shirt-coloured pixel on a forearm, ...). mh_build.py now clamps
// the dilation; this script heals the already-built data without re-running the (MakeHuman) bake:
// an isolated texel — one that disagrees with all four neighbours — is replaced by the neighbour
// majority (region channel, stored as region*32+16) or the neighbour median (soft channels).
//
// Usage: node tools/athlete/clean_mask.js [--dry]
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const TARGET = path.join(__dirname, '..', '..', 'src', 'data', 'athlete.js');
const DRY = process.argv.includes('--dry');

// ---------- PNG decode (8-bit RGB/RGBA, non-interlaced) ----------
function decodePng(buf) {
  let off = 8, w = 0, h = 0, ct = 0, idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off), type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); ct = data[9]; }
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  if (ct !== 6 && ct !== 2) throw new Error('unsupported colour type ' + ct);
  const ch = ct === 6 ? 4 : 3, stride = w * ch;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const px = Buffer.alloc(w * h * ch);
  let pos = 0;
  for (let y = 0; y < h; y++) {
    const filter = raw[pos++];
    const line = raw.subarray(pos, pos + stride); pos += stride;
    const prev = (y - 1) * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? px[y * stride + x - ch] : 0;
      const b = y > 0 ? px[prev + x] : 0;
      const c = x >= ch && y > 0 ? px[prev + x - ch] : 0;
      let v = line[x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += (pa <= pb && pa <= pc) ? a : (pb <= pc) ? b : c;
      }
      px[y * stride + x] = v & 255;
    }
  }
  return { w, h, ch, px };
}

// ---------- PNG encode ----------
const CRC = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return (buf) => {
    let c = -1;
    for (let i = 0; i < buf.length; i++) c = t[(c ^ buf[i]) & 255] ^ (c >>> 8);
    return (c ^ -1) >>> 0;
  };
})();
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(CRC(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
function encodePng({ w, h, ch, px }) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = ch === 4 ? 6 : 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const stride = w * ch, prev = Buffer.alloc(stride), line = Buffer.alloc(stride);
  const out = [Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr)];
  const scan = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    const src = px.subarray(y * stride, (y + 1) * stride);
    let bestF = 0, bestSum = Infinity, bestLine = null;
    for (let f = 0; f < 5; f++) {
      let sum = 0;
      for (let x = 0; x < stride; x++) {
        const a = x >= ch ? src[x - ch] : 0, b = prev[x];
        const c = x >= ch ? prev[x - ch] : 0;
        let v;
        if (f === 0) v = src[x];
        else if (f === 1) v = src[x] - a;
        else if (f === 2) v = src[x] - b;
        else if (f === 3) v = src[x] - ((a + b) >> 1);
        else { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v = src[x] - (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); }
        line[x] = v & 255;
        sum += v < 128 ? v : 256 - v;
      }
      if (sum < bestSum) { bestSum = sum; bestF = f; bestLine = Buffer.from(line); }
    }
    scan[y * (stride + 1)] = bestF;
    bestLine.copy(scan, y * (stride + 1) + 1);
    src.copy(prev);
  }
  out.push(chunk('IDAT', zlib.deflateSync(scan, { level: 9 })));
  out.push(chunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(out);
}

// ---------- despeckle ----------
// A texel is noise when it disagrees with all four neighbours; region channel takes the neighbour
// majority, soft channels take the neighbour median. Iterated: 2-texel clusters erode away.
function despeckle(img, chn, thr, regionLike) {
  const { w, h, ch, px } = img;
  const val = (x, y) => px[(y * w + x) * ch + chn];
  let fixed = 0;
  for (let pass = 0; pass < 3; pass++) {
    const edits = [];
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const v = val(x, y), n = [val(x - 1, y), val(x + 1, y), val(x, y - 1), val(x, y + 1)];
      let noise;
      if (regionLike) noise = n.every((q) => q !== v);
      else noise = n.every((q) => Math.abs(q - v) > thr);
      if (!noise) continue;
      let rep;
      if (regionLike) {
        rep = null;
        for (let k = 0; k < 4 && rep == null; k++) if (n[k] === n[(k + 1) % 4] || n[k] === n[(k + 2) % 4]) rep = n[k];
        if (rep == null) { // no two neighbours agree: take the nearest non-equal value
          rep = n.find((q) => q !== v);
          if (rep == null) rep = v;
        }
      } else {
        const s = n.slice().sort((a, b) => a - b);
        rep = (s[1] + s[2]) >> 1;
      }
      edits.push([x, y, rep]);
    }
    for (const [x, y, rep] of edits) px[(y * w + x) * ch + chn] = rep;
    fixed += edits.length;
    if (!edits.length) break;
  }
  return fixed;
}

// ---------- run ----------
const src = fs.readFileSync(TARGET, 'utf8');
const fn = new Function(src);
fn();
const A = globalThis.Rugby.ATHLETE;
if (!A || !A.mask) { console.error('athlete data not found in ' + TARGET); process.exit(1); }

const b64Of = (url) => url.slice(url.indexOf(',') + 1);
const replaceUrl = (text, oldUrl, newB64) => {
  const i = text.indexOf(oldUrl);
  if (i < 0) throw new Error('data URL not found in file text');
  return text.slice(0, i) + oldUrl.slice(0, oldUrl.indexOf(',') + 1) + newB64 + text.slice(i + oldUrl.length);
};

let text = src;
for (const [key, channels, thr] of [['mask', 4, 64], ['norm', 3, 40]]) {
  if (!A[key]) continue;
  const png = decodePng(Buffer.from(b64Of(A[key]), 'base64'));
  const perChannel = [];
  for (let c = 0; c < channels; c++) perChannel.push(despeckle(png, c, thr, key === 'mask' && c === 0));
  const cleaned = encodePng(png);
  console.log(key, png.w + 'x' + png.h, 'despckled texels per channel:', perChannel.join(','),
    '| png', Math.round(b64Of(A[key]).length / 1024), '->', Math.round(cleaned.length / 1024), 'KB');
  if (!DRY) text = replaceUrl(text, A[key], cleaned.toString('base64'));
}
if (!DRY) {
  fs.writeFileSync(TARGET, text);
  console.log('written', TARGET, Math.round(text.length / 1024) + ' KB');
} else console.log('dry run: file untouched');

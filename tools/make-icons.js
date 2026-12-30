// アイコンを作り直す：node tools/make-icons.js（追加のライブラリは不要）
const zlib = require('zlib'), fs = require('fs'), path = require('path');
const out = path.join(__dirname, '..', 'icons');
// 0〜1 の座標の色を返す。full=背景まで塗る（maskable・iOS用）
function color(x, y, full) {
  const s = full ? 0.6 : 0.88, u = (x - 0.5) / s + 0.5, v = (y - 0.5) / s + 0.5, fold = 0.28;
  if (u >= 0 && u <= 1 && v >= 0 && v <= 1 && u + v <= 2 - fold) {
    if (u > 1 - fold && v > 1 - fold) return [224, 178, 40, 255];
    if (v < 0.2) return [245, 200, 66, 255];
    for (const [ly, end] of [[0.38, 0.82], [0.54, 0.82], [0.7, 0.55]]) if (Math.abs(v - ly) < 0.028 && u > 0.18 && u < end) return [122, 98, 32, 255];
    return [255, 226, 122, 255];
  }
  return full ? [47, 93, 138, 255] : [0, 0, 0, 0];
}
function crc(b) { return zlib.crc32(b) >>> 0; }
function chunk(type, data) {
  const t = Buffer.concat([Buffer.from(type), data]), b = Buffer.alloc(t.length + 8);
  b.writeUInt32BE(data.length, 0); t.copy(b, 4); b.writeUInt32BE(crc(t), t.length + 4); return b;
}
function png(name, n, full) {
  const raw = Buffer.alloc((n * 4 + 1) * n), Q = 4;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const sum = [0, 0, 0, 0];
    for (let j = 0; j < Q; j++) for (let i = 0; i < Q; i++) {
      const c = color((x + (i + 0.5) / Q) / n, (y + (j + 0.5) / Q) / n, full), a = c[3] / 255;
      sum[0] += c[0] * a; sum[1] += c[1] * a; sum[2] += c[2] * a; sum[3] += a;
    }
    const p = y * (n * 4 + 1) + 1 + x * 4;
    for (let k = 0; k < 3; k++) raw[p + k] = sum[3] ? Math.round(sum[k] / sum[3]) : 0;
    raw[p + 3] = Math.round(sum[3] / (Q * Q) * 255);
  }
  const h = Buffer.alloc(13); h.writeUInt32BE(n, 0); h.writeUInt32BE(n, 4); h[8] = 8; h[9] = 6;
  fs.writeFileSync(path.join(out, name), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', h), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
}
png('icon-192.png', 192, false); png('icon-512.png', 512, false); png('icon-maskable-512.png', 512, true); png('apple-touch-icon.png', 180, true);

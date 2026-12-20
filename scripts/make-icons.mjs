// Erzeugt die App-Icons (eigener Pixel-Stil) als PNG und SVG ohne externe Abhängigkeiten.
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const ART = [
  '................',
  '..s.......s.....',
  '....s..s......s.',
  '.s.....s...s....',
  '......ll........',
  '......ll........',
  '................',
  '.......l........',
  '................',
  '...d........ww..',
  '..ddd......wwww.',
  '.ddddd....wwwww.',
  'dddddddwwwwwwwww',
  'gggggggggggggggg',
  'gGgggGgggGgggGgg',
  'gggggggggggggggg',
];
const COLORS = {
  '.': [17, 20, 24],
  s: [176, 190, 208],
  l: [238, 104, 30],
  d: [214, 186, 120],
  w: [46, 116, 214],
  g: [104, 108, 116],
  G: [132, 136, 144],
};

function crc32(buf) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function png(size, padFrac) {
  const pad = Math.round(size * padFrac);
  const inner = size - 2 * pad;
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let col = COLORS['.'];
      const ix = x - pad;
      const iy = y - pad;
      if (ix >= 0 && iy >= 0 && ix < inner && iy < inner) {
        const ch = ART[Math.floor((iy / inner) * 16)][Math.floor((ix / inner) * 16)];
        col = COLORS[ch];
      }
      const o = y * (size * 3 + 1) + 1 + x * 3;
      raw[o] = col[0];
      raw[o + 1] = col[1];
      raw[o + 2] = col[2];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function svg() {
  let rects = '';
  ART.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch !== '.') rects += `<rect x="${x}" y="${y}" width="1" height="1" fill="rgb(${COLORS[ch].join(',')})"/>`;
    }),
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" shape-rendering="crispEdges"><rect width="16" height="16" fill="rgb(${COLORS['.'].join(',')})"/>${rects}</svg>\n`;
}

mkdirSync('public/icons', { recursive: true });
writeFileSync('public/icons/icon-192.png', png(192, 0));
writeFileSync('public/icons/icon-512.png', png(512, 0));
writeFileSync('public/icons/icon-maskable-512.png', png(512, 0.1));
writeFileSync('public/icons/apple-touch-icon.png', png(180, 0.06));
writeFileSync('public/icons/icon.svg', svg());
console.log('Icons erzeugt.');

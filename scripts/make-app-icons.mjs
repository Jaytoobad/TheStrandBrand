// Builds the PWA / home-screen icons from the real logo.
//
// The logo is 172x215 (portrait), so it is centred on an opaque square rather
// than stretched: a squashed mark reads as a mistake on a home screen. iOS
// renders a transparent apple-touch-icon on black, so the background is baked
// in here too.
//
// This also writes favicon.ico and favicon.svg, which the browser tab, the
// desktop shortcut and the typed-in URL all depend on. Those two used to be a
// hand-made maroon circle with the letter "S", and favicon.ico did not exist at
// all — so `/favicon.ico` fell through to the SPA rewrite and served index.html
// with a text/html content type. Browsers request that path by default when
// someone types the site address, cannot render HTML as an icon, and showed a
// generic blank page icon instead.
//
// Usage: node scripts/make-app-icons.mjs
import sharp from 'sharp';
import { mkdirSync, writeFileSync } from 'node:fs';

const BG = '#ffffff';        // matches --color-surface
const BLUSH = '#f7dbe3';     // matches --color-blush / theme-color
const SOURCE = 'public/assets/logo.png';

// Inside a maskable icon the outer ~20% can be cropped away by the launcher, so
// the mark is kept well inside the safe circle.
const TARGETS = [
  { file: 'public/icons/icon-192.png', size: 192, bg: BG, scale: 0.86 },
  { file: 'public/icons/icon-512.png', size: 512, bg: BG, scale: 0.86 },
  { file: 'public/icons/icon-maskable-512.png', size: 512, bg: BLUSH, scale: 0.6 },
  { file: 'public/apple-touch-icon.png', size: 180, bg: BG, scale: 0.84 },
  { file: 'public/favicon.png', size: 256, bg: BG, scale: 0.86 },
];

// Renders the mark centred on an opaque square, which is what every favicon
// surface needs: browsers draw tab icons on an assumed light background, so a
// transparent PNG reads as a faint smudge at 16px.
async function renderMark(size, bg, scale) {
  const box = Math.round(size * scale);
  const mark = await sharp(SOURCE)
    .resize(box, box, { fit: 'inside', withoutEnlargement: false })
    .toBuffer();

  return sharp({
    create: { width: size, height: size, channels: 4, background: bg },
  })
    .composite([{ input: mark, gravity: 'center' }])
    .flatten({ background: bg })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

mkdirSync('public/icons', { recursive: true });

for (const { file, size, bg, scale } of TARGETS) {
  const png = await renderMark(size, bg, scale);
  writeFileSync(file, png);
  console.log(`${file}  ${size}x${size}`);
}

// --- favicon.ico -------------------------------------------------------------
// A real multi-size ICO so the legacy desktop request (/favicon.ico) is answered
// with an icon. Each entry embeds a PNG, which every browser that asks for an
// .ico understands, and 16/32/48 covers the tab, the bookmark bar and the
// desktop shortcut at their native sizes.
const ICO_SIZES = [16, 32, 48];
const icoImages = [];
for (const size of ICO_SIZES) {
  icoImages.push(await renderMark(size, BG, size === 16 ? 0.96 : 0.9));
}

// ICONDIR (6 bytes) + one 16-byte ICONDIRENTRY per image + the PNG payloads.
const header = Buffer.alloc(6 + icoImages.length * 16);
header.writeUInt16LE(0, 0); // reserved
header.writeUInt16LE(1, 2); // type 1 = icon
header.writeUInt16LE(icoImages.length, 4);

let offset = header.length;
icoImages.forEach((png, i) => {
  const entry = 6 + i * 16;
  // 0 means 256 in the single-byte width/height fields; smaller sizes are literal.
  header.writeUInt8(ICO_SIZES[i] === 256 ? 0 : ICO_SIZES[i], entry);
  header.writeUInt8(ICO_SIZES[i] === 256 ? 0 : ICO_SIZES[i], entry + 1);
  header.writeUInt8(0, entry + 2);  // palette size (0 = truecolour)
  header.writeUInt8(0, entry + 3);  // reserved
  header.writeUInt16LE(1, entry + 4); // colour planes
  header.writeUInt16LE(32, entry + 6); // bits per pixel
  header.writeUInt32LE(png.length, entry + 8);
  header.writeUInt32LE(offset, entry + 12);
  offset += png.length;
});

writeFileSync('public/favicon.ico', Buffer.concat([header, ...icoImages]));
console.log(`public/favicon.ico  ${ICO_SIZES.join('/')}`);

// --- favicon.svg -------------------------------------------------------------
// The SVG is the icon modern browsers actually prefer, so it has to be the real
// mark rather than a stand-in. The PNG is inlined as a data URI: browsers refuse
// to load external references from a favicon SVG, so an <image href="logo.png">
// would render as an empty box.
const svgPng = await renderMark(256, BG, 0.86);
const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 256 256" width="256" height="256" role="img" aria-label="TheStrandBrand"><image width="256" height="256" xlink:href="data:image/png;base64,${svgPng.toString('base64')}"/></svg>\n`;
writeFileSync('public/favicon.svg', svg);
console.log('public/favicon.svg  256x256 (inlined mark)');
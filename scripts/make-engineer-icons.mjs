/**
 * Makes the Cyvrix Engineer app icons from the brand mark in the colour logo
 * (the stand-alone icon file is only 180px, too small for a 512px icon).
 * Run again only if the logo changes: node scripts/make-engineer-icons.mjs
 */
import fs from "node:fs";
import path from "node:path";
// Installed with Next.js. Only needed to redraw the icons, so it is not a dependency of its own.
import sharp from "sharp";

const OUT = path.join("public", "engineer-app");
const NAVY = "#041635";
fs.mkdirSync(OUT, { recursive: true });

// The mark is the only brand-blue artwork in the left part of the logo; the
// wordmark beside it is navy.
const logo = sharp("public/brand/cyvrix-logo-color.png").ensureAlpha();
const { data, info } = await logo.clone().raw().toBuffer({ resolveWithObject: true });
const box = { left: info.width, right: 0, top: info.height, bottom: 0 };
for (let y = 0; y < info.height; y += 1) {
  for (let x = 0; x < info.width * 0.4; x += 1) {
    const i = (y * info.width + x) * 4;
    if (data[i + 3] > 200 && data[i + 2] > 200 && data[i] < 90) {
      box.left = Math.min(box.left, x);
      box.right = Math.max(box.right, x);
      box.top = Math.min(box.top, y);
      box.bottom = Math.max(box.bottom, y);
    }
  }
}
const width = box.right - box.left + 1;
const height = box.bottom - box.top + 1;
const mark = await logo.clone().extract({ left: box.left, top: box.top, width, height }).png().toBuffer();

/** The mark centred on navy, filling `share` of the width. */
async function icon(file, size, share) {
  const inner = Math.round(size * share);
  const art = await sharp(mark).resize(inner, inner, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).toBuffer();
  await sharp({ create: { width: size, height: size, channels: 4, background: NAVY } })
    .composite([{ input: art, gravity: "center" }])
    .png({ compressionLevel: 9, palette: true })
    .toFile(path.join(OUT, file));
}

await icon("icon-192.png", 192, 0.66);
await icon("icon-512.png", 512, 0.66);
// Android crops maskable icons to a circle 80% wide, so the mark stays well inside it.
await icon("icon-maskable-192.png", 192, 0.5);
await icon("icon-maskable-512.png", 512, 0.5);
await icon("apple-touch-icon.png", 180, 0.66);
console.log(`Icons written to ${OUT} from a ${width} x ${height}px mark.`);

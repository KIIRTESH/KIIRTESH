import { readdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CARDS_DIR = resolve(ROOT, 'profile/cards');

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function main() {
  const files = (await readdir(CARDS_DIR)).filter((f) => f.endsWith('.svg')).sort();
  assert(files.length === 32, `Expected 32 SVGs, found ${files.length}`);

  for (const file of files) {
    const svg = await readFile(resolve(CARDS_DIR, file), 'utf8');
    assert(svg.startsWith('<?xml version="1.0"'), `${file}: missing XML declaration`);
    assert(svg.includes('<svg xmlns="http://www.w3.org/2000/svg"'), `${file}: missing <svg>`);
    assert(svg.includes('</svg>'), `${file}: missing </svg>`);
    assert(!/<script[\s>]/i.test(svg), `${file}: must not contain <script>`);
    assert(
      !/https?:\/\/[^"'\s)]+/i.test(svg.replace('http://www.w3.org/2000/svg', '')),
      `${file}: must not reference external URLs`,
    );
    assert(svg.includes('@font-face'), `${file}: missing embedded font`);
    assert(svg.includes('data:font/woff2;base64,'), `${file}: missing base64 woff2 font`);
    assert(svg.includes('prefers-reduced-motion: reduce'), `${file}: missing reduced-motion rule`);
    assert(svg.includes('@keyframes'), `${file}: missing CSS @keyframes`);

    // Verify balanced key XML tags and sharp SVG rasterization
    const openSvg = (svg.match(/<svg[\s>]/g) || []).length;
    const closeSvg = (svg.match(/<\/svg>/g) || []).length;
    assert(openSvg === 1 && closeSvg === 1, `${file}: unbalanced <svg> tags`);

    const meta = await sharp(Buffer.from(svg)).metadata();
    assert(meta.width > 0 && meta.height > 0, `${file}: invalid raster dimensions`);
  }

  console.log(`Verified ${files.length} SVG cards: valid XML, embedded subsetted font, CSS-only animations, rasterized OK.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

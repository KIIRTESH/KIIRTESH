import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import subsetFont from 'subset-font';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const FONT_400_PATH = resolve(
  ROOT,
  'node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2',
);
const FONT_700_PATH = resolve(
  ROOT,
  'node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2',
);

let fontBuffersPromise;
async function getFontBuffers() {
  if (!fontBuffersPromise) {
    fontBuffersPromise = Promise.all([readFile(FONT_400_PATH), readFile(FONT_700_PATH)]);
  }
  return fontBuffersPromise;
}

export const THEMES = {
  light: {
    bg: '#FBF3EC',
    panel: '#F6EAE1',
    border: '#EAD3CC',
    text: '#1E0B0C',
    secondary: '#7A5E5A',
    accent: '#E1141A',
    squares: ['#F1E2DD', '#F7C6BF', '#F08A80', '#E1141A', '#9A0B10'],
    // 0 = darkest features (hair/eyes), 6 = lightest skin highlights
    faceShades: ['#5E0508', '#8A090E', '#B50E13', '#E1141A', '#ED5D58', '#F49991', '#F8CCC6'],
    langColors: ['#E1141A', '#9A0B10', '#F08A80', '#D97706', '#7A5E5A'],
    streakHighlight: '#9A0B10',
    sweepColor: 'rgba(255,255,255,0.55)',
  },
  dark: {
    bg: '#140A0B',
    panel: '#1C0F11',
    border: '#2E1A1C',
    text: '#FBF3EC',
    secondary: '#A98F8B',
    accent: '#FF5A5E',
    squares: ['#24100F', '#5A0D12', '#9A1218', '#E1141A', '#FF5A5E'],
    // Flipped brightness scale against dark card while keeping dark hair/eyes and bright skin
    faceShades: ['#440A0E', '#6B1016', '#9A1218', '#C9161D', '#EB383E', '#FF6B6F', '#FFA7A9'],
    langColors: ['#FF5A5E', '#E1141A', '#9A1218', '#F59E0B', '#A98F8B'],
    streakHighlight: '#FF8A8E',
    sweepColor: 'rgba(255,255,255,0.28)',
  },
};

export function esc(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function wrapText(text, maxChars) {
  const words = String(text).trim().split(/\s+/);
  const lines = [];
  let current = '';
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ' ' + word;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export function cardFrame(width, height, theme) {
  return `<rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="12" fill="${theme.bg}" stroke="${theme.border}" stroke-width="1"/>`;
}

export function sampleBadge(x, y, theme) {
  return `
    <g>
      <rect x="${x}" y="${y}" width="46" height="20" rx="5" fill="${theme.panel}" stroke="${theme.border}" stroke-width="1"/>
      <text x="${x + 23}" y="${y + 13.5}" text-anchor="middle" font-size="10" font-weight="700" fill="${theme.secondary}">Dark</text>
    </g>
  `;
}

export async function wrapSvg({
  width,
  height,
  label,
  regularText = '',
  boldText = '',
  css = '',
  defs = '',
  body,
}) {
  const [buf400, buf700] = await getFontBuffers();
  const fontFaces = [];

  const regChars = [...new Set((' ' + regularText).split(''))].join('');
  if (regChars.trim().length > 0 || regularText.length > 0) {
    const sub400 = await subsetFont(buf400, regChars, { targetFormat: 'woff2' });
    fontFaces.push(
      `@font-face{font-family:'JetBrains Mono';font-style:normal;font-weight:400;src:url(data:font/woff2;base64,${sub400.toString('base64')}) format('woff2');}`,
    );
  }

  const boldChars = [...new Set((' ' + boldText).split(''))].join('');
  if (boldChars.trim().length > 0 || boldText.length > 0) {
    const sub700 = await subsetFont(buf700, boldChars, { targetFormat: 'woff2' });
    fontFaces.push(
      `@font-face{font-family:'JetBrains Mono';font-style:normal;font-weight:700;src:url(data:font/woff2;base64,${sub700.toString('base64')}) format('woff2');}`,
    );
  }

  const baseCss = `
    ${fontFaces.join('\n    ')}
    svg, text { font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace; }
    ${css}
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        animation: none !important;
        transition: none !important;
      }
    }
  `;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">
  <defs>
    <style>${baseCss}</style>
    ${defs}
  </defs>
  ${body}
</svg>
`;
}

export function buildSampleGithubData(username) {
  // Deterministic sample calendar for 53 weeks (371 days) ending 2026-12-16
  const end = new Date('2026-12-16T00:00:00Z');
  const start = new Date(end);
  start.setUTCDate(end.getUTCDate() - 364);
  // Align start back to Sunday
  start.setUTCDate(start.getUTCDate() - start.getUTCDay());

  const weeks = [];
  const cursor = new Date(start);
  let total = 0;
  let dayIdx = 0;

  while (cursor <= end) {
    const days = [];
    for (let d = 0; d < 7; d++) {
      if (cursor > end) break;
      const iso = cursor.toISOString().slice(0, 10);
      // Create a realistic longest streak around days 210..231
      let count = 0;
      if (dayIdx >= 210 && dayIdx <= 231) {
        count = 3 + ((dayIdx * 7) % 6);
      } else if (dayIdx >= 358) {
        count = 2 + (dayIdx % 4);
      } else {
        const v = (dayIdx * 37 + 13) % 19;
        count = v < 7 ? 0 : v < 12 ? 1 : v < 16 ? 3 : 6;
      }
      total += count;
      days.push({ date: iso, contributionCount: count });
      cursor.setUTCDate(cursor.getUTCDate() + 1);
      dayIdx++;
    }
    weeks.push({ contributionDays: days });
  }

  return {
    isSample: true,
    username,
    followers: 18,
    stats: {
      commits: 312,
      prs: 19,
      issues: 14,
      stars: 24,
      repos: 16,
    },
    calendar: {
      totalContributions: total,
      weeks,
    },
    languages: [
      { name: 'Python', size: 42000 },
      { name: 'JavaScript', size: 31000 },
      { name: 'C++', size: 15000 },
      { name: 'HTML', size: 7000 },
      { name: 'Go', size: 5000 },
    ],
  };
}

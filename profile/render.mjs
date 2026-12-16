import { createHash } from 'node:crypto';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { rasterizeText5x7 } from './lib/font5x7.mjs';
import { renderIcon } from './lib/icons.mjs';
import {
  THEMES,
  buildSampleGithubData,
  cardFrame,
  esc,
  sampleBadge,
  wrapSvg,
  wrapText,
} from './lib/svg.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG_PATH = resolve(ROOT, 'profile/config.json');
const GITHUB_DATA_PATH = resolve(ROOT, 'profile/data/github.json');
const CARDS_DIR = resolve(ROOT, 'profile/cards');
const README_PATH = resolve(ROOT, 'README.md');

const LANG_DOT_COLORS = {
  Python: '#3572A5',
  JavaScript: '#F1E05A',
  'JavaScript / Python': '#E1141A',
  TypeScript: '#3178C6',
  C: '#555555',
  'C++': '#F34B7D',
  Go: '#00ADD8',
  HTML: '#E34C26',
  CSS: '#563D7C',
};

function delayClasses(prefix, count, maxDelaySec, keyframeName, durationSec = 12) {
  let css = '';
  for (let i = 0; i < count; i++) {
    const d = ((i / Math.max(1, count - 1)) * maxDelaySec).toFixed(2);
    css += `.${prefix}${i}{animation:${keyframeName} ${durationSec}s ease-in-out ${d}s infinite;}\n`;
  }
  return css;
}

async function readAvatarGrid(avatarFile) {
  const imgPath = resolve(ROOT, avatarFile);
  const meta = await sharp(imgPath).metadata();
  const w = meta.width;
  const h = meta.height;
  // Crop square around head and face
  const size = Math.round(Math.min(w * 0.78, h * 0.78));
  const left = Math.max(0, Math.round((w - size) / 2));
  const top = Math.max(0, Math.round(h * 0.015));

  const grid = 40;
  const { data } = await sharp(imgPath)
    .extract({ left, top, width: size, height: size })
    .resize(grid, grid, { fit: 'cover' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  // Flood-fill near-white border pixels so background maps to empty squares
  const isBg = new Uint8Array(grid * grid);
  const queue = [];
  const isNearWhite = (idx) => {
    const r = data[idx * 3];
    const g = data[idx * 3 + 1];
    const b = data[idx * 3 + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    return lum > 205 && chroma < 35;
  };

  for (let x = 0; x < grid; x++) {
    for (const y of [0, grid - 1]) {
      const i = y * grid + x;
      if (!isBg[i] && isNearWhite(i)) {
        isBg[i] = 1;
        queue.push(i);
      }
    }
  }
  for (let y = 0; y < grid; y++) {
    for (const x of [0, grid - 1]) {
      const i = y * grid + x;
      if (!isBg[i] && isNearWhite(i)) {
        isBg[i] = 1;
        queue.push(i);
      }
    }
  }

  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    const cx = cur % grid;
    const cy = Math.floor(cur / grid);
    for (const [nx, ny] of [
      [cx - 1, cy],
      [cx + 1, cy],
      [cx, cy - 1],
      [cx, cy + 1],
    ]) {
      if (nx < 0 || nx >= grid || ny < 0 || ny >= grid) continue;
      const ni = ny * grid + nx;
      if (!isBg[ni] && isNearWhite(ni)) {
        isBg[ni] = 1;
        queue.push(ni);
      }
    }
  }

  const fgLums = [];
  const lumGrid = new Float32Array(grid * grid);
  for (let i = 0; i < grid * grid; i++) {
    const r = data[i * 3];
    const g = data[i * 3 + 1];
    const b = data[i * 3 + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    lumGrid[i] = lum;
    if (!isBg[i]) fgLums.push(lum);
  }

  fgLums.sort((a, b) => a - b);
  const low = fgLums[Math.floor(fgLums.length * 0.03)] ?? 20;
  const high = fgLums[Math.floor(fgLums.length * 0.97)] ?? 220;
  const span = Math.max(1, high - low);

  const cells = [];
  for (let y = 0; y < grid; y++) {
    for (let x = 0; x < grid; x++) {
      const i = y * grid + x;
      if (isBg[i]) {
        cells.push({ x, y, shade: -1 });
      } else {
        const norm = Math.max(0, Math.min(1, (lumGrid[i] - low) / span));
        const shade = Math.min(6, Math.floor(norm * 7));
        cells.push({ x, y, shade });
      }
    }
  }
  return { grid, cells };
}

async function renderHeaderCard(mode, config, avatar) {
  const theme = THEMES[mode];
  const width = 1280;
  const height = 420;

  // 40x40 face mosaic on the left
  const faceX0 = 30;
  const faceY0 = 30;
  const facePitch = 9;
  const faceSize = 7.4;
  const faceBuckets = 24;

  const faceRects = avatar.cells
    .map(({ x, y, shade }) => {
      const fill = shade < 0 ? theme.squares[0] : theme.faceShades[shade];
      const bucket = Math.min(
        faceBuckets - 1,
        Math.floor(((x + y) / ((avatar.grid - 1) * 2)) * faceBuckets),
      );
      const px = (faceX0 + x * facePitch).toFixed(1);
      const py = (faceY0 + y * facePitch).toFixed(1);
      const cls = shade < 0 ? '' : ` class="sq fb${bucket}"`;
      return `<rect x="${px}" y="${py}" width="${faceSize}" height="${faceSize}" rx="1.8" fill="${fill}"${cls}/>`;
    })
    .join('');

  // 55x19 name grid on the right
  const cols = 55;
  const rows = 19;
  const nameX0 = 436;
  const nameY0 = 30;
  const pitch = 14.5;
  const sqSize = 12;

  const parts = config.name.trim().split(/\s+/);
  const line1 = parts[0] || config.name;
  const line2 = parts.slice(1).join(' ');

  const active1 = rasterizeText5x7(line1, cols, rows, 3, 2);
  const active2 = line2 ? rasterizeText5x7(line2, cols, rows, 3, 10) : new Set();
  const active = new Set([...active1, ...active2]);

  const nameBuckets = 28;
  const gridRects = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const px = (nameX0 + c * pitch).toFixed(1);
      const py = (nameY0 + r * pitch).toFixed(1);
      const hash = (c * 31 + r * 17 + 7) % 13;
      const ambLevel = hash < 7 ? 0 : hash < 11 ? 1 : 2;
      const ambFill = theme.squares[ambLevel];
      const isName = active.has(`${c},${r}`);
      if (isName) {
        const bucket = Math.min(nameBuckets - 1, Math.floor((c / (cols - 1)) * nameBuckets));
        // Base ambient square beneath, lit name square on top
        gridRects.push(
          `<rect x="${px}" y="${py}" width="${sqSize}" height="${sqSize}" rx="2.5" fill="${ambFill}"/>`,
        );
        gridRects.push(
          `<rect x="${px}" y="${py}" width="${sqSize}" height="${sqSize}" rx="2.5" fill="${theme.accent}" class="sq nb${bucket}"/>`,
        );
      } else {
        gridRects.push(
          `<rect x="${px}" y="${py}" width="${sqSize}" height="${sqSize}" rx="2.5" fill="${ambFill}"/>`,
        );
      }
    }
  }

  const gridWidth = cols * pitch;
  const gridHeight = rows * pitch;
  const roleLine = config.role;
  const locLine = `${config.location}  ·  @${config.username}`;

  const css = `
    .sq { transform-box: fill-box; transform-origin: center; }
    @keyframes facePop {
      0%, 60%, 88%, 100% { opacity: 1; transform: scale(1); }
      68%, 74% { opacity: 0.12; transform: scale(0.4); }
      83% { opacity: 1; transform: scale(1.08); }
    }
    @keyframes nameReveal {
      0%, 58%, 88%, 100% { opacity: 1; transform: scale(1); }
      65%, 73% { opacity: 0; transform: scale(0.35); }
      83% { opacity: 1; transform: scale(1.1); }
    }
    @keyframes sweepBar {
      0%, 84%, 100% { transform: translateX(-160px); opacity: 0; }
      86% { opacity: 1; }
      95% { transform: translateX(${(gridWidth + 120).toFixed(0)}px); opacity: 0.9; }
      96% { opacity: 0; }
    }
    .sweep { opacity: 0; animation: sweepBar 12s ease-in-out infinite; }
    ${delayClasses('fb', faceBuckets, 1.0, 'facePop', 12)}
    ${delayClasses('nb', nameBuckets, 1.1, 'nameReveal', 12)}
  `;

  const defs = `
    <clipPath id="nameClip">
      <rect x="${nameX0}" y="${nameY0}" width="${gridWidth}" height="${gridHeight}" rx="6"/>
    </clipPath>
    <linearGradient id="sweepGrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="${theme.sweepColor}" stop-opacity="0"/>
      <stop offset="50%" stop-color="${theme.sweepColor}" stop-opacity="1"/>
      <stop offset="100%" stop-color="${theme.sweepColor}" stop-opacity="0"/>
    </linearGradient>
  `;

  const body = `
    ${cardFrame(width, height, theme)}
    <rect x="20" y="20" width="380" height="380" rx="10" fill="${theme.panel}" stroke="${theme.border}" stroke-width="1"/>
    ${faceRects}
    ${gridRects.join('')}
    <g clip-path="url(#nameClip)">
      <rect class="sweep" x="${nameX0 - 140}" y="${nameY0}" width="110" height="${gridHeight}" fill="url(#sweepGrad)" opacity="0"/>
    </g>
    <line x1="${nameX0}" y1="318" x2="1235" y2="318" stroke="${theme.border}" stroke-width="1"/>
    <text x="${nameX0}" y="352" font-size="22" font-weight="700" fill="${theme.text}">${esc(roleLine)}</text>
    <rect x="${nameX0}" y="372" width="10" height="10" rx="2" fill="${theme.accent}"/>
    <text x="${nameX0 + 18}" y="382" font-size="14" font-weight="400" fill="${theme.secondary}">${esc(locLine)}</text>
  `;

  return wrapSvg({
    width,
    height,
    label: `${config.name} — ${config.role}`,
    regularText: locLine,
    boldText: roleLine,
    css,
    defs,
    body,
  });
}

async function renderAboutCard(mode, config) {
  const theme = THEMES[mode];
  const width = 1280;
  const height = 276;
  const commits = config.about.slice(0, 4);

  const rowStartY = 88;
  const rowStep = 46;
  const lineX = 46;
  const lineY1 = rowStartY;
  const lineY2 = rowStartY + (commits.length - 1) * rowStep;
  const lineLen = Math.max(1, lineY2 - lineY1);

  let regularText = '$ git log --graph --oneline --decorate ';
  let boldText = '(HEAD -> main) ';

  const rowsSvg = commits
    .map((item, idx) => {
      const y = rowStartY + idx * rowStep;
      const hash = createHash('sha1').update(item.message).digest('hex').slice(0, 7);
      const dateStr = `(${item.date})`;
      regularText += hash + item.message + dateStr;

      const isHead = idx === 0;
      const msgX = isHead ? 282 : 148;
      const headBadge = isHead
        ? `<rect x="148" y="${y - 14}" width="122" height="22" rx="5" fill="${theme.squares[1]}" stroke="${theme.accent}" stroke-width="1"/>
           <text x="209" y="${y + 1}" text-anchor="middle" font-size="11.5" font-weight="700" fill="${theme.accent}">(HEAD -&gt; main)</text>`
        : '';

      return `
        <g class="cRow cr${idx}">
          <rect x="${lineX - 7}" y="${y - 7}" width="14" height="14" rx="3.5" fill="${isHead ? theme.accent : theme.squares[3]}" stroke="${theme.bg}" stroke-width="2"/>
          <text x="72" y="${y + 4.5}" font-size="13.5" font-weight="700" fill="${theme.accent}">${esc(hash)}</text>
          ${headBadge}
          <text x="${msgX}" y="${y + 4.5}" font-size="13.5" font-weight="400" fill="${theme.text}">${esc(item.message)}</text>
          <text x="1244" y="${y + 4.5}" text-anchor="end" font-size="12.5" font-weight="400" fill="${theme.secondary}">${esc(dateStr)}</text>
        </g>
      `;
    })
    .join('');

  const css = `
    .branchLine {
      stroke-dasharray: ${lineLen};
      stroke-dashoffset: 0;
      animation: drawBranch 12s ease-in-out infinite;
    }
    .cRow { transform-box: fill-box; transform-origin: left center; }
    @keyframes drawBranch {
      0%, 60%, 88%, 100% { stroke-dashoffset: 0; }
      66%, 72% { stroke-dashoffset: ${lineLen}; }
    }
    @keyframes commitPop {
      0%, 60%, 88%, 100% { opacity: 1; transform: translateX(0); }
      66%, 72% { opacity: 0; transform: translateX(-10px); }
      82% { opacity: 1; transform: translateX(2px); }
    }
    ${commits.map((_, i) => `.cr${i}{animation:commitPop 12s ease-out ${(i * 0.28).toFixed(2)}s infinite;}`).join('\n')}
  `;

  const body = `
    ${cardFrame(width, height, theme)}
    <rect x="1" y="1" width="${width - 2}" height="44" rx="11" fill="${theme.panel}"/>
    <line x1="1" y1="45" x2="${width - 1}" y2="45" stroke="${theme.border}" stroke-width="1"/>
    <rect x="24" y="17" width="10" height="10" rx="2" fill="${theme.squares[4]}"/>
    <rect x="40" y="17" width="10" height="10" rx="2" fill="${theme.squares[2]}"/>
    <rect x="56" y="17" width="10" height="10" rx="2" fill="${theme.squares[1]}"/>
    <text x="80" y="27" font-size="13" font-weight="700" fill="${theme.secondary}">$ git log --graph --oneline --decorate</text>
    <line class="branchLine" x1="${lineX}" y1="${lineY1}" x2="${lineX}" y2="${lineY2}" stroke="${theme.accent}" stroke-width="3" stroke-linecap="round"/>
    ${rowsSvg}
  `;

  boldText += commits.map(() => '0123456789abcdef').join('') + '$ git log --graph --oneline --decorate';

  return wrapSvg({
    width,
    height,
    label: 'About Me — Git Log',
    regularText,
    boldText,
    css,
    body,
  });
}

async function renderStackCard(mode, config) {
  const theme = THEMES[mode];
  const width = 1280;
  const height = 338;
  const items = config.stack.slice(0, 16);

  const cols = 8;
  const tileSize = 120;
  const gap = 24;
  const x0 = 76;
  const y0 = 58;
  const rowGap = 18;

  let regularText = '';
  let boldText = 'TECH STACK ';
  const countLabel = `${items.length} TOOLS`;
  regularText += countLabel;

  const tilesSvg = items
    .map((name, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const x = x0 + col * (tileSize + gap);
      const y = y0 + row * (tileSize + rowGap);

      const lines = wrapText(name, 16).slice(0, 3);
      regularText += lines.join('');
      const iconSvg = renderIcon(name, x + 42, y + 18, 34, theme.accent);
      const maxLen = Math.max(...lines.map((l) => l.length));
      const fSize = maxLen > 12 ? 9.8 : 11;

      const labelSvg =
        lines.length === 1
          ? `<text x="${x + tileSize / 2}" y="${y + 84}" text-anchor="middle" font-size="11.5" font-weight="400" fill="${theme.text}">${esc(lines[0])}</text>`
          : lines.length === 2
            ? `<text x="${x + tileSize / 2}" y="${y + 76}" text-anchor="middle" font-size="${fSize}" font-weight="400" fill="${theme.text}">${esc(lines[0])}</text>
               <text x="${x + tileSize / 2}" y="${y + 92}" text-anchor="middle" font-size="${fSize}" font-weight="400" fill="${theme.text}">${esc(lines[1])}</text>`
            : `<text x="${x + tileSize / 2}" y="${y + 70}" text-anchor="middle" font-size="${fSize}" font-weight="400" fill="${theme.text}">${esc(lines[0])}</text>
               <text x="${x + tileSize / 2}" y="${y + 84}" text-anchor="middle" font-size="${fSize}" font-weight="400" fill="${theme.text}">${esc(lines[1])}</text>
               <text x="${x + tileSize / 2}" y="${y + 98}" text-anchor="middle" font-size="${fSize}" font-weight="400" fill="${theme.text}">${esc(lines[2])}</text>`;

      return `
        <g class="tile t${idx}">
          <rect x="${x}" y="${y}" width="${tileSize}" height="${tileSize}" rx="10" fill="${theme.panel}" stroke="${theme.border}" stroke-width="1"/>
          ${iconSvg}
          ${labelSvg}
        </g>
      `;
    })
    .join('');

  const css = `
    .tile { transform-box: fill-box; transform-origin: center; }
    @keyframes tileFlip {
      0%, 60%, 88%, 100% { opacity: 1; transform: scaleX(1) scaleY(1); }
      66%, 73% { opacity: 0; transform: scaleX(0.05) scaleY(0.92); }
      82% { opacity: 1; transform: scaleX(1.04) scaleY(1); }
    }
    ${delayClasses('t', items.length, 1.2, 'tileFlip', 12)}
  `;

  const body = `
    ${cardFrame(width, height, theme)}
    <rect x="30" y="24" width="12" height="12" rx="2.5" fill="${theme.accent}"/>
    <text x="50" y="34.5" font-size="14" font-weight="700" fill="${theme.text}">TECH STACK</text>
    <text x="1244" y="34.5" text-anchor="end" font-size="12" font-weight="400" fill="${theme.secondary}">${esc(countLabel)}</text>
    ${tilesSvg}
  `;

  return wrapSvg({
    width,
    height,
    label: 'Tech Stack',
    regularText,
    boldText,
    css,
    body,
  });
}

async function renderStatsCard(mode, githubData) {
  const theme = THEMES[mode];
  const width = 630;
  const height = 300;
  const s = githubData.stats;
  const items = [
    { label: 'Commits', value: s.commits },
    { label: 'PRs', value: s.prs },
    { label: 'Issues', value: s.issues },
    { label: 'Stars', value: s.stars },
    { label: 'Repos', value: s.repos },
  ];

  const maxBlocks = 9;
  const blockW = 46;
  const blockH = 14;
  const blockGap = 4;
  const baselineY = 248;
  const colPositions = [78, 190, 302, 414, 526];

  let regularText = '';
  let boldText = 'GITHUB STATS ';
  const sub = `${githubData.followers} followers`;
  regularText += sub;
  if (githubData.isSample) boldText += 'Dark';

  const towersSvg = [];
  let blockDelayIdx = 0;
  const maxDelaySlots = 20;

  items.forEach((item, colIdx) => {
    const cx = colPositions[colIdx];
    const blocks =
      item.value === 0
        ? 1
        : Math.min(maxBlocks, Math.max(1, Math.round(Math.log10(item.value + 1) * 3.1)));
    const valStr = String(item.value);
    boldText += valStr;
    regularText += item.label;

    for (let b = 0; b < blocks; b++) {
      const by = baselineY - (b + 1) * blockH - b * blockGap;
      const shadeIdx = Math.min(4, 1 + Math.floor((b / maxBlocks) * 4));
      const fill = theme.squares[shadeIdx];
      const bucket = Math.min(maxDelaySlots - 1, blockDelayIdx % maxDelaySlots);
      blockDelayIdx++;
      towersSvg.push(
        `<rect x="${cx - blockW / 2}" y="${by}" width="${blockW}" height="${blockH}" rx="3" fill="${fill}" class="blk b${bucket}"/>`,
      );
    }

    const topY = baselineY - blocks * blockH - (blocks - 1) * blockGap - 10;
    const valBucket = Math.min(maxDelaySlots - 1, colIdx * 3 + 2);
    towersSvg.push(
      `<text x="${cx}" y="${topY}" text-anchor="middle" font-size="14" font-weight="700" fill="${theme.text}" class="blk b${valBucket}">${esc(valStr)}</text>`,
    );
    towersSvg.push(
      `<text x="${cx}" y="${baselineY + 22}" text-anchor="middle" font-size="12" font-weight="400" fill="${theme.secondary}">${esc(item.label)}</text>`,
    );
  });

  const css = `
    .blk { transform-box: fill-box; transform-origin: center bottom; }
    @keyframes dropBlock {
      0%, 60%, 88%, 100% { opacity: 1; transform: translateY(0); }
      66%, 73% { opacity: 0; transform: translateY(-20px); }
      82% { opacity: 1; transform: translateY(2px); }
    }
    ${delayClasses('b', maxDelaySlots, 1.0, 'dropBlock', 11)}
  `;

  const badge = githubData.isSample ? sampleBadge(558, 18, theme) : '';
  const subX = githubData.isSample ? 546 : 600;

  const body = `
    ${cardFrame(width, height, theme)}
    <rect x="26" y="22" width="12" height="12" rx="2.5" fill="${theme.accent}"/>
    <text x="46" y="32.5" font-size="14" font-weight="700" fill="${theme.text}">GITHUB STATS</text>
    <text x="${subX}" y="32.5" text-anchor="end" font-size="11.5" font-weight="400" fill="${theme.secondary}">${esc(sub)}</text>
    ${badge}
    <line x1="26" y1="${baselineY + 3}" x2="604" y2="${baselineY + 3}" stroke="${theme.border}" stroke-width="1"/>
    ${towersSvg.join('')}
  `;

  return wrapSvg({
    width,
    height,
    label: 'GitHub Stats',
    regularText,
    boldText,
    css,
    body,
  });
}

function allocatePercentages(languages) {
  const total = languages.reduce((acc, l) => acc + l.size, 0);
  if (total <= 0) {
    return [{ name: 'No Data', pct: 100 }];
  }
  const top = languages.slice(0, 4);
  const restSize = languages.slice(4).reduce((acc, l) => acc + l.size, 0);
  const buckets = restSize > 0 ? [...top, { name: 'Other', size: restSize }] : top;

  const raw = buckets.map((b) => ({
    name: b.name,
    exact: (b.size / total) * 100,
    pct: Math.floor((b.size / total) * 100),
  }));
  let rem = 100 - raw.reduce((acc, r) => acc + r.pct, 0);
  const byFrac = [...raw].sort((a, b) => (b.exact - b.pct) - (a.exact - a.pct));
  for (let i = 0; i < rem; i++) {
    byFrac[i % byFrac.length].pct += 1;
  }
  return raw.filter((r) => r.pct > 0);
}

async function renderLanguagesCard(mode, githubData) {
  const theme = THEMES[mode];
  const width = 630;
  const height = 300;
  const items = allocatePercentages(githubData.languages);

  const cells = [];
  items.forEach((lang, idx) => {
    const color = theme.langColors[idx % theme.langColors.length];
    for (let k = 0; k < lang.pct; k++) {
      cells.push(color);
    }
  });
  while (cells.length < 100) cells.push(theme.squares[0]);

  const x0 = 32;
  const y0 = 64;
  const sq = 17.5;
  const gap = 3.5;
  const buckets = 25;

  const gridSvg = cells
    .slice(0, 100)
    .map((color, i) => {
      const col = i % 10;
      const row = Math.floor(i / 10);
      const x = (x0 + col * (sq + gap)).toFixed(1);
      const y = (y0 + row * (sq + gap)).toFixed(1);
      const bucket = Math.min(buckets - 1, Math.floor((i / 99) * buckets));
      return `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="3" fill="${color}" class="cell lc${bucket}"/>`;
    })
    .join('');

  let regularText = '';
  let boldText = 'LANGUAGES 1%=1sq ';
  if (githubData.isSample) boldText += 'Dark';

  const legendSvg = items
    .map((lang, idx) => {
      const y = 78 + idx * 39;
      const color = theme.langColors[idx % theme.langColors.length];
      const pctStr = `${lang.pct}%`;
      regularText += lang.name;
      boldText += pctStr;
      return `
        <g>
          <rect x="276" y="${y - 12}" width="14" height="14" rx="3" fill="${color}"/>
          <text x="300" y="${y}" font-size="13.5" font-weight="400" fill="${theme.text}">${esc(lang.name)}</text>
          <text x="598" y="${y}" text-anchor="end" font-size="13.5" font-weight="700" fill="${theme.text}">${esc(pctStr)}</text>
          <rect x="300" y="${y + 8}" width="298" height="5" rx="2.5" fill="${theme.squares[0]}"/>
          <rect x="300" y="${y + 8}" width="${Math.max(4, (298 * lang.pct) / 100).toFixed(1)}" height="5" rx="2.5" fill="${color}"/>
        </g>
      `;
    })
    .join('');

  const css = `
    .cell { transform-box: fill-box; transform-origin: center; }
    @keyframes langFill {
      0%, 60%, 88%, 100% { opacity: 1; transform: scale(1); }
      66%, 73% { opacity: 0.12; transform: scale(0.35); }
      82% { opacity: 1; transform: scale(1.08); }
    }
    ${delayClasses('lc', buckets, 1.1, 'langFill', 12)}
  `;

  const badge = githubData.isSample ? sampleBadge(558, 18, theme) : '';
  const body = `
    ${cardFrame(width, height, theme)}
    <rect x="26" y="22" width="12" height="12" rx="2.5" fill="${theme.accent}"/>
    <text x="46" y="32.5" font-size="14" font-weight="700" fill="${theme.text}">LANGUAGES</text>
    ${badge}
    ${gridSvg}
    ${legendSvg}
  `;

  return wrapSvg({
    width,
    height,
    label: 'Languages Breakdown',
    regularText,
    boldText,
    css,
    body,
  });
}

function formatShortDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso + 'T00:00:00Z');
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

function computeStreaks(weeks) {
  const days = [];
  for (const w of weeks) {
    for (const d of w.contributionDays || []) {
      days.push(d);
    }
  }
  days.sort((a, b) => a.date.localeCompare(b.date));

  let longest = { len: 0, start: null, end: null, dates: new Set() };
  let curLen = 0;
  let curStart = null;
  let curDates = [];

  for (const d of days) {
    if ((d.contributionCount ?? 0) > 0) {
      if (curLen === 0) curStart = d.date;
      curLen++;
      curDates.push(d.date);
      if (curLen > longest.len) {
        longest = { len: curLen, start: curStart, end: d.date, dates: new Set(curDates) };
      }
    } else {
      curLen = 0;
      curStart = null;
      curDates = [];
    }
  }

  // Current streak: check from latest day backwards (allowing today to be 0 if yesterday > 0)
  let current = { len: 0, start: null, end: null };
  let idx = days.length - 1;
  if (idx >= 0 && (days[idx].contributionCount ?? 0) === 0) {
    idx--;
  }
  if (idx >= 0 && (days[idx].contributionCount ?? 0) > 0) {
    current.end = days[idx].date;
    while (idx >= 0 && (days[idx].contributionCount ?? 0) > 0) {
      current.start = days[idx].date;
      current.len++;
      idx--;
    }
  }

  return {
    days,
    longest,
    current,
    firstDate: days[0]?.date ?? null,
    lastDate: days[days.length - 1]?.date ?? null,
  };
}

async function renderStreakCard(mode, githubData) {
  const theme = THEMES[mode];
  const width = 1280;
  const height = 272;

  const weeks = (githubData.calendar?.weeks ?? []).slice(-53);
  const { longest, current, firstDate, lastDate } = computeStreaks(weeks);
  const totalContrib = githubData.calendar?.totalContributions ?? 0;

  const x0 = 64;
  const y0 = 92;
  const sq = 10.5;
  const pitch = 13.5;

  const gridBuckets = 24;
  const longestDatesOrdered = [...longest.dates].sort();
  const longestIndexMap = new Map(longestDatesOrdered.map((d, i) => [d, i]));
  const longestBuckets = Math.max(1, Math.min(20, longestDatesOrdered.length));

  const monthLabels = [];
  let lastMonth = '';
  let regularText = 'Mon Wed Fri ';
  let boldText = 'CONTRIBUTION STREAK ';
  if (githubData.isSample) boldText += 'Dark';

  const squaresSvg = [];
  weeks.forEach((week, wIdx) => {
    const firstDay = week.contributionDays?.[0];
    if (firstDay?.date) {
      const m = new Date(firstDay.date + 'T00:00:00Z').toLocaleDateString('en-US', {
        month: 'short',
        timeZone: 'UTC',
      });
      if (m !== lastMonth && wIdx < weeks.length - 1) {
        lastMonth = m;
        regularText += m;
        monthLabels.push(
          `<text x="${(x0 + wIdx * pitch).toFixed(1)}" y="78" font-size="10.5" fill="${theme.secondary}">${m}</text>`,
        );
      }
    }

    (week.contributionDays || []).forEach((day, dIdx) => {
      const c = day.contributionCount ?? 0;
      const level = c === 0 ? 0 : c <= 2 ? 1 : c <= 4 ? 2 : c <= 7 ? 3 : 4;
      const px = (x0 + wIdx * pitch).toFixed(1);
      const py = (y0 + dIdx * pitch).toFixed(1);

      const isLongest = longest.dates.has(day.date);
      if (isLongest) {
        const li = longestIndexMap.get(day.date) ?? 0;
        const lb = Math.min(
          longestBuckets - 1,
          Math.floor((li / Math.max(1, longestDatesOrdered.length - 1)) * longestBuckets),
        );
        squaresSvg.push(
          `<rect x="${px}" y="${py}" width="${sq}" height="${sq}" rx="2.2" fill="${theme.squares[level]}" stroke="${theme.streakHighlight}" stroke-width="1.3" class="sq ls${lb}"/>`,
        );
      } else {
        const gb = Math.min(gridBuckets - 1, Math.floor((wIdx / Math.max(1, weeks.length - 1)) * gridBuckets));
        squaresSvg.push(
          `<rect x="${px}" y="${py}" width="${sq}" height="${sq}" rx="2.2" fill="${theme.squares[level]}" class="sq gs${gb}"/>`,
        );
      }
    });
  });

  const statBlocks = [
    {
      label: 'Total Contributions',
      value: totalContrib.toLocaleString('en-US'),
      range: `${formatShortDate(firstDate)} – ${formatShortDate(lastDate)}`,
    },
    {
      label: 'Current Streak',
      value: `${current.len} days`,
      range: current.len > 0 ? `${formatShortDate(current.start)} – ${formatShortDate(current.end)}` : 'No active streak',
    },
    {
      label: 'Longest Streak',
      value: `${longest.len} days`,
      range: longest.len > 0 ? `${formatShortDate(longest.start)} – ${formatShortDate(longest.end)}` : '—',
    },
  ];

  const statsSvg = statBlocks
    .map((st, idx) => {
      const sy = 64 + idx * 60;
      regularText += st.label + st.range;
      boldText += st.value;
      const highlight = idx === 2;
      return `
        <g>
          <rect x="814" y="${sy}" width="434" height="50" rx="8" fill="${theme.panel}" stroke="${highlight ? theme.accent : theme.border}" stroke-width="1"/>
          <text x="830" y="${sy + 21}" font-size="12" font-weight="400" fill="${theme.text}">${esc(st.label)}</text>
          <text x="830" y="${sy + 38}" font-size="10.5" font-weight="400" fill="${theme.secondary}">${esc(st.range)}</text>
          <text x="1232" y="${sy + 31}" text-anchor="end" font-size="18" font-weight="700" fill="${highlight ? theme.accent : theme.text}">${esc(st.value)}</text>
        </g>
      `;
    })
    .join('');

  let longestCss = '';
  for (let i = 0; i < longestBuckets; i++) {
    // Longest streak lights up AFTER the base graph has rippled in
    const d = (0.9 + (i / Math.max(1, longestBuckets - 1)) * 1.1).toFixed(2);
    longestCss += `.ls${i}{animation:streakLit 13s ease-in-out ${d}s infinite;}\n`;
  }

  const css = `
    .sq { transform-box: fill-box; transform-origin: center; }
    @keyframes graphPop {
      0%, 58%, 88%, 100% { opacity: 1; transform: scale(1); }
      65%, 72% { opacity: 0.1; transform: scale(0.35); }
      81% { opacity: 1; transform: scale(1.08); }
    }
    @keyframes streakLit {
      0%, 58%, 90%, 100% { opacity: 1; transform: scale(1); fill: ${theme.accent}; }
      65%, 75% { opacity: 0.2; transform: scale(0.45); fill: ${theme.squares[1]}; }
      84% { opacity: 1; transform: scale(1.22); fill: ${theme.streakHighlight}; }
    }
    ${delayClasses('gs', gridBuckets, 0.85, 'graphPop', 13)}
    ${longestCss}
  `;

  const badge = githubData.isSample ? sampleBadge(1202, 18, theme) : '';

  const body = `
    ${cardFrame(width, height, theme)}
    <rect x="28" y="22" width="12" height="12" rx="2.5" fill="${theme.accent}"/>
    <text x="48" y="32.5" font-size="14" font-weight="700" fill="${theme.text}">CONTRIBUTION STREAK</text>
    ${badge}
    <text x="28" y="114" font-size="10" fill="${theme.secondary}">Mon</text>
    <text x="28" y="141" font-size="10" fill="${theme.secondary}">Wed</text>
    <text x="28" y="168" font-size="10" fill="${theme.secondary}">Fri</text>
    ${monthLabels.join('')}
    ${squaresSvg.join('')}
    ${statsSvg}
  `;

  return wrapSvg({
    width,
    height,
    label: 'Contribution Streak',
    regularText,
    boldText,
    css,
    body,
  });
}

async function renderProjectsHeading(mode, config) {
  const theme = THEMES[mode];
  const width = 1280;
  const height = 68;
  const subtitle = `${config.projects.length} FEATURED REPOSITORIES`;

  const squares = Array.from({ length: 6 }, (_, i) => {
    const fill = theme.squares[i % 5];
    return `<rect x="${28 + i * 14}" y="28" width="10" height="10" rx="2" fill="${fill}" class="hs h${i}"/>`;
  }).join('');

  const css = `
    .hs { transform-box: fill-box; transform-origin: center; }
    @keyframes headBeat {
      0%, 60%, 88%, 100% { opacity: 1; transform: scale(1); }
      66%, 72% { opacity: 0.25; transform: scale(0.4); }
      82% { opacity: 1; transform: scale(1.1); }
    }
    ${delayClasses('h', 6, 0.5, 'headBeat', 11)}
  `;

  const body = `
    ${cardFrame(width, height, theme)}
    ${squares}
    <text x="122" y="38.5" font-size="15" font-weight="700" fill="${theme.text}">PROJECTS</text>
    <text x="1250" y="38.5" text-anchor="end" font-size="12" font-weight="400" fill="${theme.secondary}">${esc(subtitle)}</text>
  `;

  return wrapSvg({
    width,
    height,
    label: 'Projects',
    regularText: subtitle,
    boldText: 'PROJECTS',
    css,
    body,
  });
}

async function renderProjectCard(mode, project) {
  const theme = THEMES[mode];
  const width = 630;
  const height = 220;

  const descLines = wrapText(project.description, 56).slice(0, 3);
  const langColor = LANG_DOT_COLORS[project.language] || theme.accent;

  let regularText = descLines.join('') + project.language + project.tags.join('') + '->';
  let boldText = project.name;

  const descSvg = descLines
    .map(
      (line, idx) =>
        `<text x="28" y="${90 + idx * 22}" font-size="13.5" font-weight="400" fill="${theme.secondary}">${esc(line)}</text>`,
    )
    .join('');

  // Render tags right-aligned on bottom row
  let tagCursorX = 602;
  const tagsSvg = [...project.tags]
    .reverse()
    .map((tag) => {
      const tw = Math.round(tag.length * 6.8 + 16);
      tagCursorX -= tw;
      const x = tagCursorX;
      tagCursorX -= 8;
      return `
        <g>
          <rect x="${x}" y="168" width="${tw}" height="24" rx="5" fill="${theme.panel}" stroke="${theme.border}" stroke-width="1"/>
          <text x="${x + tw / 2}" y="183.5" text-anchor="middle" font-size="11" font-weight="400" fill="${theme.secondary}">${esc(tag)}</text>
        </g>
      `;
    })
    .join('');

  // Top-right 4-square ripple ornament
  const ornament = [0, 1, 2, 3]
    .map((i) => {
      const ox = 540 + (i % 2) * 14;
      const oy = 24 + Math.floor(i / 2) * 14;
      return `<rect x="${ox}" y="${oy}" width="10" height="10" rx="2" fill="${theme.squares[i + 1]}" class="po p${i}"/>`;
    })
    .join('');

  const css = `
    .po { transform-box: fill-box; transform-origin: center; }
    @keyframes projPop {
      0%, 60%, 88%, 100% { opacity: 1; transform: scale(1); }
      66%, 72% { opacity: 0.15; transform: scale(0.35); }
      82% { opacity: 1; transform: scale(1.1); }
    }
    ${delayClasses('p', 4, 0.45, 'projPop', 11)}
  `;

  const body = `
    ${cardFrame(width, height, theme)}
    ${renderIcon('repos', 26, 26, 24, theme.accent)}
    <text x="60" y="43" font-size="17" font-weight="700" fill="${theme.text}">${esc(project.name)}</text>
    ${ornament}
    <text x="596" y="43" text-anchor="end" font-size="14" font-weight="400" fill="${theme.secondary}">-&gt;</text>
    <line x1="28" y1="62" x2="602" y2="62" stroke="${theme.border}" stroke-width="1"/>
    ${descSvg}
    <rect x="28" y="174" width="11" height="11" rx="2.5" fill="${langColor}"/>
    <text x="46" y="184" font-size="12" font-weight="400" fill="${theme.text}">${esc(project.language)}</text>
    ${tagsSvg}
  `;

  return wrapSvg({
    width,
    height,
    label: `${project.name} — ${project.description}`,
    regularText,
    boldText,
    css,
    body,
  });
}

async function renderLinkCard(mode, link, idx) {
  const theme = THEMES[mode];
  const width = 300;
  const height = 84;

  const squares = [0, 1, 2]
    .map(
      (i) =>
        `<rect x="${254 + i * 10}" y="16" width="7" height="7" rx="1.5" fill="${theme.squares[i + 2]}" class="lk l${i}"/>`,
    )
    .join('');

  const css = `
    .lk { transform-box: fill-box; transform-origin: center; }
    @keyframes linkPop {
      0%, 60%, 88%, 100% { opacity: 1; transform: scale(1); }
      66%, 72% { opacity: 0.2; transform: scale(0.35); }
      82% { opacity: 1; transform: scale(1.15); }
    }
    ${delayClasses('l', 3, 0.4 + idx * 0.1, 'linkPop', 11)}
  `;

  const body = `
    ${cardFrame(width, height, theme)}
    <rect x="16" y="16" width="52" height="52" rx="10" fill="${theme.panel}" stroke="${theme.border}" stroke-width="1"/>
    ${renderIcon(link.icon, 28, 28, 28, theme.accent)}
    <text x="82" y="38" font-size="15" font-weight="700" fill="${theme.text}">${esc(link.label)}</text>
    <text x="82" y="58" font-size="11.5" font-weight="400" fill="${theme.secondary}">${esc(link.value)}</text>
    ${squares}
  `;

  return wrapSvg({
    width,
    height,
    label: `${link.label} (${link.value})`,
    regularText: link.value,
    boldText: link.label,
    css,
    body,
  });
}

async function renderFooterCard(mode) {
  const theme = THEMES[mode];
  const width = 1280;
  const height = 92;

  const cmd = '$ git push origin main';
  const status = 'Everything up-to-date';
  const barCount = 24;
  const barX0 = 330;
  const sq = 16;
  const gap = 8;

  const barsSvg = Array.from({ length: barCount }, (_, i) => {
    const bx = barX0 + i * (sq + gap);
    const shade = theme.squares[1 + Math.min(3, Math.floor((i / barCount) * 4))];
    return `<rect x="${bx}" y="38" width="${sq}" height="${sq}" rx="3" fill="${theme.squares[0]}"/>
            <rect x="${bx}" y="38" width="${sq}" height="${sq}" rx="3" fill="${shade}" class="fb f${i}"/>`;
  }).join('');

  const css = `
    .fb, .doneMsg { transform-box: fill-box; transform-origin: center; }
    @keyframes barFill {
      0%, 60%, 88%, 100% { opacity: 1; transform: scale(1); }
      65%, 73% { opacity: 0; transform: scale(0.35); }
      83% { opacity: 1; transform: scale(1.1); }
    }
    @keyframes donePop {
      0%, 60%, 90%, 100% { opacity: 1; }
      65%, 83% { opacity: 0.15; }
    }
    ${delayClasses('f', barCount, 1.1, 'barFill', 12)}
    .doneMsg { animation: donePop 12s ease-in-out infinite; }
  `;

  const body = `
    ${cardFrame(width, height, theme)}
    <rect x="28" y="39" width="10" height="14" rx="2" fill="${theme.accent}"/>
    <text x="48" y="51" font-size="14" font-weight="700" fill="${theme.text}">${esc(cmd)}</text>
    ${barsSvg}
    <text x="1248" y="51" text-anchor="end" font-size="14" font-weight="700" fill="${theme.accent}" class="doneMsg">${esc(status)}</text>
  `;

  return wrapSvg({
    width,
    height,
    label: 'git push origin main — Everything up-to-date',
    regularText: '',
    boldText: cmd + status,
    css,
    body,
  });
}

function pictureTag(name, alt, widthAttr) {
  return `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg" /><source media="(prefers-color-scheme: light)" srcset="profile/cards/${name}-light.svg" /><img alt="${esc(alt)}" src="profile/cards/${name}-light.svg" width="${widthAttr}" /></picture>`;
}

function buildReadme(config) {
  const p = config.projects;
  const l = config.links;

  return `<p align="center">
  ${pictureTag('header', `${config.name} — ${config.role}`, '100%')}
</p>

<p align="center">
  ${pictureTag('about', 'About me — git log', '100%')}
</p>

<p align="center">
  ${pictureTag('stack', 'Tech stack', '100%')}
</p>

<p align="center">
  ${pictureTag('stats', 'GitHub stats', '49%')}
  ${pictureTag('languages', 'Most used languages', '49%')}
</p>

<p align="center">
  ${pictureTag('streak', 'GitHub contribution streak', '100%')}
</p>

<p align="center">
  ${pictureTag('projects-heading', 'Projects', '100%')}
</p>

<p align="center">
  <a href="${esc(p[0].link)}">${pictureTag('project-0', p[0].name, '49%')}</a>
  <a href="${esc(p[1].link)}">${pictureTag('project-1', p[1].name, '49%')}</a>
</p>

<p align="center">
  <a href="${esc(p[2].link)}">${pictureTag('project-2', p[2].name, '49%')}</a>
  <a href="${esc(p[3].link)}">${pictureTag('project-3', p[3].name, '49%')}</a>
</p>

<p align="center">
  ${l.map((link, i) => `<a href="${esc(link.url)}">${pictureTag(`link-${i}`, link.label, '23%')}</a>`).join('\n  ')}
</p>

<p align="center">
  ${pictureTag('footer', 'git push origin main — Everything up-to-date', '100%')}
</p>
`;
}

async function loadGithubData(username) {
  try {
    await access(GITHUB_DATA_PATH);
    const parsed = JSON.parse(await readFile(GITHUB_DATA_PATH, 'utf8'));
    return { ...parsed, isSample: false };
  } catch {
    return buildSampleGithubData(username);
  }
}

async function main() {
  const config = JSON.parse(await readFile(CONFIG_PATH, 'utf8'));
  const githubData = await loadGithubData(config.username);
  const avatar = await readAvatarGrid(config.avatar);

  await mkdir(CARDS_DIR, { recursive: true });

  const outputs = [];
  for (const mode of ['light', 'dark']) {
    outputs.push([`header-${mode}.svg`, await renderHeaderCard(mode, config, avatar)]);
    outputs.push([`about-${mode}.svg`, await renderAboutCard(mode, config)]);
    outputs.push([`stack-${mode}.svg`, await renderStackCard(mode, config)]);
    outputs.push([`stats-${mode}.svg`, await renderStatsCard(mode, githubData)]);
    outputs.push([`languages-${mode}.svg`, await renderLanguagesCard(mode, githubData)]);
    outputs.push([`streak-${mode}.svg`, await renderStreakCard(mode, githubData)]);
    outputs.push([`projects-heading-${mode}.svg`, await renderProjectsHeading(mode, config)]);

    for (let i = 0; i < config.projects.length; i++) {
      outputs.push([`project-${i}-${mode}.svg`, await renderProjectCard(mode, config.projects[i])]);
    }
    for (let i = 0; i < config.links.length; i++) {
      outputs.push([`link-${i}-${mode}.svg`, await renderLinkCard(mode, config.links[i], i)]);
    }
    outputs.push([`footer-${mode}.svg`, await renderFooterCard(mode)]);
  }

  await Promise.all(
    outputs.map(([file, svg]) => writeFile(resolve(CARDS_DIR, file), svg, 'utf8')),
  );
  await writeFile(README_PATH, buildReadme(config), 'utf8');

  console.log(
    `Rendered ${outputs.length} SVG cards to profile/cards/ and updated README.md` +
      (githubData.isSample ? ' (using sample stats with Dark label)' : ' (using fetched GitHub data)'),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

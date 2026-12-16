import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 4321);

function sectionHtml(mode) {
  const bg = mode === 'dark' ? '#0d1117' : '#ffffff';
  const fg = mode === 'dark' ? '#e6edf3' : '#1f2328';
  const border = mode === 'dark' ? '#30363d' : '#d0d7de';
  const card = (name, alt, width = '100%') =>
    `<img src="/profile/cards/${name}-${mode}.svg" alt="${alt}" style="width:${width};height:auto;display:inline-block;vertical-align:top;" />`;

  return `
    <section class="pane" style="background:${bg};color:${fg};border:1px solid ${border};">
      <div class="bar" style="border-bottom:1px solid ${border};">${mode.toUpperCase()} MODE · GitHub README width (896px)</div>
      <div class="readme">
        <div class="row">${card('header', 'Header')}</div>
        <div class="row">${card('about', 'About')}</div>
        <div class="row">${card('stack', 'Stack')}</div>
        <div class="row pair">${card('stats', 'Stats', '49%')}${card('languages', 'Languages', '49%')}</div>
        <div class="row">${card('streak', 'Streak')}</div>
        <div class="row">${card('projects-heading', 'Projects heading')}</div>
        <div class="row pair">${card('project-0', 'Project 0', '49%')}${card('project-1', 'Project 1', '49%')}</div>
        <div class="row pair">${card('project-2', 'Project 2', '49%')}${card('project-3', 'Project 3', '49%')}</div>
        <div class="row links">${[0, 1, 2, 3].map((i) => card(`link-${i}`, `Link ${i}`, '23%')).join('')}</div>
        <div class="row">${card('footer', 'Footer')}</div>
      </div>
    </section>
  `;
}

const HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>KIIRTESH Profile README Preview</title>
  <style>
    body { margin: 0; padding: 24px; background: #1c1917; font-family: system-ui, sans-serif; display: flex; flex-direction: column; gap: 32px; align-items: center; }
    .pane { width: 896px; max-width: 100%; border-radius: 10px; overflow: hidden; }
    .bar { padding: 10px 16px; font-size: 12px; font-weight: 600; letter-spacing: 0.04em; }
    .readme { padding: 16px; display: flex; flex-direction: column; gap: 12px; }
    .row { width: 100%; }
    .pair { display: flex; justify-content: space-between; gap: 2%; }
    .links { display: flex; justify-content: space-between; gap: 2.6%; }
  </style>
</head>
<body>
  ${sectionHtml('light')}
  ${sectionHtml('dark')}
</body>
</html>`;

const server = createServer(async (req, res) => {
  try {
    const urlPath = (req.url || '/').split('?')[0];
    if (urlPath === '/' || urlPath === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(HTML);
      return;
    }
    if (urlPath.startsWith('/profile/cards/') && urlPath.endsWith('.svg')) {
      const filePath = resolve(ROOT, urlPath.slice(1));
      if (!filePath.startsWith(resolve(ROOT, 'profile/cards/'))) {
        res.writeHead(403).end('Forbidden');
        return;
      }
      const data = await readFile(filePath);
      res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8' });
      res.end(data);
      return;
    }
    res.writeHead(404).end('Not found');
  } catch (err) {
    res.writeHead(500).end(err.message);
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Preview server running at http://127.0.0.1:${PORT}/`);
});

import {
  siC,
  siCplusplus,
  siCss,
  siGit,
  siGithub,
  siGmail,
  siGo,
  siGooglegemini,
  siHtml5,
  siJavascript,
  siOpencv,
  siPython,
  siUbuntu,
} from 'simple-icons';

const SIMPLE_MAP = {
  Python: siPython,
  C: siC,
  'C++': siCplusplus,
  Go: siGo,
  JavaScript: siJavascript,
  HTML5: siHtml5,
  CSS3: siCss,
  'Gemini API': siGooglegemini,
  'OpenCV / Computer Vision': siOpencv,
  Git: siGit,
  GitHub: siGithub,
  github: siGithub,
  'Ubuntu Linux': siUbuntu,
  gmail: siGmail,
};

const LINE_ICONS = {
  'VS Code': (color) => `
    <path d="M17.5 2.5L21 4.2v15.6l-3.5 1.7L9 13.8l-4.5 3.4L3 16V8l1.5-1.2L9 10.2 17.5 2.5z" fill="none" stroke="${color}" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M17.5 2.5v19" fill="none" stroke="${color}" stroke-width="1.6"/>
  `,
  'Google Antigravity IDE': (color) => `
    <path d="M12 3L4.5 20.5h3.2l1.8-4.2h5l1.8 4.2h3.2L12 3z" fill="none" stroke="${color}" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M10.4 13L12 8.8 13.6 13z" fill="none" stroke="${color}" stroke-width="1.5" stroke-linejoin="round"/>
  `,
  'Celonis Studio': (color) => `
    <path d="M12 3l7.5 4.3v9.4L12 21l-7.5-4.3V7.3L12 3z" fill="none" stroke="${color}" stroke-width="1.8" stroke-linejoin="round"/>
    <circle cx="12" cy="12" r="3" fill="none" stroke="${color}" stroke-width="1.8"/>
  `,
  Canva: (color) => `
    <circle cx="12" cy="12" r="9" fill="none" stroke="${color}" stroke-width="1.8"/>
    <path d="M15.2 9.4a4 4 0 1 0 0 5.2" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round"/>
  `,
  linkedin: (color) => `
    <rect x="3" y="3" width="18" height="18" rx="3.5" fill="none" stroke="${color}" stroke-width="1.8"/>
    <circle cx="8.2" cy="8.4" r="1.1" fill="${color}"/>
    <path d="M8.2 11.2v5.6M12 16.8v-5.6m0 2.2a2.4 2.4 0 0 1 4.6 1v2.4" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  repos: (color) => `
    <rect x="4" y="3.5" width="16" height="17" rx="2.5" fill="none" stroke="${color}" stroke-width="1.8"/>
    <path d="M8 3.5v17M11.5 8.5h5M11.5 12.5h5" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round"/>
  `,
};

export function renderIcon(name, x, y, size, color) {
  const scale = (size / 24).toFixed(4);
  const si = SIMPLE_MAP[name];
  if (si) {
    return `<g transform="translate(${x},${y}) scale(${scale})"><path d="${si.path}" fill="${color}"/></g>`;
  }
  const line = LINE_ICONS[name];
  if (line) {
    return `<g transform="translate(${x},${y}) scale(${scale})">${line(color)}</g>`;
  }
  return `<g transform="translate(${x},${y}) scale(${scale})"><rect x="4" y="4" width="16" height="16" rx="3" fill="none" stroke="${color}" stroke-width="2"/></g>`;
}

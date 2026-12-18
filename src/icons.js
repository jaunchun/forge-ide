// Icons. Everything is inline SVG so it themes, scales and works offline.
//  F.ui(name)        – 16px stroke icons for chrome (toolbar, buttons)
//  F.fileIcon(name)  – file-type icons (colour badges, JetBrains-style) and role-coloured folders
// These are original drawings in a JetBrains-like style, not copies of JetBrains artwork.
window.F = window.F || {};

const UI = {
  play: '<path d="M7 4.6v14.8L19 12z" fill="currentColor" stroke="none"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2.2" fill="currentColor" stroke="none"/>',
  pause: '<rect x="6.5" y="5" width="3.8" height="14" rx="1.2" fill="currentColor" stroke="none"/><rect x="13.7" y="5" width="3.8" height="14" rx="1.2" fill="currentColor" stroke="none"/>',
  bug: '<rect x="8" y="9" width="8" height="10" rx="4"/><path d="M9 9a3 3 0 0 1 6 0M4 12h4M16 12h4M5 18l3-2M19 18l-3-2M5 6l3 2M19 6l-3 2"/>',
  gear: '<path d="M10.3 3.5h3.4l.5 2.3 1.6.9 2.2-.8 1.7 2.9-1.7 1.6v1.8l1.7 1.6-1.7 2.9-2.2-.8-1.6.9-.5 2.3h-3.4l-.5-2.3-1.6-.9-2.2.8-1.7-2.9 1.7-1.6v-1.8L4.3 9.7l1.7-2.9 2.2.8 1.6-.9z"/><circle cx="12" cy="12" r="2.8"/>',
  grid: '<rect x="3.5" y="4" width="17" height="16" rx="2.5"/><path d="M3.5 9.5h17M9.5 9.5V20"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="m20 20-4.2-4.2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
  close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  undo: '<path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5"/>',
  dock: '<rect x="4" y="4.5" width="16" height="15" rx="2.2"/><path d="M4 14h16"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  chevronRight: '<path d="m9 6 6 6-6 6"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  flask: '<path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4A2 2 0 0 0 19 18l-5-9V3"/><path d="M7.5 15h9"/>',
  send: '<path d="M4 12 20 4l-6 16-3-7z"/>',
  sparkle: '<path d="M11 3l1.8 5.2L18 10l-5.2 1.8L11 17l-1.8-5.2L4 10l5.2-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
  stepOver: '<path d="M4 15c0-5 3.5-9 8-9s8 4 8 9"/><path d="M16.5 12 20 15.5 23.5 12"/><circle cx="12" cy="19.5" r="1.7" fill="currentColor" stroke="none"/>',
  stepInto: '<path d="M12 3.5v10M7.5 9.5l4.5 4.5 4.5-4.5"/><circle cx="12" cy="19.5" r="1.7" fill="currentColor" stroke="none"/>',
  stepOut: '<path d="M12 14V4M7.5 8 12 3.5 16.5 8"/><circle cx="12" cy="19.5" r="1.7" fill="currentColor" stroke="none"/>',
  branch: '<circle cx="6" cy="6" r="2"/><circle cx="6" cy="18" r="2"/><circle cx="18" cy="9" r="2"/><path d="M6 8v8M18 11c0 4-6 2-12 5"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  diamond: '<path d="M12 3.5 20.5 12 12 20.5 3.5 12z"/>',
  dot: '<circle cx="12" cy="12" r="4.5" fill="currentColor" stroke="none"/>',
  terminal: '<path d="m5 8 4 4-4 4M12 16h7"/>',
  warn: '<path d="M12 4 3 20h18z"/><path d="M12 10v4M12 17v.5"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.8-.8 1.8-1.7 0-.5-.2-.8-.5-1.2-.3-.4-.5-.7-.5-1.2 0-.9.8-1.7 1.7-1.7H16a5 5 0 0 0 5-5c0-3.7-4-6.2-9-6.2z"/><circle cx="7.5" cy="11" r="1.1" fill="currentColor" stroke="none"/><circle cx="10" cy="7.2" r="1.1" fill="currentColor" stroke="none"/><circle cx="14.5" cy="7.2" r="1.1" fill="currentColor" stroke="none"/>',
  code: '<path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14"/>',
  keyboard: '<rect x="2.5" y="6" width="19" height="12" rx="2.2"/><path d="M6.5 10h.01M10 10h.01M13.5 10h.01M17 10h.01M7.5 14h9"/>',
  sliders: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  bolt: '<path d="M13 3 5 13h6l-1 8 8-10h-6z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.01"/>',
  reset: '<path d="M4 12a8 8 0 1 1 2.3 5.7M4 18v-6h6"/>',
  eye: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9h18"/>',
  _eyeold: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9h18"/>',
};
F.ui = (name, cls = '') => `<svg class="ui-ico ${cls}" viewBox="0 0 24 24" aria-hidden="true">${UI[name] || ''}</svg>`;
F.hasUi = name => name in UI;

// ---------------- file icons ----------------
const badge = (bg, fg, label) => {
  const n = label.length, fs = n >= 4 ? 4.6 : n === 3 ? 5.4 : n === 2 ? 7 : 9;
  return `<svg class="fi" viewBox="0 0 16 16"><rect x="1" y="1" width="14" height="14" rx="3.4" fill="${bg}"/><text x="8" y="8.7" text-anchor="middle" dominant-baseline="central" font-family="Inter Variable,Inter,Segoe UI,sans-serif" font-weight="800" font-size="${fs}" fill="${fg}">${label.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text></svg>`;
};
const docIcon = (stroke = '#8d919a') => `<svg class="fi" viewBox="0 0 16 16"><path d="M4 1.7h5.1L12.8 5.4V13.6a.7.7 0 0 1-.7.7H4a.7.7 0 0 1-.7-.7V2.4A.7.7 0 0 1 4 1.7z" fill="none" stroke="${stroke}" stroke-width="1.1" stroke-linejoin="round"/><path d="M9 1.9V5.6h3.6" fill="none" stroke="${stroke}" stroke-width="1.1" stroke-linejoin="round"/><path d="M5.6 8.4h4.8M5.6 10.6h3.4" stroke="${stroke}" stroke-width="1" stroke-linecap="round"/></svg>`;
const lockIcon = '<svg class="fi" viewBox="0 0 16 16"><rect x="3.2" y="7" width="9.6" height="7" rx="1.6" fill="#8d919a"/><path d="M5.4 7V5.2a2.6 2.6 0 0 1 5.2 0V7" fill="none" stroke="#8d919a" stroke-width="1.4"/></svg>';
const imageIcon = '<svg class="fi" viewBox="0 0 16 16"><rect x="1.5" y="2.5" width="13" height="11" rx="2.2" fill="#2f6f57"/><circle cx="5.2" cy="6" r="1.3" fill="#f2d16b"/><path d="m2.5 12.5 3.6-3.8 2.4 2.4 2-2 3 3.4" fill="none" stroke="#7fd6a8" stroke-width="1.2" stroke-linejoin="round"/></svg>';
const infoIcon = '<svg class="fi" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6.6" fill="#3574f0"/><path d="M8 7.2v3.8" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/><circle cx="8" cy="4.9" r=".95" fill="#fff"/></svg>';

const BY_EXT = {
  js: ['#f7df1e', '#1b1b1b', 'JS'], mjs: ['#f7df1e', '#1b1b1b', 'JS'], cjs: ['#f7df1e', '#1b1b1b', 'JS'], jsx: ['#35b7d6', '#0e1e25', 'JSX'],
  ts: ['#3178c6', '#fff', 'TS'], mts: ['#3178c6', '#fff', 'TS'], tsx: ['#3178c6', '#fff', 'TSX'],
  py: ['#3776ab', '#ffd43b', 'Py'], pyw: ['#3776ab', '#ffd43b', 'Py'], pyi: ['#3776ab', '#ffd43b', 'Pi'], ipynb: ['#f37726', '#fff', 'Nb'],
  c: ['#5b6fb0', '#fff', 'C'], h: ['#8a63d2', '#fff', 'H'], cpp: ['#00599c', '#fff', 'C++'], cc: ['#00599c', '#fff', 'C++'], cxx: ['#00599c', '#fff', 'C++'], hpp: ['#8a63d2', '#fff', 'H++'], hh: ['#8a63d2', '#fff', 'H++'],
  html: ['#e44d26', '#fff', '<>'], htm: ['#e44d26', '#fff', '<>'], css: ['#2965f1', '#fff', '#'], scss: ['#c6538c', '#fff', 'Sc'], less: ['#1d365d', '#fff', 'Ls'], vue: ['#41b883', '#fff', 'V'], svelte: ['#ff3e00', '#fff', 'S'],
  json: ['#c9a63a', '#1b1b1b', '{}'], jsonc: ['#c9a63a', '#1b1b1b', '{}'], json5: ['#c9a63a', '#1b1b1b', '{}'],
  md: ['#6b7a90', '#fff', 'M↓'], markdown: ['#6b7a90', '#fff', 'M↓'], txt: null, log: null,
  java: ['#e76f00', '#fff', 'J'], class: ['#9b5a1a', '#fff', 'Jc'], kt: ['#7f52ff', '#fff', 'Kt'], go: ['#00add8', '#06303a', 'Go'], rs: ['#c8693a', '#fff', 'Rs'], php: ['#777bb3', '#fff', 'php'], rb: ['#cc342d', '#fff', 'Rb'],
  lua: ['#2c2d72', '#fff', 'Lu'], cs: ['#8c4cbf', '#fff', 'C#'], swift: ['#f05138', '#fff', 'Sw'], dart: ['#0175c2', '#fff', 'Da'], r: ['#276dc3', '#fff', 'R'], zig: ['#f7a41d', '#1b1b1b', 'Zi'],
  sh: ['#4caf50', '#0b250d', '$_'], bash: ['#4caf50', '#0b250d', '$_'], zsh: ['#4caf50', '#0b250d', '$_'], ps1: ['#2d5f9a', '#fff', 'PS'], bat: ['#5b6370', '#fff', 'Bt'], cmd: ['#5b6370', '#fff', 'Bt'],
  sql: ['#d27a2c', '#fff', 'DB'], yml: ['#cb4b5c', '#fff', 'Y'], yaml: ['#cb4b5c', '#fff', 'Y'], toml: ['#9c4221', '#fff', 'T'], ini: ['#6b7a90', '#fff', 'ini'], xml: ['#d9822b', '#fff', '</>'], csv: ['#2f9e6a', '#fff', 'CSV'],
  lock: 'lock', zip: ['#8a6f3f', '#fff', 'zip'], tar: ['#8a6f3f', '#fff', 'tar'], gz: ['#8a6f3f', '#fff', 'gz'], '7z': ['#8a6f3f', '#fff', '7z'], rar: ['#8a6f3f', '#fff', 'rar'],
  exe: ['#5d6470', '#fff', 'exe'], dll: ['#5d6470', '#fff', 'dll'], so: ['#5d6470', '#fff', 'so'], o: ['#5d6470', '#fff', 'o'], bin: ['#5d6470', '#fff', '01'], wasm: ['#654ff0', '#fff', 'Ws'],
  ttf: ['#6b7a90', '#fff', 'Aa'], otf: ['#6b7a90', '#fff', 'Aa'], woff: ['#6b7a90', '#fff', 'Aa'], woff2: ['#6b7a90', '#fff', 'Aa'],
  pdf: ['#e0443a', '#fff', 'PDF'], mp4: ['#7d5bd6', '#fff', '▶'], mov: ['#7d5bd6', '#fff', '▶'], mp3: ['#d6489b', '#fff', '♪'], wav: ['#d6489b', '#fff', '♪'],
  png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', webp: 'image', svg: 'image', ico: 'image', bmp: 'image', avif: 'image',
  gmd: ['#3aa0d8', '#fff', 'GD'],
};
const BY_NAME = {
  'package.json': badge('#cb3837', '#fff', 'npm'), 'package-lock.json': lockIcon, 'yarn.lock': lockIcon, 'pnpm-lock.yaml': lockIcon, 'cargo.lock': lockIcon, 'poetry.lock': lockIcon,
  'readme.md': infoIcon, 'readme': infoIcon, 'readme.txt': infoIcon, 'license': badge('#d9a441', '#1b1b1b', '§'), 'license.md': badge('#d9a441', '#1b1b1b', '§'), 'license.txt': badge('#d9a441', '#1b1b1b', '§'),
  '.gitignore': badge('#f05033', '#fff', 'git'), '.gitattributes': badge('#f05033', '#fff', 'git'), '.gitmodules': badge('#f05033', '#fff', 'git'),
  'dockerfile': badge('#2496ed', '#fff', 'D'), 'docker-compose.yml': badge('#2496ed', '#fff', 'D'), 'docker-compose.yaml': badge('#2496ed', '#fff', 'D'), '.dockerignore': badge('#2496ed', '#fff', 'D'),
  'makefile': badge('#6d8086', '#fff', 'M'), 'cmakelists.txt': badge('#4a8c3f', '#fff', 'CM'), 'cargo.toml': badge('#c8693a', '#fff', 'Rs'), 'go.mod': badge('#00add8', '#06303a', 'Go'), 'go.sum': lockIcon,
  'requirements.txt': badge('#3776ab', '#ffd43b', 'Py'), 'pyproject.toml': badge('#3776ab', '#ffd43b', 'Py'), 'tsconfig.json': badge('#3178c6', '#fff', 'TS'), 'jsconfig.json': badge('#f7df1e', '#1b1b1b', 'JS'),
  '.env': badge('#e5c07b', '#1b1b1b', 'env'), '.eslintrc': badge('#8a63d2', '#fff', 'ES'), '.eslintrc.json': badge('#8a63d2', '#fff', 'ES'), '.prettierrc': badge('#d96aa7', '#fff', 'Pr'),
  'settings.json': badge('#6b7a90', '#fff', '{}'), '.editorconfig': badge('#6b7a90', '#fff', 'EC'), 'compile_commands.json': badge('#00599c', '#fff', 'cc'),
};
const FOLDER = {
  node_modules: '#6a8f5b', '.git': '#e8734a', '.github': '#8a63d2', src: '#4f8cff', source: '#4f8cff', lib: '#4f8cff', app: '#4f8cff', include: '#4f8cff',
  dist: '#d6a232', build: '#d6a232', out: '#d6a232', target: '#d6a232', bin: '#d6a232', release: '#d6a232',
  test: '#3fae7c', tests: '#3fae7c', __tests__: '#3fae7c', spec: '#3fae7c', docs: '#5ba3d9', doc: '#5ba3d9',
  assets: '#b07acc', images: '#b07acc', img: '#b07acc', static: '#b07acc', public: '#b07acc', resources: '#b07acc',
  '.vscode': '#4aa3e0', '.idea': '#d96aa7', config: '#8a8d93', scripts: '#8a8d93', '.venv': '#6a8f5b', venv: '#6a8f5b', __pycache__: '#7d8590', vendor: '#8c6d46',
};
const folderIcon = (color, open) => open
  ? `<svg class="fi" viewBox="0 0 16 16"><path d="M1.4 4.1c0-.7.5-1.2 1.2-1.2h3.1l1.4 1.5h5.2c.7 0 1.2.5 1.2 1.2V6H3.7z" fill="${color}" opacity=".6"/><path d="M3.2 6.3h11.7c.5 0 .8.5.6.9l-1.9 5.2c-.2.4-.6.7-1 .7H2.3c-.5 0-.8-.5-.6-.9z" fill="${color}"/></svg>`
  : `<svg class="fi" viewBox="0 0 16 16"><path d="M1.4 3.9c0-.7.5-1.2 1.2-1.2h3.1l1.4 1.5h6.3c.7 0 1.2.5 1.2 1.2v6.6c0 .7-.5 1.2-1.2 1.2H2.6c-.7 0-1.2-.5-1.2-1.2z" fill="${color}"/><path d="M1.4 6.3h13.2" stroke="#fff" stroke-opacity=".16"/></svg>`;

const cache = new Map();
F.fileIcon = (name, opts = {}) => {
  const lower = name.toLowerCase(), key = (opts.dir ? 'd' + (opts.open ? 'o' : 'c') : 'f') + lower;
  if (cache.has(key)) return cache.get(key);
  let svg;
  if (opts.dir) {
    svg = folderIcon(FOLDER[lower] || (lower.startsWith('.') ? '#7d8590' : '#7f8fa6'), !!opts.open);
  } else {
    const ext = lower.includes('.') ? lower.slice(lower.lastIndexOf('.') + 1) : '';
    svg = BY_NAME[lower] || (lower.startsWith('.env') ? BY_NAME['.env'] : null);
    if (!svg) {
      const e = BY_EXT[ext];
      svg = e === 'lock' ? lockIcon : e === 'image' ? imageIcon : Array.isArray(e) ? badge(e[0], e[1], e[2]) : docIcon();
    }
  }
  cache.set(key, svg); return svg;
};

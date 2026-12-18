// Settings store (renderer side), theme/layout application, key helpers and the Settings window.
F.settings = {
  data: null,
  async load() { F.settings.data = await forge.settings.get(); F.settings.defaults = await forge.settings.defaults(); },
  async reload() { F.settings.data = await forge.settings.reload(); F.settings.apply(); if (F.layout.panels.explorer) F.layout.render(); F.editor && F.editor.applyOptions(); F.app && F.app.refreshAll(); },
  defaultAt(path) { return path.split('.').reduce((o, k) => (o == null ? o : o[k]), F.settings.defaults); },
  get(path) { return path.split('.').reduce((o, k) => (o == null ? o : o[k]), F.settings.data); },
  async set(path, value) {
    const keys = path.split('.'); let o = F.settings.data;
    keys.slice(0, -1).forEach(k => { o = o[k] = o[k] || {}; });
    o[keys[keys.length - 1]] = value;
    await F.settings.persist();
  },
  async persist() { await forge.settings.set(F.settings.data); },   // keep the same object so references stay valid

  apply() {
    const s = F.settings.data;
    const root = document.documentElement;
    root.dataset.theme = s.theme;
    for (const k of Array.from(root.style)) if (k.startsWith('--')) root.style.removeProperty(k);
    root.style.setProperty('--mono', s.fontFamily);
    const ap = s.appearance || {};
    if (ap.accent) root.style.setProperty('--accent', ap.accent);
    if (ap.bar) { root.style.setProperty('--bar', ap.bar); root.style.setProperty('--bar-line', 'color-mix(in srgb, ' + ap.bar + ' 80%, #888)'); }
    for (const [k, v] of Object.entries(s.themeOverrides || {})) root.style.setProperty(k, v);
    if (window.forge && forge.setZoom) forge.setZoom(ap.uiZoom || 1);
    $('#user-css').textContent = s.customCss || '';
    F.settings.applyLayout();
    if (F.editor && F.editor.monaco) { F.editor.monaco.editor.setTheme(s.theme); }
    F.term && F.term.applyTheme();
  },

  applyLayout() { if (F.layout.panels.explorer) F.layout.applyGeometry(); },
};

// ---------- key helpers ----------
const CODE_KEYS = { Backquote: '`', Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Quote: "'", Semicolon: ';', Space: 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Enter: 'Enter', Escape: 'Esc', Tab: 'Tab', Backspace: 'Backspace', Delete: 'Delete' };
F.keys = {
  isMac: navigator.platform.toLowerCase().includes('mac'),
  fromEvent(e) {
    if (e.getModifierState && e.getModifierState('AltGraph')) return null;   // typing a character on AltGr layouts
    if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return null;
    let key;
    if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
    else if (/^Digit\d$/.test(e.code)) key = e.code.slice(5);
    else if (/^F\d+$/.test(e.code)) key = e.code;
    else key = CODE_KEYS[e.code] || (e.key.length === 1 ? e.key.toUpperCase() : e.key);
    const mods = [];
    if (e.ctrlKey || (F.keys.isMac && e.metaKey)) mods.push('Ctrl');
    if (e.altKey) mods.push('Alt');
    if (e.shiftKey) mods.push('Shift');
    return [...mods, key].join('+');
  },
};


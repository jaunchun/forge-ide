// Layout engine.
//  - three zones (left / right / bottom) that hold tabbed panels
//  - top bar and status bar "lanes" that hold buttons; a panel dropped there becomes a button
//    that opens the panel in a floating window (e.g. the terminal as a button)
//  - everything is draggable, live in the UI or inside the Layout editor (▦)
const SVG = d => `<svg viewBox="0 0 24 24">${d}</svg>`;
F.icons = {
  explorer: SVG('<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v8.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/>'),
  search: SVG('<circle cx="11" cy="11" r="6"/><path d="m20 20-4.2-4.2"/>'),
  git: SVG('<circle cx="6" cy="6" r="2"/><circle cx="6" cy="18" r="2"/><circle cx="18" cy="9" r="2"/><path d="M6 8v8M18 11c0 4-6 2-12 5"/>'),
  tools: SVG('<path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4A2 2 0 0 0 19 18l-5-9V3"/><path d="M7.5 15h9"/>'),
  agent: SVG('<path d="M11 3l1.8 5.2L18 10l-5.2 1.8L11 17l-1.8-5.2L4 10l5.2-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>'),
  preview: SVG('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9h18"/>'),
  terminal: SVG('<path d="m5 8 4 4-4 4M12 16h7"/>'),
  problems: SVG('<path d="M12 4 3 20h18z"/><path d="M12 10v4M12 17v.5"/>'),
  debug: SVG('<rect x="8" y="9" width="8" height="10" rx="4"/><path d="M9 9a3 3 0 0 1 6 0M4 12h4M16 12h4M5 18l3-2M19 18l-3-2M5 6l3 2M19 6l-3 2"/>'),
};
F.state = { ollama: { ok: false, msg: 'checking…' }, problems: { n: 0, e: 0, w: 0 }, pos: '', lang: '', branch: '', runner: 'No file' };

const PANELS = { explorer: 'Explorer', search: 'Search', git: 'Git', tools: 'Workspace', agent: 'Agent', preview: 'Preview', terminal: 'Terminal', problems: 'Problems', debug: 'Debug' };
const HOME = { explorer: 'left', search: 'left', git: 'left', tools: 'left', agent: 'right', preview: 'right', terminal: 'bottom', problems: 'bottom', debug: 'bottom' };
const WIDGETS = { project: ['▾', 'Project switcher'], branch: ['⎇', 'Git branch'], runner: ['▶', 'Runner picker'], run: ['▶', 'Run button'], debugBtn: ['🐞', 'Debug button'], stop: ['■', 'Stop button'], scratch: ['＋', 'New scratch'], palette: ['⌘', 'Command palette'], layout: ['▦', 'Layout editor'], settings: ['⚙', 'Settings'], problemsStat: ['✓', 'Problem count'], lsp: ['◆', 'Language server status'], ai: ['✦', 'AI completions toggle'], ollama: ['●', 'Ollama status'], pos: ['1:1', 'Cursor position'], lang: ['</>', 'Language'], spacer: ['↔', 'Flexible space'] };
const WICON = { project: 'folder', branch: 'branch', runner: 'play', run: 'play', debugBtn: 'bug', stop: 'stop', scratch: 'flask', palette: 'search', layout: 'grid', settings: 'gear', ai: 'sparkle', lsp: 'diamond', ollama: 'dot', problemsStat: 'check' };
const ZONE_KEY = { left: 'sidebar', right: 'dock', bottom: 'panel' };
const ALL_LANES = ['zone.left', 'zone.right', 'zone.bottom', 'tb.left', 'tb.center', 'tb.right', 'st.left', 'st.right'];
const LANE_TITLES = { 'zone.left': 'Left zone', 'zone.right': 'Right zone', 'zone.bottom': 'Bottom zone', 'tb.left': 'Top bar · left', 'tb.center': 'Top bar · center', 'tb.right': 'Top bar · right', 'st.left': 'Status bar · left', 'st.right': 'Status bar · right' };
const NULLEL = { classList: { toggle() {}, add() {}, remove() {} }, style: {}, dataset: {}, append() {}, setAttribute() {} };
const LS = () => F.settings.data.layout;
const laneArr = (L, key) => { const [a, b] = key.split('.'); return (a === 'zone' ? L.zones : a === 'tb' ? L.toolbar : L.status)[b]; };

F.layout = {
  panels: {}, floats: {}, dragId: null, editorRefresh: null, _badge: -1,

  // ----- catalogue -----
  kind(id) { return id in PANELS ? 'panel' : id.startsWith('spacer') ? 'widget' : id in WIDGETS ? 'widget' : id.startsWith('custom:') && LS().customButtons[id.slice(7)] ? 'custom' : null; },
  describe(id) {
    const k = F.layout.kind(id);
    if (k === 'panel') return { kind: k, title: PANELS[id], icon: F.icons[id] };
    if (k === 'widget') { const b = id.split(':')[0], w = WIDGETS[b]; return { kind: k, title: w[1], icon: WICON[b] ? (F.icons[WICON[b]] || F.ui(WICON[b])) : `<span class="glyph">${w[0]}</span>` }; }
    if (k === 'custom') { const c = LS().customButtons[id.slice(7)]; return { kind: k, title: c.label || 'Button', icon: `<span class="glyph">${c.icon || '★'}</span>` }; }
    return { kind: null, title: id, icon: '' };
  },
  canPlace(id, lane) { const k = F.layout.kind(id); return k === 'panel' || (k && lane !== 'tray' ? !lane.startsWith('zone.') : !!k); },
  find(id) { const L = LS(); return ALL_LANES.find(k => laneArr(L, k).includes(id)) || null; },
  isShown(id) {
    if (F.layout.floats[id]) return true;
    const lane = F.layout.find(id); if (!lane || !lane.startsWith('zone.')) return false;
    const z = lane.slice(5), L = LS(); return !!L[ZONE_KEY[z]] && L.active[z] === id && laneArr(L, lane).length > 0;
  },
  sanitize() {
    const L = LS(), seen = new Set();
    L.zones = L.zones || {}; L.toolbar = L.toolbar || {}; L.status = L.status || {}; L.active = L.active || {}; L.customButtons = L.customButtons || {};
    for (const key of ALL_LANES) {
      const [a, b] = key.split('.'); const holder = a === 'zone' ? L.zones : a === 'tb' ? L.toolbar : L.status;
      holder[b] = (Array.isArray(holder[b]) ? holder[b] : []).filter(id => {
        const k = F.layout.kind(id); if (!k) return false;
        if (a === 'zone' && k !== 'panel') return false;
        if (!id.startsWith('spacer')) { if (seen.has(id)) return false; seen.add(id); }
        return true;
      });
    }
    // panels added in newer versions appear in their home zone once; later removals are respected
    if (!Array.isArray(L.seen)) L.seen = Object.keys(PANELS).filter(id => id !== 'debug');
    for (const id of Object.keys(PANELS)) if (!L.seen.includes(id)) { L.seen.push(id); if (!F.layout.find(id)) L.zones[HOME[id]].push(id); }
    for (const z of ['left', 'right', 'bottom']) if (!L.zones[z].includes(L.active[z])) L.active[z] = L.zones[z][0] || '';
  },

  // ----- panels -----
  initPanels() {
    const store = $('#panel-store');
    for (const id of Object.keys(PANELS)) {
      const pane = el('div', { class: 'panel-view', 'data-panel': id }); store.append(pane);
      F.layout.panels[id] = { id, title: PANELS[id], el: pane, onShow: null };
    }
    const P_ = F.layout.panels;
    for (const id of ['explorer', 'git', 'tools']) P_[id].onShow = () => F.explorer.renderView(id);
    F.explorer.buildSearch(P_.search.el); P_.search.onShow = () => { const i = $('#search-q'); i && setTimeout(() => i.focus(), 0); };
    P_.terminal.el.append(el('div', { class: 'term-head' }, el('div', { id: 'term-tabs' }), el('div', { class: 'spacer' }), el('button', { class: 'tb-icon', id: 'term-new', title: 'New terminal', html: F.ui('plus') })), el('div', { id: 'terminal-host' }));
    P_.terminal.onShow = () => { setTimeout(() => F.term && F.term.fit(), 0); if (F.term && !F.term.terms.size && !F.term.creating && F.info && F.info.hasPty) F.term.create(); };
    P_.problems.el.append(el('div', { id: 'problems-host' }));
    P_.agent.el.classList.add('dock-pane'); P_.preview.el.classList.add('dock-pane');
    const stub = $('#problems-host'); stub.append(el('div', { class: 'empty-note', text: 'No problems in open files.' }));
    F.layout.attachLanes();
  },

  // ----- full render -----
  render() {
    F.layout.sanitize();
    const L = LS(), store = $('#panel-store'), hosts = { left: $('#sidebar'), right: $('#dock-body'), bottom: $('#panel-body') };
    // Panels stay attached to their zone (inactive ones are just hidden): moving a node in the DOM would reload
    // the preview iframe and reset other panels' state.
    const home = new Map();
    for (const z of Object.keys(hosts)) for (const id of L.zones[z]) home.set(id, z);
    for (const p of Object.values(F.layout.panels)) {
      if (F.layout.floats[p.id]) continue;
      const z = home.get(p.id), parent = z ? hosts[z] : store;
      if (p.el.parentNode !== parent) parent.append(p.el);
      p.el.hidden = !!z && L.active[z] !== p.id;
    }
    F.layout.renderRail(); F.layout.renderTabs();
    F.layout.renderBars();
    F.layout.applyGeometry();
    F.layout.refreshWidgets();
    for (const z of ['left', 'right', 'bottom']) { const id = L.active[z]; if (id && F.layout.isShown(id) && F.layout.panels[id].onShow) F.layout.panels[id].onShow(); }
    for (const id of Object.keys(F.layout.floats)) F.layout.panels[id].onShow && F.layout.panels[id].onShow();
    if (F.layout.editorRefresh) F.layout.editorRefresh();
  },

  applyGeometry() {
    const L = LS(), has = z => L.zones[z].length > 0;
    $('#activity').classList.toggle('empty', !has('left'));
    $('#sidebar').hidden = $('#rz-sidebar').hidden = !(L.sidebar && has('left'));
    $('#sidebar').style.width = L.sidebarWidth + 'px';
    $('#dock').hidden = $('#rz-dock').hidden = !(L.dock && has('right'));
    $('#dock').style.width = L.dockWidth + 'px';
    $('#panel').hidden = $('#rz-panel').hidden = !(L.panel && has('bottom'));
    $('#panel').style.height = L.panelHeight + 'px';
    F.editor && F.editor.layout(); F.term && setTimeout(() => F.term.fit(), 0);
  },

  renderRail() {
    const L = LS(), rail = $('#activity'); rail.replaceChildren(); rail.dataset.dir = 'v';
    for (const id of L.zones.left) {
      const d = F.layout.describe(id);
      const b = el('button', { class: 'act' + (L.active.left === id && L.sidebar ? ' active' : ''), title: d.title + '  (drag to move)', html: d.icon, draggable: 'true', 'data-id': id, onclick: () => F.layout.activate('left', id, true) });
      F.layout.makeDrag(b, id); rail.append(b);
    }
  },
  renderTabs() {
    const L = LS(), n = F.state.problems.n;
    for (const [zone, host] of [['right', $('#dock-tabs')], ['bottom', $('#panel-tabs')]]) {
      host.replaceChildren();
      for (const id of L.zones[zone]) {
        const t = el('button', { class: (zone === 'right' ? 'dtab' : 'ptab') + (L.active[zone] === id ? ' active' : ''), draggable: 'true', 'data-id': id, title: 'Drag to move to another area', onclick: () => F.layout.activate(zone, id) },
          el('span', { class: 'tabico', html: F.icons[id] }), el('span', { text: PANELS[id] }), id === 'problems' && n ? el('span', { class: 'badge', text: n }) : null);
        F.layout.makeDrag(t, id); host.append(t);
      }
    }
  },

  activate(zone, id, collapse) {
    const L = LS(), key = ZONE_KEY[zone];
    if (collapse && L.active[zone] === id && L[key]) L[key] = false; else { L.active[zone] = id; L[key] = true; }
    F.settings.persist(); F.layout.render();
  },
  // Show a panel wherever it lives (zone tab, floating window); unplaced panels return to their home zone.
  reveal(id, opts = {}) {
    const L = LS(); let lane = F.layout.find(id);
    if (!lane) { F.layout.place(id, 'zone.' + HOME[id]); lane = F.layout.find(id); }
    if (lane.startsWith('zone.')) {
      const z = lane.slice(5), key = ZONE_KEY[z];
      if (opts.toggle && L.active[z] === id && L[key]) L[key] = false; else { L.active[z] = id; L[key] = true; }
      F.settings.persist(); F.layout.render();
    } else {
      const btn = $(`.panel-btn[data-id="${id}"]`);
      if (!F.layout.floats[id]) F.layout.openFloat(id, btn); else if (opts.toggle) F.layout.closeFloat(id);
    }
  },

  // ----- toolbar / status -----
  renderBars() {
    const L = LS();
    for (const [lane, host] of [['tb.left', $('#tb-left')], ['tb.center', $('#tb-center')], ['tb.right', $('#tb-right')], ['st.left', $('#st-left')], ['st.right', $('#st-right')]]) {
      host.replaceChildren();
      for (const id of laneArr(L, lane)) { const n = F.layout.makeItem(id, lane.startsWith('tb') ? 'top' : 'status'); if (n) { n.dataset.id = id; F.layout.makeDrag(n, id); host.append(n); } }
    }
    F.layout.refreshWidgets();
  },
  makeItem(id, where) {
    const k = F.layout.kind(id), btn = (cls, text, title, fn) => el('button', { class: cls, title, ...(text.startsWith('<svg') ? { html: text } : { text }), onclick: fn });
    if (k === 'panel') {
      const b = el('button', { class: 'tb-btn panel-btn' + (F.layout.floats[id] ? ' on' : ''), 'data-id': id, title: PANELS[id] + ' (drag to move)', onclick: () => F.layout.toggleFloat(id, b) }, el('span', { class: 'tabico', html: F.icons[id] }), el('span', { text: PANELS[id] }));
      return b;
    }
    if (k === 'custom') { const c = LS().customButtons[id.slice(7)]; return el('button', { class: 'tb-btn custom', title: c.label + ' – ' + c.kind + ': ' + c.value, onclick: () => F.layout.runCustom(c) }, el('span', { text: (c.icon || '★') + ' ' }), el('span', { text: c.label })); }
    const base = id.split(':')[0];
    switch (base) {
      case 'project': return btn('tb-btn w-project', '', 'Open folder / recent projects', e => { const r = e.currentTarget.getBoundingClientRect(); contextMenu(r.left, r.bottom + 4, [{ label: 'Open folder…', run: () => F.app.run('folder.open') }, { label: 'New project…', run: () => F.app.run('project.new') }, '-', ...(F.settings.data.recent || []).map(p => ({ label: P.basename(p), run: () => F.explorer.openFolder(p) }))]); });
      case 'branch': return el('span', { class: 'tb-chip w-branch', hidden: true });
      case 'runner': return btn('tb-btn run-select w-runner', '', 'Choose runner (Ctrl+Shift+F10)', () => F.app.run('run.with'));
      case 'run': return btn('tb-icon run', F.ui('play'), 'Run (Shift+F10)', () => F.app.run('run.current'));
      case 'debugBtn': return btn('tb-btn w-debugBtn', '', 'Debug current file (Shift+F9) / continue (F8)', () => F.app.run(F.debug.session ? 'debug.continue' : 'debug.start'));
      case 'stop': return btn('tb-icon stop', F.ui('stop'), 'Stop (Shift+F2)', () => F.app.run('run.stop'));
      case 'scratch': return btn('tb-btn', F.ui('flask') + '<span class="lbl">Scratch</span>', 'New scratch file (Ctrl+Shift+N)', () => F.app.run('scratch.new'));
      case 'palette': return btn('tb-btn', F.ui('search') + '<span class="lbl">Commands</span>', 'Command palette (Ctrl+Shift+P)', () => F.app.run('palette'));
      case 'layout': return btn('tb-icon', F.ui('grid'), 'Customize layout', () => F.layout.openEditor());
      case 'settings': return btn('tb-icon', F.ui('gear'), 'Settings (Ctrl+,)', () => F.app.run('settings.open'));
      case 'problemsStat': return btn('clickable w-problemsStat', '', 'Problems', () => F.layout.reveal('problems'));
      case 'lsp': return btn('clickable w-lsp', '', 'Language server – click for settings', () => F.settings.open('Language servers'));
      case 'ai': return btn('clickable w-ai', '', 'Toggle AI completions', () => F.app.run('ai.toggle'));
      case 'ollama': return btn('clickable w-ollama', '', 'Ollama – click to re-check', () => F.agent.refreshModels());
      case 'pos': return el('span', { class: 'w-pos' });
      case 'lang': return el('span', { class: 'w-lang' });
      case 'spacer': return el('div', { class: 'spacer' });
    }
    return null;
  },
  refreshWidgets() {
    const S = F.state, set = (n, f) => $$('.w-' + n).forEach(f);
    set('project', e => { const n = F.explorer.root ? P.basename(F.explorer.root) : '', h = [...n].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 0); e.innerHTML = (n ? `<span class="avatar" style="background:hsl(${h} 52% 42%)"></span>` : F.ui('folder')) + `<span class="pname"></span>` + F.ui('chevronDown', 'sm'); if (n) { e.querySelector('.avatar').textContent = n[0].toUpperCase(); } e.querySelector('.pname').textContent = n || 'Open folder…'; });
    set('branch', e => { e.hidden = !S.branch; e.textContent = S.branch ? '⎇ ' + S.branch : ''; });
    set('debugBtn', e => { const d = F.debug && F.debug.session; e.innerHTML = F.ui(d && d.paused ? 'play' : 'bug') + `<span class="lbl">${d ? (d.paused ? 'Continue' : 'Debugging…') : 'Debug'}</span>`; e.classList.toggle('on', !!d); });
    set('runner', e => { e.textContent = S.runner; });
    set('problemsStat', e => { e.textContent = S.problems.n ? `✕ ${S.problems.e}  ⚠ ${S.problems.w}` : '✓ No problems'; });
    set('lsp', e => {
      const d = F.editor && F.editor.active, key = d && F.lsp.keyFor(d.model.getLanguageId()), st = key && F.lsp.status[key], n = key && F.lsp.NAMES[key];
      e.hidden = !key; e.textContent = !key ? '' : st === 'ready' ? '◆ ' + n : st === 'starting' ? '◇ ' + n + '…' : st === 'missing' ? '◇ ' + n + ' missing' : '◇ ' + n + ' off';
      e.className = 'clickable w-lsp ' + (st === 'ready' ? 'dot-ok' : st === 'missing' ? 'dot-bad' : '');
    });
    set('ai', e => { e.textContent = F.state.nextEdit ? '⇥ Tab: next edit' : F.state.aiBusy ? '✦ thinking…' : F.settings.data.autocomplete.ai ? 'AI ✓' : 'AI ✗'; });
    set('ollama', e => { e.textContent = S.ollama.ok ? '● Ollama' : '○ Ollama offline'; e.className = 'clickable w-ollama ' + (S.ollama.ok ? 'dot-ok' : 'dot-bad'); e.title = S.ollama.ok ? 'Connected to ' + F.settings.data.ollama.host : (S.ollama.msg || 'Cannot reach Ollama'); });
    set('pos', e => { e.textContent = S.pos; });
    set('lang', e => { e.textContent = S.lang; });
    if (F.layout._badge !== S.problems.n) { F.layout._badge = S.problems.n; F.layout.renderTabs(); }
  },
  runCustom(c) {
    if (c.kind === 'command') F.app.runAny(c.value);
    else if (c.kind === 'terminal') F.runner.runUser({ name: c.label, command: c.value, newTerminal: false });
    else if (c.kind === 'url') forge.shell.open(/^https?:/.test(c.value) ? c.value : 'https://' + c.value);
    else if (c.kind === 'file') F.editor.openFile(c.value);
    else if (c.kind === 'folder') F.explorer.openFolder(c.value);
  },
  newCustom(def) { const id = Date.now().toString(36) + Math.floor(Math.random() * 99); LS().customButtons[id] = def; return 'custom:' + id; },

  // ----- floating windows (panel-as-button) -----
  toggleFloat(id, anchor) { F.layout.floats[id] ? F.layout.closeFloat(id) : F.layout.openFloat(id, anchor); },
  openFloat(id, anchor) {
    const p = F.layout.panels[id]; if (!p || F.layout.floats[id]) return;
    const head = el('div', { class: 'float-head' }, el('span', { class: 'tabico', html: F.icons[id] }), el('span', { text: PANELS[id] }), el('div', { class: 'spacer' }),
      el('button', { class: 'tb-icon', title: 'Dock back into a zone', html: F.ui('dock'), onclick: () => F.layout.place(id, 'zone.' + HOME[id]) }), el('button', { class: 'tb-icon', html: F.ui('close'), onclick: () => F.layout.closeFloat(id) }));
    const body = el('div', { class: 'float-body' }, p.el);
    const fl = el('div', { class: 'float' }, head, body); $('#floats').append(fl);
    const r = anchor ? anchor.getBoundingClientRect() : { left: 80, bottom: 80, top: 80 };
    const w = Math.min(780, innerWidth - 24), h = Math.min(400, innerHeight - 120);
    fl.style.width = w + 'px'; fl.style.height = h + 'px'; fl.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px';
    fl.style.top = (anchor && anchor.closest('#status') ? Math.max(48, r.top - h - 8) : Math.min(r.bottom + 6, innerHeight - h - 30)) + 'px';
    head.addEventListener('mousedown', e => {
      if (e.target.closest('button')) return; e.preventDefault();
      const sx = e.clientX - fl.offsetLeft, sy = e.clientY - fl.offsetTop;
      const mv = ev => { fl.style.left = ev.clientX - sx + 'px'; fl.style.top = ev.clientY - sy + 'px'; }, up = () => { window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); };
      window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up);
    });
    F.layout.floats[id] = fl; p.onShow && p.onShow(); F.layout.renderBars();
    setTimeout(() => F.term && F.term.fit(), 30);
  },
  closeFloat(id) {
    const fl = F.layout.floats[id]; if (!fl) return;
    $('#panel-store').append(F.layout.panels[id].el); fl.remove(); delete F.layout.floats[id]; F.layout.renderBars(); F.layout.refreshWidgets();
  },

  // ----- moving things around -----
  place(id, lane, index) {
    const L = LS();
    if (id.startsWith('newcmd:')) { const cid = id.slice(7), c = F.app.commandList().find(x => x.id === cid); id = F.layout.newCustom({ label: c ? c.title.replace(/^▸\s*/, '') : cid, icon: '▸', kind: 'command', value: cid }); }
    else if (id === 'spacer') id = 'spacer:' + Date.now().toString(36);
    if (!F.layout.kind(id)) return;
    if (!F.layout.canPlace(id, lane)) return toast('That item can only go in the top bar or status bar');
    const old = F.layout.find(id);
    if (old) { const arr = laneArr(L, old), at = arr.indexOf(id); arr.splice(at, 1); if (old === lane && index != null && at < index) index--; }
    if (F.layout.floats[id]) F.layout.closeFloat(id);
    if (lane !== 'tray') {
      const arr = laneArr(L, lane), i = index == null ? arr.length : Math.max(0, Math.min(index, arr.length));
      arr.splice(i, 0, id);
      if (lane.startsWith('zone.')) { const z = lane.slice(5); L.active[z] = id; L[ZONE_KEY[z]] = true; }
    }
    F.settings.persist(); F.layout.render(); return id;
  },
  swapSides() { const L = LS(); [L.zones.left, L.zones.right] = [L.zones.right, L.zones.left]; [L.active.left, L.active.right] = [L.active.right, L.active.left]; F.settings.persist(); F.layout.render(); },

  // ----- drag & drop (used by the live UI and by the editor) -----
  makeDrag(node, id) {
    node.setAttribute('draggable', 'true');
    node.addEventListener('dragstart', e => { F.layout.dragId = id; e.dataTransfer.setData('text/forge-item', id); e.dataTransfer.effectAllowed = 'move'; setTimeout(() => node.classList.add('dragging'), 0); document.body.classList.add('dragging-item'); });
    node.addEventListener('dragend', () => { node.classList.remove('dragging'); F.layout.dragId = null; document.body.classList.remove('dragging-item'); $$('.drop-over').forEach(n => n.classList.remove('drop-over')); });
  },
  indexAt(host, e) {
    const kids = Array.from(host.children).filter(c => c.dataset && c.dataset.id), vertical = host.dataset.dir === 'v';
    for (let i = 0; i < kids.length; i++) {
      const r = kids[i].getBoundingClientRect();
      if (vertical ? e.clientY < r.top + r.height / 2 : (e.clientY < r.top || (e.clientY <= r.bottom && e.clientX < r.left + r.width / 2))) return i;
    }
    return kids.length;
  },
  dropLane(host, lane) {
    host.addEventListener('dragover', e => { const id = F.layout.dragId; if (!id || !(lane === 'tray' || F.layout.canPlace(id, lane) || id.startsWith('newcmd:') || id === 'spacer')) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; host.classList.add('drop-over'); });
    host.addEventListener('dragleave', e => { if (!host.contains(e.relatedTarget)) host.classList.remove('drop-over'); });
    host.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); host.classList.remove('drop-over'); const id = F.layout.dragId || e.dataTransfer.getData('text/forge-item'); if (id) F.layout.place(id, lane, lane === 'tray' ? null : F.layout.indexAt(host, e)); });
  },
  attachLanes() {
    for (const [sel, lane] of [['#activity', 'zone.left'], ['#sidebar', 'zone.left'], ['#dock-tabs', 'zone.right'], ['#dock-body', 'zone.right'], ['#panel-tabs', 'zone.bottom'], ['#panel-body', 'zone.bottom'],
      ['#tb-left', 'tb.left'], ['#tb-center', 'tb.center'], ['#tb-right', 'tb.right'], ['#st-left', 'st.left'], ['#st-right', 'st.right']]) F.layout.dropLane($(sel), lane);
    $('#dock-close').innerHTML = F.ui('close'); $('#panel-close').innerHTML = F.ui('close');
    $('#dock-close').addEventListener('click', () => F.app.toggleLayout('dock'));
    $('#panel-close').addEventListener('click', () => F.app.toggleLayout('panel'));
  },

  // ======================= Layout editor =======================
  openEditor() {
    const wrap = el('div', { class: 'modal le-modal' });
    let formHost = null, cmdFilter = '';
    const chip = id => {
      const d = F.layout.describe(id);
      const c = el('div', { class: 'chip kind-' + d.kind, 'data-id': id, title: d.kind === 'custom' ? 'Click to edit' : d.title, onclick: () => d.kind === 'custom' && form(id) },
        el('span', { class: 'chipico', html: d.icon }), el('span', { class: 'chiptitle', text: d.title }),
        el('button', { class: 'chipx', title: 'Remove from layout', text: '×', onclick: ev => { ev.stopPropagation(); F.layout.place(id, 'tray'); } }));
      F.layout.makeDrag(c, id); return c;
    };
    const lane = (key, extra) => {
      const chips = el('div', { class: 'le-chips', 'data-lane': key, 'data-dir': 'h' }, laneArr(LS(), key).map(chip));
      F.layout.dropLane(chips, key);
      const head = el('div', { class: 'le-lane-head' }, el('span', { text: LANE_TITLES[key] }), extra || null);
      return el('div', { class: 'le-lane le-' + key.replace('.', '-') }, head, chips);
    };
    const zoneToggle = z => { const c = el('input', { type: 'checkbox', title: 'Show this zone', onchange: () => { LS()[ZONE_KEY[z]] = c.checked; F.settings.persist(); F.layout.applyGeometry(); } }); c.checked = !!LS()[ZONE_KEY[z]]; return el('label', { class: 'le-show' }, c, ' visible'); };

    const form = id => {
      formHost.replaceChildren();
      const L = LS(), isNew = !id, c = id ? L.customButtons[id.slice(7)] : { label: '', icon: '★', kind: 'terminal', value: '' };
      const label = el('input', { placeholder: 'Label', value: c.label }), icon = el('input', { placeholder: 'Icon', value: c.icon, style: { width: '56px' } });
      const kind = el('select', {}, [['command', 'Run an IDE command'], ['terminal', 'Run terminal command'], ['url', 'Open a web page'], ['file', 'Open a file'], ['folder', 'Open a folder as project']].map(o => el('option', { value: o[0], text: o[1] })));
      kind.value = c.kind;
      const value = el('input', { placeholder: 'command id / shell command / URL / path', value: c.value, list: 'le-cmds', style: { width: '100%' } });
      const dl = el('datalist', { id: 'le-cmds' }, F.app.commandList().map(x => el('option', { value: x.id, label: x.title })));
      formHost.append(el('div', { class: 'le-form' }, el('div', { class: 'le-sec-title', text: isNew ? 'New button' : 'Edit button' }), el('div', { style: { display: 'flex', gap: '6px' } }, icon, label), kind, value, dl,
        el('div', { class: 'hint', text: 'Terminal commands can use ${file} ${dir} ${name} ${root}. IDE commands: pick an id from the list.' }),
        el('div', { style: { display: 'flex', gap: '6px', marginTop: '8px' } },
          el('button', { class: 'btn small', text: 'Save', onclick: () => {
            const def = { label: label.value.trim() || 'Button', icon: icon.value.trim() || '★', kind: kind.value, value: value.value.trim() };
            if (isNew) { const nid = F.layout.newCustom(def); F.layout.place(nid, 'tb.right'); } else { L.customButtons[id.slice(7)] = def; F.settings.persist(); F.layout.render(); }
            formHost.replaceChildren();
          } }),
          !isNew ? el('button', { class: 'btn danger small', text: 'Delete', onclick: () => { F.layout.place(id, 'tray'); delete L.customButtons[id.slice(7)]; F.settings.persist(); formHost.replaceChildren(); F.layout.render(); } }) : null,
          el('button', { class: 'btn ghost small', text: 'Cancel', onclick: () => formHost.replaceChildren() }))));
    };

    const draw = () => {
      const L = LS(), placed = new Set(ALL_LANES.flatMap(k => laneArr(L, k)));
      const pool = (title, ids, extra) => el('div', { class: 'le-pool' }, el('div', { class: 'le-sec-title', text: title }), el('div', { class: 'le-chips', 'data-dir': 'h' }, ids.map(chip), extra || null));
      const cmdBox = el('div', { class: 'le-cmdlist' });
      const drawCmds = () => {
        cmdBox.replaceChildren();
        const list = F.app.commandList().filter(c => !cmdFilter || (c.title + ' ' + c.id).toLowerCase().includes(cmdFilter)).slice(0, 40);
        for (const c of list) {
          const row = el('div', { class: 'cmd-row', title: 'Drag into the layout, or click to add to the top bar', 'data-id': 'newcmd:' + c.id, onclick: () => F.layout.place('newcmd:' + c.id, 'tb.right') }, el('span', { text: c.title }), el('span', { class: 'k', text: c.keys || '' }));
          F.layout.makeDrag(row, 'newcmd:' + c.id); cmdBox.append(row);
        }
      };
      const search = el('input', { placeholder: 'Search commands…', value: cmdFilter, oninput: e => { cmdFilter = e.target.value.toLowerCase(); drawCmds(); } });
      drawCmds();
      const customPool = Object.keys(L.customButtons).map(k => 'custom:' + k).filter(id => !placed.has(id));
      const tray = el('div', { class: 'le-tray', 'data-lane': 'tray' },
        el('div', { class: 'hint', text: 'Drag items from here into the layout. Drop anything back here to remove it.' }),
        pool('Panels', Object.keys(PANELS).filter(id => !placed.has(id))),
        pool('Top bar & status items', Object.keys(WIDGETS).filter(id => id === 'spacer' || !placed.has(id))),
        pool('Your buttons', customPool, el('button', { class: 'btn ghost small', text: '＋ New button', onclick: () => form(null) })),
        (formHost = el('div')),
        el('div', { class: 'le-pool' }, el('div', { class: 'le-sec-title', text: 'Commands (any command can become a button)' }), search, cmdBox));
      F.layout.dropLane(tray, 'tray');
      const presets = el('div', { class: 'le-presets' }, el('span', { class: 'hint', text: 'Presets:' }),
        ...Object.keys(F.app.presets).map(n => el('button', { class: 'btn ghost small', text: n, onclick: () => { F.app.applyPreset(F.app.presets[n]); } })),
        ...Object.keys(L.layouts || {}).map(n => el('button', { class: 'btn ghost small', text: '★ ' + n, onclick: () => F.app.applyPreset(F.settings.data.layouts[n]) })),
        el('button', { class: 'btn ghost small', text: '＋ Save current…', onclick: async () => { const n = await askInput('Preset name', 'My layout'); if (n) { F.settings.data.layouts[n] = JSON.parse(JSON.stringify(LS())); await F.settings.persist(); } F.layout.openEditor(); } }),
        el('div', { class: 'spacer' }), el('button', { class: 'btn ghost small', text: 'Swap left/right', onclick: () => F.layout.swapSides() }));
      const diagram = el('div', { class: 'le-diagram' },
        el('div', { class: 'le-top' }, el('span', { class: 'le-brand', text: '⬢ Forge' }), lane('tb.left'), lane('tb.center'), lane('tb.right')),
        el('div', { class: 'le-mid' }, lane('zone.left', zoneToggle('left')), el('div', { class: 'le-editor', text: 'Editor' }), lane('zone.right', zoneToggle('right'))),
        lane('zone.bottom', zoneToggle('bottom')),
        el('div', { class: 'le-top le-status' }, lane('st.left'), lane('st.right')));
      wrap.replaceChildren(el('div', { class: 'mh' }, el('span', { text: 'Customize layout' }), el('span', { class: 'hint', style: { marginLeft: '12px' }, text: 'Drag panels and buttons anywhere. A panel in the top/status bar becomes a button that opens it in a floating window.' }), el('div', { class: 'spacer' }), el('button', { class: 'btn small', text: 'Done', onclick: () => F.layout.closeEditor && F.layout.closeEditor() })),
        el('div', { class: 'le-body' }, el('div', { class: 'le-left' }, presets, diagram), tray));
    };
    F.layout.editorRefresh = draw;
    F.layout.closeEditor = openOverlay(wrap, { align: 'center', onClose: () => { F.layout.editorRefresh = null; } });
    draw();
  },
};

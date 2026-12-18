// App wiring: commands, key bindings, layout presets, welcome screen, startup.
F.app = {
  cmds: new Map(), keymap: new Map(), zenSaved: null,

  register(id, title, run, keys) { F.app.cmds.set(id, { id, title, run, keys: keys || '' }); },
  run(id) { const c = F.app.cmds.get(id); if (c) return c.run(); },
  effectiveKeys(c) { const o = F.settings.data.keybindings; return id => (id in o ? o[id] : (F.app.cmds.get(id) || {}).keys || ''); },
  commandList() {
    const kb = F.app.effectiveKeys();
    const user = (F.settings.data.userCommands || []).map(u => ({ id: 'user.' + u.id, title: '▸ ' + (u.name || 'Terminal command'), keys: u.keys || '' }));
    const list = [...F.app.cmds.values(), ...user];
    return list.map(c => ({ id: c.id, title: c.title, keys: c.id.startsWith('user.') ? ((c.id in F.settings.data.keybindings) ? F.settings.data.keybindings[c.id] : c.keys) : kb(c.id) }));
  },
  rebuildKeymap() {
    F.app.keymap = new Map();
    for (const c of F.app.commandList()) if (c.keys) F.app.keymap.set(c.keys, c.id);
  },
  refreshAll() {
    F.app.rebuildKeymap(); F.app.updateProject(); F.runner.updateTopbar(); F.layout.refreshWidgets();
    $('#agent-perm') && ($('#agent-perm').value = F.settings.data.agent.permission);
  },
  updateProject() { F.layout.refreshWidgets(); document.title = (F.explorer.root ? P.basename(F.explorer.root) + ' – ' : '') + 'Forge'; },
  onActiveChanged() {
    F.runner.updateTopbar(); F.agent.updateContextChip();
    const d = F.editor.active; document.title = (d ? P.basename(d.path) + ' – ' : '') + (F.explorer.root ? P.basename(F.explorer.root) + ' – ' : '') + 'Forge';
    F.explorer.markActive(); F.editor.renderCrumbs();
    if (!d) { F.state.pos = ''; F.state.lang = ''; F.layout.refreshWidgets(); }
  },
  setOllamaStatus(ok, msg) { F.state.ollama = { ok, msg }; F.layout.refreshWidgets(); },

  renderWelcome() {
    const w = $('#welcome'); w.replaceChildren();
    const keys = id => (F.app.commandList().find(c => c.id === id) || {}).keys || '';
    const kb = id => el('span', {}, ...keys(id).split('+').filter(Boolean).flatMap((k, i) => [i ? ' ' : '', el('kbd', { text: k })]));
    const tile = (icon, title, sub, id) => el('div', { class: 'tile', onclick: () => F.app.run(id) }, el('span', { class: 'tile-ico', html: F.ui(icon) }), el('div', {}, el('div', { class: 'tile-title', text: title }), el('div', { class: 'tile-sub', text: sub })));
    const rows = [['Search everything', 'palette'], ['Go to file', 'file.quickOpen'], ['Run current file', 'run.current'], ['Debug current file', 'debug.start'], ['Ask the agent', 'agent.focus'], ['Customize layout', 'layout.editor']];
    w.append(el('div', { class: 'welcome-card' },
      el('div', { class: 'welcome-hero' }, el('span', { html: '<svg class="logo big" viewBox="0 0 24 24"><path d="M12 2.4 20.6 7.2v9.6L12 21.6 3.4 16.8V7.2z" fill="var(--accent)"/><path d="M9 16V8h6M9 12h4.2" fill="none" stroke="#fff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>' }),
        el('div', {}, el('h1', { text: 'Forge' }), el('p', { text: 'A small, hackable IDE with a local Ollama agent.' }))),
      el('div', { class: 'tiles' }, tile('folder', 'Open folder', 'Work on an existing project', 'folder.open'), tile('flask', 'New scratch', 'Try something in a temp file', 'scratch.new'), tile('plus', 'New project', 'In your language folder', 'project.new'), tile('sparkle', 'Ask the agent', 'Runs on your Ollama models', 'agent.focus')),
      el('div', { class: 'kbd-grid' }, rows.flatMap(([t, id]) => [el('span', { text: t }), kb(id)])),
      (F.settings.data.recent || []).length ? el('div', { class: 'recent' }, el('div', { class: 'recent-title', text: 'Recent projects' }), ...F.settings.data.recent.map(r => el('div', { class: 'recent-item', title: r, onclick: () => F.explorer.openFolder(r) }, el('span', { class: 'ico', html: F.fileIcon(P.basename(r), { dir: true }) }), el('span', { class: 'rname', text: P.basename(r) }), el('span', { class: 'rpath', text: r })))) : null));
  },

  // ----- layout presets (full layouts: zones, top bar, status bar) -----
  presets: {
    'Default': { sidebar: true, dock: true, panel: false, sidebarWidth: 270, dockWidth: 400,
      zones: { left: ['explorer', 'search', 'git', 'tools'], right: ['agent', 'preview'], bottom: ['terminal', 'problems', 'debug'] }, active: { left: 'explorer', right: 'agent', bottom: 'terminal' },
      toolbar: { left: ['project', 'branch'], center: ['runner', 'run', 'debugBtn', 'stop'], right: ['scratch', 'palette', 'layout', 'settings'] }, status: { left: ['problemsStat'], right: ['lsp', 'ai', 'ollama', 'pos', 'lang'] } },
    'Agent first': { sidebar: true, dock: true, panel: false, sidebarWidth: 480, dockWidth: 300,
      zones: { left: ['agent', 'preview'], right: ['explorer', 'search', 'git', 'tools'], bottom: ['terminal', 'problems'] }, active: { left: 'agent', right: 'explorer', bottom: 'terminal' },
      toolbar: { left: ['project', 'branch'], center: ['runner', 'run', 'debugBtn', 'stop'], right: ['scratch', 'palette', 'layout', 'settings'] }, status: { left: ['problemsStat'], right: ['lsp', 'ai', 'ollama', 'pos', 'lang'] } },
    'Terminal as a button': { sidebar: true, dock: true, panel: false, sidebarWidth: 270, dockWidth: 400,
      zones: { left: ['explorer', 'search', 'git', 'tools'], right: ['agent', 'preview'], bottom: [] }, active: { left: 'explorer', right: 'agent', bottom: '' },
      toolbar: { left: ['project', 'branch'], center: ['runner', 'run', 'debugBtn', 'stop'], right: ['terminal', 'problems', 'scratch', 'palette', 'layout', 'settings'] }, status: { left: ['problemsStat'], right: ['lsp', 'ai', 'ollama', 'pos', 'lang'] } },
    'Focus (editor only)': { sidebar: false, dock: false, panel: false,
      zones: { left: ['explorer', 'search', 'git', 'tools'], right: ['agent', 'preview'], bottom: ['terminal', 'problems', 'debug'] }, active: { left: 'explorer', right: 'agent', bottom: 'terminal' },
      toolbar: { left: ['project'], center: ['run', 'stop'], right: ['palette', 'layout'] }, status: { left: [], right: ['pos', 'lang'] } },
  },
  async applyPreset(preset) {
    const L = F.settings.data.layout, keep = L.customButtons;
    Object.assign(L, JSON.parse(JSON.stringify(preset))); L.customButtons = keep;
    // custom buttons placed in a saved preset must still exist
    await F.settings.persist(); F.layout.render();
  },
  async layoutPresets() {
    const saved = F.settings.data.layouts || {};
    const items = [...Object.keys(F.app.presets).map(n => ({ label: n, detail: 'built-in', value: n })), ...Object.keys(saved).map(n => ({ label: n, detail: 'yours', value: 'u:' + n })), { label: '▦ Open layout editor…', value: '__edit' }, { label: '＋ Save current layout as…', value: '__save' }];
    const v = await quickPick(items, { placeholder: 'Layout preset…' }); if (!v) return;
    if (v === '__edit') return setTimeout(() => F.layout.openEditor(), 0);
    if (v === '__save') { const n = await askInput('Preset name', 'My layout'); if (!n) return; F.settings.data.layouts[n] = JSON.parse(JSON.stringify(F.settings.data.layout)); return F.settings.persist(); }
    return F.app.applyPreset(v.startsWith('u:') ? saved[v.slice(2)] : F.app.presets[v]);
  },
  toggleLayout(key) { const L = F.settings.data.layout; L[key] = !L[key]; F.settings.persist(); F.layout.render(); },
  zen() {
    const L = F.settings.data.layout;
    if (F.app.zenSaved) { Object.assign(L, F.app.zenSaved); F.app.zenSaved = null; }
    else { F.app.zenSaved = { sidebar: L.sidebar, dock: L.dock, panel: L.panel }; Object.assign(L, { sidebar: false, dock: false, panel: false }); }
    F.layout.applyGeometry();
  },

  setupResizers() {
    const drag = (id, cb, done) => $(id).addEventListener('mousedown', e => {
      e.preventDefault(); const h = $(id); h.classList.add('drag'); const sx = e.clientX, sy = e.clientY; document.body.style.userSelect = 'none';
      const mv = ev => cb(ev.clientX - sx, ev.clientY - sy); const up = () => { h.classList.remove('drag'); document.body.style.userSelect = ''; window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); F.settings.persist(); };
      window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up);
      const L = F.settings.data.layout; h._start = { sb: L.sidebarWidth, dk: L.dockWidth, ph: L.panelHeight };
    });
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    drag('#rz-sidebar', dx => { const L = F.settings.data.layout; L.sidebarWidth = clamp($('#rz-sidebar')._start.sb + dx, 160, 700); F.layout.applyGeometry(); });
    drag('#rz-dock', dx => { const L = F.settings.data.layout; L.dockWidth = clamp($('#rz-dock')._start.dk - dx, 220, 900); F.layout.applyGeometry(); });
    drag('#rz-panel', (dx, dy) => { const L = F.settings.data.layout; L.panelHeight = clamp($('#rz-panel')._start.ph - dy, 80, 700); F.layout.applyGeometry(); });
  },
};

// ---------- command definitions ----------
(function defineCommands() {
  const R = F.app.register.bind(F.app), ed = () => F.editor.ed;
  const action = id => () => { if (ed()) { ed().focus(); const a = ed().getAction(id); a && a.run(); } };
  R('palette', 'Show all commands', () => F.app.palette(), 'Ctrl+Shift+P');
  R('file.quickOpen', 'Go to file…', async () => {
    const root = F.explorer.root || F.explorer.scratchRoot; const all = root ? await forge.fs.listFiles(root) : [];
    const open = [...F.editor.docs.values()].map(d => d.path);
    const items = [...new Set([...open, ...(all.error ? [] : all)])].map(f => ({ label: P.basename(f), detail: P.rel(f, root), value: f, icon: F.fileIcon(P.basename(f)) }));
    const v = await quickPick(items, { placeholder: 'Go to file…' }); if (v) F.editor.openFile(v);
  }, 'Ctrl+P');
  R('file.new', 'New file…', () => F.explorer.newFile(false), 'Ctrl+N');
  R('file.newInLangDir', 'New file in a language folder…', () => F.explorer.newFile(true));
  R('scratch.new', 'New scratch file (temporary)…', () => F.explorer.newScratch(), 'Ctrl+Shift+N');
  R('project.new', 'New project…', () => F.explorer.newProject());
  R('folder.open', 'Open folder…', () => F.explorer.openFolder(), 'Ctrl+O');
  R('folder.recent', 'Open recent project…', async () => { const v = await quickPick((F.settings.data.recent || []).map(r => ({ label: P.basename(r), detail: r, value: r, icon: F.fileIcon(P.basename(r), { dir: true }) })), { placeholder: 'Recent projects…' }); if (v) F.explorer.openFolder(v); });
  R('file.open', 'Open file…', async () => { for (const f of await forge.dialog.file()) await F.editor.openFile(f); });
  R('file.save', 'Save', () => F.editor.save(), 'Ctrl+S');
  R('file.saveAll', 'Save all', () => F.editor.saveAll(), 'Ctrl+Shift+S');
  R('file.close', 'Close tab', () => F.editor.active && F.editor.close(F.editor.active), 'Ctrl+W');
  R('file.closeAll', 'Close all tabs', () => F.editor.closeAll());
  R('file.keepScratch', 'Keep this scratch (move to language folder)', () => F.editor.active && F.explorer.keepScratch(F.editor.active.path));
  R('tab.next', 'Next tab', () => { const a = [...F.editor.docs.values()]; if (a.length) F.editor.activate(a[(a.indexOf(F.editor.active) + 1) % a.length]); }, 'Ctrl+Tab');
  R('tab.prev', 'Previous tab', () => { const a = [...F.editor.docs.values()]; if (a.length) F.editor.activate(a[(a.indexOf(F.editor.active) - 1 + a.length) % a.length]); }, 'Ctrl+Shift+Tab');
  R('run.current', 'Run current file', () => F.runner.runFile(), 'Shift+F10');
  R('run.f5', 'Run current file / continue debugging (F5)', () => (F.debug.session && F.debug.session.paused ? F.debug.continue() : F.runner.runFile()), 'F5');
  R('debug.start', 'Debug current file', () => F.debug.start(), 'Shift+F9');
  R('debug.toggleBreakpoint', 'Toggle breakpoint', () => F.debug.toggleBp(), 'F9');
  R('debug.continue', 'Debug: continue', () => F.debug.continue(), 'F8');
  R('debug.stepOver', 'Debug: step over', () => F.debug.stepOver(), 'F10');
  R('debug.stepInto', 'Debug: step into', () => F.debug.stepInto(), 'F11');
  R('debug.stepOut', 'Debug: step out', () => F.debug.stepOut(), 'Shift+F11');
  R('debug.pause', 'Debug: pause', () => F.debug.pause());
  R('debug.stop', 'Debug: stop', () => F.debug.stop(), 'Ctrl+F2');
  R('debug.show', 'Show debug panel', () => F.layout.reveal('debug'));
  R('run.with', 'Run with… / choose runner', () => F.runner.pick(), 'Ctrl+Shift+F10');
  R('run.stop', 'Stop running process', () => F.runner.stop(), 'Shift+F2');
  R('preview.open', 'Open live preview', () => { const d = F.editor.active; d ? F.preview.show(d.path) : F.layout.reveal('preview'); }, 'Ctrl+Shift+V');
  R('terminal.toggle', 'Toggle terminal', async () => { F.layout.reveal('terminal', { toggle: true }); if (F.layout.isShown('terminal')) { if (!F.term.terms.size) await F.term.create(); else F.term.show(F.term.active); } }, 'Ctrl+`');
  R('terminal.new', 'New terminal', () => F.term.create(), 'Ctrl+Shift+`');
  R('view.panel', 'Toggle bottom panel', () => F.app.toggleLayout('panel'), 'Ctrl+J');
  R('view.problems', 'Show problems', () => F.layout.reveal('problems'), 'Ctrl+Shift+M');
  R('view.sidebar', 'Toggle sidebar', () => F.app.toggleLayout('sidebar'), 'Ctrl+B');
  R('view.dock', 'Toggle agent / preview dock', () => F.app.toggleLayout('dock'), 'Ctrl+Shift+B');
  R('view.explorer', 'Show explorer', () => F.layout.reveal('explorer'), 'Ctrl+Shift+1');
  R('view.git', 'Show git changes', () => F.layout.reveal('git'), 'Ctrl+Shift+G');
  R('view.tools', 'Show workspace tools (scratch, folders, runners)', () => F.layout.reveal('tools'));
  R('search.inFiles', 'Find in files', () => { F.layout.reveal('search'); setTimeout(() => { const i = $('#search-q'); i && (i.focus(), i.select()); }, 50); }, 'Ctrl+Shift+F');
  R('layout.presets', 'Layout presets…', () => F.app.layoutPresets());
  R('layout.editor', 'Customize layout (drag & drop)…', () => F.layout.openEditor(), 'Ctrl+Shift+L');
  R('layout.swap', 'Swap left and right zones', () => F.layout.swapSides());
  R('view.terminalButton', 'Terminal: show as a top-bar button', () => F.layout.place('terminal', 'tb.right'));
  R('view.terminalZone', 'Terminal: dock in the bottom zone', () => F.layout.place('terminal', 'zone.bottom'));
  R('layout.zen', 'Toggle focus mode', () => F.app.zen(), 'Ctrl+Shift+Y');
  R('agent.focus', 'Focus agent', () => F.agent.focus(), 'Ctrl+I');
  R('agent.new', 'Agent: new chat', () => F.agent.reset());
  R('agent.fixLoop', 'Agent: run a command and fix failures until it passes', () => F.agent.fixLoop());
  R('agent.checkpoints', 'Agent: restore a checkpoint…', () => F.agent.pickCheckpoint());
  R('agent.undo', 'Agent: undo last edit', () => F.agent.undoLast());
  R('agent.explain', 'Agent: explain selection', () => { F.agent.ask('Explain this code.'); }, 'Ctrl+Shift+E');
  R('agent.fix', 'Agent: fix problems in this file', () => { F.agent.ask('Fix the problems in the active file and explain what you changed.'); });
  R('agent.tests', 'Agent: write tests for this file', () => { F.agent.ask('Write tests for the active file.'); });
  R('ai.smartSuggest', 'Smart suggest (deep: uses the chat model)', () => F.smart.deep(), 'Alt+\\');
  R('ai.nextCandidate', 'Next suggestion (cycle alternatives)', () => F.smart.cycle(1), 'Alt+]');
  R('ai.prevCandidate', 'Previous suggestion', () => F.smart.cycle(-1), 'Alt+[');
  R('nextEdit.apply', 'Apply predicted next edit', () => F.nextEdit.apply());
  R('doctor.run', 'Check setup (Ollama, compilers, language servers)…', () => F.doctor.open());
  R('project.rules', 'Create / open FORGE.md (project rules for the AI)', () => F.index.createRules());
  R('project.reindex', 'Rebuild the project index', async () => { const r = await F.index.build(); r && toast(`Indexed ${r.files} files`); });
  R('ai.toggle', 'Toggle AI completions', async () => { await F.settings.set('autocomplete.ai', !F.settings.data.autocomplete.ai); F.app.refreshAll(); toast('AI completions ' + (F.settings.data.autocomplete.ai ? 'on' : 'off')); });
  R('settings.open', 'Open settings', () => F.settings.open(), 'Ctrl+,');
  R('settings.json', 'Open settings.json', () => F.editor.openFile(F.info.settingsFile));
  R('theme.cycle', 'Cycle theme', async () => { const t = ['forge-dark', 'forge-darcula', 'forge-light']; await F.settings.set('theme', t[(t.indexOf(F.settings.data.theme) + 1) % t.length]); F.settings.apply(); });
  R('editor.split', 'Split editor right / switch side', () => F.editor.split(), 'Ctrl+\\');
  R('editor.closeSplit', 'Close split editor', () => F.editor.closeSplit());
  R('editor.openToSide', 'Open the current file to the side', () => F.editor.active && F.editor.openInSplit(F.editor.active));
  R('git.revertHunk', 'Git: revert the change at the cursor', () => F.gutter.revertHunk());
  R('git.nextChange', 'Git: go to next change', () => F.gutter.jump(1), 'Alt+.');
  R('git.prevChange', 'Git: go to previous change', () => F.gutter.jump(-1), 'Alt+,');
  R('editor.format', 'Format document', action('editor.action.formatDocument'), 'Shift+Alt+F');
  R('editor.gotoLine', 'Go to line…', action('editor.action.gotoLine'), 'Ctrl+G');
  R('editor.rename', 'Rename symbol (across files with a language server)', async () => { if (await F.lsp.rename()) return; action('editor.action.rename')(); }, 'F2');
  R('editor.usages', 'Find usages', () => F.usages.find(), 'Shift+F12');
  R('editor.comment', 'Toggle line comment', action('editor.action.commentLine'), 'Ctrl+/');
  R('editor.symbols', 'Go to symbol…', action('editor.action.quickOutline'), 'Ctrl+Shift+O');
  R('editor.trigger', 'Trigger suggestions', action('editor.action.triggerSuggest'), 'Ctrl+Space');
  R('editor.minimap', 'Toggle minimap', async () => { await F.settings.set('minimap', !F.settings.data.minimap); F.editor.applyOptions(); });
  R('editor.wrap', 'Toggle word wrap', async () => { await F.settings.set('wordWrap', F.settings.data.wordWrap === 'off' ? 'on' : 'off'); F.editor.applyOptions(); });
  R('devtools', 'Toggle developer tools', () => forge.devtools(), 'F12');
})();

F.app.palette = async function () {
  const list = F.app.commandList().map(c => ({ label: c.title, keys: c.keys, value: c.id }));
  const id = await quickPick(list, { placeholder: 'Type a command…' });
  if (id) setTimeout(() => F.app.runAny(id), 0);
};
F.app.runAny = function (id) {
  if (id.startsWith('user.')) { const u = (F.settings.data.userCommands || []).find(x => 'user.' + x.id === id); if (u) F.runner.runUser(u); return; }
  F.app.run(id);
};
const _origRun = F.app.run;
F.app.run = function (id) { if (id.startsWith('user.')) return F.app.runAny(id); return _origRun.call(F.app, id); };

// ---------- startup ----------
window.addEventListener('unhandledrejection', e => { if (e.reason && (e.reason.name === 'Canceled' || e.reason.message === 'Canceled')) e.preventDefault(); });
(async function boot() {
  F.info = await forge.info();
  await F.settings.load();
  F.settings.apply();
  F.layout.sanitize(); F.layout.initPanels();
  F.term.init(); F.agent.init(); F.preview.init(); F.debug.init();
  F.app.rebuildKeymap(); F.layout.render();
  $('#panel-close').title = 'Hide'; 
  F.app.setupResizers();
  F.app.rebuildKeymap();

  window.addEventListener('keydown', e => {
    if (!$('#overlay').hidden) return;
    const k = F.keys.fromEvent(e); if (!k) return;
    const id = F.app.keymap.get(k); if (!id) return;
    const inTerm = document.activeElement && document.activeElement.classList.contains('xterm-helper-textarea');
    if (inTerm && /^Ctrl\+[A-Z]$/.test(k) && !'PBJO'.includes(k.slice(5))) return;   // let the shell have Ctrl+C, Ctrl+W, …
    e.preventDefault(); e.stopPropagation(); F.app.runAny(id);
  }, true);
  window.addEventListener('contextmenu', e => { if (e.target.closest('.tree-row, .tab')) return; });
  forge.fs.onChanged(debounce(() => { F.explorer.refreshGit(); F.editor.checkExternal(); }, 400));

  await F.editor.init();
  F.settings.apply(); F.app.refreshAll(); F.editor.updateProblems(); F.editor.renderTabs();
  await F.explorer.render();
  F.app.setOllamaStatus(false, 'checking…'); F.agent.refreshModels(); F.doctor.firstRun();
  if (F.info.smoke) await (F.info.design ? window.__design() : window.__smoke());
})().catch(e => { console.error('BOOT FAILED', e && e.stack || e); if (window.forge) forge.smokeExit(3); });

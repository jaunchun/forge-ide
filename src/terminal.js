// Integrated terminals (xterm.js + node-pty) and the runner system.
F.term = {
  terms: new Map(), active: null, runId: null, pending: new Map(),

  theme() {
    const c = getComputedStyle(document.documentElement), g = n => c.getPropertyValue(n).trim();
    return { background: g('--bg0'), foreground: g('--fg'), cursor: g('--accent'), selectionBackground: g('--sel') };
  },
  applyTheme() { for (const t of F.term.terms.values()) t.xterm.options.theme = F.term.theme(); },

  create(cwd, opts = {}) { F.term.creating = true; return F.term._create(cwd, opts).finally(() => { F.term.creating = false; }); },   // the flag stops the panel's auto-start from racing us
  async _create(cwd, opts = {}) {
    F.layout.reveal('terminal');
    const host = el('div', { class: 'term' }); host.hidden = true; $('#terminal-host').append(host);
    const xterm = new window.Terminal({ fontFamily: F.settings.data.fontFamily, fontSize: Math.max(11, F.settings.data.fontSize - 1), cursorBlink: true, theme: F.term.theme(), allowProposedApi: true, scrollback: 5000 });
    const fit = new window.FitAddon.FitAddon(); xterm.loadAddon(fit); xterm.open(host);
    host.hidden = false; fit.fit();
    const r = await forge.pty.create({ cwd: cwd || F.explorer.root || F.info.home, cols: xterm.cols, rows: xterm.rows });
    if (r.error) { host.remove(); xterm.dispose(); toast(r.error, 'error'); return null; }
    const t = { id: r.id, xterm, fit, host, label: opts.label || 'Terminal ' + r.id, alive: true, isRun: !!opts.isRun, cwd };
    F.term.terms.set(r.id, t);
    xterm.onData(d => forge.pty.write(t.id, d));
    xterm.onResize(({ cols, rows }) => forge.pty.resize(t.id, cols, rows));
    xterm.attachCustomKeyEventHandler(e => {
      if (e.type === 'keydown' && e.ctrlKey && !e.shiftKey && e.code === 'KeyC' && xterm.hasSelection()) { navigator.clipboard.writeText(xterm.getSelection()); return false; }
      if (e.type === 'keydown' && e.ctrlKey && e.shiftKey && e.code === 'KeyV') return false;
      return true;
    });
    (F.term.pending.get(t.id) || []).forEach(d => xterm.write(d)); F.term.pending.delete(t.id);
    if (opts.isRun) F.term.runId = t.id;
    F.term.show(t.id);
    return t;
  },
  show(id) {
    F.term.active = id;
    for (const t of F.term.terms.values()) t.host.hidden = t.id !== id;
    const t = F.term.terms.get(id);
    if (t) { setTimeout(() => { t.fit.fit(); t.xterm.focus(); }, 0); }
    F.term.renderTabs();
  },
  async close(id) {
    const t = F.term.terms.get(id); if (!t) return;
    await forge.pty.kill(id); t.xterm.dispose(); t.host.remove(); F.term.terms.delete(id);
    if (F.term.runId === id) F.term.runId = null;
    if (F.term.active === id) { const n = [...F.term.terms.keys()].pop(); n ? F.term.show(n) : (F.term.active = null); }
    F.term.renderTabs();
  },
  renderTabs() {
    const box = $('#term-tabs'); box.innerHTML = '';
    for (const t of F.term.terms.values()) box.append(el('div', { class: 'tchip' + (t.id === F.term.active ? ' active' : ''), onclick: () => F.term.show(t.id) },
      el('span', { text: (t.isRun ? '▶ ' : '') + t.label + (t.alive ? '' : ' (exited)') }), el('span', { class: 'x', html: F.ui('close'), onclick: e => { e.stopPropagation(); F.term.close(t.id); } })));
  },
  fit() { const t = F.term.terms.get(F.term.active); if (t && F.layout.isShown('terminal')) { try { t.fit.fit(); } catch { /* not visible yet */ } } },
  write(text) { const t = F.term.terms.get(F.term.active); if (t) forge.pty.write(t.id, text); },
  init() {
    forge.pty.onData(({ id, data }) => { const t = F.term.terms.get(id); if (t) t.xterm.write(data); else { const a = F.term.pending.get(id) || []; a.push(data); F.term.pending.set(id, a); } });
    forge.pty.onExit(({ id }) => { const t = F.term.terms.get(id); if (t) { t.alive = false; t.xterm.write('\r\n\x1b[2m[process exited]\x1b[0m\r\n'); F.term.renderTabs(); } });
    $('#term-new').addEventListener('click', () => F.term.create());
    new ResizeObserver(() => F.term.fit()).observe($('#terminal-host'));
  },
};

F.runner = {
  shellKind() { const s = (F.info.shell || '').toLowerCase(); return /powershell|pwsh/.test(s) ? 'powershell' : /cmd(\.exe)?$/.test(s) ? 'cmd' : 'posix'; },
  all() {
    const custom = (F.settings.data.runners || []).map(r => ({ ...r, custom: true, exts: r.exts || [], steps: r.steps || [] }));
    const builtin = window.LANGS.filter(l => l.run.length).map(l => ({ id: 'builtin:' + l.id, name: l.name, exts: l.exts, steps: l.run, custom: false }));
    return [...custom, ...builtin];
  },
  forFile(path) {
    const ext = P.ext(path), list = F.runner.all().filter(r => r.exts.map(e => e.toLowerCase().replace(/^\./, '')).includes(ext));
    const chosen = F.settings.data.runnerChoice[ext];
    return { list, current: list.find(r => r.id === chosen) || list[0] || null };
  },
  expand(step, file) {
    const win = F.info.platform === 'win32', fix = p => (win ? p.replace(/\//g, '\\') : p), q = p => '"' + fix(p) + '"';
    const tmp = P.join(F.info.tmp, 'forge-build'), name = P.stem(file);
    const map = { file: q(file), dir: q(P.dirname(file)), tmp: q(tmp), out: q(P.join(tmp, name + (win ? '.exe' : ''))), name, base: P.basename(file), py: win ? 'python' : 'python3', root: q(F.explorer.root || P.dirname(file)) };
    return step.replace(/\$\{(\w+)\}/g, (m, k) => (k in map ? map[k] : m));
  },
  chain(steps) {
    const kind = F.runner.shellKind();
    const prep = s => (kind === 'powershell' && s.startsWith('"') ? '& ' + s : s);
    if (kind === 'powershell') { const build = i => (i === steps.length - 1 ? prep(steps[i]) : prep(steps[i]) + '; if ($?) { ' + build(i + 1) + ' }'); return build(0); }
    return steps.join(' && ');
  },
  cdPrefix(dir) {
    const kind = F.runner.shellKind(), d = '"' + (F.info.platform === 'win32' ? dir.replace(/\//g, '\\') : dir) + '"';
    return kind === 'powershell' ? `Set-Location ${d}; ` : kind === 'cmd' ? `cd /d ${d} && ` : `cd ${d} && `;
  },
  async exec(cwd, command, label) {
    await forge.langdir.ensure(P.join(F.info.tmp, 'forge-build'));
    let t = F.term.runId && F.term.terms.get(F.term.runId);
    if (t && t.alive) {
      F.layout.reveal('terminal'); F.term.show(t.id); t.label = label; F.term.renderTabs();
      forge.pty.write(t.id, '\x03'); await sleep(120);
      forge.pty.write(t.id, F.runner.cdPrefix(cwd) + command + '\r');
    } else {
      t = await F.term.create(cwd, { isRun: true, label }); if (!t) return;
      await sleep(350); forge.pty.write(t.id, command + '\r');
    }
  },
  async runFile(path, runnerId) {
    path = path || (F.editor.active && F.editor.active.path);
    if (!path) return toast('Open a file to run');
    const doc = F.editor.getDoc(path); if (doc && doc.dirty) await F.editor.save(doc);
    const ext = P.ext(path), lang = window.langByExt(ext);
    const { list, current } = F.runner.forFile(path);
    const r = runnerId ? list.find(x => x.id === runnerId) : current;
    if (!r) { if (lang && lang.preview) return F.preview.show(path); return toast(`No runner for .${ext || '?'} files – add one in Settings → Runners`); }
    const steps = r.steps.map(s => F.runner.expand(s, path));
    await F.runner.exec(P.dirname(path), F.runner.chain(steps), r.name + ': ' + P.basename(path));
  },
  async pick() {
    const path = F.editor.active && F.editor.active.path; if (!path) return;
    const { list } = F.runner.forFile(path), ext = P.ext(path), lang = window.langByExt(ext);
    const items = list.map(r => ({ label: r.name + (r.custom ? ' (custom)' : ''), detail: r.steps.join('  →  '), value: r.id }));
    if (lang && lang.preview) items.unshift({ label: 'Live preview', detail: 'Open in the preview dock', value: '__preview' });
    items.push({ label: '＋ Add a runner for .' + ext, value: '__add' });
    const v = await quickPick(items, { placeholder: 'Run with…' }); if (!v) return;
    if (v === '__add') return F.settings.open('Runners');
    if (v === '__preview') return F.preview.show(path);
    F.settings.data.runnerChoice[ext] = v; await F.settings.persist(); F.runner.updateTopbar(); F.runner.runFile(path, v);
  },
  stop() { if (F.debug.session) { F.debug.stop(); return; } const t = F.term.runId && F.term.terms.get(F.term.runId); if (t) forge.pty.write(t.id, '\x03'); else toast('Nothing running'); },
  updateTopbar() {
    const path = F.editor.active && F.editor.active.path;
    if (!path) F.state.runner = 'No file';
    else { const lang = window.langByExt(P.ext(path)), { current } = F.runner.forFile(path); F.state.runner = current ? `${current.name} · ${P.basename(path)}` : lang && lang.preview ? `Preview · ${P.basename(path)}` : `No runner · ${P.basename(path)}`; }
    F.layout.refreshWidgets();
  },
  async runUser(cmd) {
    const doc = F.editor.active, file = doc ? doc.path : '', dir = file ? P.dirname(file) : (F.explorer.root || F.info.home);
    const fix = p => (F.info.platform === 'win32' ? p.replace(/\//g, '\\') : p), q = p => '"' + fix(p) + '"';
    const map = { file: file ? q(file) : '', dir: q(dir), name: file ? P.stem(file) : '', root: q(F.explorer.root || dir) };
    const text = cmd.command.replace(/\$\{(\w+)\}/g, (m, k) => (k in map ? map[k] : m));
    let t = !cmd.newTerminal && F.term.terms.get(F.term.active);
    if (!t || !t.alive) t = await F.term.create(F.explorer.root || dir, { label: cmd.name }); else { F.layout.reveal('terminal'); F.term.show(t.id); }
    if (!t) return;
    await sleep(cmd.newTerminal || !t.alive ? 350 : 0); forge.pty.write(t.id, text + '\r');
  },
};

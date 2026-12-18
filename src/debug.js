// Debugger UI on top of the Debug Adapter Protocol: breakpoints in the gutter, stepping,
// call stack, variables, debug console. Python (debugpy) and C/C++ (lldb-dap).
F.debug = {
  session: null, saved: {}, cur: null,

  // ---------- breakpoints (tracked as Monaco decorations so they follow edits) ----------
  hookEditor(ed) {
    ed.onMouseDown(e => {
      const T = F.editor.monaco.editor.MouseTargetType;
      const doc = [...F.editor.docs.values()].find(d => d.model === ed.getModel());
      if (e.target.type === T.GUTTER_GLYPH_MARGIN && doc) F.debug.toggleBp(doc, e.target.position.lineNumber);
    });
    ed.onDidChangeModel(() => F.debug.paintCurrent());
  },
  lines(doc) { return [...new Set((doc.bp || []).map(id => doc.model.getDecorationRange(id)).filter(Boolean).map(r => r.startLineNumber))].sort((a, b) => a - b); },
  addBp(doc, line) {
    const m = F.editor.monaco; doc.bp = doc.bp || [];
    const [id] = doc.model.deltaDecorations([], [{ range: new m.Range(line, 1, line, 1), options: { glyphMarginClassName: 'bp-glyph', glyphMarginHoverMessage: { value: 'Breakpoint' }, stickiness: m.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges } }]);
    doc.bp.push(id);
  },
  toggleBp(doc, line) {
    doc = doc || F.editor.active; if (!doc) return;
    line = line || F.editor.ed.getPosition().lineNumber;
    doc.bp = doc.bp || [];
    const hit = doc.bp.filter(id => { const r = doc.model.getDecorationRange(id); return r && r.startLineNumber === line; });
    if (hit.length) { doc.model.deltaDecorations(hit, []); doc.bp = doc.bp.filter(id => !hit.includes(id)); } else F.debug.addBp(doc, line);
    F.debug.syncBps(doc);
  },
  restore(doc) { const l = F.debug.saved[doc.path.replace(/\\/g, '/').toLowerCase()]; if (l) l.forEach(n => F.debug.addBp(doc, n)); },
  remember(doc) { F.debug.saved[doc.path.replace(/\\/g, '/').toLowerCase()] = F.debug.lines(doc); },
  allBps() { return [...F.editor.docs.values()].map(d => ({ doc: d, lines: F.debug.lines(d) })).filter(x => x.lines.length); },
  async syncBps(doc) {
    const s = F.debug.session; if (!s || !s.ready) return;
    await F.debug.req('setBreakpoints', { source: { path: doc.path }, breakpoints: F.debug.lines(doc).map(line => ({ line })) });
  },

  // ---------- session ----------
  async req(command, args) { const r = await forge.dap.request(command, args, 30000); if (r.error) throw new Error(r.error); return r.body || {}; },
  log(text, cls) { const out = $('#dbg-out'); if (!out) return; const d = el('div', { class: 'dbg-line ' + (cls || ''), text }); out.append(d); out.scrollTop = out.scrollHeight; },
  setStatus(t) { const s = $('#dbg-status'); if (s) s.textContent = t; F.layout.refreshWidgets(); F.debug.renderBar(); },

  async start(path) {
    if (F.debug.session) return F.debug.session.paused ? F.debug.continue() : toast('Already debugging');
    path = path || (F.editor.active && F.editor.active.path); if (!path) return toast('Open a file to debug');
    const doc = F.editor.getDoc(path); if (doc && doc.dirty) await F.editor.save(doc);
    const lang = window.langByExt(P.ext(path)), id = lang && lang.id;
    const key = id === 'python' ? 'python' : id === 'javascript' ? 'node' : id === 'c' || id === 'cpp' ? 'lldb' : null;
    if (!key) return toast('Debugging supports Python, JavaScript (Node) and C/C++');
    F.layout.reveal('debug'); $('#dbg-out').replaceChildren();
    const cwd = P.dirname(path), win = F.info.platform === 'win32', fix = p => (win ? p.replace(/\//g, '\\') : p);
    let program = path;
    if (key === 'lldb') {
      const tmp = P.join(F.info.tmp, 'forge-debug'); await forge.langdir.ensure(tmp);
      program = P.join(tmp, P.stem(path) + (win ? '.exe' : '')); const cc = id === 'c' ? 'gcc' : 'g++ -std=c++17';
      F.debug.setStatus('Building…'); F.debug.log(`$ ${cc} -g -O0 ${P.basename(path)}`, 'cmd');
      const b = await forge.exec(cwd, `${cc} -g -O0 "${fix(path)}" -o "${fix(program)}"`, 120000);
      if (b.stdout || b.stderr) F.debug.log((b.stdout + b.stderr).trim(), b.code ? 'err' : '');
      if (b.code) { F.debug.setStatus('Build failed'); return toast('Build failed – see the Debug console', 'error'); }
    }
    F.debug.setStatus('Starting…');
    const st = await forge.dap.start(key, cwd);
    if (st.error) { F.debug.setStatus('Not started'); F.debug.log(st.error, 'err'); return toast(st.error, 'error'); }
    const s = F.debug.session = { key, name: st.name, path, paused: false, ready: false, frames: [], frameId: null, threadId: null, tree: [], initialized: null, ended: false };
    s.initialized = new Promise(r => { s.onInit = r; });
    F.debug.log(`Debugging with ${st.name}`, 'cmd');
    try {
      await F.debug.req('initialize', { clientID: 'forge', clientName: 'Forge', adapterID: key, linesStartAt1: true, columnsStartAt1: true, pathFormat: 'path', supportsVariableType: true, supportsRunInTerminalRequest: false });
      const launch = key === 'node' ? { program: path, cwd, stopOnEntry: false } : key === 'python' ? { type: 'python', request: 'launch', name: 'Forge', program: path, cwd, console: 'internalConsole', justMyCode: false, stopOnEntry: false }
        : { program, cwd, args: [], stopOnEntry: false };
      const launched = F.debug.req('launch', launch);                 // adapters answer after configurationDone
      launched.catch(e => F.debug.fail(e));
      await Promise.race([s.initialized, sleep(8000)]);
      for (const { doc, lines } of F.debug.allBps()) await F.debug.req('setBreakpoints', { source: { path: doc.path }, breakpoints: lines.map(line => ({ line })) }).catch(() => {});
      await F.debug.req('configurationDone', {}).catch(() => {});
      s.ready = true; F.debug.setStatus('Running'); await launched;
    } catch (e) { F.debug.fail(e); }
  },
  fail(e) { if (!F.debug.session || F.debug.session.ended) return; F.debug.log('Debugger error: ' + e.message, 'err'); toast('Debugger: ' + e.message, 'error'); F.debug.end('Failed'); },

  async onEvent({ event, body, exit }) {
    const s = F.debug.session;
    if (exit) { if (s && !s.ended) F.debug.end('Adapter exited'); return; }
    if (!s) return;
    if (event === 'initialized') s.onInit && s.onInit();
    else if (event === 'output') { if (body.category !== 'telemetry' && body.output) F.debug.log(body.output.replace(/\n$/, ''), body.category === 'stderr' ? 'err' : ''); }
    else if (event === 'stopped') await F.debug.onStopped(body);
    else if (event === 'continued') { s.paused = false; F.debug.paintCurrent(); F.debug.setStatus('Running'); F.debug.renderAll(); }
    else if (event === 'exited') F.debug.log(`Process exited with code ${body.exitCode}`, 'cmd');
    else if (event === 'terminated') F.debug.end('Finished');
  },
  async onStopped(body) {
    const s = F.debug.session; s.paused = true; s.ready = true;
    try {
      if (!s.threadId || body.threadId) s.threadId = body.threadId || (await F.debug.req('threads')).threads[0].id;
      s.frames = (await F.debug.req('stackTrace', { threadId: s.threadId, startFrame: 0, levels: 40 })).stackFrames || [];
      F.debug.log(`Paused (${body.reason || 'stopped'})${body.text ? ': ' + body.text : ''}`, 'cmd');
      F.debug.setStatus('Paused'); await F.debug.selectFrame(0, true);
    } catch (e) { F.debug.log('Could not read the stack: ' + e.message, 'err'); }
  },
  async selectFrame(i, open) {
    const s = F.debug.session, f = s && s.frames[i]; if (!f) return;
    s.frameIndex = i; s.frameId = f.id;
    if (open && f.source && f.source.path && (await forge.fs.stat(f.source.path)).exists) { await F.editor.openFile(f.source.path, { line: f.line, col: f.column || 1 }); }
    s.cursor = f.source && f.source.path ? { path: f.source.path, line: f.line } : null; F.debug.paintCurrent();
    const sc = (await F.debug.req('scopes', { frameId: f.id })).scopes || [];
    const tree = sc.map((x, n) => ({ name: x.name, ref: x.variablesReference, expanded: n === 0 && !x.expensive, children: null, depth: 0 }));
    for (const node of tree) if (node.expanded) await F.debug.loadChildren(node);
    if (s !== F.debug.session || s.frameIndex !== i) return;     // the user moved on while we were loading
    s.tree = tree; F.debug.renderAll();
  },
  async loadChildren(node) {
    try { node.children = ((await F.debug.req('variables', { variablesReference: node.ref })).variables || []).map(v => ({ name: v.name, value: v.value, type: v.type, ref: v.variablesReference || 0, expanded: false, children: null, depth: node.depth + 1 })); }
    catch (e) { node.children = [{ name: 'error', value: e.message, ref: 0, depth: node.depth + 1 }]; }
  },
  end(label) {
    const s = F.debug.session; if (!s || s.ended) return; s.ended = true;
    F.debug.session = null; F.debug.paintCurrent(); forge.dap.stop();
    F.debug.log(label || 'Finished', 'cmd'); F.debug.setStatus(label || 'Finished'); F.debug.renderAll();
  },

  // ---------- controls ----------
  async step(cmd) { const s = F.debug.session; if (!s || !s.paused) return toast('Not paused'); s.paused = false; F.debug.paintCurrent(); F.debug.setStatus('Running'); await F.debug.req(cmd, { threadId: s.threadId }).catch(e => F.debug.log(e.message, 'err')); },
  continue() { return F.debug.step('continue'); },
  stepOver() { return F.debug.step('next'); }, stepInto() { return F.debug.step('stepIn'); }, stepOut() { return F.debug.step('stepOut'); },
  async pause() { const s = F.debug.session; if (s && !s.paused) await F.debug.req('pause', { threadId: s.threadId || 1 }).catch(e => F.debug.log(e.message, 'err')); },
  async stop() { const s = F.debug.session; if (!s) return false; F.debug.end('Stopped'); return true; },
  async evaluate(expr) {
    const s = F.debug.session; if (!s) return toast('No debug session');
    F.debug.log('> ' + expr, 'cmd');
    try { const r = await F.debug.req('evaluate', { expression: expr, frameId: s.paused ? s.frameId : undefined, context: 'repl' }); F.debug.log(String(r.result), ''); }
    catch (e) { F.debug.log(e.message, 'err'); }
  },

  // ---------- editor decoration for the current line ----------
  paintCurrent() {
    const m = F.editor.monaco; if (!m) return;
    if (F.debug.cur) { try { F.debug.cur.model.deltaDecorations(F.debug.cur.ids, []); } catch { /* model disposed */ } F.debug.cur = null; }
    const s = F.debug.session, doc = F.editor.active;
    if (!s || !s.paused || !s.cursor || !doc || !P.same(doc.path, s.cursor.path)) return;
    const ids = doc.model.deltaDecorations([], [{ range: new m.Range(s.cursor.line, 1, s.cursor.line, 1), options: { isWholeLine: true, className: 'dbg-current-line', glyphMarginClassName: 'dbg-arrow' } }]);
    F.debug.cur = { model: doc.model, ids };
  },

  // ---------- panel ----------
  buildPanel(host) {
    const btn = (id, icon, title, fn) => el('button', { class: 'tb-icon dbg-btn ' + (id === 'dbg-go' ? 'run' : id === 'dbg-stop' ? 'stop' : ''), id, title, html: F.ui(icon), onclick: fn });
    host.append(el('div', { class: 'dbg' },
      el('div', { class: 'dbg-bar', id: 'dbg-bar' },
        btn('dbg-go', 'play', 'Start / continue (F8)', () => F.app.run(F.debug.session ? 'debug.continue' : 'debug.start')), btn('dbg-over', 'stepOver', 'Step over (F10)', () => F.debug.stepOver()), btn('dbg-into', 'stepInto', 'Step into (F11)', () => F.debug.stepInto()),
        btn('dbg-out-btn', 'stepOut', 'Step out (Shift+F11)', () => F.debug.stepOut()), btn('dbg-pause', 'pause', 'Pause', () => F.debug.pause()), btn('dbg-stop', 'stop', 'Stop debugging (Ctrl+F2)', () => F.debug.stop()),
        el('span', { id: 'dbg-status', class: 'hint', text: 'Idle – set a breakpoint in the gutter and press Shift+F9' })),
      el('div', { class: 'dbg-cols' },
        el('div', { class: 'dbg-col' }, el('div', { class: 'dbg-title', text: 'Call stack' }), el('div', { class: 'dbg-list', id: 'dbg-stack' })),
        el('div', { class: 'dbg-col' }, el('div', { class: 'dbg-title', text: 'Variables' }), el('div', { class: 'dbg-list', id: 'dbg-vars' })),
        el('div', { class: 'dbg-col' }, el('div', { class: 'dbg-title', text: 'Debug console' }), el('div', { class: 'dbg-out', id: 'dbg-out' }),
          el('input', { id: 'dbg-eval', placeholder: 'Evaluate expression…  (Enter)', onkeydown: e => { if (e.key === 'Enter' && e.target.value.trim()) { F.debug.evaluate(e.target.value.trim()); e.target.value = ''; } } })))));
    F.debug.renderAll();
  },
  renderBar() {
    const s = F.debug.session, set = (id, dis) => { const b = $('#' + id); if (b) b.disabled = dis; };
    set('dbg-over', !(s && s.paused)); set('dbg-into', !(s && s.paused)); set('dbg-out-btn', !(s && s.paused)); set('dbg-pause', !(s && !s.paused && s.ready)); set('dbg-stop', !s);
    const go = $('#dbg-go'); if (go) go.title = s && s.paused ? 'Continue (F8)' : 'Start debugging (Shift+F9)';
  },
  renderAll() {
    F.debug.renderBar(); const s = F.debug.session;
    const stack = $('#dbg-stack'), vars = $('#dbg-vars'); if (!stack || !vars) return;
    stack.replaceChildren(); vars.replaceChildren();
    if (!s || !s.paused) { stack.append(el('div', { class: 'empty-note', text: s ? 'Running…' : 'Not debugging' })); return; }
    s.frames.forEach((f, i) => stack.append(el('div', { class: 'dbg-frame' + (i === s.frameIndex ? ' active' : ''), onclick: () => F.debug.selectFrame(i, true) }, el('span', { text: f.name }), el('span', { class: 'loc', text: f.source ? `${f.source.name || P.basename(f.source.path || '')}:${f.line}` : '' }))));
    const draw = node => {
      const row = el('div', { class: 'dbg-var', style: { paddingLeft: 6 + node.depth * 14 + 'px' }, onclick: async () => { if (!node.ref) return; node.expanded = !node.expanded; if (node.expanded && !node.children) await F.debug.loadChildren(node); F.debug.renderAll(); } },
        el('span', { class: 'twist', text: node.ref ? (node.expanded ? '▾' : '▸') : '' }), el('span', { class: 'vname', text: node.name }), node.value !== undefined ? el('span', { class: 'vval', text: ' = ' + node.value }) : null, node.type ? el('span', { class: 'vtype', text: '  ' + node.type }) : null);
      vars.append(row); if (node.expanded && node.children) node.children.forEach(draw);
    };
    s.tree.forEach(draw);
  },
  init() {
    forge.dap.onMessage(m => F.debug.onEvent(m));
    F.debug.buildPanel(F.layout.panels.debug.el);
  },
};

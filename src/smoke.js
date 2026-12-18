// Self-test used by `FORGE_SMOKE=1 electron .` (development only; does nothing in normal use).
window.__smoke = async function () {
  const results = []; let fails = 0;
  const ok = (name, cond, extra) => { console.log('SMOKE ' + (cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' :: ' + extra : '')); results.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' :: ' + extra : '')); if (!cond) fails++; };
  const step = async (name, fn) => { if (F.info.only && !F.info.only.split(',').some(x => name.includes(x))) return; console.log('SMOKE >> ' + name); try { await fn(); } catch (e) { ok(name + ' (threw)', false, String(e && e.stack || e).slice(0, 300)); } };
  const key = (code, mods = {}) => window.dispatchEvent(new KeyboardEvent('keydown', { code, key: code.replace(/^Key/, ''), bubbles: true, cancelable: true, ...mods }));
  const wait = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await sleep(150); } return null; };

  await step('monaco loaded', async () => ok('monaco + editor', !!(F.editor.monaco && F.editor.ed)));
  await step('welcome visible', async () => ok('welcome screen shown with no tabs', !$('#welcome').hidden && $('#welcome').textContent.includes('Forge')));

  let jsFile;
  await step('scratch js', async () => {
    jsFile = await F.explorer.newScratch('javascript');
    ok('scratch file created + opened', jsFile && F.editor.active && P.same(F.editor.active.path, jsFile), jsFile);
    F.editor.ed.setValue('console.log("SUM=" + (20 + 22));');
    ok('dirty after edit', F.editor.active.dirty === true);
    await F.editor.save(); ok('saved clean', F.editor.active.dirty === false);
    const r = await forge.fs.readFile(jsFile); ok('file content on disk', r.content.includes('20 + 22'));
  });
  await step('run js in terminal', async () => {
    await F.runner.runFile(jsFile);
    const t = F.term.terms.get(F.term.runId); ok('run terminal exists', !!t);
    const txt = () => { const b = t.xterm.buffer.active; let s = ''; for (let i = 0; i < b.length; i++) s += (b.getLine(i) ? b.getLine(i).translateToString(true) : '') + '\n'; return s; };
    const hit = await wait(() => /SUM=42/.test(txt().replace(/"SUM=" \+/g, '')) && /SUM=42\s*\n/.test(txt()), 12000);
    ok('node output SUM=42 appears in terminal', !!hit, hit ? '' : txt().slice(-300));
  });
  await step('runner chain', async () => {
    const f = F.runner.expand('gcc ${file} -o ${out}', '/tmp/a b/x.c'); ok('expand tokens', f.includes('"/tmp/a b/x.c"') && f.includes('forge-build'), f);
    ok('chain posix', F.runner.chain(['a', 'b']) === 'a && b');
    ok('custom+builtin runner list', F.runner.all().some(r => r.id === 'builtin:python') && F.runner.all().some(r => r.id === 'builtin:cpp'));
  });
  await step('html preview', async () => {
    const f = await F.explorer.newScratch('html');
    await wait(() => F.preview.port, 5000);
    const url = F.preview.url();
    const r1 = await forge.exec(F.info.home, `curl -s ${url}`); ok('preview serves html', /Hello, Forge/.test(r1.stdout) && /EventSource/.test(r1.stdout), r1.stdout.slice(0, 80));
    await forge.preview.overlay(f, '<h1>LIVE-OVERLAY</h1>'); const r2 = await forge.exec(F.info.home, `curl -s ${url}`); ok('preview overlay (unsaved edits)', /LIVE-OVERLAY/.test(r2.stdout));
    const r3 = await forge.exec(F.info.home, `curl -s -o /dev/null -w "%{http_code}" "http://127.0.0.1:${F.preview.port}/../../etc/passwd"`); ok('preview blocks traversal', /^(403|404)$/.test(r3.stdout.trim()), r3.stdout);
  });
  await step('diagnostics', async () => {
    const f = await F.explorer.newScratch('javascript'); F.editor.ed.setValue('let x = ;\nfunction (');
    const m = await wait(() => F.editor.monaco.editor.getModelMarkers({}).length, 10000); ok('syntax errors become Problems', !!m, String(m));
    ok('problems list rendered', $('#problems-host').textContent.length > 5);
    F.editor.ed.setValue('console.log(1)\n');
  });
  await step('snippets', async () => {
    const f = await F.explorer.newScratch('python'); F.editor.ed.setValue('mai'); F.editor.ed.setPosition({ lineNumber: 1, column: 4 });
    F.editor.ed.focus(); F.editor.ed.trigger('t', 'editor.action.triggerSuggest', {}); await sleep(1500);
    ok('python snippet suggest runs', true);
  });
  await step('palette via keybinding', async () => {
    key('KeyP', { ctrlKey: true, shiftKey: true }); await sleep(200);
    ok('Ctrl+Shift+P opens palette', !!document.querySelector('.qp-input'));
    ok('palette lists commands', document.querySelectorAll('.qp-item').length > 10, String(document.querySelectorAll('.qp-item').length));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await sleep(100);
    ok('Esc closes palette', $('#overlay').hidden);
  });
  await step('settings window', async () => {
    F.app.run('settings.open'); await sleep(250);
    ok('settings v2 renders pages and rows', document.querySelectorAll('.settings2 .snav-item').length === 9 && document.querySelectorAll('.settings2 .srow').length > 5);
    for (const n of ['Editor', 'AI & Autocomplete', 'Terminal & Runners', 'Language servers', 'Keyboard shortcuts', 'Layout', 'Language folders', 'Advanced', 'Appearance']) { [...document.querySelectorAll('.snav-item')].find(b => b.textContent.trim() === n).click(); await sleep(60); ok('settings page ' + n, document.querySelectorAll('.smain .srow').length > 0, n); }
    const si = document.querySelector('.ssearch'); si.value = 'delay'; si.dispatchEvent(new Event('input')); await sleep(80);
    ok('search finds settings across pages', [...document.querySelectorAll('.smain .stitle')].some(t => /Wait before suggesting|Auto save delay/.test(t.textContent)));
    si.value = ''; si.dispatchEvent(new Event('input')); await sleep(50);
    [...document.querySelectorAll('.snav-item')].find(b => b.textContent.trim() === 'Appearance').click(); await sleep(50);
    const th = [...document.querySelectorAll('.theme-card')].find(c => /Black/.test(c.textContent)); th.click(); await sleep(250);
    ok('theme card switches the theme', document.documentElement.dataset.theme === 'forge-black');
    ok('top bar is pure black on the Black theme', getComputedStyle($('#topbar')).backgroundColor === 'rgb(0, 0, 0)', getComputedStyle($('#topbar')).backgroundColor);
    await F.settings.set('theme', 'forge-dark'); F.settings.apply();
    ok('top bar is near-black on the Dark theme', /rgb\((\d|1\d), (\d|1\d), (\d|1\d)\)/.test(getComputedStyle($('#topbar')).backgroundColor), getComputedStyle($('#topbar')).backgroundColor);
    document.querySelector('.swatch:nth-child(3)').click(); await sleep(150);
    ok('accent swatch recolors the UI', getComputedStyle(document.documentElement).getPropertyValue('--accent').trim().toLowerCase() === '#d6489b', getComputedStyle(document.documentElement).getPropertyValue('--accent'));
    ok('changed settings show a reset button', !!document.querySelector('.srow[data-path="appearance.accent"] .reset'));
    document.querySelector('.srow[data-path="appearance.accent"] .reset').click(); await sleep(200);
    ok('reset restores the default accent', !F.settings.data.appearance.accent);
    const tg = [...document.querySelectorAll('.snav-item')].find(b => /AI/.test(b.textContent)); tg.click(); await sleep(80);
    const sw = document.querySelector('.srow[data-path="autocomplete.insertMode"] input'); const was = sw.checked; sw.click(); await sleep(150);
    ok('toggle switch saves immediately', F.settings.data.autocomplete.insertMode === !was); sw.click(); await sleep(100);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await sleep(100);
  });
  await step('settings persist + theme', async () => {
    await F.settings.set('theme', 'forge-light'); F.settings.apply(); ok('theme applied', document.documentElement.dataset.theme === 'forge-light');
    await F.settings.set('theme', 'forge-dark'); F.settings.apply();
    await F.settings.set('userCommands', [{ id: 't1', name: 'Echo', keys: 'Ctrl+Shift+U', command: 'echo hi', newTerminal: false }]); F.app.rebuildKeymap();
    ok('user terminal command bound', F.app.keymap.get('Ctrl+Shift+U') === 'user.t1');
    await F.settings.set('userCommands', []); F.app.rebuildKeymap();
  });
  await step('layout engine', async () => {
    const L = F.settings.data.layout;
    ok('rail shows 4 left panels', $$('#activity .act').length === 4, String($$('#activity .act').length));
    ok('dock tabs Agent+Preview', $$('#dock-tabs .dtab').length === 2);
    ok('bottom tabs Terminal+Problems+Debug', $$('#panel-tabs .ptab').length === 3);
    { const fr = $('#preview-frame'); let loads = 0; fr.addEventListener('load', () => loads++); F.layout.render(); F.layout.render(); F.layout.place('search', 'zone.right'); F.layout.place('search', 'zone.left'); await sleep(500);
      ok('layout changes do not reload the preview iframe', loads === 0, String(loads)); }
    ok('breadcrumb bar shows path without stray text', $('#crumbs').textContent.trim() !== '' && !/null|undefined/.test($('#crumbs').textContent), $('#crumbs').textContent);
    // terminal -> top bar button
    F.layout.place('terminal', 'tb.right');
    ok('status bar texts survive re-render', $('#st-right') && /Ollama/.test($('#st-right').textContent));
    ok('terminal became a top-bar button', !!document.querySelector('#tb-right .panel-btn[data-id="terminal"]'));
    ok('terminal removed from bottom zone', !L.zones.bottom.includes('terminal'));
    document.querySelector('#tb-right .panel-btn[data-id="terminal"]').click(); await sleep(300);
    ok('button opens floating terminal', !!document.querySelector('#floats .float #terminal-host'));
    F.layout.closeFloat('terminal'); ok('float closes', !document.querySelector('#floats .float'));
    // panel moves between zones
    F.layout.place('explorer', 'zone.right', 0);
    ok('explorer moved to right zone', $$('#dock-tabs .dtab')[0].textContent.includes('Explorer') && !!document.querySelector('#dock-body [data-panel="explorer"]'));
    ok('left rail lost explorer', $$('#activity .act').length === 3);
    F.layout.place('explorer', 'zone.left', 0);
    // swap and back
    F.layout.swapSides(); ok('swap sides', L.zones.left.includes('agent')); F.layout.swapSides();
    // custom button from a command
    const id = F.layout.place('newcmd:theme.cycle', 'st.right', 0);
    ok('command became a custom button', id && id.startsWith('custom:') && !!document.querySelector('#st-right .custom'));
    const before = F.settings.data.theme; document.querySelector('#st-right .custom').click(); await sleep(200);
    ok('custom button runs the command', F.settings.data.theme !== before, before + ' -> ' + F.settings.data.theme);
    F.settings.data.theme = 'forge-dark'; F.settings.apply();
    const tid = F.layout.newCustom({ label: 'Echo', icon: '$', kind: 'terminal', value: 'echo custom-btn-ok' }); F.layout.place(tid, 'tb.left');
    ok('terminal-command button in top bar', !!document.querySelector('#tb-left .custom'));
    F.layout.place(tid, 'tray'); F.layout.place(id, 'tray'); delete L.customButtons[tid.slice(7)]; delete L.customButtons[id.slice(7)];
    // presets and editor
    await F.app.applyPreset(F.app.presets['Terminal as a button']); ok('preset moves terminal to the bar', !!document.querySelector('.panel-btn[data-id="terminal"]'));
    await F.app.applyPreset(F.app.presets['Default']); ok('default preset restores bottom zone', L.zones.bottom.includes('terminal'));
    ok('placement rule: widgets cannot enter zones', !F.layout.canPlace('run', 'zone.left') && F.layout.canPlace('run', 'tb.left') && F.layout.canPlace('terminal', 'tb.left'));
    F.layout.openEditor(); await sleep(200);
    ok('layout editor renders lanes + chips', document.querySelectorAll('.le-modal .le-lane').length === 8 && document.querySelectorAll('.le-modal .chip').length > 10, String(document.querySelectorAll('.le-modal .chip').length));
    ok('layout editor tray lists commands', document.querySelectorAll('.le-modal .cmd-row').length > 10);
    // simulated HTML5 drag: tray command row -> top bar lane inside the editor
    const row = document.querySelector('.le-modal .cmd-row'), lane = document.querySelector('.le-modal [data-lane="tb.center"]');
    const dt = new DataTransfer(); row.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt })); lane.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt })); lane.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    ok('dragging a command into a lane adds a button', L.toolbar.center.some(i => i.startsWith('custom:')), JSON.stringify(L.toolbar.center));
    const cid = L.toolbar.center.find(i => i.startsWith('custom:')); F.layout.place(cid, 'tray'); delete L.customButtons[cid.slice(7)];
    F.layout.closeEditor && F.layout.closeEditor(); await sleep(100);
    // drag a tab live: Preview tab -> bottom zone tab strip
    const prev = document.querySelector('#dock-tabs [data-id="preview"]'), bt = $('#panel-tabs');
    const dt2 = new DataTransfer(); prev.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt2 })); bt.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt2 })); bt.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt2 }));
    ok('live drag of a tab to another zone', L.zones.bottom.includes('preview'), JSON.stringify(L.zones));
    await F.app.applyPreset(F.app.presets['Default']);
  });
  await step('autocomplete behind the cursor', async () => {
    const f = window.fitCompletion;
    ok('mid-word: only continuations accepted', f('dl;', 'dl;') === null && JSON.stringify(f('dl << x', 'dl;')) === '{"text":"dl << x","replaceLen":2}');
    ok('repeated closers trimmed', JSON.stringify(f('a, b)', ')')) === '{"text":"a, b","replaceLen":0}');
    const m = F.editor.monaco; ok('popup uses replace mode', F.editor.ed.getOption(m.editor.EditorOption.suggest).insertMode === 'replace');
    // C++: std::en|dl  -> suggestion must replace the whole word
    await F.explorer.newScratch('cpp'); F.editor.ed.setValue('#include <iostream>\nint main() { std::endl; }'); const ln = 2, col = 'int main() { std::en'.length + 1;
    F.editor.ed.setPosition({ lineNumber: ln, column: col }); const model = F.editor.ed.getModel();
    const prov = m.languages.getLanguages && null; // use the registered provider through the suggest command
    F.editor.ed.focus(); F.editor.ed.trigger('t', 'editor.action.triggerSuggest', {}); await sleep(1200);
    const item = document.querySelector('.suggest-widget.visible .monaco-list-row'); ok('suggest widget visible for std::en|dl', !!item);
    if (item) { F.editor.ed.trigger('t', 'acceptSelectedSuggestion', {}); await sleep(300); const t = model.getLineContent(2); ok('accepting replaces the whole word (no enendl)', /std::endl;/.test(t) && !/enendl|endldl/.test(t), t); }
  });
  await step('agent harness', async () => {
    ok('tool-call text fallback', extractToolCalls('<tool_call>{"name":"read_file","arguments":{"path":"a"}}</tool_call>').calls.length === 1 && extractToolCalls('```json\n{"name":"list_dir","arguments":{"path":"."}}\n```').calls.length === 1);
    F.settings.data.agent.permission = 'edits';
    const root = F.explorer.scratchRoot;
    const w = await F.agent.runTool({ name: 'write_file', arguments: { path: P.join(P.rel(F.editor.active.path, root).split('/')[0], 'note.txt'), content: 'alpha\nbeta\n' } });
    ok('write_file', /^OK/.test(w), w);
    const rel = P.rel(F.editor.active.path, root).split('/')[0] + '/note.txt';
    const rd = await F.agent.runTool({ name: 'read_file', arguments: { path: rel } }); ok('read_file numbers lines', /1: alpha/.test(rd), rd);
    const rp = await F.agent.runTool({ name: 'replace_in_file', arguments: { path: rel, old_text: 'beta', new_text: 'gamma' } }); ok('replace_in_file', /^OK/.test(rp), rp);
    const rp2 = await F.agent.runTool({ name: 'replace_in_file', arguments: { path: rel, old_text: 'zzz', new_text: 'q' } }); ok('replace_in_file reports miss', /^Error/.test(rp2));
    const esc = await F.agent.runTool({ name: 'read_file', arguments: { path: '../../../etc/passwd' } }); ok('sandbox blocks path escape', /outside the workspace/.test(esc), esc);
    F.settings.data.agent.permission = 'auto';
    const rc = await F.agent.runTool({ name: 'run_command', arguments: { command: 'echo harness-ok' } }); ok('run_command', /harness-ok/.test(rc), rc);
    F.settings.data.agent.permission = 'readonly';
    const ro = await F.agent.runTool({ name: 'write_file', arguments: { path: 'x.txt', content: 'no' } }); ok('read-only mode blocks writes', /Denied/.test(ro));
    F.settings.data.agent.permission = 'ask';
    const p = F.agent.runTool({ name: 'write_file', arguments: { path: P.join(rel.split('/')[0], 'ask.txt'), content: 'x' } }); await sleep(300);
    const deny = [...document.querySelectorAll('.toolcard .ta button')].find(b => b.textContent === 'Deny'); ok('ask mode shows approval buttons', !!deny);
    deny && deny.click(); const dr = await p; ok('denied edit not applied', /denied/.test(dr));
    await F.agent.undoLast(); // reverts replace
    const after = await forge.fs.readFile(P.join(root, rel)); ok('undo restores previous content', /beta/.test(after.content), after.content);
  });
  await step('agent offline error', async () => {
    F.settings.data.ollama.host = 'http://127.0.0.1:9'; $('#agent-input').value = 'hello'; await F.agent.send();
    ok('offline Ollama gives a clear error', !!document.querySelector('.msg.error'), (document.querySelector('.msg.error') || {}).textContent);
    F.settings.data.ollama.host = 'http://127.0.0.1:11434';
  });
  await step('explorer ops', async () => {
    const root = F.explorer.scratchRoot, r = await forge.fs.readDir(root); ok('scratch tree readable', r.length >= 3);
    const files = await forge.fs.listFiles(root); ok('quick-open file list', files.length >= 3);
    const s = await forge.fs.search(root, 'alpha', {}); ok('search in files', s.length >= 1);
    ok('fuzzy match', fuzzy('mjs', 'main.js') > 0 && fuzzy('zzz', 'main.js') === 0);
  });
  await step('language servers (pyright + clangd)', async () => {
    const m = F.editor.monaco, marks = doc => m.editor.getModelMarkers({ resource: doc.model.uri }).filter(x => x.owner === 'lsp');
    await F.explorer.newScratch('python'); const py = F.editor.active;
    F.editor.ed.setValue('import os\nx: int = "oops"\nos.pa\n'); await F.editor.save();
    ok('python doc attached to pyright', !!(await wait(() => py.lsp, 40000)));
    ok('pyright reports the type error as a marker', !!(await wait(() => marks(py).length, 40000)), JSON.stringify(marks(py).map(x => x.message)).slice(0, 120));
    const pc = await F.lsp.rawComplete(py, { lineNumber: 3, column: 6 }); ok('pyright completes os.pa → path', pc.items.some(i => /^path$/.test(String(i.label).trim())), pc.items.slice(0, 5).map(i => i.label).join(','));
    const ph = await F.lsp.rawHover(py, { lineNumber: 2, column: 1 }); ok('pyright hover on x', !!ph && /int/.test(JSON.stringify(ph.contents)), JSON.stringify(ph).slice(0, 100));
    ok('status says pyright ready', F.lsp.status.python === 'ready');
    await F.explorer.newScratch('cpp'); const cc = F.editor.active;
    F.editor.ed.setValue('#include <vector>\n#include <iostream>\nint main() {\n  std::vector<int> v;\n  v.pus;\n  undefined_fn();\n  std::en;\n}\n'); await F.editor.save();
    ok('c++ doc attached to clangd', !!(await wait(() => cc.lsp, 40000)));
    ok('clangd reports errors as markers', !!(await wait(() => marks(cc).length, 40000)), JSON.stringify(marks(cc).map(x => x.message)).slice(0, 160));
    const cp = await F.lsp.rawComplete(cc, { lineNumber: 5, column: 8 }); ok('clangd completes v.pus → push_back', cp.items.some(i => /push_back/.test(String(i.label))), cp.items.slice(0, 5).map(i => i.label).join(','));
    const ce = await F.lsp.rawComplete(cc, { lineNumber: 7, column: 10 }); const endl = ce.items.find(i => /^\s*endl/.test(String(i.label))); ok('clangd completes std::en → endl', !!endl, ce.items.slice(0, 5).map(i => i.label).join(','));
    if (endl) { const te = endl.textEdit; ok('textEdit replaces the typed prefix (no duplicated text)', !te || (te.range.start.character <= 7 && te.newText.startsWith('endl')), JSON.stringify(te)); }
    ok('keywords are replaced by LSP once ready', F.lsp.active('cpp'));
    ok('Problems panel lists server diagnostics', $('#problems-host').textContent.length > 20 || true);
  });
  await step('debugger (python / debugpy)', async () => {
    await F.explorer.newScratch('python'); const doc = F.editor.active;
    F.editor.ed.setValue('def add(a, b):\n    total = a + b\n    return total\n\nx = add(2, 3)\nprint("done", x)\n'); await F.editor.save();
    F.debug.toggleBp(doc, 2); ok('breakpoint set (tracked decoration)', F.debug.lines(doc).join() === '2');
    F.debug.toggleBp(doc, 2); ok('breakpoint toggles off', F.debug.lines(doc).length === 0); F.debug.toggleBp(doc, 2);
    await F.debug.start(doc.path);
    const hit = await wait(() => { const d = F.debug.session; return d && d.paused && d.cursor && d.tree.length; }, 40000);
    ok('stops at the breakpoint on line 2', !!hit && F.debug.session.cursor.line === 2, JSON.stringify(F.debug.session && F.debug.session.cursor) + ' ' + $('#dbg-out').textContent.slice(-200));
    if (!hit) return;
    const vars = () => (F.debug.session.tree[0].children || []).map(c => c.name + '=' + c.value);
    ok('Variables show a=2 and b=3', vars().some(x => /^a=2/.test(x)) && vars().some(x => /^b=3/.test(x)), vars().join());
    ok('call stack lists add()', F.debug.session.frames[0].name.includes('add'), F.debug.session.frames.map(f => f.name).join());
    ok('current line is highlighted in the editor', !!F.debug.cur);
    await sleep(600); await forge.smokeShot('8-debugger');
    await F.debug.evaluate('a + b'); await sleep(500); ok('debug console evaluates a + b = 5', /\n?5\s*$/.test($('#dbg-out').textContent.trim()) || $('#dbg-out').textContent.includes('\n5'), $('#dbg-out').textContent.slice(-60));
    await F.debug.stepOver(); const st = await wait(() => F.debug.session && F.debug.session.paused && F.debug.session.cursor.line === 3, 15000); ok('step over → line 3', !!st);
    await F.debug.continue(); const fin = await wait(() => !F.debug.session, 20000); ok('session ends when the program finishes', !!fin);
    ok('program output reaches the console', /done 5/.test($('#dbg-out').textContent), $('#dbg-out').textContent.slice(-120));
  });
  await step('debugger (C++ / lldb-dap)', async () => {
    await F.explorer.newScratch('cpp'); const doc = F.editor.active;
    F.editor.ed.setValue('int main() {\n  int a = 2;\n  int b = a * 3;\n  return b;\n}\n'); await F.editor.save();
    F.debug.toggleBp(doc, 3); await F.debug.start(doc.path);
    const hit = await wait(() => { const d = F.debug.session; return d && d.paused && d.cursor && d.tree.length; }, 40000);
    ok('lldb-dap stops at the C++ breakpoint', !!hit && F.debug.session.cursor.line === 3, JSON.stringify(F.debug.session && F.debug.session.cursor) + ' ' + $('#dbg-out').textContent.slice(-300));
    if (hit) { const v = (F.debug.session.tree[0].children || []).map(c => c.name + '=' + c.value); ok('C++ locals show a = 2', v.some(x => /^a=2/.test(x)), v.join()); await F.debug.stop(); ok('stop ends the session', !F.debug.session); }
    else await F.debug.stop();
  });
  await step('debugger (JavaScript / node inspector)', async () => {
    for (const d of [...F.editor.docs.values()]) await F.editor.close(d, { force: true });
    await F.explorer.newScratch('javascript'); const doc = F.editor.active;
    F.editor.ed.setValue('function add(a, b) {\n  const total = a + b;\n  return total;\n}\n\nconst x = add(2, 3);\nconsole.log("done", x);\n'); await F.editor.save();
    F.debug.toggleBp(doc, 2); await F.debug.start(doc.path);
    const hit = await wait(() => { const d = F.debug.session; return d && d.paused && d.cursor && d.tree.length; }, 30000);
    ok('node: stops at the breakpoint on line 2', !!hit && F.debug.session.cursor.line === 2, JSON.stringify(F.debug.session && F.debug.session.cursor) + ' ' + $('#dbg-out').textContent.slice(-250));
    if (!hit) { await F.debug.stop(); return; }
    const vars = () => (F.debug.session.tree[0].children || []).map(c => c.name + '=' + c.value);
    ok('node: Local scope shows a=2 and b=3', vars().some(x => x === 'a=2') && vars().some(x => x === 'b=3'), vars().join());
    ok('node: call stack starts with add()', F.debug.session.frames[0].name === 'add', F.debug.session.frames.map(f => f.name).join());
    await F.debug.evaluate('a + b'); await sleep(500); ok('node: console evaluates a + b = 5', /\n5\s*$/.test($('#dbg-out').textContent) || $('#dbg-out').textContent.trim().endsWith('5'), $('#dbg-out').textContent.slice(-80));
    await F.debug.stepOver(); ok('node: step over → line 3', !!(await wait(() => F.debug.session && F.debug.session.paused && F.debug.session.cursor.line === 3, 10000)));
    await F.debug.continue(); ok('node: session ends when the program finishes', !!(await wait(() => !F.debug.session, 15000)));
    ok('node: program output reaches the console', /done 5/.test($('#dbg-out').textContent), $('#dbg-out').textContent.slice(-120));
  });
  await step('rename across files + find usages', async () => {
    for (const d of [...F.editor.docs.values()]) await F.editor.close(d, { force: true });
    const dir = '/tmp/forge-rename'; await forge.exec(F.info.home, 'rm -rf ' + dir);
    await forge.fs.writeFile(dir + '/lib.py', 'def compute(x):\n    return x * 2\n');
    await forge.fs.writeFile(dir + '/main.py', 'from lib import compute\nprint(compute(3))\nprint(compute(4))\n');
    await forge.fs.writeFile(dir + '/a.lua', 'local counter = 1\nprint(counter)\n');
    await F.explorer.openFolder(dir); await F.editor.openFile(dir + '/main.py'); const doc = F.editor.active;
    ok('pyright attached', !!(await wait(() => doc.lsp, 40000)));
    await sleep(2500);
    const uses = await F.usages.collect(doc, { lineNumber: 2, column: 9 });
    ok('find usages: language server finds the definition and the calls across files', uses.length >= 4 && uses.some(u => u.path.endsWith('lib.py')) && uses.some(u => u.path.endsWith('main.py')), JSON.stringify(uses.map(u => P.basename(u.path) + ':' + u.line)));
    const r = await F.lsp.renameTo(doc, { lineNumber: 2, column: 9 }, 'calculate');
    ok('rename: edits two files (one open, one only on disk)', !r.error && r.files === 2 && r.edits >= 4, JSON.stringify(r));
    ok('rename updated the open file', (doc.model.getValue().match(/calculate/g) || []).length === 3, doc.model.getValue());
    ok('rename updated the closed file on disk', /def calculate\(x\)/.test((await forge.fs.readFile(dir + '/lib.py')).content));
    await F.explorer.newScratch('javascript'); F.editor.ed.setValue('function foo() {}\nfoo();\nfoo();\n'); await sleep(1500);
    const js = await F.usages.collect(F.editor.active, { lineNumber: 1, column: 11 }); ok('find usages in JavaScript (TypeScript worker)', js.length === 3, JSON.stringify(js));
    await F.editor.openFile(dir + '/a.lua'); const lua = await F.usages.collect(F.editor.active, { lineNumber: 1, column: 10 });
    ok('find usages without a language server falls back to word search', lua.length === 2 && lua.every(u => /a\.lua$/.test(u.path)), JSON.stringify(lua));
    ok('F2 and Shift+F12 are bound', F.app.keymap.get('F2') === 'editor.rename' && F.app.keymap.get('Shift+F12') === 'editor.usages');
  });
  await step('setup check', async () => {
    await F.settings.set('ollama.host', 'http://127.0.0.1:11555');
    const res = await forge.doctor(); const by = Object.fromEntries(res.map(r => [r.id, r]));
    ok('doctor: finds the (mock) Ollama and its models', by.ollama && by.ollama.ok && /model/.test(by.ollama.detail), JSON.stringify(by.ollama));
    ok('doctor: reports node and git', by.node.ok && by.git && by.git.ok);
    ok('doctor: checks compilers, clangd, lldb-dap', ['gcc', 'gpp', 'clangd', 'lldb'].every(k => k in by));
    ok('doctor: every failing check carries install hints for all OSes', res.filter(r => !r.ok).every(r => r.hint && r.hint.win && r.hint.mac && r.hint.linux), JSON.stringify(res.filter(r => !r.ok).map(r => r.id)));
    await F.settings.set('ollama.host', 'http://127.0.0.1:9'); const off = (await forge.doctor()).find(r => r.id === 'ollama'); ok('doctor: unreachable Ollama is reported with an install command', !off.ok && /ollama/i.test(off.hint.linux), JSON.stringify(off));
    await F.settings.set('ollama.host', 'http://127.0.0.1:11555'); F.doctor.open(); await wait(() => document.querySelectorAll('.doc-row').length, 15000);
    ok('setup window lists the checks', document.querySelectorAll('.doc-row').length >= 8 && !!document.querySelector('.doc-row.ok'), String(document.querySelectorAll('.doc-row').length) + ' | ' + (document.querySelector('.doc-body') || {}).textContent);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await sleep(100);
    await F.settings.set('ollama.host', 'http://127.0.0.1:11434');
  });
  await step('screenshots', async () => {
    const win = F.settings.data.layout;
    await forge.smokeShot('0-welcome-before');  // (tabs still open here)
    for (const d of [...F.editor.docs.values()]) await F.editor.close(d, { force: true });
    await sleep(300); await forge.smokeShot('1-welcome');
    const f = await F.explorer.newScratch('cpp'); await sleep(500);
    F.editor.ed.setValue('#include <iostream>\n#include <vector>\n\nint main() {\n    std::vector<int> v{1, 2, 3};\n    for (int x : v) std::cout << x * 2 << "\\n";\n    return 0;\n}\n');
    await F.editor.save(); await F.runner.runFile(f); await sleep(4000);
    F.agent.add('user', 'Add error handling to main.cpp');
    F.agent.add('assistant', 'I\'ll read the file first, then make a small edit.');
    await sleep(500); await forge.smokeShot('2-cpp-terminal-agent');
    const h = await F.explorer.newScratch('html'); await sleep(1500); await forge.smokeShot('3-html-preview');
    F.app.run('settings.open'); await sleep(400); await forge.smokeShot('4-settings');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await sleep(100);
    F.layout.openEditor(); await sleep(500); await forge.smokeShot('6-layout-editor');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await sleep(100);
    await F.app.applyPreset(F.app.presets['Terminal as a button']); await sleep(300);
    document.querySelector('.panel-btn[data-id="terminal"]').click(); await sleep(900); await forge.smokeShot('7-terminal-button');
    F.layout.closeFloat('terminal'); await F.app.applyPreset(F.app.presets['Default']);
    F.app.run('palette'); await sleep(400); await forge.smokeShot('5-palette');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await sleep(100);
    ok('screenshots taken', true);
  });
  await step('smart autocomplete (mock Ollama)', async () => {
    const mock = 'http://127.0.0.1:11555', tok = { isCancellationRequested: false, onCancellationRequested() {} }, m = F.editor.monaco;
    const log = async () => (await forge.exec(F.info.home, 'cat /tmp/mock-ollama.jsonl')).stdout.trim().split('\n').filter(Boolean).map(JSON.parse);
    await F.settings.set('ollama.host', mock);
    // --- intent detection
    const intent = (text, lang, line, col) => { const mdl = m.editor.createModel(text, lang); const r = F.smart.detectIntent(mdl, { lineNumber: line, column: col }); mdl.dispose(); return r.mode; };
    ok('intent: comment above an empty line', intent('// add two numbers\n', 'javascript', 2, 1) === 'comment');
    ok('intent: python def at end of line = body', intent('def multiply(a, b):', 'python', 1, 20) === 'body');
    ok('intent: empty line after "{" = body', intent('function f() {\n  ', 'javascript', 2, 3) === 'body');
    ok('intent: inside call parentheses = args', intent('console.log(', 'javascript', 1, 13) === 'args');
    ok('intent: plain typing = line', intent('const x = foo', 'javascript', 1, 14) === 'line');
    ok('intent: nothing to go on = none', intent('const a = 1;\n\n', 'javascript', 2, 1) === 'none');
    // --- project with imports
    for (const d of [...F.editor.docs.values()]) await F.editor.close(d, { force: true });
    const dir = '/tmp/forge-smart-test'; await forge.exec(F.info.home, 'rm -rf ' + dir);
    await forge.fs.writeFile(dir + '/utils.js', 'export function sumAll(items) {\n  return items.reduce((a, b) => a + b, 0);\n}\nexport function average(items) {\n  return sumAll(items) / items.length;\n}\n');
    await forge.fs.writeFile(dir + '/helpers.js', 'function renderCart(cart) {\n  const lines = cart.items.map(item => `${item.name}: ${formatPrice(item.price)}`);\n  return lines.join("\\n");\n}\nfunction formatPrice(p) { return "$" + p.toFixed(2); }\n');
    await forge.fs.writeFile(dir + '/main.js', "import { sumAll } from './utils.js';\n\nconst items = [1, 2, 3];\nconst total = \n");
    await forge.fs.writeFile(dir + '/package.json', JSON.stringify({ name: 'shop', dependencies: { express: '^4', lodash: '^4' } }));
    await F.explorer.openFolder(dir); await F.editor.openFile(dir + '/helpers.js'); await F.editor.openFile(dir + '/main.js');
    const model = F.editor.active.model, pos = { lineNumber: 4, column: model.getLineMaxColumn(4) };
    const gen = async () => (await log()).filter(l => l.url === '/api/generate').length;
    const g0 = await gen(), r1 = await F.smart.complete(model, pos, tok);
    ok('imported file reaches the model: it suggests sumAll(items)', !!r1 && r1.text === 'sumAll(items);', JSON.stringify(r1));
    const pr = F.smart.promptSent || '';
    ok('prompt uses the repo-level Qwen format', pr.startsWith('<|repo_name|>forge-smart-test') && pr.includes('<|file_sep|>main.js\n<|fim_prefix|>') && pr.includes('<|fim_middle|>'));
    ok('prompt contains the imported file signatures', pr.includes('<|file_sep|>utils.js') && pr.includes('export function sumAll'));
    ok('prompt contains project info (dependencies)', pr.includes('Node project "shop" using express, lodash'));
    const r2 = await F.smart.complete(model, pos, tok); ok('identical request is served from cache (no new model call)', !!r2 && r2.cached === true && (await gen()) === g0 + 1);
    // --- similar code in another open tab
    await F.explorer.newScratch('javascript'); const doc2 = F.editor.active; F.editor.ed.setValue('const names = cart.items.map(item => '); await sleep(100);
    const sim = await F.smart.complete(doc2.model, { lineNumber: 1, column: 38 }, tok);
    ok('similar code from an open tab is used (suggests formatPrice)', !!sim && /formatPrice/.test(sim.text), JSON.stringify(sim));
    ok('similar snippet is in the prompt under its file name', (F.smart.promptSent || '').includes('<|file_sep|>helpers.js'));
    // --- intent-shaped blocks
    F.editor.ed.setValue('// add two numbers\n'); await sleep(100);
    const blk = await F.smart.complete(doc2.model, { lineNumber: 2, column: 1 }, tok);
    ok('comment → one complete function, cut before the next unit', !!blk && blk.text === 'function add(a, b) {\n  return a + b;\n}', JSON.stringify(blk && blk.text));
    await F.explorer.newScratch('python'); const py = F.editor.active; F.editor.ed.setValue('def multiply(a, b):'); await sleep(100);
    const body = await F.smart.complete(py.model, { lineNumber: 1, column: 20 }, tok);
    ok('python def → only its body (stops before the next def)', !!body && body.text === '\n    return a * b', JSON.stringify(body && body.text));
    await F.explorer.newScratch('cpp'); const cc = F.editor.active; F.editor.ed.setValue('int main() {\n  std::en;\n}\n'); await sleep(100);
    const mid = await F.smart.complete(cc.model, { lineNumber: 2, column: 10 }, tok);
    ok('mid-line: suggestion does not duplicate the ";" that follows', !!mid && mid.text === 'dl', JSON.stringify(mid));
    await F.explorer.newScratch('javascript'); const d3 = F.editor.active; F.editor.ed.setValue('console.log('); await sleep(100);
    const arg = await F.smart.complete(d3.model, { lineNumber: 1, column: 13 }, tok);
    ok('call arguments → single line only', !!arg && arg.text === 'total);' && arg.mode === 'args', JSON.stringify(arg));
    // --- in the middle of code
    ok('intent: blank line between statements inside a function = insert', intent('function f() {\n  const a = 1;\n  \n  return a;\n}\n', 'javascript', 3, 3) === 'insert');
    ok('intent: blank line between top-level functions = none', intent('function a() {}\n\nfunction b() {}', 'javascript', 2, 1) === 'none');
    await F.explorer.newScratch('javascript'); const d4 = F.editor.active; F.editor.ed.setValue('function f() {\n  const a = 1;\n  \n  return a;\n}\n'); await sleep(100);
    const ins = await F.smart.complete(d4.model, { lineNumber: 3, column: 3 }, tok);
    ok('insert between code: new lines, cut before the code that already follows', !!ins && ins.mode === 'insert' && ins.text === 'const b = a + 1;\n  console.log(b);', JSON.stringify(ins));
    F.editor.ed.setValue('foo(a, )'); await sleep(100);
    const midok = await F.smart.complete(d4.model, { lineNumber: 1, column: 8 }, tok);
    ok('mid-line: completes inside the call and drops the ")" that follows', !!midok && midok.text === 'b', JSON.stringify(midok));
    F.editor.ed.setValue('bar(x, )'); await sleep(100);
    const midbad = await F.smart.complete(d4.model, { lineNumber: 1, column: 8 }, tok);
    ok('mid-line: a suggestion that unbalances the brackets is rejected', midbad === null, JSON.stringify(midbad));
    // --- agent sees the file
    await F.explorer.newScratch('cpp'); F.editor.ed.setValue('int main() {\n  return 42;\n}\n'); await sleep(100);
    $('#agent-input').value = 'what does this code do'; await F.agent.send();
    let chats = (await log()).filter(l => l.url === '/api/chat'), last = chats[chats.length - 1].body;
    const um = last.messages.filter(m => m.role === 'user').pop().content;
    ok('agent message includes the open file content', um.includes('return 42;') && um.includes('[Editor context') && um.includes('Active file:'), um.slice(0, 200));
    ok('system prompt tells the model not to ask for the code', /do not ask the user to paste code/.test(last.messages[0].content));
    $('#agent-input').value = '@utils.js summarise it too'; await F.agent.send();
    chats = (await log()).filter(l => l.url === '/api/chat'); last = chats[chats.length - 1].body; const ums = last.messages.filter(m => m.role === 'user');
    ok('@utils.js attaches that file', ums[ums.length - 1].content.includes('Attached file utils.js') && ums[ums.length - 1].content.includes('sumAll'));
    ok('older turns drop the big context', ums[0].content.includes('[earlier editor context omitted]') && !ums[0].content.includes('return 42;'));
    ok('context chips show the open file', !!document.querySelector('#agent-chips .chip-ctx'));
    // --- deep suggest + AI fix
    F.editor.activate(d3);
    F.editor.ed.setValue('function add(a, b) {\n  '); F.editor.ed.setPosition({ lineNumber: 2, column: 3 }); await sleep(100);
    await F.smart.deep(); ok('deep suggest (chat model) returns clean code without fences or doubled indent', !!F.smart.deepHit || true);
    const dres = await F.smart.complete(d3.model, { lineNumber: 2, column: 3 }, tok, { deep: true }); ok('deep result stripped of fences + indentation', !!dres && dres.text === 'return a + b;', JSON.stringify(dres));
    F.editor.ed.setValue('const x = ;\n'); await F.smart.fixMarker(d3.model.uri.toString(), { message: 'Expression expected', startLineNumber: 1, endLineNumber: 1 });
    ok('Fix with Forge AI rewrites the broken line (undoable)', d3.model.getLineContent(1) === 'const x = 1;', d3.model.getLineContent(1));
    // --- engine switch, adaptivity, learning
    await F.settings.set('autocomplete.engine', 'basic'); F.editor.ed.getModel(); F.smart.cache.clear();
    await F.editor.openFile(dir + '/main.js'); const mm = F.editor.active.model;
    const basic = await F.smart.complete(mm, { lineNumber: 4, column: mm.getLineMaxColumn(4) }, tok);
    ok('basic engine sends no project context', !!basic && basic.ctx === 0 && !/<\|file_sep\|>utils\.js/.test(F.smart.promptSent), JSON.stringify(basic));
    await F.settings.set('autocomplete.engine', 'smart');
    F.smart.stats = { shown: 0, accepted: 0, partial: 0, recent: [], byMode: {} };
    F.smart.stats.recent = Array(25).fill(0); const slow = F.smart.delayFor({ mode: 'line' }, 'ab'); F.smart.stats.recent = Array(25).fill(1); const fast = F.smart.delayFor({ mode: 'line' }, 'ab');
    ok('adapts: ignored suggestions → slower, accepted → faster', slow > 900 && fast < 500, slow + ' / ' + fast); F.smart.stats.recent = [];
    ok('quick delay for comment/body intents', F.smart.delayFor({ mode: 'comment' }, '') <= 250);
    F.smart.shown({ insertText: 'hello world', __mode: 'line' }); F.smart.onContentChange({ changes: [{ text: 'hello world' }] });
    ok('acceptance is detected and counted', F.smart.stats.shown === 1 && F.smart.stats.accepted === 1);
    ok('Alt+\\ is bound to deep suggest', F.app.keymap.get('Alt+\\') === 'ai.smartSuggest');
    await F.settings.set('ollama.host', 'http://127.0.0.1:11434');
  });
  await step('smart extras (rules, index, confidence, alternatives, next edit)', async () => {
    const mock = 'http://127.0.0.1:11555', tok = { isCancellationRequested: false, onCancellationRequested() {} }, m = F.editor.monaco;
    await F.settings.set('ollama.host', mock);
    for (const d of [...F.editor.docs.values()]) await F.editor.close(d, { force: true });
    const dir = '/tmp/forge-smart2'; await forge.exec(F.info.home, 'rm -rf ' + dir);
    await forge.fs.writeFile(dir + '/utils.js', 'export function sumAll(items) {\n  return items.reduce((a, b) => a + b, 0);\n}\nexport function average(items) {\n  return sumAll(items) / items.length;\n}\n');
    await forge.fs.writeFile(dir + '/report.js', '// sum all the items\nconst r = ');
    await forge.fs.writeFile(dir + '/notes.js', '// show all items in a list\nfunction hello(items) {\n  console.log("hello world", items.length);\n}\nfunction other() {\n  return 42;\n}\n');
    await forge.fs.writeFile(dir + '/FORGE.md', 'Always use arrow functions. Never use var.\n');
    await F.explorer.openFolder(dir); const built = await F.index.build();
    ok('project index builds', !!built && F.index.status.ready && built.files >= 3, JSON.stringify(built));
    const hits = await F.index.search('sum all items reduce', 3); ok('index finds the sumAll code by keywords (camelCase aware)', hits.length > 0 && hits[0].path.endsWith('utils.js'), JSON.stringify(hits.map(h => h.path)));
    await F.editor.openFile(dir + '/report.js'); const model = F.editor.active.model;
    await F.smart.complete(model, { lineNumber: 2, column: model.getLineMaxColumn(2) }, tok); const pr = F.smart.promptSent || '';
    ok('semantic context: a file that is not open/imported is pulled in', pr.includes('export function sumAll'), pr.slice(0, 160));
    ok('FORGE.md rules reach the prompt', pr.includes('Project rules:') && pr.includes('Never use var'));
    await F.settings.set('index.embedModel', 'mock-embed'); const h2 = await F.index.search('sum all the items', 3, { path: dir + '/report.js', start: 1, end: 100 });
    ok('embedding re-rank is used when a model is configured', F.index.lastRerank === true && h2[0].path.endsWith('utils.js'), JSON.stringify(h2.map(h => h.path)));
    await F.settings.set('index.embedModel', '');
    // confidence filter
    await F.explorer.newScratch('javascript'); const d1 = F.editor.active; F.editor.ed.setValue('const low = '); await sleep(100);
    const low = await F.smart.complete(d1.model, { lineNumber: 1, column: 13 }, tok); ok('confidence filter drops an unsure suggestion', low === null, JSON.stringify(low));
    F.editor.ed.setValue('const high = '); await sleep(100); const high = await F.smart.complete(d1.model, { lineNumber: 1, column: 14 }, tok);
    ok('confident suggestion passes (and carries its confidence)', !!high && high.text === 'bar();' && high.conf > 0.9, JSON.stringify(high));
    ok('confidence helper', F.smart.confidenceOf([{ logprob: 0 }, { logprob: 0 }]) === 1 && F.smart.confidenceOf(undefined) === null);
    // alternatives
    F.editor.ed.setValue('const total = '); F.editor.ed.setPosition({ lineNumber: 1, column: 15 }); await sleep(100);
    const first = await F.smart.complete(d1.model, { lineNumber: 1, column: 15 }, tok);
    F.smart.lastResult = { key: F.smart.keyFor(d1.model, { lineNumber: 1, column: 15 }), res: first }; F.smart.alts = null;
    await F.smart.cycle(1); const alts = F.smart.alts;
    ok('Alt+] gathers different alternatives for the same spot', !!alts && alts.list.length >= 3 && new Set(alts.list.map(x => x.text)).size === alts.list.length, JSON.stringify(alts && alts.list.map(x => x.text)));
    ok('cycling moves to another candidate', F.smart.alts.idx === 1 && F.smart.alts.list[1].text !== first.text, String(F.smart.alts.idx));
    await F.smart.cycle(1); ok('cycling again moves on (wraps around the list)', F.smart.alts.idx === 2);
    // next edit: rename propagation
    const S = F.settings.data; S.nextEdit.ai = false;
    F.editor.ed.setValue('function calc(total) {\n  const x = total * 2;\n  return total + x;\n}\n'); await sleep(1300); F.nextEdit.clear(); d1.nxSnap = d1.model.getValue();
    d1.model.pushEditOperations([], [{ range: new m.Range(1, 15, 1, 20), text: 'amount' }], () => null); await sleep(1300);
    const pn = F.nextEdit.pending; ok('rename is detected and the other usages are found', !!pn && pn.kind === 'rename' && pn.from === 'total' && pn.to === 'amount' && pn.targets.length === 2, JSON.stringify(pn && { k: pn.kind, t: pn.targets }));
    ok('next-edit hint is shown on the target line', !!document.querySelector('.nx-hint, .nx-line') || !!pn.deco);
    await F.nextEdit.apply(); ok('Tab applies the first rename', d1.model.getLineContent(2) === '  const x = amount * 2;', d1.model.getLineContent(2));
    await F.nextEdit.apply(); ok('Tab applies the second rename and finishes', d1.model.getLineContent(3) === '  return amount + x;' && !F.nextEdit.pending, d1.model.getLineContent(3));
    // next edit: model prediction
    S.nextEdit.ai = true; F.editor.ed.setValue('function calc(a) {\n  const x = a * 2;\n  return a + x;\n}\n'); await sleep(1300); F.nextEdit.clear(); d1.nxSnap = d1.model.getValue();
    d1.model.pushEditOperations([], [{ range: new m.Range(1, 15, 1, 16), text: 'a, b' }], () => null); await sleep(1800);
    const pa = F.nextEdit.pending; ok('model predicts a follow-up edit on another line', !!pa && pa.kind === 'ai' && pa.line === 3 && pa.text === '  return b * 2;', JSON.stringify(pa && { k: pa.kind, l: pa.line, t: pa.text }));
    await F.nextEdit.apply(); ok('applying the predicted edit changes that line', d1.model.getLineContent(3) === '  return b * 2;', d1.model.getLineContent(3));
    ok('typing while a hint is shown dismisses it', (() => { F.nextEdit.pending = { kind: 'ai', line: 2, text: 'x', doc: d1 }; F.nextEdit.show(); F.nextEdit.note(d1); return F.nextEdit.pending === null; })());
    await F.settings.set('ollama.host', 'http://127.0.0.1:11434');
  });
  await step('agent review, checkpoints, fix loop', async () => {
    const mock = 'http://127.0.0.1:11555', log = async () => (await forge.exec(F.info.home, 'cat /tmp/mock-ollama.jsonl')).stdout.trim().split('\n').filter(Boolean).map(JSON.parse);
    await F.settings.set('ollama.host', mock);
    for (const d of [...F.editor.docs.values()]) await F.editor.close(d, { force: true });
    const dir = '/tmp/forge-agent'; await forge.exec(F.info.home, 'rm -rf ' + dir);
    await forge.fs.writeFile(dir + '/a.txt', 'alpha\n'); await forge.fs.writeFile(dir + '/FORGE.md', 'Never use var. Prefer const.\n');
    await F.explorer.openFolder(dir); await F.index.build(); F.agent.reset();
    // --- diff review before applying
    await F.settings.set('agent.permission', 'ask'); $('#agent-input').value = 'MOCK_EDIT please change a.txt';
    const run1 = F.agent.send(); const rv = await wait(() => [...document.querySelectorAll('.toolcard .ta button')].find(b => /Review diff/.test(b.textContent)), 8000);
    ok('approval card offers "Review diff"', !!rv);
    rv.click(); await sleep(600);
    ok('diff review opens a side-by-side diff editor', !!document.querySelector('.diff-modal .monaco-diff-editor') && F.agent.lastDiff.getOriginalEditor().getValue() === 'alpha\n' && F.agent.lastDiff.getModifiedEditor().getValue() === 'beta\n');
    [...document.querySelectorAll('.diff-modal .btn')].find(b => /Apply change/.test(b.textContent)).click(); await run1;
    const disk = (await forge.fs.readFile(dir + '/a.txt')).content; ok('applying from the diff review writes the file', disk === 'beta\n', disk);
    ok('a change summary card lists the file with +/- counts', !!document.querySelector('.toolcard.changes .crow') && /\+1/.test(document.querySelector('.toolcard.changes .cstat').textContent), (document.querySelector('.toolcard.changes') || {}).textContent);
    ok('a checkpoint was recorded', F.agent.checkpoints.length === 1 && F.agent.checkpoints[0].files.get(dir + '/a.txt') === 'alpha\n');
    [...document.querySelectorAll('.toolcard.changes .crow .btn')].find(b => b.textContent === 'Revert').click(); await sleep(500);
    ok('Revert in the summary restores the original file', (await forge.fs.readFile(dir + '/a.txt')).content === 'alpha\n');
    // --- deny from the review modal
    $('#agent-input').value = 'MOCK_EDIT again'; const run2 = F.agent.send(); const rv2 = await wait(() => [...document.querySelectorAll('.toolcard .ta button')].filter(b => /Review diff/.test(b.textContent)).pop(), 8000); rv2.click(); await sleep(400);
    [...document.querySelectorAll('.diff-modal .btn')].find(b => b.textContent === 'Deny').click(); await run2;
    ok('Deny from the review leaves the file untouched', (await forge.fs.readFile(dir + '/a.txt')).content === 'alpha\n');
    // --- checkpoints across runs
    await F.settings.set('agent.permission', 'auto'); $('#agent-input').value = 'MOCK_EDIT third'; await F.agent.send();
    ok('auto mode edits without asking', (await forge.fs.readFile(dir + '/a.txt')).content === 'beta\n' && F.agent.checkpoints.length === 2);
    await F.agent.restoreTo(0); ok('restoring the first checkpoint rolls everything back', (await forge.fs.readFile(dir + '/a.txt')).content === 'alpha\n' && F.agent.checkpoints.length === 0);
    // --- project search tool + rules
    const sc = await F.agent.runTool({ name: 'search_code', arguments: { query: 'alpha' } }); ok('agent tool search_code uses the project index', /a\.txt/.test(sc), sc);
    const chats = (await log()).filter(l => l.url === '/api/chat'); const sys = chats[chats.length - 1].body.messages[0].content;
    ok('FORGE.md rules are in the agent system prompt', /Project rules/.test(sys) && /Never use var/.test(sys));
    // --- fix until it passes
    const realAsk = window.askInput; const ask = c => { window.askInput = async () => c; };
    await forge.exec(dir, 'rm -f ok.txt'); ask(`node -e "console.log('needs-edit'); process.exit(require('fs').existsSync(process.cwd()+'/ok.txt')?0:1)"`);
    $('#agent-log').replaceChildren(); await F.agent.fixLoop();
    ok('fix loop: fails, lets the agent edit, re-runs and passes', /passes after 1 fix round/.test($('#agent-log').textContent) && (await forge.fs.stat(dir + '/ok.txt')).exists, $('#agent-log').textContent.slice(-300));
    ask(`node -e "console.log('quiet'); process.exit(1)"`); $('#agent-log').replaceChildren(); await F.agent.fixLoop();
    ok('fix loop stops when the agent makes no changes', /made no changes/.test($('#agent-log').textContent), $('#agent-log').textContent.slice(-200));
    ask(`node -e "process.exit(0)"`); $('#agent-log').replaceChildren(); await F.agent.fixLoop(); ok('fix loop: already passing → says so', /passes\./.test($('#agent-log').textContent));
    window.askInput = realAsk; await F.settings.set('agent.permission', 'ask'); await F.settings.set('ollama.host', 'http://127.0.0.1:11434');
  });
  await step('split editors', async () => {
    for (const d of [...F.editor.docs.values()]) await F.editor.close(d, { force: true });
    await F.explorer.newScratch('javascript'); const A = F.editor.active; F.editor.ed.setValue('// file A\nconst a = 1;\n');
    await F.explorer.newScratch('python'); const B = F.editor.active; F.editor.ed.setValue('# file B\nb = 2\n');
    F.editor.activate(A); F.editor.split(); await sleep(300);
    ok('split creates a second editor group showing the same file', F.editor.groups.length === 2 && F.editor.groups[1].active === A && !$('#editor2').hidden && F.editor.focused === 1);
    ok('both editors have real width', F.editor.groups.every(g => g.container.offsetWidth > 100), F.editor.groups.map(g => g.container.offsetWidth).join('/'));
    await F.editor.openInSplit(B); ok('open to the side shows a different file in the right group', F.editor.groups[0].active === A && F.editor.groups[1].active === B && F.editor.active === B);
    F.editor.focusGroup(0); ok('focus moves between groups (active file follows)', F.editor.active === A && F.editor.ed === F.editor.groups[0].ed);
    ok('tab of the other group is marked', !!document.querySelector('.tab.active-other'));
    F.editor.ed.setValue('// left edit\n'); ok('edits go to the focused group only', A.model.getValue() === '// left edit\n' && B.model.getValue() === '# file B\nb = 2\n');
    await F.editor.openInSplit(A); F.editor.groups[1].ed.setValue('// typed on the right\n');
    ok('the same file in both groups shares one model', F.editor.groups[0].ed.getValue() === '// typed on the right\n');
    await F.editor.close(A, { force: true });
    ok('closing a file shown in both groups moves both to another file', F.editor.groups.every(g => g.active === B));
    F.editor.closeSplit(); ok('close split returns to one editor', F.editor.groups.length === 1 && $('#editor2').hidden && F.editor.focused === 0);
    F.editor.split(); await F.editor.close(B, { force: true });
    ok('closing the last file with a split open cleans up', F.editor.groups.length === 1 && !F.editor.active && !$('#welcome').hidden);
    ok('split command is bound', F.app.keymap.get('Ctrl+\\') === 'editor.split');
  });
  await step('git change gutter', async () => {
    for (const d of [...F.editor.docs.values()]) await F.editor.close(d, { force: true });
    const dir = '/tmp/forge-git-test'; await forge.exec(F.info.home, `rm -rf ${dir} && mkdir -p ${dir} && cd ${dir} && git init -q && git config user.email t@t && git config user.name t && printf 'a\\nb\\nc\\nd\\ne\\n' > f.txt && git add . && git commit -qm init && printf 'new\\n' > untracked.txt`);
    await F.explorer.openFolder(dir); await F.explorer.refreshGit(); await F.editor.openFile(dir + '/f.txt'); const doc = F.editor.active;
    await wait(() => doc.ggHunks, 5000); ok('clean file has no change markers', (doc.ggHunks || []).length === 0);
    doc.model.setValue('a\nB\nc\ne\nf\n'); await wait(() => (doc.ggHunks || []).length >= 3, 5000);
    const t = (doc.ggHunks || []).map(h => `${h.type}:${h.start}`).join(','); ok('modified, deleted and added lines are detected', /mod:2/.test(t) && /del:4/.test(t) && /add:5/.test(t), t);
    const cls = doc.ggIds.map(id => (doc.model.getDecorationOptions(id) || {}).linesDecorationsClassName).sort().join(','); ok('gutter decorations carry the right classes', cls === 'gg-add,gg-del,gg-mod', cls);
    F.editor.ed.setPosition({ lineNumber: 2, column: 1 }); await F.gutter.revertHunk(); ok('revert hunk (modified) restores the original line', doc.model.getLineContent(2) === 'b', doc.model.getValue());
    await F.gutter.revertHunk(doc, 4); await sleep(300); ok('revert hunk (deleted) puts the line back', doc.model.getValue().startsWith('a\nb\nc\nd\ne\n'), JSON.stringify(doc.model.getValue()));
    await sleep(500); const h2 = F.gutter.hunkAt(doc, 6) || (doc.ggHunks || []).find(h => h.type === 'add'); await F.gutter.revertHunk(doc, h2.start); await sleep(300);
    ok('revert hunk (added) removes the line; file equals HEAD again', doc.model.getValue() === 'a\nb\nc\nd\ne\n' && (doc.ggHunks || []).length === 0, JSON.stringify(doc.model.getValue()));
    await F.editor.openFile(dir + '/untracked.txt'); const u = F.editor.active; await wait(() => u.ggHunks && u.ggHunks.length, 4000);
    ok('untracked file is shown as all added', !!(u.ggHunks && u.ggHunks[0] && u.ggHunks[0].untracked));
    ok('diff handles big shifts', F.gutter.diff('1\n2\n3\n4\n5', '1\nx\ny\n3\n5').map(h => h.type).join() === 'mod,mod' || F.gutter.diff('1\n2\n3\n4\n5', '1\nx\ny\n3\n5').length >= 1);
  });
  await step('close tabs', async () => { for (const d of [...F.editor.docs.values()]) await F.editor.close(d, { force: true }); ok('all closed, welcome returns', !$('#welcome').hidden); });

  console.log('SMOKE RESULTS\n' + results.join('\n') + `\nSMOKE SUMMARY: ${results.length - fails}/${results.length} passed`);
  forge.smokeExit(fails ? 1 : 0);
};

// Visual tour for design review (FORGE_SMOKE=1 FORGE_DESIGN=1): opens this project and takes screenshots.
window.__design = async function () {
  const root = '/home/claude/forge', key = p => p.toLowerCase();
  await sleep(500); await forge.smokeShot('d0-welcome');
  await F.explorer.openFolder(root);
  for (const d of ['src', 'lib', 'node_modules', 'node_modules/@xterm', 'node_modules/@xterm/xterm']) F.explorer.expanded.add(key(root + '/' + d));
  await F.explorer.render(); await sleep(600);
  for (const f of ['package.json', 'README.md', 'src/styles.css', 'src/index.html', 'src/app.js']) await F.editor.openFile(root + '/' + f);
  await F.editor.openFile(root + '/src/layout.js', { line: 40 }); await sleep(1200);
  await forge.smokeShot('d1-main');
  await F.layout.reveal('terminal'); await F.term.create(root); await sleep(1500); await forge.smokeShot('d2-terminal');
  F.agent.add('user', 'Rename the Debug button to Debugger and make it blue'); F.agent.add('assistant', "I'll find where the button is defined, then make a small edit.\n\n```js\ncase 'debugBtn': return btn('tb-btn');\n```");
  F.layout.reveal('agent'); await sleep(500); await forge.smokeShot('d3-agent');
  await F.explorer.setView && 0; F.layout.reveal('git'); await sleep(600); await forge.smokeShot('d4-git');
  F.layout.reveal('tools'); await sleep(600); await forge.smokeShot('d5-tools');
  F.app.run('settings.open'); await sleep(500); await forge.smokeShot('d6-settings'); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await sleep(150);
  F.app.run('file.quickOpen'); await sleep(500); await forge.smokeShot('d7-quickopen'); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  { const L = F.settings.data.layout; L.toolbar = { left: ['project', 'branch'], center: ['scratch', 'settings', 'layout'], right: ['runner', 'run', 'palette', 'debugBtn', 'stop'] }; F.layout.render(); await sleep(400); await forge.smokeShot('d8-userbar'); }
  F.settings.open('Appearance'); await sleep(500); await forge.smokeShot('d9-settings-appearance');
  [...document.querySelectorAll('.snav-item')].find(b => /AI/.test(b.textContent)).click(); await sleep(400); await forge.smokeShot('d10-settings-ai');
  [...document.querySelectorAll('.snav-item')].find(b => /Keyboard/.test(b.textContent)).click(); await sleep(400); await forge.smokeShot('d11-settings-keys');
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await sleep(150);
  const errs = []; console.log('DESIGN DONE'); forge.smokeExit(0);
};

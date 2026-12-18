// Monaco setup, themes, documents/tabs, popup autocomplete. (AI ghost text: smart.js)
F.editor = { monaco: null, docs: new Map(), groups: [], focused: 0 };
// `ed` and `active` always refer to the focused editor group, so the rest of the app does not need to know about splits
Object.defineProperty(F.editor, 'ed', { get() { const g = F.editor.groups[F.editor.focused]; return g ? g.ed : null; }, configurable: true });
Object.defineProperty(F.editor, 'active', { get() { const g = F.editor.groups[F.editor.focused]; return g ? g.active : null; }, set(v) { const g = F.editor.groups[F.editor.focused]; if (g) g.active = v; }, configurable: true });

const dkey = p => p.replace(/\\/g, '/').toLowerCase();
const NODE_DECL = 'declare const require: any; declare const module: any; declare const exports: any; declare const process: any; declare const __dirname: string; declare const __filename: string; declare const Buffer: any;';

F.editor.init = () => new Promise(resolve => {
  const base = new URL('../node_modules/monaco-editor/min/', location.href).href.replace(/\/$/, '');
  window.require.config({ paths: { vs: base + '/vs' } });
  window.MonacoEnvironment = { getWorkerUrl: () => 'data:text/javascript;charset=utf-8,' + encodeURIComponent(`self.MonacoEnvironment={baseUrl:'${base}/'};importScripts('${base}/vs/base/worker/workerMain.js');`) };
  window.require(['vs/editor/editor.main'], async () => {
    await Promise.all(["400 14px 'JetBrains Mono'", "italic 400 14px 'JetBrains Mono'", "700 14px 'JetBrains Mono'", "400 13px 'Inter Variable'"].map(f => document.fonts.load(f).catch(() => {})));
    const m = F.editor.monaco = window.monaco;
    defineThemes(m);
    setupLanguages(m);
    F.lsp.register(m);
    F.editor.groups.push(F.editor.makeEditor($('#editor')));
    F.editor.initSplitResizer();
    m.editor.onDidChangeMarkers(() => F.editor.updateProblems());
    window.addEventListener('focus', () => F.editor.checkExternal());
    document.fonts.ready.then(() => m.editor.remeasureFonts());
    resolve();
  });
});

F.editor.makeEditor = container => {
  const m = F.editor.monaco, ed = m.editor.create(container, { model: null, theme: F.settings.data.theme, ...F.editor.options() }), g = { ed, active: null, container };
  F.debug.hookEditor(ed); F.nextEdit.hookEditor(ed); F.gutter.hookEditor(ed);
  ed.onDidChangeCursorPosition(() => { if (F.editor.ed === ed) updateStatus(); });
  ed.onDidChangeModel(() => { if (F.editor.ed === ed) updateStatus(); });
  ed.onDidChangeCursorSelection(() => F.editor.ed === ed && F.agent && F.agent.updateContextChip());
  ed.onDidFocusEditorText(() => { const i = F.editor.groups.indexOf(g); if (i >= 0 && i !== F.editor.focused) { F.editor.focused = i; F.editor.renderTabs(); F.app.onActiveChanged(); } });
  return g;
};

// ---- split view (a second editor group to the right; tabs are shared) ----
F.editor.split = () => {
  if (F.editor.groups.length > 1) return F.editor.focusGroup(1 - F.editor.focused);   // already split: jump to the other side
  $('#editor2').hidden = false; $('#split-rz').hidden = false;
  const g = F.editor.makeEditor($('#editor2')), cur = F.editor.groups[0].active; F.editor.groups.push(g);
  if (cur) { g.active = cur; g.ed.setModel(cur.model); const vs = F.editor.groups[0].ed.saveViewState(); vs && g.ed.restoreViewState(vs); }
  F.editor.focusGroup(1); F.editor.layout();
};
F.editor.closeSplit = () => {
  if (F.editor.groups.length < 2) return;
  const g = F.editor.groups.pop(); try { g.ed.dispose(); } catch { /* ignore */ }
  $('#editor2').hidden = true; $('#split-rz').hidden = true; $('#editor2').replaceChildren(); F.editor.focusGroup(0); F.editor.layout();
};
F.editor.focusGroup = i => { F.editor.focused = i; const g = F.editor.groups[i]; if (g) g.ed.focus(); F.editor.renderTabs(); F.app.onActiveChanged(); };
F.editor.openInSplit = async doc => {
  if (typeof doc === 'string') doc = await F.editor.openFile(doc); if (!doc) return;
  if (F.editor.groups.length < 2) F.editor.split();
  const g = F.editor.groups[1]; g.active = doc; g.ed.setModel(doc.model); F.editor.focusGroup(1);
};
F.editor.initSplitResizer = () => $('#split-rz').addEventListener('mousedown', e => {
  e.preventDefault(); const wrap = $('#editors'), e2 = $('#editor2'); document.body.style.userSelect = 'none';
  const mv = ev => { const r = wrap.getBoundingClientRect(), w = Math.max(160, Math.min(r.width - 160, r.right - ev.clientX)); e2.style.flex = `0 0 ${w}px`; F.editor.layout(); };
  const up = () => { document.body.style.userSelect = ''; window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); };
  window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up);
});

F.editor.options = () => {
  const s = F.settings.data, ac = s.autocomplete, manual = ac.suggestMode === 'manual';
  return {
    fontFamily: s.fontFamily, fontSize: s.fontSize, fontLigatures: s.fontLigatures, minimap: { enabled: s.minimap }, wordWrap: s.wordWrap, tabSize: s.tabSize, lineNumbers: s.lineNumbers, renderWhitespace: s.renderWhitespace, cursorStyle: s.cursorStyle, cursorBlinking: s.cursorBlinking,
    glyphMargin: true, automaticLayout: true, smoothScrolling: true, cursorSmoothCaretAnimation: s.smoothCursor ? 'on' : 'off', bracketPairColorization: { enabled: s.bracketColors },
    guides: { indentation: true }, scrollBeyondLastLine: false, padding: { top: 8 }, fixedOverflowWidgets: true, stickyScroll: { enabled: s.stickyScroll },
    renderLineHighlight: 'line', linkedEditing: true, mouseWheelZoom: true,
    // quiet suggestions: no popups inside comments/strings, short delay, Tab belongs to ghost text
    quickSuggestions: manual ? false : { other: true, comments: false, strings: false }, quickSuggestionsDelay: 120,
    suggestOnTriggerCharacters: !manual, acceptSuggestionOnEnter: 'smart', tabCompletion: 'off', wordBasedSuggestions: 'allDocuments',
    suggest: { showWords: true, preview: false, showIcons: true, localityBonus: true, insertMode: 'replace', filterGraceful: true },
    inlineSuggest: { enabled: true, showToolbar: 'onHover' },
  };
};
F.editor.applyOptions = () => { for (const g of F.editor.groups) g.ed.updateOptions(F.editor.options()); };
F.editor.layout = () => { for (const g of F.editor.groups) g.ed.layout(); };

function defineThemes(m) {
  const common = { 'editorWidget.background': '', 'editorSuggestWidget.background': '' };
  const mk = (name, base, c, r) => m.editor.defineTheme(name, { base, inherit: true, rules: r, colors: c });
  mk('forge-dark', 'vs-dark', {
    'editor.background': '#1e1f22', 'editor.foreground': '#bcbec4', 'editorLineNumber.foreground': '#4b5059', 'editorLineNumber.activeForeground': '#a1a3ab',
    'editor.lineHighlightBackground': '#26282e', 'editor.selectionBackground': '#214283', 'editorCursor.foreground': '#ced0d6',
    'editorIndentGuide.background1': '#2f3136', 'editorWidget.background': '#2b2d30', 'editorSuggestWidget.background': '#2b2d30',
    'editorSuggestWidget.selectedBackground': '#2e436e', 'editorSuggestWidget.border': '#393b40', 'editorHoverWidget.background': '#2b2d30', 'editorGutter.background': '#1e1f22',
    'minimap.background': '#1e1f22', 'editorStickyScroll.background': '#1e1f22',
  }, [
    { token: 'keyword', foreground: 'CF8E6D' }, { token: 'string', foreground: '6AAB73' }, { token: 'number', foreground: '2AACB8' },
    { token: 'comment', foreground: '7A7E85', fontStyle: 'italic' }, { token: 'type', foreground: '16BAAC' }, { token: 'tag', foreground: 'D5B778' },
    { token: 'attribute.name', foreground: 'BCBEC4' }, { token: 'attribute.value', foreground: '6AAB73' }, { token: 'delimiter', foreground: 'BCBEC4' },
    { token: 'metatag', foreground: 'D5B778' }, { token: 'regexp', foreground: '42C3D4' },
  ]);
  mk('forge-black', 'vs-dark', {
    'editor.background': '#050506', 'editor.foreground': '#bcbec4', 'editorLineNumber.foreground': '#44474f', 'editorLineNumber.activeForeground': '#a1a3ab', 'editor.lineHighlightBackground': '#0e0f12', 'editor.selectionBackground': '#1d3566', 'editorCursor.foreground': '#ced0d6',
    'editorIndentGuide.background1': '#1a1b1e', 'editorWidget.background': '#0c0c0e', 'editorSuggestWidget.background': '#0c0c0e', 'editorSuggestWidget.selectedBackground': '#1d3566', 'editorSuggestWidget.border': '#25262a', 'editorHoverWidget.background': '#0c0c0e', 'editorGutter.background': '#050506', 'minimap.background': '#050506', 'editorStickyScroll.background': '#050506',
  }, [
    { token: 'keyword', foreground: 'CF8E6D' }, { token: 'string', foreground: '6AAB73' }, { token: 'number', foreground: '2AACB8' }, { token: 'comment', foreground: '7A7E85', fontStyle: 'italic' }, { token: 'type', foreground: '16BAAC' }, { token: 'tag', foreground: 'D5B778' },
    { token: 'attribute.name', foreground: 'BCBEC4' }, { token: 'attribute.value', foreground: '6AAB73' }, { token: 'delimiter', foreground: 'BCBEC4' }, { token: 'metatag', foreground: 'D5B778' }, { token: 'regexp', foreground: '42C3D4' },
  ]);
  mk('forge-darcula', 'vs-dark', {
    'editor.background': '#2b2b2b', 'editor.foreground': '#a9b7c6', 'editorLineNumber.foreground': '#606366', 'editor.lineHighlightBackground': '#323232',
    'editor.selectionBackground': '#214283', 'editorWidget.background': '#3c3f41', 'editorSuggestWidget.background': '#3c3f41', 'editorSuggestWidget.selectedBackground': '#4b6eaf', 'editorGutter.background': '#313335',
  }, [
    { token: 'keyword', foreground: 'CC7832' }, { token: 'string', foreground: '6A8759' }, { token: 'number', foreground: '6897BB' },
    { token: 'comment', foreground: '808080', fontStyle: 'italic' }, { token: 'type', foreground: 'A9B7C6' }, { token: 'tag', foreground: 'E8BF6A' },
    { token: 'attribute.name', foreground: 'BABABA' }, { token: 'attribute.value', foreground: 'A5C261' },
  ]);
  mk('forge-light', 'vs', {
    'editor.background': '#ffffff', 'editor.foreground': '#080808', 'editorLineNumber.foreground': '#aeb3c2', 'editorLineNumber.activeForeground': '#4b4d54',
    'editor.lineHighlightBackground': '#fcfaed', 'editor.selectionBackground': '#a6d2ff', 'editorWidget.background': '#f7f8fa', 'editorSuggestWidget.background': '#f7f8fa', 'editorSuggestWidget.selectedBackground': '#d4e2ff',
  }, [
    { token: 'keyword', foreground: '0033B3' }, { token: 'string', foreground: '067D17' }, { token: 'number', foreground: '1750EB' },
    { token: 'comment', foreground: '8C8C8C', fontStyle: 'italic' }, { token: 'type', foreground: '008080' }, { token: 'tag', foreground: '0033B3' },
  ]);
}

function setupLanguages(m) {
  const ts = m.languages.typescript;
  const opts = { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, allowNonTsExtensions: true, allowJs: true, checkJs: false, moduleResolution: ts.ModuleResolutionKind.NodeJs, noEmit: true, lib: ['esnext', 'dom'], jsx: ts.JsxEmit.Preserve };
  ts.javascriptDefaults.setCompilerOptions(opts);
  ts.typescriptDefaults.setCompilerOptions(opts);
  ts.javascriptDefaults.setDiagnosticsOptions({ noSemanticValidation: true, noSyntaxValidation: false });  // quiet by default
  ts.javascriptDefaults.addExtraLib(NODE_DECL, 'ts:forge-node.d.ts');
  ts.typescriptDefaults.addExtraLib(NODE_DECL, 'ts:forge-node.d.ts');

  // snippets + keywords for languages Monaco has no completion engine for
  for (const l of window.LANGS) {
    if (!l.snippets && !l.keywords) continue;
    m.languages.registerCompletionItemProvider(l.monaco, {
      triggerCharacters: l.stdMembers ? [':'] : undefined,
      provideCompletionItems(model, pos) {
        const w = model.getWordUntilPosition(pos), whole = model.getWordAtPosition(pos);
        // replace the whole word (also the part after the cursor), not just what is left of the cursor
        const range = new m.Range(pos.lineNumber, w.startColumn, pos.lineNumber, whole ? Math.max(whole.endColumn, w.endColumn) : w.endColumn);
        const line = model.getLineContent(pos.lineNumber), before = line.slice(0, w.startColumn - 1);
        const K = m.languages.CompletionItemKind, out = [];
        if (l.stdMembers && /std::$/.test(before)) {
          for (const k of l.stdMembers) out.push({ label: k, kind: K.Class, insertText: k, range, sortText: '0' + k });
          return { suggestions: out };
        }
        if (/::$|\.$|->$/.test(before)) return { suggestions: [] };   // member access: leave it to word completion
        for (const [label, body] of l.snippets || []) out.push({ label, kind: K.Snippet, insertText: body, insertTextRules: m.languages.CompletionItemInsertTextRule.InsertAsSnippet, detail: 'snippet', range, sortText: '0' + label });
        for (const k of (F.lsp.active(l.id) ? [] : l.keywords || [])) out.push({ label: k, kind: K.Keyword, insertText: k, range, sortText: '1' + k });
        return { suggestions: out };
      },
    });
  }

  // AI ghost text, deep suggest and AI quick fixes live in smart.js
  F.smart.register(m);
}

// Fit a model completion to the text that already follows the cursor:
//  - inside a word, the suggestion must continue that word (and replaces the rest of it)
//  - closers/text the model repeats from the end of the line are dropped
window.fitCompletion = function (text, after) {
  const rest = (after.match(/^[\w$]+/) || [''])[0];
  let replaceLen = 0;
  if (rest) { if (!text.startsWith(rest) || text.length <= rest.length) return null; replaceLen = rest.length; }
  const tail = after.slice(replaceLen);
  for (let k = Math.min(text.length, tail.length); k > 0; k--) {
    const t = tail.slice(0, k);
    if (t.trim() && text.endsWith(t)) { text = text.slice(0, -k); break; }
  }
  text = text.replace(/\s+$/, '');
  if (!text.trim() || (rest && text.length <= rest.length)) return null;
  return { text, replaceLen };
};

// ---------- documents & tabs ----------
function guessLang(path) {
  const l = window.langByExt(P.ext(path));
  if (l) return l.monaco;
  const ext = '.' + P.ext(path), name = P.basename(path).toLowerCase();
  const found = F.editor.monaco.languages.getLanguages().find(x => (x.extensions || []).includes(ext) || (x.filenames || []).map(f => f.toLowerCase()).includes(name));
  return found ? found.id : 'plaintext';
}

F.editor.getDoc = path => F.editor.docs.get(dkey(path));

F.editor.openFile = async (path, opts = {}) => {
  let doc = F.editor.getDoc(path);
  if (!doc) {
    const r = await forge.fs.readFile(path);
    if (r.error) return toast('Cannot open: ' + r.error, 'error');
    if (r.binary) return toast('Binary file – not opened');
    const m = F.editor.monaco;
    const model = m.editor.createModel(r.content, guessLang(path), m.Uri.file(path));
    doc = { path, model, mtime: r.mtime, savedVer: model.getAlternativeVersionId(), dirty: false, viewStates: {} };
    const autosave = debounce(() => { if (doc.dirty && F.settings.data.autoSave === 'afterDelay') F.editor.save(doc); }, F.settings.data.autoSaveDelayMs);
    model.onDidChangeContent(e => {
      F.smart.noteEdit(doc, e); F.smart.onContentChange(e); F.nextEdit.note(doc); F.gutter.schedule(doc);
      const dirty = model.getAlternativeVersionId() !== doc.savedVer;
      if (dirty !== doc.dirty) { doc.dirty = dirty; F.editor.renderTabs(); }
      F.preview && F.preview.onDocChange(doc);
      autosave();
    });
    F.editor.docs.set(dkey(path), doc);
    F.debug.restore(doc); F.gutter.update(doc);
    F.lsp.attach(doc);
  }
  F.editor.activate(doc);
  if (opts.line) F.editor.goto(opts.line, opts.col || 1);
  return doc;
};

F.editor.showIn = (i, doc) => {            // put a document into a group without touching focus or the tab bar
  const g = F.editor.groups[i]; if (!g) return;
  if (g.active && g.active !== doc) g.active.viewStates[i] = g.ed.saveViewState();
  g.active = doc; g.ed.setModel(doc.model); const vs = doc.viewStates[i]; if (vs) g.ed.restoreViewState(vs);
};
F.editor.activate = doc => {
  F.editor.showIn(F.editor.focused, doc);
  F.editor.ed.focus();
  $('#welcome').hidden = true;
  F.editor.renderTabs();
  F.app.onActiveChanged();
};
F.editor.goto = (line, col = 1) => { const ed = F.editor.ed; ed.revealLineInCenter(line); ed.setPosition({ lineNumber: line, column: col }); ed.focus(); };

F.editor.renderTabs = () => {
  const bar = $('#tabs'); bar.innerHTML = '';
  for (const doc of F.editor.docs.values()) {
    const tab = el('div', { class: 'tab' + (doc === F.editor.active ? ' active' : '') + (F.editor.groups.some((g, i) => i !== F.editor.focused && g.active === doc) ? ' active-other' : '') + (doc.dirty ? ' dirty' : ''), title: doc.path, onclick: () => F.editor.activate(doc),
      onauxclick: e => { if (e.button === 1) F.editor.close(doc); },
      oncontextmenu: e => { e.preventDefault(); contextMenu(e.clientX, e.clientY, [
        { label: 'Close', run: () => F.editor.close(doc) }, { label: 'Open to the side', run: () => F.editor.openInSplit(doc) }, { label: 'Close others', run: () => F.editor.closeOthers(doc) }, '-',
        { label: 'Copy path', run: () => navigator.clipboard.writeText(doc.path) }, { label: 'Reveal in file manager', run: () => forge.fs.reveal(doc.path) }]); } },
      el('span', { class: 'tab-ico', html: F.fileIcon(P.basename(doc.path)) }), el('span', { class: 'tab-name', text: P.basename(doc.path) }), el('span', { class: 'dot' }), el('span', { class: 'x', html: F.ui('close'), onclick: e => { e.stopPropagation(); F.editor.close(doc); } }));
    tab.draggable = true;
    tab.addEventListener('dragstart', e => { F.editor.dragDoc = doc; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/forge-tab', doc.path); });
    tab.addEventListener('dragover', e => { if (F.editor.dragDoc) { e.preventDefault(); tab.classList.add('drop-before'); } });
    tab.addEventListener('dragleave', () => tab.classList.remove('drop-before'));
    tab.addEventListener('drop', e => { e.preventDefault(); tab.classList.remove('drop-before'); F.editor.moveDoc(F.editor.dragDoc, doc); F.editor.dragDoc = null; });
    bar.append(tab);
    if (doc === F.editor.active) setTimeout(() => tab.scrollIntoView({ block: 'nearest', inline: 'nearest' }), 0);
  }
  if (!F.editor.docs.size) { $('#welcome').hidden = false; F.app.renderWelcome(); }
  F.editor.renderCrumbs();
};

// drag a tab onto another tab to reorder
F.editor.moveDoc = (from, before) => {
  if (!from || !before || from === before) return;
  const list = [...F.editor.docs.values()].filter(d => d !== from); list.splice(list.indexOf(before), 0, from);
  F.editor.docs = new Map(list.map(d => [dkey(d.path), d])); F.editor.renderTabs();
};

// path bar under the tabs
F.editor.renderCrumbs = () => {
  const bar = $('#crumbs'), d = F.editor.active; bar.hidden = !d; if (!d) return;
  const root = F.explorer.root && P.inside(d.path, F.explorer.root) ? F.explorer.root : F.explorer.scratchRoot && P.inside(d.path, F.explorer.scratchRoot) ? F.explorer.scratchRoot : null;
  const rel = root ? P.rel(d.path, root) : d.path.replace(/\\/g, '/'), parts = rel.split('/').filter(Boolean), shown = parts.length > 5 ? ['…', ...parts.slice(-4)] : parts;
  bar.replaceChildren();
  const sep = () => el('span', { class: 'sep', html: F.ui('chevronRight') });
  if (root) bar.append(el('span', { class: 'crumb root' }, el('span', { class: 'ico', html: F.fileIcon(P.basename(root), { dir: true, open: true }) }), el('span', { text: P.basename(root) })), sep());
  shown.forEach((seg, i) => { const last = i === shown.length - 1; bar.append(el('span', { class: 'crumb' + (last ? ' last' : '') }, el('span', { class: 'ico', html: F.fileIcon(seg, { dir: !last, open: !last }) }), el('span', { text: seg }))); if (!last) bar.append(sep()); });
};

function choice(title, text, labels) {
  return new Promise(resolve => {
    let done = false;
    const btns = labels.map((l, i) => el('button', { class: 'btn' + (i === 0 ? '' : ' ghost'), text: l, onclick: () => { done = true; close(); resolve(i); } }));
    const modal = el('div', { class: 'modal', style: { width: '440px' } }, el('div', { class: 'mh', text: title }), el('div', { class: 'mb', text }), el('div', { class: 'mf' }, btns.reverse()));
    const close = openOverlay(modal, { onClose: () => { if (!done) resolve(-1); } });
  });
}

F.editor.close = async (doc, { force } = {}) => {
  if (doc.dirty && !force) {
    const c = await choice('Unsaved changes', `Save changes to ${P.basename(doc.path)}?`, ['Save', 'Discard', 'Cancel']);
    if (c === 0) await F.editor.save(doc); else if (c !== 1) return false;
  }
  const keys = [...F.editor.docs.keys()], at = keys.indexOf(dkey(doc.path)), shownIn = F.editor.groups.map((g, i) => (g.active === doc ? i : -1)).filter(i => i >= 0);
  F.editor.docs.delete(dkey(doc.path));
  forge.preview.clear(doc.path); F.lsp.detach(doc); F.debug.remember(doc); F.nextEdit.clear();
  const rest = [...F.editor.docs.values()];
  for (const i of shownIn.reverse()) {
    const g = F.editor.groups[i]; if (!g) continue; g.active = null;
    if (rest.length) F.editor.showIn(i, rest[Math.min(at, rest.length - 1)]);
    else if (i > 0) F.editor.closeSplit(); else g.ed.setModel(null);
  }
  F.editor.renderTabs(); F.app.onActiveChanged();
  doc.model.dispose();
  return true;
};
F.editor.closeOthers = async doc => { for (const d of [...F.editor.docs.values()]) if (d !== doc) if (!(await F.editor.close(d))) return; };
F.editor.closeAll = async () => { for (const d of [...F.editor.docs.values()]) if (!(await F.editor.close(d))) return false; return true; };

F.editor.save = async doc => {
  doc = doc || F.editor.active; if (!doc) return;
  const r = await forge.fs.writeFile(doc.path, doc.model.getValue());
  if (r.error) return toast('Save failed: ' + r.error, 'error');
  doc.mtime = r.mtime; doc.savedVer = doc.model.getAlternativeVersionId(); doc.dirty = false; F.lsp.save(doc); F.index.update(doc.path);
  F.editor.renderTabs(); forge.preview.clear(doc.path); F.preview && F.preview.reloadSoon();
  if (P.same(doc.path, F.info.settingsFile)) F.settings.reload();
  F.explorer && F.explorer.refreshGit();
};
F.editor.saveAll = async () => { for (const d of F.editor.docs.values()) if (d.dirty) await F.editor.save(d); };

// A file changed on disk (agent, terminal, git…). Reload clean buffers, warn about dirty ones.
F.editor.applyExternal = async (path, knownContent) => {
  const doc = F.editor.getDoc(path); if (!doc) return;
  let content = knownContent;
  if (content == null) { const r = await forge.fs.readFile(path); if (r.error || r.binary) return; content = r.content; doc.mtime = r.mtime; }
  if (content === doc.model.getValue()) return;
  doc.model.pushEditOperations([], [{ range: doc.model.getFullModelRange(), text: content }], () => null);
  doc.savedVer = doc.model.getAlternativeVersionId(); doc.dirty = false; F.editor.renderTabs();
};
F.editor.checkExternal = async () => {
  for (const doc of F.editor.docs.values()) {
    const st = await forge.fs.stat(doc.path);
    if (!st.exists || st.mtime === doc.mtime) continue;
    if (!doc.dirty) { await F.editor.applyExternal(doc.path); doc.mtime = st.mtime; }
    else if (!doc.warned) { doc.warned = true; toast(`${P.basename(doc.path)} changed on disk (you have unsaved edits)`); }
  }
};

function updateStatus() {
  const ed = F.editor.ed, pos = ed.getPosition(), model = ed.getModel();
  const lang = model ? F.editor.monaco.languages.getLanguages().find(l => l.id === model.getLanguageId()) : null;
  F.state.pos = pos && model ? `${pos.lineNumber}:${pos.column}` : '';
  F.state.lang = model ? (lang && lang.aliases ? lang.aliases[0] : model.getLanguageId()) : '';
  F.layout.refreshWidgets();
}

F.editor.updateProblems = () => {
  const m = F.editor.monaco, S = m.MarkerSeverity;
  const marks = m.editor.getModelMarkers({}).filter(x => x.resource.scheme === 'file').sort((a, b) => b.severity - a.severity);
  const errs = marks.filter(x => x.severity === S.Error).length, warns = marks.filter(x => x.severity === S.Warning).length;
  F.state.problems = { n: errs + warns, e: errs, w: warns, total: marks.length }; F.layout.refreshWidgets();
  const host = $('#problems-host'); host.innerHTML = '';
  if (!marks.length) host.append(el('div', { class: 'empty-note', text: 'No problems in open files.' }));
  for (const x of marks.slice(0, 300)) {
    const path = decodeURIComponent(x.resource.path).replace(/^\/([A-Za-z]:)/, '$1');
    const cls = x.severity === S.Error ? 'error' : x.severity === S.Warning ? 'warn' : 'info';
    host.append(el('div', { class: 'problem', onclick: () => F.editor.openFile(path, { line: x.startLineNumber, col: x.startColumn }) },
      el('span', { class: 'sev sev-' + cls, text: cls === 'error' ? '✕' : cls === 'warn' ? '⚠' : 'ℹ' }), el('span', { text: x.message }), el('span', { class: 'loc', text: `${P.basename(path)}:${x.startLineNumber}` })));
  }
};

// Language Server Protocol client glue: Monaco providers <-> language servers started by the main process.
// Gives real IntelliSense (completion, hover, signature help, go to definition, formatting, diagnostics)
// for C/C++ (clangd), Python (pyright, bundled), Go (gopls) and Rust (rust-analyzer).
F.lsp = {
  KEYS: { python: 'python', c: 'clangd', cpp: 'clangd', go: 'go', rust: 'rust' },
  NAMES: { python: 'pyright', clangd: 'clangd', go: 'gopls', rust: 'rust-analyzer' },
  servers: new Map(), starts: new Map(), status: {}, warned: {},

  keyFor(langId) { return F.lsp.KEYS[langId]; },
  active(langId) { const k = F.lsp.keyFor(langId); return !!k && F.lsp.status[k] === 'ready'; },
  setStatus(key, s) { F.lsp.status[key] = s; F.layout && F.layout.refreshWidgets(); },
  rootFor(path) {
    const ws = F.explorer.root, sc = F.explorer.scratchRoot;
    if (ws && P.inside(path, ws)) return ws; if (sc && P.inside(path, sc)) return sc; return P.dirname(path);
  },
  async ensure(key, root) {
    const k = key + '@' + root;
    if (!F.lsp.starts.has(k)) F.lsp.starts.set(k, (async () => {
      F.lsp.setStatus(key, 'starting');
      const r = await forge.lsp.start(key, root);
      if (r.error) {
        F.lsp.setStatus(key, r.missing ? 'missing' : 'off');
        if (!r.disabled && !F.lsp.warned[key]) { F.lsp.warned[key] = true; toast(r.error, 'error'); }
        return null;
      }
      const srv = { id: r.id, name: r.name, caps: r.caps || {} }; F.lsp.servers.set(r.id, srv); F.lsp.setStatus(key, 'ready'); return srv;
    })());
    return F.lsp.starts.get(k);
  },
  reset() { forge.lsp.stopAll(); F.lsp.servers.clear(); F.lsp.starts.clear(); F.lsp.status = {}; },

  // ---- document sync ----
  async attach(doc) {
    const langId = doc.model.getLanguageId(), key = F.lsp.keyFor(langId);
    if (!key || !F.settings.data.lsp.enabled) return;
    const srv = await F.lsp.ensure(key, F.lsp.rootFor(doc.path));
    if (!srv || F.editor.getDoc(doc.path) !== doc) return;
    const l = doc.lsp = { srv, key, uri: doc.model.uri.toString(), dirty: false, timer: null };
    forge.lsp.notify(srv.id, 'textDocument/didOpen', { textDocument: { uri: l.uri, languageId: langId, version: doc.model.getVersionId(), text: doc.model.getValue() } });
    l.sub = doc.model.onDidChangeContent(() => { l.dirty = true; clearTimeout(l.timer); l.timer = setTimeout(() => F.lsp.flush(doc), 150); });
  },
  flush(doc) {
    const l = doc.lsp; if (!l || !l.dirty) return; clearTimeout(l.timer); l.dirty = false;
    forge.lsp.notify(l.srv.id, 'textDocument/didChange', { textDocument: { uri: l.uri, version: doc.model.getVersionId() }, contentChanges: [{ text: doc.model.getValue() }] });
  },
  save(doc) { const l = doc.lsp; if (l) { F.lsp.flush(doc); forge.lsp.notify(l.srv.id, 'textDocument/didSave', { textDocument: { uri: l.uri }, text: doc.model.getValue() }); } },
  detach(doc) {
    const l = doc.lsp; if (!l) return;
    l.sub && l.sub.dispose(); clearTimeout(l.timer);
    forge.lsp.notify(l.srv.id, 'textDocument/didClose', { textDocument: { uri: l.uri } });
    F.editor.monaco.editor.setModelMarkers(doc.model, 'lsp', []); doc.lsp = null;
  },
  async req(doc, method, params) {
    const l = doc && doc.lsp; if (!l) return null;
    F.lsp.flush(doc);
    const r = await forge.lsp.request(l.srv.id, method, params);
    return r.error ? null : r.result;
  },

  // ---- raw helpers (also used by the self-test) ----
  pos: p => ({ line: p.lineNumber - 1, character: p.column - 1 }),
  async rawComplete(doc, p, ctx) {
    const ask = () => F.lsp.req(doc, 'textDocument/completion', { textDocument: { uri: doc.lsp.uri }, position: F.lsp.pos(p), ...(ctx ? { context: ctx } : {}) });
    let r = await ask();
    if (!r || (Array.isArray(r) ? !r.length : !(r.items || []).length)) { await sleep(500); r = await ask(); }   // servers are often still parsing right after a change
    return !r ? { items: [], incomplete: false } : Array.isArray(r) ? { items: r, incomplete: false } : { items: r.items || [], incomplete: !!r.isIncomplete };
  },
  async rawHover(doc, p) { return F.lsp.req(doc, 'textDocument/hover', { textDocument: { uri: doc.lsp.uri }, position: F.lsp.pos(p) }); },

  // ---- rename across files / find usages ----
  uriToPath(uri) { let p = decodeURIComponent(uri.replace(/^file:\/\//, '')); if (/^\/[A-Za-z]:/.test(p)) p = p.slice(1); return p; },
  async applyWorkspaceEdit(edit) {
    const m = F.editor.monaco, changes = {};
    for (const [u, l] of Object.entries((edit && edit.changes) || {})) changes[u] = (changes[u] || []).concat(l);
    for (const dc of (edit && edit.documentChanges) || []) if (dc.textDocument && dc.edits) changes[dc.textDocument.uri] = (changes[dc.textDocument.uri] || []).concat(dc.edits);
    let files = 0, edits = 0;
    for (const [uri, list] of Object.entries(changes)) {
      const path = F.lsp.uriToPath(uri), open = F.editor.getDoc(path);
      if (open) open.model.pushEditOperations([], list.map(e => ({ range: new m.Range(e.range.start.line + 1, e.range.start.character + 1, e.range.end.line + 1, e.range.end.character + 1), text: e.newText })), () => null);
      else {
        const r = await forge.fs.readFile(path); if (r.error || r.content == null) continue;
        const text = r.content, starts = [0]; for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
        const off = p => (starts[p.line] !== undefined ? starts[p.line] : text.length) + p.character; let out = text;
        for (const e of list.slice().sort((a, b) => off(b.range.start) - off(a.range.start))) out = out.slice(0, off(e.range.start)) + e.newText + out.slice(off(e.range.end));
        await forge.fs.writeFile(path, out);
      }
      files++; edits += list.length;
    }
    F.explorer.refreshGit(); return { files, edits };
  },
  async renameTo(doc, pos, newName) {
    F.lsp.flush(doc);
    const r = await forge.lsp.request(doc.lsp.srv.id, 'textDocument/rename', { textDocument: { uri: doc.lsp.uri }, position: F.lsp.pos(pos), newName });
    if (r.error || !r.result) return { error: r.error || 'The server could not rename this symbol' };
    return F.lsp.applyWorkspaceEdit(r.result);
  },
  async rename() {                // returns true when handled (the caller falls back to Monaco's own rename otherwise)
    const doc = F.editor.active; if (!doc || !doc.lsp) return false;
    const pos = F.editor.ed.getPosition(), w = doc.model.getWordAtPosition(pos); if (!w) return false;
    const name = await askInput('Rename symbol (all usages, across files)', w.word); if (!name || name === w.word) return true;
    const r = await F.lsp.renameTo(doc, pos, name);
    toast(r.error ? 'Rename failed: ' + r.error : `Renamed in ${r.files} file${r.files === 1 ? '' : 's'} (${r.edits} places)`, r.error ? 'error' : '');
    return true;
  },

  // ---- Monaco providers ----
  register(m) {
    const docOf = model => F.editor.getDoc(model.uri.fsPath || model.uri.path);
    const rng = r => new m.Range(r.start.line + 1, r.start.character + 1, r.end.line + 1, r.end.character + 1);
    const KIND = { 1: 'Text', 2: 'Method', 3: 'Function', 4: 'Constructor', 5: 'Field', 6: 'Variable', 7: 'Class', 8: 'Interface', 9: 'Module', 10: 'Property', 11: 'Unit', 12: 'Value', 13: 'Enum', 14: 'Keyword', 15: 'Snippet', 16: 'Color', 17: 'File', 18: 'Reference', 19: 'Folder', 20: 'EnumMember', 21: 'Constant', 22: 'Struct', 23: 'Event', 24: 'Operator', 25: 'TypeParameter' };
    const md = c => (!c ? '' : typeof c === 'string' ? c : Array.isArray(c) ? c.map(md).join('\n\n') : c.language ? '```' + c.language + '\n' + c.value + '\n```' : c.value || '');
    const edits = a => (a || []).map(e => ({ range: rng(e.range), text: e.newText }));

    for (const langId of Object.keys(F.lsp.KEYS)) {
      m.languages.registerCompletionItemProvider(langId, {
        triggerCharacters: ['.', ':', '>', '"', '/', '#', '<'],
        async provideCompletionItems(model, pos, ctx) {
          const doc = docOf(model); if (!doc || !doc.lsp) return { suggestions: [] };
          const { items, incomplete } = await F.lsp.rawComplete(doc, pos, { triggerKind: (ctx.triggerKind || 0) + 1, ...(ctx.triggerCharacter ? { triggerCharacter: ctx.triggerCharacter } : {}) });
          const w = model.getWordUntilPosition(pos), whole = model.getWordAtPosition(pos);
          const def = new m.Range(pos.lineNumber, w.startColumn, pos.lineNumber, whole ? Math.max(whole.endColumn, pos.column) : pos.column);   // replace the whole word
          return {
            incomplete,
            suggestions: items.slice(0, 300).map(it => {
              let range = def, text = it.insertText || it.label;
              if (it.textEdit && it.textEdit.range) { const r = rng(it.textEdit.range); if (r.startLineNumber === r.endLineNumber && r.containsPosition(pos)) { range = new m.Range(r.startLineNumber, r.startColumn, r.endLineNumber, Math.max(r.endColumn, whole ? whole.endColumn : r.endColumn)); text = it.textEdit.newText; } }
              const label = String(typeof it.label === 'string' ? it.label : it.label.label).trim().replace(/^•/, '');
              return {
                label, kind: m.languages.CompletionItemKind[KIND[it.kind] || 'Text'], detail: it.detail, documentation: it.documentation ? { value: md(it.documentation) } : undefined,
                insertText: text, insertTextRules: it.insertTextFormat === 2 ? m.languages.CompletionItemInsertTextRule.InsertAsSnippet : undefined, range,
                sortText: it.sortText || label, filterText: it.filterText || label, preselect: !!it.preselect, additionalTextEdits: it.additionalTextEdits ? edits(it.additionalTextEdits) : undefined,
              };
            }),
          };
        },
      });
      m.languages.registerHoverProvider(langId, {
        async provideHover(model, pos) {
          const doc = docOf(model); if (!doc || !doc.lsp) return null;
          const r = await F.lsp.rawHover(doc, pos); if (!r || !r.contents) return null;
          const text = md(r.contents); return text ? { range: r.range ? rng(r.range) : undefined, contents: [{ value: text }] } : null;
        },
      });
      m.languages.registerDefinitionProvider(langId, {
        async provideDefinition(model, pos) {
          const doc = docOf(model); if (!doc || !doc.lsp) return null;
          const r = await F.lsp.req(doc, 'textDocument/definition', { textDocument: { uri: doc.lsp.uri }, position: F.lsp.pos(pos) }); if (!r) return null;
          return (Array.isArray(r) ? r : [r]).map(x => ({ uri: m.Uri.parse(x.uri || x.targetUri), range: rng(x.range || x.targetSelectionRange) }));
        },
      });
      m.languages.registerSignatureHelpProvider(langId, {
        signatureHelpTriggerCharacters: ['(', ','],
        async provideSignatureHelp(model, pos) {
          const doc = docOf(model); if (!doc || !doc.lsp) return null;
          const r = await F.lsp.req(doc, 'textDocument/signatureHelp', { textDocument: { uri: doc.lsp.uri }, position: F.lsp.pos(pos) }); if (!r || !r.signatures || !r.signatures.length) return null;
          return { value: { activeSignature: r.activeSignature || 0, activeParameter: r.activeParameter || 0, signatures: r.signatures.map(s => ({ label: s.label, documentation: s.documentation ? { value: md(s.documentation) } : undefined, parameters: (s.parameters || []).map(p => ({ label: p.label, documentation: p.documentation ? { value: md(p.documentation) } : undefined })) })) }, dispose() {} };
        },
      });
      m.languages.registerDocumentFormattingEditProvider(langId, {
        async provideDocumentFormattingEdits(model) {
          const doc = docOf(model); if (!doc || !doc.lsp) return [];
          const r = await F.lsp.req(doc, 'textDocument/formatting', { textDocument: { uri: doc.lsp.uri }, options: { tabSize: F.settings.data.tabSize, insertSpaces: true } });
          return r ? edits(r) : [];
        },
      });
    }
    // go to definition into other files
    m.editor.registerEditorOpener({ openCodeEditor(src, resource, sel) { F.editor.openFile(resource.fsPath || resource.path, { line: sel ? (sel.startLineNumber || sel.lineNumber || 1) : 1, col: sel ? (sel.startColumn || sel.column || 1) : 1 }); return true; } });

    // diagnostics + server exit
    const SEV = { 1: m.MarkerSeverity.Error, 2: m.MarkerSeverity.Warning, 3: m.MarkerSeverity.Info, 4: m.MarkerSeverity.Hint };
    forge.lsp.onMessage(({ id, msg, exit }) => {
      if (exit) { const key = id.split('@')[0]; F.lsp.servers.delete(id); F.lsp.starts.delete(id); F.lsp.setStatus(key, 'off'); return; }
      if (msg && msg.method === 'textDocument/publishDiagnostics') {
        const model = m.editor.getModel(m.Uri.parse(msg.params.uri)); if (!model) return;
        m.editor.setModelMarkers(model, 'lsp', msg.params.diagnostics.map(d => ({ severity: SEV[d.severity || 1], message: d.message, source: d.source, code: d.code != null ? String(d.code.value || d.code) : undefined, startLineNumber: d.range.start.line + 1, startColumn: d.range.start.character + 1, endLineNumber: d.range.end.line + 1, endColumn: d.range.end.character + 1 })));
      }
    });
  },
};

// Find usages: language server -> TypeScript worker (JS/TS) -> plain word search
F.usages = {
  async collect(doc, pos) {
    const m = F.editor.monaco, model = doc.model, w = model.getWordAtPosition(pos); if (!w) return [];
    if (doc.lsp) {
      const r = await F.lsp.req(doc, 'textDocument/references', { textDocument: { uri: doc.lsp.uri }, position: F.lsp.pos(pos), context: { includeDeclaration: true } });
      if (r) return r.map(l => ({ path: F.lsp.uriToPath(l.uri), line: l.range.start.line + 1, col: l.range.start.character + 1 }));
    }
    if (/^(javascript|typescript)$/.test(model.getLanguageId())) {
      try {
        const get = await (model.getLanguageId() === 'javascript' ? m.languages.typescript.getJavaScriptWorker() : m.languages.typescript.getTypeScriptWorker()), worker = await get(model.uri);
        const refs = await worker.getReferencesAtPosition(model.uri.toString(), model.getOffsetAt(pos)), out = [];
        for (const r of refs || []) { const tm = m.editor.getModel(m.Uri.parse(r.fileName)); if (!tm) continue; const p = tm.getPositionAt(r.textSpan.start); out.push({ path: tm.uri.fsPath || tm.uri.path, line: p.lineNumber, col: p.column }); }
        if (out.length) return out;
      } catch { /* worker not ready: fall back */ }
    }
    const root = F.explorer.root || F.explorer.scratchRoot || P.dirname(doc.path), res = await forge.fs.search(root, '\\b' + w.word.replace(/[$]/g, '\\$') + '\\b', { regex: true, caseSensitive: true });
    return Array.isArray(res) ? res.map(x => ({ path: x.file, line: x.line, col: 1, text: x.text })) : [];
  },
  async find() {
    const doc = F.editor.active; if (!doc) return;
    const items = await F.usages.collect(doc, F.editor.ed.getPosition()); if (!items.length) return toast('No usages found');
    const rows = [];
    for (const it of items.slice(0, 200)) { const d = F.editor.getDoc(it.path); let text = it.text; if (!text) text = d ? d.model.getLineContent(it.line) : (((await forge.fs.readFile(it.path)).content || '').split('\n')[it.line - 1] || ''); rows.push({ label: `${P.basename(it.path)}:${it.line}`, detail: text.trim().slice(0, 120), value: it, icon: F.fileIcon(P.basename(it.path)) }); }
    const v = await quickPick(rows, { placeholder: `${items.length} usage${items.length === 1 ? '' : 's'} – pick one to jump` }); if (v) F.editor.openFile(v.path, { line: v.line, col: v.col });
  },
};

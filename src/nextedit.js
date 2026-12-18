// Next-edit prediction: after an edit, Forge works out where you will probably edit next and lets you Tab to it.
//  - rename propagation (instant, no model): you renamed a variable -> the other usages are offered one by one
//  - model prediction: for other edits the chat model looks at your change and the code around it
F.nextEdit = {
  pending: null, ids: null, applying: false,

  hookEditor(ed) {
    const m = F.editor.monaco;
    ed._nxKey = ed.createContextKey('forgeNextEdit', false);
    ed.addCommand(m.KeyCode.Tab, () => {
      const pos = ed.getPosition(), line = ed.getModel().getLineContent(pos.lineNumber);
      if (line.slice(pos.column - 1).trim()) return ed.trigger('forge', 'tab', null);       // not at the end of the line: normal Tab
      F.nextEdit.apply();
    }, 'forgeNextEdit && !inlineSuggestionVisible && !suggestWidgetVisible && !editorHasSelection');
    ed.addCommand(m.KeyCode.Escape, () => F.nextEdit.clear(), 'forgeNextEdit && !inlineSuggestionVisible && !suggestWidgetVisible && !findWidgetVisible');
  },
  setKey(v) { for (const g of F.editor.groups || []) if (g.ed._nxKey) g.ed._nxKey.set(v); F.state.nextEdit = v; F.layout.refreshWidgets(); },
  clear() {
    const p = F.nextEdit.pending; if (p && p.deco) { try { p.deco.model.deltaDecorations(p.deco.ids, []); } catch { /* model gone */ } }
    F.nextEdit.pending = null; F.nextEdit.setKey(false);
  },
  note(doc) {
    if (F.nextEdit.applying || !F.settings.data.nextEdit.enabled) return;
    F.nextEdit.clear(); clearTimeout(doc.nxTimer); doc.nxTimer = setTimeout(() => F.nextEdit.compute(doc).catch(() => {}), 900);
  },

  async compute(doc) {
    const model = doc.model; if (F.editor.active !== doc || model.isDisposed()) return;
    const cur = model.getValue(), old = doc.nxSnap == null ? cur : doc.nxSnap; doc.nxSnap = cur; if (old === cur) return;
    const a = old.split('\n'), b = cur.split('\n');
    let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
    let ja = a.length - 1, jb = b.length - 1; while (ja > i && jb > i && a[ja] === b[jb]) { ja--; jb--; }
    const single = a.length === b.length && ja === i && jb === i;
    if (single && await F.nextEdit.tryRename(doc, i + 1, a[i], b[i])) return;
    if (F.settings.data.nextEdit.ai && Math.abs(a.length - b.length) <= 6) await F.nextEdit.askModel(doc, i + 1, a.slice(i, ja + 1).join('\n'), b.slice(i, jb + 1).join('\n'));
  },

  tryRename(doc, lineNo, oldLine, newLine) {
    let p = 0; while (p < oldLine.length && p < newLine.length && oldLine[p] === newLine[p]) p++;
    let s = 0; while (s < oldLine.length - p && s < newLine.length - p && oldLine[oldLine.length - 1 - s] === newLine[newLine.length - 1 - s]) s++;
    const W = /[\w$]/; let ls = p; while (ls > 0 && W.test(newLine[ls - 1])) ls--; let re = newLine.length - s; while (re < newLine.length && W.test(newLine[re])) re++;
    const tokNew = newLine.slice(ls, re), tokOld = oldLine.slice(ls, oldLine.length - (newLine.length - re));
    const ID = /^[A-Za-z_$][\w$]*$/;
    if (!ID.test(tokOld) || !ID.test(tokNew) || tokOld === tokNew || tokOld.length < 3 || tokNew.startsWith(tokOld) || tokOld.startsWith(tokNew)) return false;   // not a rename (e.g. you are still typing the word)
    const esc = tokOld.replace(/[$]/g, '\\$&'), re2 = new RegExp('(?<![\\w$])' + esc + '(?![\\w$])', 'g'), targets = [];
    for (const d of F.editor.docs.values()) {
      if (d.model.getLanguageId() !== doc.model.getLanguageId()) continue;
      d.model.getLinesContent().forEach((t, n) => { if ((d !== doc || n + 1 !== lineNo) && re2.test(t)) targets.push({ path: d.path, line: n + 1 }); re2.lastIndex = 0; });
    }
    if (!targets.length) return false;
    targets.sort((x, y) => (x.path === doc.path ? 0 : 1) - (y.path === doc.path ? 0 : 1) || ((x.line > lineNo) === (y.line > lineNo) ? x.line - y.line : (x.line > lineNo ? -1 : 1)));
    F.nextEdit.pending = { kind: 'rename', from: tokOld, to: tokNew, targets: targets.slice(0, 20), idx: 0, doc };
    F.nextEdit.show(); return true;
  },

  async askModel(doc, lineNo, before, after) {
    const model = doc.model, S = F.settings.data, total = model.getLineCount(), lo = Math.max(1, lineNo - 40), hi = Math.min(total, lineNo + 40);
    if (!after.trim() || F.state.aiBusy) return;
    const excerpt = model.getLinesContent().slice(lo - 1, hi).map((t, i) => `${lo + i}: ${t}`).join('\n'), version = model.getVersionId();
    const r = await forge.ollama.complete('nx' + Date.now(), { model: S.ollama.chatModel, keep_alive: '30m', system: 'You predict the next edit a developer will make. You are given a numbered code excerpt and the edit they just made. If that edit clearly implies another change elsewhere in the excerpt (updating a call site, a matching case, a related line), reply with exactly "LINE <n>" on the first line and the complete new text of that line on the second line. Otherwise reply with NONE. No explanations.', prompt: `Edit on line ${lineNo}:\nBefore: ${before}\nAfter: ${after}\n\nExcerpt:\n${excerpt}`, options: { temperature: 0.1, num_predict: 120, num_ctx: S.ollama.numCtx } });
    if (r.error || model.getVersionId() !== version || F.editor.active !== doc) return;
    const m = /^\s*LINE\s+(\d+)\s*\n([^\n]*)/.exec((r.text || '').replace(/```\w*\n?|```/g, ''));
    if (!m) return; const n = Number(m[1]), text = m[2].replace(/\s+$/, '');
    if (n < 1 || n > total || n === lineNo || !text.trim() || text === model.getLineContent(n) || text.length > 300) return;
    F.nextEdit.pending = { kind: 'ai', line: n, text, doc }; F.nextEdit.show();
  },

  show() {
    const p = F.nextEdit.pending; if (!p) return; const M = F.editor.monaco;
    const t = p.kind === 'rename' ? p.targets[p.idx] : { path: p.doc.path, line: p.line }, d = F.editor.getDoc(t.path); if (!d) return F.nextEdit.clear();
    const hint = p.kind === 'rename' ? `   ⇥ Tab: rename ${p.from} → ${p.to}  (${p.idx + 1}/${p.targets.length})` : '   ⇥ Tab: apply suggested edit';
    const ids = d.model.deltaDecorations([], [{ range: new M.Range(t.line, 1, t.line, 1), options: { isWholeLine: true, className: 'nx-line', after: { content: hint, inlineClassName: 'nx-hint' } } }]);
    p.deco = { model: d.model, ids }; p.target = t; F.nextEdit.setKey(true);
  },

  async apply() {
    const p = F.nextEdit.pending; if (!p) return false; F.nextEdit.applying = true; const M = F.editor.monaco;
    try {
      if (p.deco) { try { p.deco.model.deltaDecorations(p.deco.ids, []); } catch { /* ignore */ } p.deco = null; }
      const t = p.target; let d = F.editor.getDoc(t.path); if (!d) return false;
      if (F.editor.active !== d) await F.editor.activate(d);
      const text = d.model.getLineContent(t.line), range = new M.Range(t.line, 1, t.line, d.model.getLineMaxColumn(t.line));
      const next = p.kind === 'rename' ? text.replace(new RegExp('(?<![\\w$])' + p.from.replace(/[$]/g, '\\$&') + '(?![\\w$])', 'g'), p.to) : p.text;
      d.model.pushEditOperations([], [{ range, text: next }], () => null);
      const ed = F.editor.ed; ed.setPosition({ lineNumber: t.line, column: next.length + 1 }); ed.revealLineInCenterIfOutsideViewport(t.line); ed.focus();
      d.nxSnap = d.model.getValue(); F.agent && F.agent.updateContextChip && 0;
      if (p.kind === 'rename' && ++p.idx < p.targets.length) { F.nextEdit.show(); } else { const n = p.kind === 'rename' ? p.targets.length : 1; F.nextEdit.pending = null; F.nextEdit.setKey(false); if (p.kind === 'rename') toast(`Renamed ${p.from} → ${p.to} in ${n} place${n > 1 ? 's' : ''}`); }
      return true;
    } finally { F.nextEdit.applying = false; }
  },
};

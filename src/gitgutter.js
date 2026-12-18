// Git change markers in the editor gutter (green = added, blue = modified, red triangle = deleted lines)
// plus "Revert this change". Compares the editor buffer with the file at HEAD.
F.gutter = {
  async base(doc) {
    const root = F.explorer.root;
    if (!root || !F.explorer.git.repo || !P.inside(doc.path, root)) return undefined;
    if (doc.ggBase && doc.ggBase.ok) return doc.ggBase.text;
    const r = await forge.git.show(root, P.rel(doc.path, root).replace(/\\/g, '/'));
    doc.ggBase = { ok: true, text: r.missing ? null : r.content }; return doc.ggBase.text;
  },
  // line diff -> hunks. Lines are 1-based in the current text.
  diff(baseText, curText) {
    const A = baseText.split('\n'), B = curText.split('\n'); let p = 0; while (p < A.length && p < B.length && A[p] === B[p]) p++;
    let ea = A.length, eb = B.length; while (ea > p && eb > p && A[ea - 1] === B[eb - 1]) { ea--; eb--; }
    const x = A.slice(p, ea), y = B.slice(p, eb), hunks = [];
    const push = (bi, bl, ci, cl) => hunks.push({ type: !bl ? 'add' : !cl ? 'del' : 'mod', baseStart: p + bi, baseLen: bl, start: p + ci + 1, len: cl, end: p + ci + cl });
    if (!x.length && !y.length) return hunks;
    if (!x.length || !y.length || x.length * y.length > 4000000) { push(0, x.length, 0, y.length); return hunks; }
    const dp = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1));
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    let i = 0, j = 0, run = null;
    const flush = () => { if (run) { push(run.bi, run.bl, run.ci, run.cl); run = null; } };
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) { flush(); i++; j++; }
      else if (j < y.length && (i >= x.length || dp[i][j + 1] >= dp[i + 1][j])) { run = run || { bi: i, bl: 0, ci: j, cl: 0 }; run.cl++; j++; }
      else { run = run || { bi: i, bl: 0, ci: j, cl: 0 }; run.bl++; i++; }
    }
    flush(); return hunks;
  },
  schedule(doc) { clearTimeout(doc.ggTimer); doc.ggTimer = setTimeout(() => F.gutter.update(doc), 350); },
  invalidate() { for (const d of F.editor.docs.values()) { d.ggBase = null; F.gutter.update(d); } },
  async update(doc) {
    if (!doc || doc.model.isDisposed()) return;
    const base = await F.gutter.base(doc), M = F.editor.monaco; let hunks = [];
    if (base === undefined) hunks = [];
    else if (base === null) hunks = [{ type: 'add', baseStart: 0, baseLen: 0, start: 1, len: doc.model.getLineCount(), end: doc.model.getLineCount(), untracked: true }];
    else hunks = F.gutter.diff(base, doc.model.getValue());
    doc.ggHunks = hunks;
    const decos = hunks.map(h => ({ range: new M.Range(h.type === 'del' ? Math.min(h.start, doc.model.getLineCount()) : h.start, 1, h.type === 'del' ? Math.min(h.start, doc.model.getLineCount()) : h.end, 1), options: { isWholeLine: true, linesDecorationsClassName: 'gg-' + h.type } }));
    doc.ggIds = doc.model.deltaDecorations(doc.ggIds || [], decos);
  },
  hunkAt(doc, line) { return (doc.ggHunks || []).find(h => (h.type === 'del' ? h.start === line : line >= h.start && line <= h.end)); },
  async revertHunk(doc, line) {
    doc = doc || F.editor.active; if (!doc) return; line = line || F.editor.ed.getPosition().lineNumber;
    const h = F.gutter.hunkAt(doc, line); if (!h || h.untracked) return toast('No git change on this line');
    const base = (await F.gutter.base(doc)).split('\n').slice(h.baseStart, h.baseStart + h.baseLen), M = F.editor.monaco, m = doc.model, total = m.getLineCount();
    let range, text = base.join('\n');
    if (h.type === 'add') { range = h.end < total ? new M.Range(h.start, 1, h.end + 1, 1) : (h.start > 1 ? new M.Range(h.start - 1, m.getLineMaxColumn(h.start - 1), h.end, m.getLineMaxColumn(h.end)) : new M.Range(1, 1, h.end, m.getLineMaxColumn(h.end))); text = ''; }
    else if (h.type === 'mod') range = new M.Range(h.start, 1, h.end, m.getLineMaxColumn(h.end));
    else if (h.start <= total) { range = new M.Range(h.start, 1, h.start, 1); text += '\n'; } else { range = new M.Range(total, m.getLineMaxColumn(total), total, m.getLineMaxColumn(total)); text = '\n' + text; }
    m.pushEditOperations([], [{ range, text }], () => null); F.gutter.update(doc);
  },
  jump(dir) {
    const doc = F.editor.active, ed = F.editor.ed; if (!doc || !(doc.ggHunks || []).length) return toast('No changes in this file');
    const cur = ed.getPosition().lineNumber, hs = doc.ggHunks.map(h => h.start).sort((a, b) => a - b);
    const next = dir > 0 ? (hs.find(l => l > cur) || hs[0]) : ([...hs].reverse().find(l => l < cur) || hs[hs.length - 1]);
    ed.setPosition({ lineNumber: next, column: 1 }); ed.revealLineInCenterIfOutsideViewport(next);
  },
  hookEditor(ed) { ed.addAction({ id: 'forge.revertHunk', label: 'Revert this change (git)', contextMenuGroupId: 'navigation', contextMenuOrder: 9, run: () => F.gutter.revertHunk() }); },
};

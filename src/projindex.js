// Project knowledge for the AI features: keyword/identifier index (+ optional embedding re-rank) and the FORGE.md rules file.
F.index = {
  status: { ready: false, building: false, files: 0, chunks: 0 }, embedCache: new Map(), lastRerank: false, _rules: { root: null, t: 0, text: '' },

  async build() {
    const root = F.explorer.root; if (!root || !F.settings.data.index.enabled) return null;
    F.index.status = { ...F.index.status, building: true }; F.layout.refreshWidgets();
    const r = await forge.index.build(root);
    F.index.status = { ready: true, building: false, files: r.files, chunks: r.chunks, ms: r.ms, root }; F.layout.refreshWidgets(); return r;
  },
  update(path) { if (F.index.status.ready) forge.index.update(path); },

  // exclude: { path, start, end } – skip chunks overlapping the code you are looking at
  async search(query, k = 4, exclude) {
    const S = F.settings.data; if (!S.index.enabled || !F.index.status.ready || !query.trim()) return [];
    const model = S.index.embedModel;
    const hits = await forge.index.search(query, model ? Math.max(k * 4, 12) : k, exclude);
    if (!Array.isArray(hits) || !hits.length) return [];
    F.index.lastRerank = false;
    if (!model || hits.length <= 1) return hits.slice(0, k);
    return F.index.rerank(model, query, hits, k);
  },
  async rerank(model, query, hits, k) {
    const key = t => model + '\u0001' + t.slice(0, 400), need = [query, ...hits.map(h => h.text.slice(0, 800))].filter(t => !F.index.embedCache.has(key(t)));
    if (need.length) { const r = await forge.ollama.embed(model, need); if (r.error || !r.embeddings || r.embeddings.length !== need.length) return hits.slice(0, k); need.forEach((t, i) => F.index.embedCache.set(key(t), r.embeddings[i])); }
    const cos = (a, b) => { let d = 0, x = 0, y = 0; for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i]; } return d / (Math.sqrt(x * y) || 1); };
    const qv = F.index.embedCache.get(key(query));
    const scored = hits.map((h, i) => ({ h, s: cos(qv, F.index.embedCache.get(key(h.text.slice(0, 800)))) + 0.15 * (1 - i / hits.length) }));   // embeddings decide, BM25 rank breaks ties
    F.index.lastRerank = true;
    return scored.sort((a, b) => b.s - a.s).slice(0, k).map(x => x.h);
  },

  // FORGE.md (or AGENTS.md / .forge/rules.md): your conventions, read by completion and the agent
  async rules() {
    const root = F.explorer.root, S = F.settings.data; if (!root || !S.rules.enabled) return '';
    const c = F.index._rules; if (c.root === root && Date.now() - c.t < 20000) return c.text;
    let text = ''; for (const n of ['FORGE.md', 'AGENTS.md', '.forge/rules.md']) { const r = await forge.fs.readFile(P.join(root, n)); if (r.content) { text = r.content.trim(); break; } }
    F.index._rules = { root, t: Date.now(), text }; return text;
  },
  async createRules() {
    const root = F.explorer.root; if (!root) return toast('Open a folder first');
    const path = P.join(root, 'FORGE.md');
    if (!(await forge.fs.stat(path)).exists) await forge.fs.writeFile(path, '# Project rules for Forge\n\nForge\'s autocomplete and agent read this file. Describe your conventions:\n\n- Language/framework versions: \n- Naming and style: \n- Things to avoid: \n- How to build and test: \n');
    F.index._rules.t = 0; await F.editor.openFile(path); F.explorer.render();
  },
};

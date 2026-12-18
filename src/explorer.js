// Sidebar: Explorer (project + temporary scratches), Search, Git, Workspace tools.
const FILE_ICON = { javascript: ['JS', '#e8c34a'], typescript: ['TS', '#3b82f6'], python: ['PY', '#4b8bbe'], c: ['C', '#6d8fd0'], cpp: ['C+', '#6d8fd0'], html: ['<>', '#e5734a'], css: ['#', '#6ab0f3'], json: ['{}', '#d5b778'], markdown: ['M↓', '#9da0a8'], java: ['J', '#e76f51'], go: ['Go', '#42c3d4'], rust: ['Rs', '#e5734a'], shell: ['$', '#6aab73'], powershell: ['PS', '#4b8bbe'], php: ['PH', '#8892bf'], ruby: ['Rb', '#d0455a'], lua: ['Lu', '#4b6eaf'], sql: ['DB', '#9da0a8'], yaml: ['Y', '#cf8e6d'] };

F.explorer = {
  root: null, scratchRoot: null, expanded: new Set(), git: { repo: false, changes: [] }, gitMap: new Map(), selected: null, searchState: { q: '', regex: false, cs: false, results: null },

  // cheap highlight update when the active tab changes (no tree rebuild, no flicker)
  markActive() {
    const host = F.layout.panels.explorer.el, a = F.editor.active;
    $$('.tree-row[data-path]', host).forEach(r => r.classList.toggle('active', !!a && P.same(r.dataset.path, a.path)));
  },
  // Refresh the sidebar panels that are currently visible (wherever the user put them).
  render() { for (const id of ['explorer', 'git']) if (F.layout.isShown(id)) F.explorer.renderView(id); },
  async renderView(id) {
    const host = F.layout.panels[id].el;
    const prev = $('.side-body', host); const top = prev ? prev.scrollTop : 0;
    host.replaceChildren();
    const titles = { explorer: 'Project', git: 'Git', tools: 'Workspace' };
    const head = el('div', { class: 'side-head' }, el('span', { text: titles[id] }), el('div', { class: 'spacer' }));
    const body = el('div', { class: 'side-body' });
    host.append(head, body);
    if (id === 'explorer') {
      head.append(el('button', { class: 'tb-icon', title: 'New file', html: F.ui('plus'), onclick: () => F.app.run('file.new') }), el('button', { class: 'tb-icon', title: 'Refresh', html: F.ui('refresh'), onclick: () => F.explorer.renderView('explorer') }));
      await F.explorer.renderExplorer(body);
    } else if (id === 'git') { head.append(el('button', { class: 'tb-icon', title: 'Refresh', html: F.ui('refresh'), onclick: () => F.explorer.refreshGit() })); F.explorer.renderGit(body); }
    else F.explorer.renderTools(body);
    body.scrollTop = top;
  },

  // ----- explorer -----
  async renderExplorer(body) {
    const sec = async (title, root, extra) => {
      const t = el('div', { class: 'section-title', title: root }, el('span', { text: title }), el('div', { class: 'spacer' }), extra || null);
      body.append(t);
      await F.explorer.renderTree(body, root, 0);
    };
    if (F.explorer.root) await sec(P.basename(F.explorer.root), F.explorer.root);
    else body.append(el('div', { class: 'empty-note' }, 'No folder open.', el('div', { style: { marginTop: '10px', display: 'flex', gap: '8px' } },
      el('button', { class: 'btn small', text: 'Open folder', onclick: () => F.app.run('folder.open') }), el('button', { class: 'btn small ghost', text: 'New project', onclick: () => F.app.run('project.new') }))));
    if (F.explorer.scratchRoot) await sec('Scratches (temporary)', F.explorer.scratchRoot, el('span', { class: 'ctx-chip', text: F.settings.data.scratch.deleteOnExit ? 'deleted on exit' : 'kept' }));
  },
  async renderTree(container, dirPath, depth) {
    const r = await forge.fs.readDir(dirPath);
    if (r.error) return container.append(el('div', { class: 'empty-note', text: r.error }));
    for (const e of r) {
      const k = e.path.replace(/\\/g, '/').toLowerCase();
      const open = e.dir && F.explorer.expanded.has(k);
      const st = F.explorer.gitMap.get(k);
      const guides = Array.from({ length: depth }, (_, i) => el('span', { class: 'guide', style: { left: 14 + i * 14 + 'px' } }));
      const row = el('div', { class: 'tree-row' + (open ? ' open' : '') + (F.editor.active && P.same(F.editor.active.path, e.path) ? ' active' : ''), 'data-path': e.path, style: { paddingLeft: 6 + depth * 14 + 'px' }, title: e.path,
        onclick: async () => { F.explorer.selected = e.path; if (e.dir) { open ? F.explorer.expanded.delete(k) : F.explorer.expanded.add(k); F.explorer.render(); } else F.editor.openFile(e.path); },
        oncontextmenu: ev => { ev.preventDefault(); ev.stopPropagation(); F.explorer.menu(ev, e); } },
        ...guides, el('span', { class: 'twist', html: e.dir ? F.ui('chevronRight') : '' }), el('span', { class: 'ico', html: F.fileIcon(e.name, { dir: e.dir, open }) }),
        el('span', { class: 'name' + (st ? ' git-' + st : ''), text: e.name }));
      container.append(row);
      if (open) await F.explorer.renderTree(container, e.path, depth + 1);
    }
    if (!r.length && depth === 0) container.append(el('div', { class: 'empty-note', text: 'Empty folder' }));
  },
  menu(ev, e) {
    const dir = e.dir ? e.path : P.dirname(e.path);
    const items = [{ label: 'New file…', run: () => F.explorer.newIn(dir, false) }, { label: 'New folder…', run: () => F.explorer.newIn(dir, true) }, '-'];
    if (!e.dir) items.push({ label: 'Open to the side', run: () => F.editor.openInSplit(e.path) }, { label: 'Run this file', run: () => F.runner.runFile(e.path) });
    if (!e.dir && /^(html?)$/.test(P.ext(e.path))) items.push({ label: 'Open live preview', run: () => F.preview.show(e.path) });
    if (e.dir) items.push({ label: 'Open terminal here', run: () => F.term.create(e.path) }, { label: 'Open as project', run: () => F.explorer.openFolder(e.path) });
    if (F.explorer.scratchRoot && P.inside(e.path, F.explorer.scratchRoot)) items.push({ label: 'Keep (move to language folder)', run: () => F.explorer.keepScratch(e.path) });
    items.push('-', { label: 'Rename…', run: () => F.explorer.rename(e) }, { label: 'Delete', run: () => F.explorer.remove(e) }, '-',
      { label: 'Copy path', run: () => navigator.clipboard.writeText(e.path) }, { label: 'Reveal in file manager', run: () => forge.fs.reveal(e.path) });
    contextMenu(ev.clientX, ev.clientY, items);
  },
  async newIn(dir, isDir) {
    const name = await askInput(isDir ? 'New folder' : 'New file', '', { placeholder: isDir ? 'folder name' : 'name.ext' }); if (!name) return;
    const full = P.join(dir, name);
    if (isDir) await forge.fs.mkdir(full); else { const lang = window.langByExt(P.ext(name)); await forge.fs.writeFile(full, lang && lang.template && P.ext(name) !== 'json' ? lang.template : ''); F.explorer.expanded.add(dir.replace(/\\/g, '/').toLowerCase()); await F.editor.openFile(full); }
    F.explorer.render();
  },
  async rename(e) {
    const name = await askInput('Rename', e.name); if (!name || name === e.name) return;
    const dest = P.join(P.dirname(e.path), name);
    const r = await forge.fs.rename(e.path, dest); if (r && r.error) return toast(r.error, 'error');
    const doc = F.editor.getDoc(e.path); if (doc) { await F.editor.close(doc, { force: true }); F.editor.openFile(dest); }
    F.explorer.render();
  },
  async remove(e) {
    if (!(await askConfirm('Delete', `Move "${e.name}" to the trash?`, 'Delete', true))) return;
    const r = await forge.fs.trash(e.path); if (r && r.error) return toast(r.error, 'error');
    for (const d of [...F.editor.docs.values()]) if (P.inside(d.path, e.path)) await F.editor.close(d, { force: true });
    F.explorer.render();
  },

  // ----- workspace -----
  async openFolder(path) {
    if (!path) path = await forge.dialog.folder(); if (!path) return;
    if (F.editor.docs.size && !(await F.editor.closeAll())) return;
    F.lsp.reset(); F.index.status = { ready: false, building: false, files: 0, chunks: 0 }; F.explorer.root = path; F.explorer.expanded.clear();
    const rec = [path, ...(F.settings.data.recent || []).filter(r => !P.same(r, path))].slice(0, 8);
    F.settings.data.recent = rec; await F.settings.persist();
    forge.fs.watch(path); setTimeout(() => F.index.build(), 400);
    F.app.updateProject(); await F.explorer.refreshGit(); await F.explorer.render(); F.editor.renderTabs();
  },
  async refreshGit() {
    const root = F.explorer.root;
    const g = root ? await forge.git.status(root) : { repo: false };
    F.explorer.git = g.repo ? g : { repo: false, changes: [] };
    const m = F.explorer.gitMap = new Map();
    for (const c of F.explorer.git.changes) {
      let p = c.path.replace(/\\/g, '/').toLowerCase(); m.set(p, c.status[0] === '?' ? 'U' : c.status[0]);
      const rr = root.replace(/\\/g, '/').toLowerCase();
      while ((p = p.slice(0, p.lastIndexOf('/'))) && p.length > rr.length) m.set(p, 'M');
    }
    F.state.branch = F.explorer.git.repo ? F.explorer.git.branch : ''; F.layout.refreshWidgets(); F.gutter.invalidate();
    F.explorer.render();
  },

  // ----- scratch & language folders -----
  langDir(lang) { return F.settings.data.langDirs[lang.dir] || P.join(F.info.home, 'Forge', lang.dir); },
  async newScratch(langId) {
    const lang = langId ? window.langById(langId) : await quickPick(window.LANGS.map(l => ({ label: l.name, detail: '.' + l.exts[0], value: l, icon: F.fileIcon('x.' + l.exts[0]) })), { placeholder: 'Scratch language…' });
    if (!lang) return;
    const root = F.explorer.scratchRoot = await forge.scratch.root();
    let n = 1, dir; do { dir = P.join(root, `${lang.id}-${n++}`); } while ((await forge.fs.stat(dir)).exists);
    const fname = lang.id === 'java' ? 'Main.java' : lang.id === 'html' ? 'index.html' : `main.${lang.exts[0]}`;
    const file = P.join(dir, fname);
    await forge.fs.writeFile(file, lang.template);
    F.explorer.expanded.add(dir.replace(/\\/g, '/').toLowerCase());
    if (!F.layout.isShown('explorer')) F.layout.reveal('explorer');
    await F.editor.openFile(file); await F.explorer.render();
    if (lang.preview) F.preview.show(file);
    return file;
  },
  async keepScratch(path) {
    const root = F.explorer.scratchRoot; if (!root) return;
    const rel = P.rel(path, root).split('/')[0]; const folder = P.join(root, rel);
    const lang = window.langByExt(P.ext(path)) || window.langById('plaintext');
    const dest = P.join(F.explorer.langDir(lang), rel + '-' + Date.now().toString(36).slice(-4));
    const r = await forge.fs.copy(folder, dest); if (r && r.error) return toast(r.error, 'error');
    toast('Saved to ' + dest); forge.fs.reveal(dest);
  },
  async newFile(inLangDir) {
    const lang = await quickPick(window.LANGS.map(l => ({ label: l.name, detail: F.explorer.langDir(l), value: l, icon: F.fileIcon('x.' + l.exts[0]) })), { placeholder: 'New file – choose language…' }); if (!lang) return;
    const name = await askInput('File name', 'main.' + lang.exts[0]); if (!name) return;
    const dir = !inLangDir && F.explorer.root ? F.explorer.root : F.explorer.langDir(lang);
    await forge.langdir.ensure(dir);
    const full = P.join(dir, name);
    if (!(await forge.fs.stat(full)).exists) await forge.fs.writeFile(full, lang.template);
    await F.editor.openFile(full); F.explorer.render();
  },
  async newProject() {
    const lang = await quickPick(window.LANGS.filter(l => l.run.length || l.preview).map(l => ({ label: l.name, detail: F.explorer.langDir(l), value: l, icon: F.fileIcon('x.' + l.exts[0]) })), { placeholder: 'New project – choose language…' }); if (!lang) return;
    const name = await askInput('Project name', 'my-' + lang.id + '-project'); if (!name) return;
    const dir = P.join(F.explorer.langDir(lang), name);
    await forge.langdir.ensure(dir);
    const fname = lang.id === 'java' ? 'Main.java' : lang.id === 'html' ? 'index.html' : `main.${lang.exts[0]}`;
    await forge.fs.writeFile(P.join(dir, fname), lang.template);
    if (lang.id === 'html') { await forge.fs.writeFile(P.join(dir, 'style.css'), 'body {\n  font-family: system-ui, sans-serif;\n}\n'); await forge.fs.writeFile(P.join(dir, 'script.js'), "console.log('ready');\n"); }
    await F.explorer.openFolder(dir); await F.editor.openFile(P.join(dir, fname));
    if (lang.preview) F.preview.show(P.join(dir, fname));
  },

  // ----- search (built once; results stay while you switch panels) -----
  buildSearch(host) {
    const S = F.explorer.searchState;
    const q = el('input', { id: 'search-q', placeholder: 'Search in project…', value: S.q, style: { width: '100%' } });
    const results = el('div', { class: 'search-results' });
    const go = async () => {
      S.q = q.value; const root = F.explorer.root || F.explorer.scratchRoot;
      if (!root) return toast('Open a folder first');
      results.innerHTML = '<div class="empty-note">Searching…</div>';
      const r = await forge.fs.search(root, S.q, { regex: S.regex, caseSensitive: S.cs });
      results.innerHTML = '';
      if (r.error) return results.append(el('div', { class: 'empty-note sev-error', text: r.error }));
      if (!r.length) return results.append(el('div', { class: 'empty-note', text: 'No results' }));
      let cur = null;
      for (const m of r) {
        if (m.file !== cur) { cur = m.file; results.append(el('div', { class: 'result-file', title: m.file }, el('span', { class: 'ico', html: F.fileIcon(P.basename(m.file)) }), el('span', { text: P.rel(m.file, root) }))); }
        results.append(el('div', { class: 'result-line', onclick: () => F.editor.openFile(m.file, { line: m.line }) }, el('b', { text: m.line }), m.text));
      }
      if (r.length >= 500) results.append(el('div', { class: 'empty-note', text: 'Showing first 500 results' }));
    };
    q.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    const opt = (key, label) => { const c = el('input', { type: 'checkbox', onchange: () => { S[key] = c.checked; } }); c.checked = S[key]; return el('label', {}, c, ' ' + label); };
    host.append(el('div', { class: 'side-head' }, el('span', { text: 'Search' })), el('div', { class: 'side-body' }, el('div', { class: 'search-box' }, q, el('div', {}, opt('cs', 'Match case'), opt('regex', 'Regex'))), results));
  },

  // ----- git -----
  renderGit(body) {
    const g = F.explorer.git;
    if (!F.explorer.root) return body.append(el('div', { class: 'empty-note', text: 'Open a folder to see Git status.' }));
    if (!g.repo) return body.append(el('div', { class: 'empty-note' }, 'This folder is not a Git repository.', el('div', { style: { marginTop: '10px' } }, el('button', { class: 'btn small', text: 'git init', onclick: async () => { await forge.exec(F.explorer.root, 'git init'); F.explorer.refreshGit(); } }))));
    const msg = el('input', { placeholder: 'Commit message', style: { width: '100%' } });
    body.append(el('div', { class: 'search-box' }, el('div', { text: '⎇ ' + g.branch }), msg,
      el('button', { class: 'btn small', text: 'Commit all changes', onclick: async () => { if (!msg.value.trim()) return toast('Write a commit message'); const r = await forge.git.commitAll(F.explorer.root, msg.value.trim()); if (r.error) toast(r.error, 'error'); else toast('Committed'); F.explorer.refreshGit(); } })));
    body.append(el('div', { class: 'section-title', text: `Changes (${g.changes.length})` }));
    for (const c of g.changes) body.append(el('div', { class: 'tree-row', style: { paddingLeft: '14px' }, title: c.path, onclick: () => F.editor.openFile(c.path) },
      el('span', { class: 'ico', html: F.fileIcon(P.basename(c.path)) }), el('span', { class: 'name', text: P.rel(c.path, F.explorer.root) }), el('span', { class: 'spacer' }), el('span', { class: 'gstat git-' + (c.status[0] === '?' ? 'U' : c.status[0]), text: c.status[0] === '?' ? 'U' : c.status[0] })));
    if (!g.changes.length) body.append(el('div', { class: 'empty-note', text: 'Working tree clean' }));
  },

  // ----- workspace tools -----
  renderTools(body) {
    const S = F.settings.data;
    body.append(el('div', { class: 'section-title', text: 'Scratch (temporary)' }),
      el('div', { class: 'empty-note', text: 'Try something quickly. Scratches live in a temp folder' + (S.scratch.deleteOnExit ? ' and disappear when you quit.' : '.') }),
      el('div', { style: { padding: '0 12px', display: 'flex', flexWrap: 'wrap', gap: '6px' } }, window.LANGS.filter(l => l.run.length || l.preview).map(l => el('button', { class: 'btn ghost small', text: l.name, onclick: () => F.explorer.newScratch(l.id) }))));
    body.append(el('div', { class: 'section-title', text: 'Language folders' }));
    for (const l of window.LANGS.filter((x, i, a) => a.findIndex(y => y.dir === x.dir) === i && !['Data', 'Notes'].includes(x.dir))) {
      const d = F.explorer.langDir(l);
      body.append(el('div', { class: 'tree-row', style: { paddingLeft: '12px' }, title: d, onclick: async () => { await forge.langdir.ensure(d); F.explorer.openFolder(d); } }, el('span', { class: 'name', text: l.dir }), el('span', { class: 'spacer' }), el('span', { class: 'ctx-chip', text: 'open' })));
    }
    body.append(el('div', { class: 'section-title', text: 'Runners' }));
    const all = F.runner.all();
    for (const r of all) body.append(el('div', { class: 'tree-row', style: { paddingLeft: '12px' }, title: r.steps.join('\n') }, el('span', { class: 'name', text: r.name + (r.custom ? ' (custom)' : '') }), el('span', { class: 'spacer' }), el('span', { class: 'ctx-chip', text: r.exts.map(e => '.' + e).join(' ') })));
    body.append(el('div', { style: { padding: '8px 12px' } }, el('button', { class: 'btn ghost small', text: 'Add your own runner…', onclick: () => F.settings.open('Runners') })));
  },
};

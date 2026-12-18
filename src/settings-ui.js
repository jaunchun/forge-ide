// Settings window v2 – searchable, grouped, with switches, sliders, theme cards, accent colours,
// per-setting reset and a shortcut editor. Everything applies live.
(function () {
  const PAGES = [
    { id: 'appearance', title: 'Appearance', icon: 'palette' },
    { id: 'editor', title: 'Editor', icon: 'code' },
    { id: 'ai', title: 'AI & Autocomplete', icon: 'sparkle' },
    { id: 'run', title: 'Terminal & Runners', icon: 'terminal' },
    { id: 'lsp', title: 'Language servers', icon: 'bolt' },
    { id: 'keys', title: 'Keyboard shortcuts', icon: 'keyboard' },
    { id: 'layout', title: 'Layout', icon: 'grid' },
    { id: 'folders', title: 'Language folders', icon: 'folder' },
    { id: 'advanced', title: 'Advanced', icon: 'sliders' },
  ];
  const ALIAS = { General: 'appearance', Editor: 'editor', 'AI & Autocomplete': 'ai', Runners: 'run', Commands: 'run', 'Language servers': 'lsp', Keybindings: 'keys', Layout: 'layout', Folders: 'folders' };
  const THEMES = [
    ['forge-dark', 'Dark', { bar: '#0a0a0b', side: '#2b2d30', bg: '#1e1f22' }], ['forge-black', 'Black', { bar: '#000000', side: '#0c0c0e', bg: '#050506' }],
    ['forge-darcula', 'Darcula', { bar: '#1e1f20', side: '#3c3f41', bg: '#2b2b2b' }], ['forge-light', 'Light', { bar: '#e9ebef', side: '#f7f8fa', bg: '#ffffff' }],
  ];
  const ACCENTS = ['#3574f0', '#7c5cff', '#d6489b', '#e5534b', '#e8913a', '#3fae7c', '#14b8a6'];
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  F.settings.open = function (tab) {
    let page = ALIAS[tab] || (PAGES.find(p => p.id === tab || p.title === tab) || {}).id || 'appearance', query = '';
    const get = p => F.settings.get(p), def = p => F.settings.defaultAt(p);
    const save = async (p, v) => { await F.settings.set(p, v); F.settings.apply(); F.editor.applyOptions(); F.app.refreshAll(); };

    // ---------- controls ----------
    const toggle = path => { const i = el('input', { type: 'checkbox', onchange: () => save(path, i.checked).then(markResets) }); i.checked = !!get(path); return el('label', { class: 'switch' }, i, el('span', { class: 'slider' })); };
    const seg = (path, options) => { const box = el('div', { class: 'seg' }); for (const [v, l] of options) { const b = el('button', { class: 'seg-btn' + (eq(get(path), v) ? ' on' : ''), text: l, onclick: async () => { $$('.seg-btn', box).forEach(x => x.classList.remove('on')); b.classList.add('on'); await save(path, v); markResets(); } }); box.append(b); } return box; };
    const range = (path, { min, max, step = 1, unit = '' }) => {
      const r = el('input', { type: 'range', min, max, step, value: get(path) }), n = el('input', { type: 'number', min, max, step, value: get(path) });
      r.oninput = () => { n.value = r.value; }; r.onchange = () => save(path, Number(r.value)).then(markResets); n.onchange = () => { r.value = n.value; save(path, Number(n.value)).then(markResets); };
      return el('div', { class: 'range' }, r, n, unit ? el('span', { class: 'hint', text: unit }) : null);
    };
    const select = (path, options) => { const s = el('select', { onchange: () => save(path, s.value).then(markResets) }, options.map(([v, l]) => el('option', { value: v, text: l }))); s.value = get(path); return s; };
    const text = (path, { placeholder = '', list = '', wide = false } = {}) => { const i = el('input', { type: 'text', placeholder, value: get(path) || '', class: wide ? 'wide' : '', onchange: () => save(path, i.value).then(markResets) }); if (list) i.setAttribute('list', list); return i; };
    const colorInput = (path, fallback) => { const i = el('input', { type: 'color', value: get(path) || fallback, onchange: () => save(path, i.value).then(redraw) }); return i; };
    const button = (label, fn, cls = 'btn ghost small') => el('button', { class: cls, text: label, onclick: fn });

    // ---------- item registry (also what the search looks through) ----------
    const I = [];
    const add = (pg, section, title, desc, build, o = {}) => I.push({ pg, section, title, desc, build, path: o.path, full: !!o.full, kw: o.kw || '' });

    // Appearance
    add('appearance', 'Theme', 'Color theme', 'Pick the overall look. Everything updates immediately.', () => el('div', { class: 'theme-cards' }, THEMES.map(([id, name, c]) => el('div', { class: 'theme-card' + (get('theme') === id ? ' on' : ''), onclick: async () => { await save('theme', id); redraw(); } },
      el('div', { class: 'tc-prev', style: { background: c.bg } }, el('div', { class: 'tc-bar', style: { background: c.bar } }), el('div', { class: 'tc-side', style: { background: c.side } }), el('div', { class: 'tc-lines' }, el('i'), el('i'), el('i')), el('div', { class: 'tc-acc' })), el('div', { class: 'tc-name', text: name })))), { full: true, path: 'theme', kw: 'dark black light darcula' });
    add('appearance', 'Theme', 'Accent color', 'Buttons, focus rings, the active tab underline and selections.', () => el('div', { class: 'swatches' }, ACCENTS.map(c => el('button', { class: 'swatch' + ((get('appearance.accent') || ACCENTS[0]) === c ? ' on' : ''), style: { background: c }, title: c, onclick: async () => { await save('appearance.accent', c === ACCENTS[0] ? '' : c); redraw(); } })), colorInput('appearance.accent', ACCENTS[0])), { path: 'appearance.accent', kw: 'color highlight' });
    add('appearance', 'Theme', 'Top bar & status bar', 'Pure black looks great with dark themes. "Theme" follows the color theme.', () => el('div', { class: 'row-ctl' }, seg('appearance.bar', [['', 'Theme'], ['#000000', 'Black']]), colorInput('appearance.bar', '#000000')), { path: 'appearance.bar', kw: 'black chrome header' });
    add('appearance', 'Interface', 'Interface zoom', 'Scales the whole window (menus, panels, editor).', () => seg('appearance.uiZoom', [[0.9, '90%'], [1, '100%'], [1.1, '110%'], [1.25, '125%']]), { path: 'appearance.uiZoom', kw: 'scale size' });
    add('appearance', 'Cursor', 'Smooth cursor animation', 'The caret glides between positions.', () => toggle('smoothCursor'), { path: 'smoothCursor' });
    add('appearance', 'Cursor', 'Cursor style', '', () => select('cursorStyle', [['line', 'Line'], ['block', 'Block'], ['underline', 'Underline'], ['line-thin', 'Thin line'], ['block-outline', 'Block outline'], ['underline-thin', 'Thin underline']]), { path: 'cursorStyle' });
    add('appearance', 'Cursor', 'Cursor blinking', '', () => select('cursorBlinking', [['blink', 'Blink'], ['smooth', 'Smooth'], ['phase', 'Phase'], ['expand', 'Expand'], ['solid', 'Solid']]), { path: 'cursorBlinking' });

    // Editor
    add('editor', 'Font', 'Editor font', 'JetBrains Mono is bundled. Any installed font name works.', () => text('fontFamily', { wide: true }), { path: 'fontFamily' });
    add('editor', 'Font', 'Font size', '', () => range('fontSize', { min: 10, max: 26, unit: 'px' }), { path: 'fontSize' });
    add('editor', 'Font', 'Font ligatures', 'Join symbols like => and != into single glyphs.', () => toggle('fontLigatures'), { path: 'fontLigatures' });
    add('editor', 'Text', 'Tab size', '', () => seg('tabSize', [[2, '2'], [4, '4'], [8, '8']]), { path: 'tabSize' });
    add('editor', 'Text', 'Word wrap', '', () => seg('wordWrap', [['off', 'Off'], ['on', 'On'], ['bounded', 'Bounded']]), { path: 'wordWrap' });
    add('editor', 'Text', 'Line numbers', '', () => seg('lineNumbers', [['on', 'On'], ['relative', 'Relative'], ['off', 'Off']]), { path: 'lineNumbers' });
    add('editor', 'Text', 'Show whitespace', '', () => select('renderWhitespace', [['none', 'Never'], ['selection', 'In selection'], ['boundary', 'Boundaries'], ['all', 'Always']]), { path: 'renderWhitespace' });
    add('editor', 'Features', 'Minimap', 'A zoomed-out overview on the right edge.', () => toggle('minimap'), { path: 'minimap' });
    add('editor', 'Features', 'Sticky scroll', 'Keep the current function/class header pinned at the top.', () => toggle('stickyScroll'), { path: 'stickyScroll' });
    add('editor', 'Features', 'Colored bracket pairs', '', () => toggle('bracketColors'), { path: 'bracketColors' });
    add('editor', 'Saving', 'Auto save', '', () => seg('autoSave', [['off', 'Off'], ['afterDelay', 'After delay']]), { path: 'autoSave' });
    add('editor', 'Saving', 'Auto save delay', '', () => range('autoSaveDelayMs', { min: 300, max: 5000, step: 100, unit: 'ms' }), { path: 'autoSaveDelayMs' });

    // AI
    const modelsList = el('datalist', { id: 'ollama-models' }); forge.ollama.models().then(r => (r.models || []).forEach(m => modelsList.append(el('option', { value: m }))));
    add('ai', 'Ollama', 'Server', 'Where Ollama is running.', () => { const out = el('span', { class: 'hint' }); const b = button('Test connection', async () => { out.textContent = 'Testing…'; const r = await forge.ollama.models(); out.textContent = r.error ? 'Not reachable: ' + r.error : `Connected · ${r.models.length} model${r.models.length === 1 ? '' : 's'}`; out.className = 'hint ' + (r.error ? 'dot-bad' : 'dot-ok'); }); return el('div', { class: 'row-ctl' }, text('ollama.host', { placeholder: 'http://127.0.0.1:11434' }), b, out, modelsList); }, { path: 'ollama.host', kw: 'ollama host url connection' });
    add('ai', 'Ollama', 'Agent / chat model', 'Used by the agent, deep suggest and "Fix with AI".', () => text('ollama.chatModel', { list: 'ollama-models' }), { path: 'ollama.chatModel', kw: 'model' });
    add('ai', 'Ollama', 'Completion model', 'Needs fill-in-the-middle support: qwen2.5-coder, starcoder2, codellama, deepseek-coder.', () => text('ollama.completionModel', { list: 'ollama-models' }), { path: 'ollama.completionModel', kw: 'model fim' });
    add('ai', 'Ollama', 'Completion model override', 'Leave empty to use the completion model above.', () => text('autocomplete.model', { list: 'ollama-models' }), { path: 'autocomplete.model' });
    add('ai', 'Ollama', 'Context window', 'Tokens the agent can use. Bigger = remembers more, uses more memory.', () => range('ollama.numCtx', { min: 2048, max: 32768, step: 1024 }), { path: 'ollama.numCtx' });
    add('ai', 'Smart completions', 'AI ghost text', 'Tab accepts, Ctrl+→ takes one word, Esc dismisses, Alt+\\ asks for a deep suggestion.', () => toggle('autocomplete.ai'), { path: 'autocomplete.ai', kw: 'autocomplete copilot' });
    add('ai', 'Smart completions', 'Engine', 'Smart understands what you are building; Basic only looks at the text around the cursor.', () => seg('autocomplete.engine', [['smart', 'Smart'], ['basic', 'Basic']]), { path: 'autocomplete.engine' });
    add('ai', 'Smart completions', 'Use project context', 'Imported files, similar code in open tabs, dependencies, your recent edits.', () => toggle('autocomplete.projectContext'), { path: 'autocomplete.projectContext' });
    add('ai', 'Smart completions', 'Whole-block suggestions', 'A comment above the cursor or a freshly opened function body → the whole block.', () => toggle('autocomplete.blocks'), { path: 'autocomplete.blocks' });
    add('ai', 'Smart completions', 'Suggest between existing code', 'On an empty line in the middle of a function, suggest the missing statements.', () => toggle('autocomplete.insertMode'), { path: 'autocomplete.insertMode', kw: 'middle insert' });
    add('ai', 'Smart completions', 'Suggest mid-line', 'Also when the cursor is in the middle of a line (fill-in-the-middle).', () => toggle('autocomplete.midLine'), { path: 'autocomplete.midLine', kw: 'middle' });
    add('ai', 'Smart completions', 'Ask the language server', 'Adds type/signature info of the symbol before the cursor.', () => toggle('autocomplete.lsp'), { path: 'autocomplete.lsp' });
    add('ai', 'Smart completions', 'Adapt to me', 'Speaks less when you keep ignoring suggestions, more when you accept them.', () => toggle('autocomplete.adaptive'), { path: 'autocomplete.adaptive' });
    add('ai', 'Smart completions', 'Keep going after I accept', 'Immediately suggests what comes next.', () => toggle('autocomplete.chain'), { path: 'autocomplete.chain' });
    add('ai', 'Smart completions', 'Confidence filter', 'Stay quiet when the model is unsure (uses token probabilities when your Ollama version provides them).', () => seg('autocomplete.confidence', [['off', 'Off'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']]), { path: 'autocomplete.confidence' });
    add('ai', 'Smart completions', 'Pull code from unopened files', 'Uses the project index to find relevant code anywhere in the project.', () => toggle('autocomplete.projectIndex'), { path: 'autocomplete.projectIndex' });
    add('ai', 'Next edit', 'Predict my next edit', 'After you change something (e.g. rename a variable), Forge shows where you will probably edit next. Tab applies it, Esc dismisses.', () => toggle('nextEdit.enabled'), { path: 'nextEdit.enabled' });
    add('ai', 'Next edit', 'Let the model predict other edits', 'Besides instant rename propagation, ask the chat model about non-rename edits.', () => toggle('nextEdit.ai'), { path: 'nextEdit.ai' });
    add('ai', 'Project knowledge', 'Project index', 'A keyword/identifier index of your project that finds relevant code for completions and the agent.', () => { const st = F.index.status; return el('div', { class: 'row-ctl' }, toggle('index.enabled'), el('span', { class: 'hint', text: st.building ? 'Indexing…' : st.ready ? `${st.files} files · ${st.chunks} chunks` : 'Not built' }), button('Rebuild', async () => { const r = await F.index.build(); r && toast(`Indexed ${r.files} files`); redraw(); })); }, { path: 'index.enabled' });
    add('ai', 'Project knowledge', 'Embedding model (optional)', 'e.g. nomic-embed-text. Re-ranks index hits by meaning. Leave empty to use keywords only.', () => text('index.embedModel', { list: 'ollama-models' }), { path: 'index.embedModel' });
    add('ai', 'Project knowledge', 'Use FORGE.md rules', 'Your conventions, read by completion and the agent from FORGE.md / AGENTS.md in the project root.', () => el('div', { class: 'row-ctl' }, toggle('rules.enabled'), button('Create / open FORGE.md', () => { close(); F.index.createRules(); })), { path: 'rules.enabled' });
    add('ai', 'Timing & size', 'Wait before suggesting', 'Higher = less distracting.', () => range('autocomplete.delayMs', { min: 100, max: 1500, step: 50, unit: 'ms' }), { path: 'autocomplete.delayMs', kw: 'delay' });
    add('ai', 'Timing & size', 'Minimum characters', 'On the line, before a one-line suggestion appears.', () => range('autocomplete.minChars', { min: 1, max: 10 }), { path: 'autocomplete.minChars' });
    add('ai', 'Timing & size', 'Line suggestion length', 'Max tokens.', () => range('autocomplete.maxTokens', { min: 16, max: 256, step: 8 }), { path: 'autocomplete.maxTokens' });
    add('ai', 'Timing & size', 'Block suggestion length', 'Max tokens.', () => range('autocomplete.blockTokens', { min: 60, max: 600, step: 20 }), { path: 'autocomplete.blockTokens' });
    add('ai', 'Timing & size', 'Context budget', 'Characters of extra project context per request. More = smarter but slower.', () => range('autocomplete.contextChars', { min: 500, max: 8000, step: 100 }), { path: 'autocomplete.contextChars' });
    add('ai', 'Popup suggestions', 'Popup suggestions', 'Quiet defaults: none inside comments and strings.', () => seg('autocomplete.suggestMode', [['auto', 'Automatic'], ['manual', 'Ctrl+Space only']]), { path: 'autocomplete.suggestMode' });
    add('ai', 'Agent', 'Permissions', 'What the agent may do without asking.', () => select('agent.permission', [['ask', 'Ask before edits and commands'], ['edits', 'Auto-apply edits, ask for commands'], ['auto', 'Auto-approve everything'], ['readonly', 'Read-only']]), { path: 'agent.permission' });
    add('ai', 'Agent', 'Send the open file automatically', 'The agent sees your open file, selection and problems without calling tools.', () => toggle('agent.autoContext'), { path: 'agent.autoContext', kw: 'context' });
    add('ai', 'Agent', 'File context size', 'Characters of file content sent with each message.', () => range('agent.contextChars', { min: 4000, max: 40000, step: 1000 }), { path: 'agent.contextChars' });
    add('ai', 'Agent', 'Max tool steps', 'Per request.', () => range('agent.maxSteps', { min: 2, max: 40 }), { path: 'agent.maxSteps' });
    add('ai', 'This session', 'Suggestion statistics', '', () => { const st = F.smart.stats, rate = st.shown ? Math.round(100 * st.accepted / st.shown) : 0, by = Object.entries(st.byMode).map(([k, v]) => `${k} ${v.accepted}/${v.shown}`).join(' · ');
      return el('div', { class: 'row-ctl' }, el('span', { text: `${st.shown} shown · ${st.accepted} accepted (${rate}%)` + (by ? '  –  ' + by : '') }), button('Reset', () => { F.smart.stats = { shown: 0, accepted: 0, partial: 0, recent: [], byMode: {} }; F.smart.cache.clear(); redraw(); })); }, {});

    // Terminal & runners
    add('run', 'Terminal', 'Shell', 'Empty = PowerShell on Windows, $SHELL elsewhere.', () => text('shell', { placeholder: 'auto' }), { path: 'shell', kw: 'powershell bash zsh' });
    add('run', 'Scratch files', 'Delete scratch files on exit', 'Scratches live in a temp folder. "Keep" moves one into its language folder.', () => toggle('scratch.deleteOnExit'), { path: 'scratch.deleteOnExit', kw: 'temporary' });
    const listCards = (key, fields, blank, addLabel) => { const box = el('div', { class: 'cards' }); const draw = () => { box.replaceChildren(); (F.settings.data[key] || []).forEach((item, i) => { const card = el('div', { class: 'edit-card' });
        for (const f of fields) { const inp = f.area ? el('textarea', { rows: 3, placeholder: f.label }) : el('input', { placeholder: f.label }); inp.value = f.arr ? (item[f.k] || []).join(f.area ? '\n' : ', ') : (item[f.k] || '');
          inp.onchange = async () => { item[f.k] = f.arr ? inp.value.split(f.area ? /\n/ : /\s*,\s*/).map(x => x.trim()).filter(Boolean) : inp.value; await F.settings.persist(); F.app.rebuildKeymap(); F.app.refreshAll(); };
          card.append(el('label', { class: 'fld' }, el('span', { text: f.label }), inp)); }
        card.append(button('Delete', async () => { F.settings.data[key].splice(i, 1); await F.settings.persist(); F.app.rebuildKeymap(); draw(); }, 'btn danger small')); box.append(card); });
        box.append(button(addLabel, async () => { (F.settings.data[key] = F.settings.data[key] || []).push(JSON.parse(JSON.stringify(blank))); await F.settings.persist(); draw(); }, 'btn small')); }; draw(); return box; };
    add('run', 'Custom runners', 'Your own runners', 'Tokens: ${file} ${dir} ${out} ${tmp} (quoted paths), ${name}, ${base}, ${py}. Several steps run in order and stop on failure. A custom runner overrides the built-in one for the same extension.', () => listCards('runners', [{ k: 'name', label: 'Name' }, { k: 'exts', label: 'Extensions (comma separated)', arr: true }, { k: 'steps', label: 'Steps (one per line)', arr: true, area: true }], { id: 'r' + Date.now(), name: 'My runner', exts: ['lua'], steps: ['lua ${file}'] }, '＋ Add runner'), { full: true, kw: 'run compile' });
    add('run', 'Terminal shortcuts', 'Terminal commands', 'Each entry becomes a palette command with its own shortcut. Tokens: ${file} ${dir} ${name} ${root}.', () => listCards('userCommands', [{ k: 'name', label: 'Name' }, { k: 'keys', label: 'Shortcut (e.g. Ctrl+Shift+T)' }, { k: 'command', label: 'Command' }], { id: 'u' + Date.now(), name: 'My command', keys: '', command: 'git status', newTerminal: false }, '＋ Add command'), { full: true, kw: 'macro' });

    // Language servers
    add('lsp', 'IntelliSense', 'Enable language servers', 'C/C++ → clangd, Python → pyright (bundled), Go → gopls, Rust → rust-analyzer. Applies to files opened afterwards.', () => toggle('lsp.enabled'), { path: 'lsp.enabled' });
    for (const [k, label] of [['python', 'Python (pyright)'], ['clangd', 'C / C++ (clangd)'], ['go', 'Go (gopls)'], ['rust', 'Rust (rust-analyzer)']]) add('lsp', 'Commands', label, 'Command and arguments. Empty = default.', () => {
      const cur = (get('lsp.servers') || {})[k], i = el('input', { type: 'text', class: 'wide', placeholder: k === 'python' ? 'bundled pyright' : k, value: cur && cur.command ? [cur.command, ...(cur.args || [])].join(' ') : '',
        onchange: async () => { const parts = i.value.trim().split(/\s+/).filter(Boolean); F.settings.data.lsp.servers = F.settings.data.lsp.servers || {}; if (parts.length) F.settings.data.lsp.servers[k] = { command: parts[0], args: parts.slice(1) }; else delete F.settings.data.lsp.servers[k]; await F.settings.persist(); toast('Restart Forge to apply'); } });
      const st = F.lsp.status[k], badge = el('span', { class: 'hint ' + (st === 'ready' ? 'dot-ok' : st === 'missing' ? 'dot-bad' : ''), text: st === 'ready' ? '● running' : st === 'missing' ? '● not installed' : st ? '● ' + st : '' });
      return el('div', { class: 'row-ctl' }, i, badge); }, { kw: 'clangd pyright gopls' });

    // Keyboard shortcuts
    add('keys', 'Shortcuts', 'Keyboard shortcuts', 'Click a shortcut, then press the new keys. Backspace clears, Esc cancels.', () => keysEditor(), { full: true, kw: 'keybindings hotkeys' });

    // Layout
    add('layout', 'Arrange', 'Layout editor', 'Drag panels between zones, turn the terminal (or any panel) into a button, add your own buttons.', () => button('▦ Open layout editor', () => { close(); F.layout.openEditor(); }, 'btn small'), { kw: 'drag panels buttons terminal' });
    add('layout', 'Arrange', 'Swap left and right zones', '', () => button('Swap', () => F.layout.swapSides()), {});
    add('layout', 'Visibility', 'Left zone', '', () => toggle('layout.sidebar'), { path: 'layout.sidebar' });
    add('layout', 'Visibility', 'Right zone', '', () => toggle('layout.dock'), { path: 'layout.dock' });
    add('layout', 'Visibility', 'Bottom zone', '', () => toggle('layout.panel'), { path: 'layout.panel' });

    // Folders
    for (const l of window.LANGS.filter((x, i, a) => a.findIndex(y => y.dir === x.dir) === i)) add('folders', 'Default folders', l.dir, 'New files and projects start here. Empty = ~/Forge/' + l.dir, () => { const i = el('input', { type: 'text', class: 'wide', placeholder: P.join(F.info.home, 'Forge', l.dir), value: F.settings.data.langDirs[l.dir] || '', onchange: async () => { F.settings.data.langDirs[l.dir] = i.value; await F.settings.persist(); } }); return i; }, {});

    // Advanced
    add('advanced', 'Customization', 'Custom CSS', 'Applied on top of the theme. Use CSS variables like --accent, --bg0, --bar.', () => { const t = el('textarea', { class: 'code-area', rows: 6, spellcheck: 'false', placeholder: ':root { --accent: #ff5c8a; }', onchange: () => save('customCss', t.value) }); t.value = get('customCss') || ''; return t; }, { full: true, path: 'customCss', kw: 'style theme' });
    add('advanced', 'Diagnostics', 'Check setup', 'Is Ollama running? Are clangd, a compiler, debugpy and git installed? Shows how to install what is missing.', () => button('Run setup check', () => { close(); F.doctor.open(); }), { kw: 'doctor install ollama clangd' });
    add('advanced', 'Files', 'settings.json', 'Every setting lives in this file. Edit it directly if you prefer.', () => button('Open settings.json', () => { close(); F.editor.openFile(F.info.settingsFile); }), { kw: 'config' });
    add('advanced', 'Files', 'Reset everything', 'Restores all settings to their defaults (your files are not touched).', () => button('Reset all settings…', async () => { if (await askConfirm('Reset all settings', 'This restores every setting to its default, including layout and shortcuts.', 'Reset', true)) { await forge.settings.reset(); await F.settings.reload(); toast('Settings reset'); redraw(); } }, 'btn danger small'), {});
    add('advanced', 'About', 'Forge', `Version ${F.info.version} · Electron ${F.info.electron}`, () => el('span', { class: 'hint', text: F.info.settingsFile }), {});

    // ---------- keyboard shortcut editor ----------
    function keysEditor() {
      const wrap = el('div', { class: 'keys' }), filter = el('input', { placeholder: 'Filter commands…', class: 'wide' }), list = el('div', { class: 'kb-list' });
      const draw = () => {
        list.replaceChildren(); const q = filter.value.toLowerCase(), all = F.app.commandList(), used = {}; for (const c of all) if (c.keys) (used[c.keys] = used[c.keys] || []).push(c.title);
        for (const c of all.filter(c => !q || (c.title + ' ' + c.id + ' ' + c.keys).toLowerCase().includes(q))) {
          const conflict = c.keys && used[c.keys].length > 1, dflt = (F.app.cmds.get(c.id) || {}).keys || '', changed = c.id in F.settings.data.keybindings;
          const chip = el('button', { class: 'kchip' + (conflict ? ' bad' : ''), title: conflict ? 'Also used by: ' + used[c.keys].filter(t => t !== c.title).join(', ') : 'Click to change' }, ...(c.keys ? c.keys.split('+').flatMap((k, i) => [i ? '+' : '', el('kbd', { text: k })]) : [el('span', { class: 'hint', text: 'Not set' })]));
          chip.onclick = () => { chip.classList.add('rec'); chip.replaceChildren(el('span', { text: 'Press keys…' }));
            const h = async e => { e.preventDefault(); e.stopPropagation(); const done = () => window.removeEventListener('keydown', h, true);
              if (e.key === 'Escape') { done(); return draw(); } if (e.key === 'Backspace' && !e.ctrlKey && !e.altKey) F.settings.data.keybindings[c.id] = ''; else { const kk = F.keys.fromEvent(e); if (!kk) return; F.settings.data.keybindings[c.id] = kk; }
              await F.settings.persist(); done(); F.app.rebuildKeymap(); draw(); }; window.addEventListener('keydown', h, true); };
          list.append(el('div', { class: 'kb-item' }, el('div', { class: 'kb-title' }, el('span', { text: c.title }), el('span', { class: 'hint', text: c.id })), chip, changed ? el('button', { class: 'tb-icon', title: 'Reset to ' + (dflt || 'unset'), html: F.ui('reset'), onclick: async () => { delete F.settings.data.keybindings[c.id]; await F.settings.persist(); F.app.rebuildKeymap(); draw(); } }) : el('span', { style: { width: '30px' } })));
        }
        if (!list.children.length) list.append(el('div', { class: 'empty-note', text: 'No commands match.' }));
      };
      filter.oninput = draw; draw(); wrap.append(filter, list); return wrap;
    }

    // ---------- rendering ----------
    const row = it => {
      const ctl = it.build(), reset = it.path !== undefined && it.path && !eq(get(it.path), def(it.path)) ? el('button', { class: 'tb-icon reset', title: 'Reset to default', html: F.ui('reset'), onclick: async () => { await save(it.path, def(it.path)); redraw(); } }) : null;
      return el('div', { class: 'srow' + (it.full ? ' full' : ''), 'data-path': it.path || '' }, el('div', { class: 'sinfo' }, el('div', { class: 'stitle', text: it.title }), it.desc ? el('div', { class: 'sdesc', text: it.desc }) : null), el('div', { class: 'sctl' }, ctl, reset));
    };
    function markResets() { $$('.srow[data-path]', main).forEach(r => { const p = r.dataset.path; if (!p) return; const has = $('.reset', r), need = !eq(get(p), def(p)); if (need && !has) $('.sctl', r).append(el('button', { class: 'tb-icon reset', title: 'Reset to default', html: F.ui('reset'), onclick: async () => { await save(p, def(p)); redraw(); } })); else if (!need && has) has.remove(); }); }

    const nav = el('div', { class: 'snav' }), main = el('div', { class: 'smain' }), search = el('input', { class: 'ssearch', placeholder: 'Search settings…', oninput: e => { query = e.target.value.trim().toLowerCase(); redraw(); } });
    function redraw() {
      nav.replaceChildren(search);
      for (const p of PAGES) nav.append(el('button', { class: 'snav-item' + (!query && p.id === page ? ' active' : ''), onclick: () => { page = p.id; query = ''; search.value = ''; redraw(); } }, el('span', { html: F.ui(p.icon) }), el('span', { text: p.title })));
      const top = main.scrollTop; main.replaceChildren();
      if (query) {
        const hits = I.filter(it => (it.title + ' ' + it.desc + ' ' + it.section + ' ' + it.kw + ' ' + (it.path || '')).toLowerCase().includes(query));
        main.append(el('h2', { text: hits.length ? `Results for “${query}”` : 'No settings match' }));
        for (const p of PAGES) { const g = hits.filter(h => h.pg === p.id); if (!g.length) continue; main.append(el('div', { class: 'ssec-title', text: p.title })); const card = el('div', { class: 'scard' }); g.forEach(it => card.append(row(it))); main.append(card); }
      } else {
        const pg = PAGES.find(p => p.id === page); main.append(el('h2', { text: pg.title }));
        const sections = [...new Set(I.filter(it => it.pg === page).map(it => it.section))];
        for (const sec of sections) { main.append(el('div', { class: 'ssec-title', text: sec })); const card = el('div', { class: 'scard' }); I.filter(it => it.pg === page && it.section === sec).forEach(it => card.append(row(it))); main.append(card); }
      }
      main.scrollTop = top;
    }
    const closeBtn = el('button', { class: 'tb-icon sclose', title: 'Close (Esc)', html: F.ui('close'), onclick: () => close() });
    const modal = el('div', { class: 'modal settings2' }, nav, el('div', { class: 'sright' }, closeBtn, main));
    const close = F.settings.closeModal = openOverlay(modal, { align: 'center' });
    redraw(); setTimeout(() => search.focus(), 30);
  };
})();

// Ollama agent with a tool harness + live preview (both live in the right-hand dock).
const TOOLS = [
  { name: 'search_code', description: 'Find relevant code anywhere in the project by describing what it does or naming identifiers (uses the project index). Returns file:line ranges with snippets. Prefer this over guessing file names.', parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
  { name: 'list_dir', description: 'List files and folders in a directory (relative to the workspace root).', parameters: { type: 'object', properties: { path: { type: 'string', description: 'Directory path, "." for the root' } }, required: ['path'] } },
  { name: 'read_file', description: 'Read a text file. Optionally a 1-based inclusive line range.', parameters: { type: 'object', properties: { path: { type: 'string' }, start_line: { type: 'number' }, end_line: { type: 'number' } }, required: ['path'] } },
  { name: 'search', description: 'Search the workspace for a text string. Returns file:line matches.', parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
  { name: 'write_file', description: 'Create or overwrite a file with the full content.', parameters: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'] } },
  { name: 'replace_in_file', description: 'Replace one exact occurrence of old_text with new_text in a file. Prefer this for small edits.', parameters: { type: 'object', properties: { path: { type: 'string' }, old_text: { type: 'string' }, new_text: { type: 'string' } }, required: ['path', 'old_text', 'new_text'] } },
  { name: 'run_command', description: 'Run a shell command in the workspace root and return its output (60s timeout).', parameters: { type: 'object', properties: { command: { type: 'string' } }, required: ['command'] } },
];
const WRITE_TOOLS = new Set(['write_file', 'replace_in_file']);

F.agent = {
  history: [], running: false, reqId: 0, undo: [], recent: [], attached: [], includeActive: true, checkpoints: [], runCk: null, editsCount: 0, fixing: false,

  init() {
    const pane = F.layout.panels.agent.el;
    pane.append(
      el('div', { class: 'agent-top' }, el('select', { id: 'agent-model', title: 'Model' }), el('select', { id: 'agent-perm', title: 'Permissions' },
        [['ask', 'Ask first'], ['edits', 'Auto edits'], ['auto', 'Auto all'], ['readonly', 'Read-only']].map(o => el('option', { value: o[0], text: o[1] }))),
        el('div', { class: 'spacer' }), el('button', { class: 'pill', id: 'agent-undo', title: 'Undo the last agent edit', html: F.ui('undo') + '<span>Undo edit</span>', onclick: () => F.agent.undoLast() }), el('button', { class: 'pill', title: 'Start a new chat', html: F.ui('plus') + '<span>New chat</span>', onclick: () => F.agent.reset() }),
        el('button', { class: 'pill', title: 'Run a command and let the agent fix failures until it passes', html: F.ui('check') + '<span>Fix until it passes</span>', onclick: () => F.agent.fixLoop() }),
        el('button', { class: 'pill', title: 'Restore the project to before an agent run', html: F.ui('reset') + '<span>Checkpoints</span>', onclick: () => F.agent.pickCheckpoint() })),
      el('div', { id: 'agent-log' }),
      el('div', { class: 'composer' }, el('div', { class: 'composer-chips', id: 'agent-chips' }), el('textarea', { id: 'agent-input', placeholder: 'Ask the agent…  Enter to send, Shift+Enter for a new line' }),
        el('div', { class: 'composer-row' }, el('span', { class: 'hint', id: 'agent-hint', text: 'Sees your open file · @file to add more' }), el('div', { class: 'spacer' }), el('button', { class: 'send', id: 'agent-send', title: 'Send', html: F.ui('send') }))));
    $('#agent-send').addEventListener('click', () => (F.agent.running || F.agent.fixing ? F.agent.stop() : F.agent.send()));
    $('#agent-input').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); F.agent.send(); } });
    $('#agent-model').addEventListener('change', e => F.settings.set('ollama.chatModel', e.target.value));
    $('#agent-perm').addEventListener('change', e => F.settings.set('agent.permission', e.target.value));
    forge.ollama.onChunk(({ id, chunk }) => { if (id === F.agent.reqId && F.agent.onChunk) F.agent.onChunk(chunk); });
    F.agent.reset(); F.agent.refreshModels();
  },
  setSending(on) { const b = $('#agent-send'); b.classList.toggle('stop', on); b.title = on ? 'Stop' : 'Send'; b.innerHTML = F.ui(on ? 'stop' : 'send'); },
  async refreshModels() {
    const sel = $('#agent-model'), r = await forge.ollama.models(), cur = F.settings.data.ollama.chatModel;
    sel.innerHTML = '';
    const models = r.models || []; if (!models.includes(cur)) models.unshift(cur);
    models.forEach(m => sel.append(el('option', { value: m, text: m }))); sel.value = cur;
    $('#agent-perm').value = F.settings.data.agent.permission;
    F.app.setOllamaStatus(!r.error, r.error);
  },
  reset() {
    if (F.agent.running) F.agent.stop();
    F.agent.history = []; F.agent.attached = []; F.agent.includeActive = true; const log = $('#agent-log'); log.innerHTML = '';
    log.append(el('div', { class: 'msg note', html: 'Local coding agent running on <b>Ollama</b>. It can read, search and edit your project and run commands — every edit and command asks first unless you change <i>Permissions</i>.<br>Tip: select code and press <kbd>Ctrl+Shift+E</kbd> to ask about it.' }));
    F.agent.updateContextChip();
  },
  // chips above the composer show exactly what the agent will see
  updateContextChip() {
    const host = $('#agent-chips'); if (!host || !F.editor || !F.editor.ed) return;
    host.replaceChildren();
    const ed = F.editor.ed, doc = F.editor.active, sel = doc && ed.getSelection() && !ed.getSelection().isEmpty(), off = F.agent.includeActive === false;
    if (doc) host.append(el('span', { class: 'chip-ctx' + (off ? ' off' : ''), title: off ? 'Not sent – click to include the open file' : 'The agent sees this file – click to stop sending it', onclick: () => { F.agent.includeActive = off ? true : false; F.agent.updateContextChip(); } },
      el('span', { class: 'ico', html: F.fileIcon(P.basename(doc.path)) }), el('span', { text: P.basename(doc.path) + (sel ? ' · selection' : '') })));
    for (const p of F.agent.attached) host.append(el('span', { class: 'chip-ctx' }, el('span', { class: 'ico', html: F.fileIcon(P.basename(p)) }), el('span', { text: P.basename(p) }), el('span', { class: 'x', title: 'Remove', html: F.ui('close'), onclick: () => { F.agent.attached = F.agent.attached.filter(x => x !== p); F.agent.updateContextChip(); } })));
    host.append(el('button', { class: 'chip-add', title: 'Attach a file', html: F.ui('plus') + '<span>File</span>', onclick: () => F.agent.attachPicker() }));
  },
  async attachPicker() {
    const root = F.agent.root(), files = await forge.fs.listFiles(root);
    const v = await quickPick((files.error ? [] : files).map(f => ({ label: P.basename(f), detail: P.rel(f, root), value: f, icon: F.fileIcon(P.basename(f)) })), { placeholder: 'Attach a file for the agent…' });
    if (v && !F.agent.attached.includes(v)) { F.agent.attached.push(v); F.agent.updateContextChip(); }
    setTimeout(() => $('#agent-input') && $('#agent-input').focus(), 0);
  },
  async fileIndex() {
    const root = F.agent.root(); if (F.agent._idx && F.agent._idx.root === root && Date.now() - F.agent._idx.t < 20000) return F.agent._idx.files;
    const files = await forge.fs.listFiles(root); F.agent._idx = { root, t: Date.now(), files: files.error ? [] : files }; return F.agent._idx.files;
  },
  add(cls, content) { const m = el('div', { class: 'msg ' + cls }); if (typeof content === 'string') m.textContent = content; else if (content) m.append(content); const log = $('#agent-log'); log.append(m); log.scrollTop = log.scrollHeight; return m; },
  scroll() { const log = $('#agent-log'); log.scrollTop = log.scrollHeight; },
  focus() { F.layout.reveal('agent'); setTimeout(() => $('#agent-input').focus(), 0); },
  ask(text) { F.agent.focus(); $('#agent-input').value = text; },

  root() { return F.explorer.root || F.explorer.scratchRoot || (F.editor.active && P.dirname(F.editor.active.path)) || F.info.home; },
  resolve(p) {
    const root = F.agent.root(); let full = /^([A-Za-z]:)?[\\/]/.test(p) ? P.norm(p) : P.join(root, p);
    const parts = []; for (const seg of full.split('/')) { if (seg === '..') parts.pop(); else if (seg !== '.') parts.push(seg); }
    full = parts.join('/') || '/';
    const ok = P.inside(full, root) || (F.explorer.scratchRoot && P.inside(full, F.explorer.scratchRoot));
    if (!ok) throw new Error('Path is outside the workspace: ' + p);
    return full;
  },

  systemPrompt() {
    const root = F.agent.root(), rules = F.agent.rulesText ? `\n\nProject rules (from FORGE.md – follow them):\n${F.agent.rulesText.slice(0, 3000)}` : '';
    return `You are Forge Agent, a careful coding assistant inside the Forge IDE. Workspace root: ${root}. OS: ${F.info.platform}.
The user's message ends with an [Editor context] block that already contains the full text of the file they have open (plus selection, problems and attached files). Answer questions about "this code/file/function" directly from it – do not ask the user to paste code and do not call read_file for a file whose content you already have. Use tools to look at OTHER files, to search, or to make changes.\nWork step by step with the tools. Read other relevant files before editing them. Prefer replace_in_file for small edits and write_file for new files.
Keep changes minimal and match the existing style. Never invent file contents you have not read. After tools succeed, reply with a short summary.
If a tool is denied or fails, adapt or explain; do not repeat the same failing call. Reply in the user's language. Use markdown code fences for code.
If native tool calling is unavailable, call a tool by replying ONLY with: <tool_call>{"name": "tool_name", "arguments": {...}}</tool_call>${rules}`;
  },
  // Everything the agent can see without calling a tool: the open file (full content), selection, problems, tabs, attachments.
  async contextBlock(extraFiles = []) {
    const S = F.settings.data.agent, cap = S.contextChars || 16000, ed = F.editor.ed, doc = F.editor.active, root = F.agent.root(), rel = p => P.rel(p, root);
    if (S.autoContext === false && !F.agent.attached.length && !extraFiles.length) return '';
    let out = `\n\n[Editor context – this is what the user has open right now. Use it directly; never ask the user to paste it.]\nWorkspace: ${root}`;
    const open = [...F.editor.docs.values()].map(d => rel(d.path)); if (open.length > 1) out += `\nOpen tabs: ${open.join(', ')}`;
    let budget = cap;
    if (doc && F.agent.includeActive !== false && S.autoContext !== false) {
      const model = doc.model, lang = model.getLanguageId(), total = model.getLineCount(), pos = ed.getPosition(), sel = ed.getSelection();
      out += `\nActive file: ${rel(doc.path)} (${lang}, ${total} lines${doc.dirty ? ', has unsaved changes' : ''}); cursor at line ${pos.lineNumber}`;
      const M = F.editor.monaco, marks = M.editor.getModelMarkers({ resource: model.uri }).filter(x => x.severity >= M.MarkerSeverity.Warning).slice(0, 8);
      if (marks.length) out += '\nProblems in this file:\n' + marks.map(x => `- line ${x.startLineNumber}: ${x.message.slice(0, 160)}`).join('\n');
      if (sel && !sel.isEmpty()) out += `\nSelected lines ${sel.startLineNumber}-${sel.endLineNumber}:\n\`\`\`${lang}\n${model.getValueInRange(sel).slice(0, 4000)}\n\`\`\``;
      let text = model.getValue(), note = '';
      if (text.length > budget * 0.75) {   // big file: top of file + the area around the cursor + an outline
        const L = text.split('\n'), lo = Math.max(1, pos.lineNumber - 80), hi = Math.min(total, pos.lineNumber + 80), head = L.slice(0, 60);
        text = head.join('\n') + (lo > 61 ? '\n…\n' : '\n') + L.slice(Math.max(60, lo - 1), hi).join('\n') + (hi < total ? '\n…' : '');
        note = ` (large file: showing the first 60 lines and lines ${lo}-${hi}; use read_file for the rest)`;
        out += `\nOutline:\n${F.smart.skeleton(model.getValue(), lang).slice(0, 1500)}`;
      }
      text = text.slice(0, Math.floor(budget * 0.75)); budget -= text.length;
      out += `\nActive file content${note}:\n\`\`\`${lang}\n${text}\n\`\`\``;
    }
    for (const p of [...new Set([...F.agent.attached, ...extraFiles])]) {
      if (doc && P.same(p, doc.path) && F.agent.includeActive !== false) continue;
      const open = F.editor.getDoc(p); let text = open ? open.model.getValue() : ((await forge.fs.readFile(p)).content || '');
      if (!text || budget < 500) continue; text = text.slice(0, Math.min(budget, 8000)); budget -= text.length;
      out += `\nAttached file ${rel(p)}:\n\`\`\`${(window.langByExt(P.ext(p)) || {}).monaco || ''}\n${text}\n\`\`\``;
    }
    return out;
  },
  async send() {
    if (F.agent.running) return;
    const input = $('#agent-input'), text = input.value.trim(); if (!text) return;
    input.value = '';
    F.agent.add('user', text);
    // @file mentions attach that file for this message
    const extra = []; const idx = (/@[\w./\\-]+/.test(text)) ? await F.agent.fileIndex() : [];
    for (const m of text.matchAll(/@([\w./\\-]+)/g)) { const t = m[1].replace(/\\/g, '/').toLowerCase(); const f = idx.find(x => x.replace(/\\/g, '/').toLowerCase().endsWith('/' + t) || P.basename(x).toLowerCase() === t); if (f) extra.push(f); }
    for (const m of F.agent.history) if (m.role === 'user' && m.raw !== undefined) { m.content = m.raw + '\n[earlier editor context omitted]'; delete m.raw; }   // keep the context window for the current turn
    F.agent.rulesText = await F.index.rules();
    F.agent.history.push({ role: 'user', content: text + (await F.agent.contextBlock(extra)), raw: text });
    await F.agent.loop();
  },
  stop() { F.agent.stopped = true; forge.ollama.abort(F.agent.reqId); if (F.agent.pendingApproval) F.agent.pendingApproval(false); },

  // ---- harness loop ----
  async loop() {
    const S = F.settings.data; F.agent.running = true; F.agent.stopped = false; F.agent.setSending(true); F.agent.runCk = null;
    let steps = 0; const seen = new Map();
    try {
      while (steps++ < S.agent.maxSteps && !F.agent.stopped) {
        const turn = await F.agent.modelTurn();
        if (!turn) break;
        const { content, calls } = turn;
        F.agent.history.push({ role: 'assistant', content, ...(turn.native && calls.length ? { tool_calls: turn.native } : {}) });
        if (!calls.length) break;
        for (const call of calls) {
          if (F.agent.stopped) break;
          const sig = call.name + JSON.stringify(call.arguments), n = (seen.get(sig) || 0) + 1; seen.set(sig, n);
          let result;
          if (n > 2) result = 'You already made this exact call twice with the same result. Try a different approach or answer the user.';
          else result = await F.agent.runTool(call);
          F.agent.history.push({ role: 'tool', content: String(result).slice(0, 8000), tool_name: call.name });
        }
      }
      if (steps > S.agent.maxSteps) F.agent.add('note', `Stopped after ${S.agent.maxSteps} steps. Say "continue" to keep going.`);
    } catch (e) { F.agent.add('error', String(e.message || e)); }
    F.agent.running = false; F.agent.finishRun(); F.agent.setSending(F.agent.fixing); F.agent.trim();
  },
  trim() {  // keep context small: shorten old tool output
    let total = F.agent.history.reduce((n, m) => n + (m.content || '').length, 0);
    for (const m of F.agent.history) { if (total < 24000) break; if (m.role === 'tool' && m.content.length > 400) { total -= m.content.length - 400; m.content = m.content.slice(0, 400) + '\n…[trimmed]'; } }
  },

  modelTurn() {
    const S = F.settings.data, id = F.agent.reqId = Date.now();
    const bubble = F.agent.add('assistant', ''); let text = '', native = [];
    F.agent.onChunk = c => {
      if (c.message) { if (c.message.content) { text += c.message.content; bubble.textContent = text.replace(/<tool_call>[\s\S]*$/, ''); F.agent.scroll(); } if (c.message.tool_calls) native.push(...c.message.tool_calls); }
    };
    return forge.ollama.chat(id, {
      model: S.ollama.chatModel, keep_alive: '30m', options: { num_ctx: S.ollama.numCtx, temperature: 0.2 },
      messages: [{ role: 'system', content: F.agent.systemPrompt() }, ...F.agent.history],
      tools: TOOLS.filter(t => S.agent.permission !== 'readonly' || !WRITE_TOOLS.has(t.name) && t.name !== 'run_command').map(t => ({ type: 'function', function: t })),
    }).then(r => {
      F.agent.onChunk = null;
      if (r.error) { if (!bubble.textContent) bubble.remove(); if (r.error !== 'aborted') F.agent.add('error', 'Ollama: ' + r.error + (/ECONNREFUSED|fetch failed/i.test(r.error) ? ' — is Ollama running? (ollama serve)' : '')); F.app.setOllamaStatus(r.error === 'aborted'); return null; }
      F.app.setOllamaStatus(true);
      const calls = native.map(c => ({ name: c.function.name, arguments: typeof c.function.arguments === 'string' ? safeJson(c.function.arguments) : c.function.arguments || {} }));
      let content = text;
      if (!calls.length) { const ex = extractToolCalls(text); if (ex.calls.length) { calls.push(...ex.calls); content = ex.rest; bubble.textContent = ex.rest; } }
      else if (text) bubble.textContent = text;
      if (!bubble.textContent.trim()) bubble.remove();
      else bubble.innerHTML = renderMd(bubble.textContent);
      return { content, calls, native: native.length ? native : null };
    });
  },

  // ---- tools ----
  async runTool(call) {
    const S = F.settings.data, name = call.name, a = call.arguments || {};
    const card = el('div', { class: 'toolcard' }); const head = el('div', { class: 'th' }, el('span', { class: 't', text: name }), el('span', { text: a.path || a.command || a.query || '' }), el('span', { class: 'st', text: '…' }));
    card.append(head); const log = $('#agent-log'); log.append(card); F.agent.scroll();
    const status = (t, color) => { head.querySelector('.st').textContent = t; if (color) head.querySelector('.st').style.color = color; };
    const body = txt => { card.append(el('div', { class: 'tb', text: txt.slice(0, 1500) })); F.agent.scroll(); };
    try {
      const perm = S.agent.permission;
      if (perm === 'readonly' && (WRITE_TOOLS.has(name) || name === 'run_command')) { status('blocked', 'var(--danger)'); return 'Denied: the agent is in read-only mode.'; }
      switch (name) {
        case 'list_dir': {
          const full = F.agent.resolve(a.path || '.'), r = await forge.fs.readDir(full); if (r.error) throw new Error(r.error);
          const out = r.map(e => (e.dir ? e.name + '/' : e.name)).join('\n') || '(empty)'; status('ok', 'var(--ok)'); body(out); return out;
        }
        case 'read_file': {
          const full = F.agent.resolve(a.path), r = await forge.fs.readFile(full); if (r.error) throw new Error(r.error); if (r.binary) throw new Error('Binary file');
          let lines = r.content.split(/\r?\n/), s = Math.max(1, a.start_line || 1), e = Math.min(lines.length, a.end_line || lines.length);
          const out = lines.slice(s - 1, e).map((l, i) => `${s + i}: ${l}`).join('\n'); status(`${e - s + 1} lines`, 'var(--ok)'); return out.slice(0, 20000);
        }
        case 'search_code': {
          let hits = await F.index.search(a.query, 6); if (!hits.length) { const r = await forge.fs.search(F.agent.root(), a.query, {}); hits = (Array.isArray(r) ? r : []).slice(0, 6).map(m => ({ path: m.file, start: m.line, end: m.line, text: m.text })); }
          const out = hits.map(h => `${P.rel(h.path, F.agent.root())}:${h.start}-${h.end}\n${h.text.split('\n').slice(0, 8).join('\n')}`).join('\n---\n') || 'No matches'; status(hits.length + ' hits', 'var(--ok)'); return out;
        }
        case 'search': {
          const r = await forge.fs.search(F.agent.root(), a.query, {}); if (r.error) throw new Error(r.error);
          const out = r.slice(0, 60).map(m => `${P.rel(m.file, F.agent.root())}:${m.line}: ${m.text}`).join('\n') || 'No matches'; status(r.length + ' matches', 'var(--ok)'); return out;
        }
        case 'write_file': case 'replace_in_file': {
          const full = F.agent.resolve(a.path); const cur = await forge.fs.readFile(full); const exists = !cur.error;
          let next;
          if (name === 'write_file') next = String(a.content ?? '');
          else {
            if (!exists) throw new Error('File does not exist: ' + a.path);
            const n = cur.content.split(a.old_text).length - 1;
            if (n === 0) throw new Error('old_text not found. Read the file again and copy the text exactly.');
            if (n > 1) throw new Error(`old_text matches ${n} places. Include more surrounding lines to make it unique.`);
            next = cur.content.replace(a.old_text, () => String(a.new_text));
          }
          const preview = name === 'write_file' ? el('div', { class: 'tb' }, (exists ? '(overwrite) ' : '(new file) ') + String(a.content).split('\n').slice(0, 25).join('\n')) :
            el('div', { class: 'tb' }, ...a.old_text.split('\n').slice(0, 12).map(l => el('div', { class: 'del', text: '- ' + l })), ...String(a.new_text).split('\n').slice(0, 12).map(l => el('div', { class: 'add', text: '+ ' + l })));
          card.append(preview);
          if (perm === 'ask') { if (!(await F.agent.approve(card, 'Apply', { path: full, before: exists ? cur.content : '', after: next })))  { status('denied', 'var(--danger)'); return 'The user denied this edit.'; } }
          F.agent.undo.push({ path: full, before: exists ? cur.content : null }); F.agent.noteEdit(full, exists ? cur.content : null, next);
          const w = await forge.fs.writeFile(full, next); if (w.error) throw new Error(w.error);
          await F.editor.applyExternal(full, next); F.explorer.render(); F.explorer.refreshGit(); F.preview.reloadSoon();
          status('applied', 'var(--ok)'); return `OK: wrote ${P.rel(full, F.agent.root())}`;
        }
        case 'run_command': {
          card.append(el('div', { class: 'tb', text: '$ ' + a.command }));
          if (perm !== 'auto') { if (!(await F.agent.approve(card, 'Run'))) { status('denied', 'var(--danger)'); return 'The user denied this command.'; } }
          status('running…'); const r = await forge.exec(F.agent.root(), a.command, 60000);
          const out = `exit code ${r.code}${r.killed ? ' (timed out)' : ''}\n${(r.stdout + (r.stderr ? '\n[stderr]\n' + r.stderr : '')).slice(-6000)}`;
          status('exit ' + r.code, r.code ? 'var(--danger)' : 'var(--ok)'); body(out); F.explorer.render(); F.explorer.refreshGit(); return out;
        }
        default: status('unknown tool', 'var(--danger)'); return `Unknown tool "${name}". Available: ${TOOLS.map(t => t.name).join(', ')}`;
      }
    } catch (e) { status('error', 'var(--danger)'); body(String(e.message || e)); return 'Error: ' + (e.message || e); }
  },
  approve(card, label, diff) {
    return new Promise(resolve => {
      F.agent.pendingApproval = v => { F.agent.pendingApproval = null; bar.remove(); resolve(v); };
      const bar = el('div', { class: 'ta' }, el('button', { class: 'btn small', text: label, onclick: () => F.agent.pendingApproval(true) }),
        diff ? el('button', { class: 'btn ghost small', html: F.ui('eye') + '<span>Review diff</span>', onclick: async () => { const r = await F.agent.reviewModal({ ...diff, approve: true }); if (r === 'apply') F.agent.pendingApproval(true); else if (r === 'deny') F.agent.pendingApproval(false); } }) : null,
        el('button', { class: 'btn ghost small', text: 'Deny', onclick: () => F.agent.pendingApproval(false) }),
        el('button', { class: 'btn ghost small', text: label + ' & stop asking', onclick: async () => { await F.settings.set('agent.permission', label === 'Run' ? 'auto' : 'edits'); $('#agent-perm').value = F.settings.data.agent.permission; F.agent.pendingApproval(true); } }));
      card.append(bar); F.agent.scroll();
    });
  },
  // ---------- checkpoints, change summary, diff review ----------
  noteEdit(path, before, after) {
    F.agent.editsCount++;
    if (!F.agent.runCk) F.agent.runCk = { id: Date.now(), time: new Date(), label: (F.agent.history.filter(m => m.role === 'user').pop() || {}).raw || 'agent run', files: new Map(), after: new Map() };
    if (!F.agent.runCk.files.has(path)) F.agent.runCk.files.set(path, before);
    F.agent.runCk.after.set(path, after);
  },
  lineStats(a, b) {
    const A = a.split('\n'), B = b.split('\n'); let i = 0; while (i < A.length && i < B.length && A[i] === B[i]) i++;
    let ja = A.length, jb = B.length; while (ja > i && jb > i && A[ja - 1] === B[jb - 1]) { ja--; jb--; }
    const x = A.slice(i, ja), y = B.slice(i, jb); if (!x.length || !y.length || x.length * y.length > 360000) return { add: y.length, del: x.length };
    const dp = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1));
    for (let p = x.length - 1; p >= 0; p--) for (let q = y.length - 1; q >= 0; q--) dp[p][q] = x[p] === y[q] ? dp[p + 1][q + 1] + 1 : Math.max(dp[p + 1][q], dp[p][q + 1]);
    return { add: y.length - dp[0][0], del: x.length - dp[0][0] };
  },
  async restoreFile(path, before) {
    if (before === null) { await forge.fs.trash(path); const d = F.editor.getDoc(path); if (d) await F.editor.close(d, { force: true }); }
    else { await forge.fs.writeFile(path, before); await F.editor.applyExternal(path, before); }
    F.explorer.render(); F.explorer.refreshGit();
  },
  async restoreTo(index) {
    for (let i = F.agent.checkpoints.length - 1; i >= index; i--) for (const [p, before] of F.agent.checkpoints[i].files) await F.agent.restoreFile(p, before);
    F.agent.checkpoints.length = index; toast('Restored the project to that checkpoint');
  },
  async pickCheckpoint() {
    if (!F.agent.checkpoints.length) return toast('No checkpoints yet – they are created when the agent edits files');
    const items = F.agent.checkpoints.map((c, i) => ({ label: `Before: ${String(c.label).slice(0, 70)}`, detail: `${c.time.toLocaleTimeString()} · ${c.files.size} file${c.files.size > 1 ? 's' : ''}`, value: i })).reverse();
    const v = await quickPick(items, { placeholder: 'Restore the project to the state before…' });
    if (v !== undefined && (await askConfirm('Restore checkpoint', 'Undo all agent changes made since then? Files changed by commands (not by edit tools) are not affected.', 'Restore', true))) await F.agent.restoreTo(v);
  },
  finishRun() {
    const ck = F.agent.runCk; if (!ck || !ck.files.size) return; F.agent.runCk = null; F.agent.checkpoints.push(ck); if (F.agent.checkpoints.length > 20) F.agent.checkpoints.shift();
    const card = el('div', { class: 'toolcard changes' }, el('div', { class: 'th' }, el('span', { class: 't', text: `Changes · ${ck.files.size} file${ck.files.size > 1 ? 's' : ''}` }), el('span', { class: 'st' }, el('button', { class: 'btn ghost small', text: 'Revert all', onclick: async () => { for (const [p, b] of ck.files) await F.agent.restoreFile(p, b); card.querySelectorAll('.crow').forEach(r => r.classList.add('reverted')); toast('Reverted all changes from this run'); } }))));
    for (const [p, before] of ck.files) {
      const after = ck.after.get(p) || '', stats = F.agent.lineStats(before || '', after);
      const row = el('div', { class: 'crow' }, el('span', { class: 'ico', html: F.fileIcon(P.basename(p)) }), el('span', { class: 'cname', text: P.rel(p, F.agent.root()) + (before === null ? ' (new)' : '') }), el('span', { class: 'cstat' }, el('b', { class: 'add', text: '+' + stats.add }), ' ', el('b', { class: 'del', text: '−' + stats.del })),
        el('button', { class: 'btn ghost small', text: 'Diff', onclick: () => F.agent.reviewModal({ path: p, before: before || '', after }) }),
        el('button', { class: 'btn ghost small', text: 'Revert', onclick: async () => { await F.agent.restoreFile(p, before); row.classList.add('reverted'); } }));
      card.append(row);
    }
    $('#agent-log').append(card); F.agent.scroll();
  },
  reviewModal({ path, before, after, approve }) {
    return new Promise(resolve => {
      const M = F.editor.monaco, lang = (window.langByExt(P.ext(path)) || { monaco: 'plaintext' }).monaco, st = F.agent.lineStats(before, after);
      const host = el('div', { class: 'diff-host' }); let done = false, close, orig, mod, de;
      const dispose = () => { try { de && de.dispose(); orig && orig.dispose(); mod && mod.dispose(); } catch { /* already gone */ } };
      const finish = v => { if (done) return; done = true; dispose(); close(); resolve(v); };
      const footer = approve ? [el('button', { class: 'btn ghost', text: 'Deny', onclick: () => finish('deny') }), el('button', { class: 'btn', text: 'Apply change', onclick: () => finish('apply') })] : [el('button', { class: 'btn', text: 'Close', onclick: () => finish('close') })];
      const modal = el('div', { class: 'modal diff-modal' }, el('div', { class: 'mh' }, el('span', { class: 'ico', html: F.fileIcon(P.basename(path)) }), el('span', { text: '  ' + P.rel(path, F.agent.root()) }), el('span', { class: 'cstat', style: { marginLeft: '12px' } }, el('b', { class: 'add', text: '+' + st.add }), ' ', el('b', { class: 'del', text: '−' + st.del })), el('div', { class: 'spacer' }), el('span', { class: 'hint', text: 'before → after' })), host, el('div', { class: 'mf' }, footer));
      close = openOverlay(modal, { align: 'center', onClose: () => { if (!done) { done = true; dispose(); resolve('close'); } } });
      orig = M.editor.createModel(before, lang); mod = M.editor.createModel(after, lang);
      de = M.editor.createDiffEditor(host, { readOnly: true, renderSideBySide: true, automaticLayout: true, originalEditable: false, fontFamily: F.settings.data.fontFamily, fontSize: F.settings.data.fontSize - 1, scrollBeyondLastLine: false, minimap: { enabled: false } });
      de.setModel({ original: orig, modified: mod }); F.agent.lastDiff = de;
    });
  },

  // ---------- fix until it passes ----------
  async guessTestCommand() {
    const root = F.agent.root(), win = F.info.platform === 'win32';
    const pj = await forge.fs.readFile(P.join(root, 'package.json'));
    if (pj.content) { try { const t = (JSON.parse(pj.content).scripts || {}).test; if (t && !/no test specified/.test(t)) return 'npm test'; } catch { /* ignore */ } }
    const files = await forge.fs.listFiles(root); if (Array.isArray(files) && files.some(f => /(^|[\\/])(test_[^\\/]*|[^\\/]*_test)\.py$/.test(f))) return (win ? 'python' : 'python3') + ' -m pytest -x -q';
    const d = F.editor.active; if (d) { const { current } = F.runner.forFile(d.path); if (current) return F.runner.chain(current.steps.map(x => F.runner.expand(x, d.path))); }
    return '';
  },
  async fixLoop() {
    if (F.agent.running || F.agent.fixing) return toast('The agent is busy');
    const cmd = await askInput('Run this command and let the agent fix failures until it passes', await F.agent.guessTestCommand(), { placeholder: 'npm test' }); if (!cmd) return;
    F.layout.reveal('agent'); const root = F.agent.root(), rounds = F.settings.data.agent.fixRounds || 4;
    F.agent.fixing = true; F.agent.stopped = false; F.agent.setSending(true); F.agent.rulesText = await F.index.rules();
    try {
      for (let r = 1; r <= rounds && !F.agent.stopped; r++) {
        F.agent.add('note', `Running \`${cmd}\` (round ${r}/${rounds})…`);
        const res = await forge.exec(root, cmd, 180000), out = (res.stdout + (res.stderr ? '\n' + res.stderr : '')).trim();
        if (res.code === 0) { F.agent.add('note', `✓ \`${cmd}\` passes${r > 1 ? ` after ${r - 1} fix round${r > 2 ? 's' : ''}` : ''}.`); return; }
        if (r === rounds) { F.agent.add('error', `Still failing after ${rounds} rounds (exit ${res.code}). Last output:\n${out.slice(-600)}`); return; }
        const before = F.agent.editsCount, text = `The command \`${cmd}\` failed (exit code ${res.code}). Output:\n\`\`\`\n${out.slice(-5000)}\n\`\`\`\nFind the cause and fix the code with minimal edits. Do not run the command yourself – I will re-run it after your changes.`;
        for (const m of F.agent.history) if (m.role === 'user' && m.raw !== undefined) { m.content = m.raw + '\n[earlier editor context omitted]'; delete m.raw; }
        F.agent.add('user', `Fix round ${r}: \`${cmd}\` failed (exit ${res.code})`);
        F.agent.history.push({ role: 'user', content: text + (await F.agent.contextBlock()), raw: text });
        await F.agent.loop(); F.agent.setSending(true);
        if (F.agent.editsCount === before && !F.agent.stopped) { F.agent.add('note', 'The agent made no changes, so I stopped.'); return; }
      }
    } finally { F.agent.fixing = false; F.agent.setSending(false); }
  },

  async undoLast() {
    const u = F.agent.undo.pop(); if (!u) return toast('Nothing to undo');
    if (u.before == null) await forge.fs.trash(u.path); else { await forge.fs.writeFile(u.path, u.before); await F.editor.applyExternal(u.path, u.before); }
    toast('Reverted ' + P.basename(u.path)); F.explorer.render(); F.explorer.refreshGit();
  },
};

function safeJson(s) { try { return JSON.parse(s); } catch { return {}; } }
// Fallback for models that print tool calls as text.
function extractToolCalls(text) {
  const calls = []; let rest = text;
  const tryAdd = raw => { const j = safeJson(raw.trim()); const o = Array.isArray(j) ? j : [j]; let ok = false; for (const c of o) if (c && c.name && TOOLS.some(t => t.name === c.name)) { calls.push({ name: c.name, arguments: c.arguments || c.parameters || {} }); ok = true; } return ok; };
  rest = rest.replace(/<tool_call>([\s\S]*?)(<\/tool_call>|$)/g, (m, j) => (tryAdd(j) ? '' : m));
  if (!calls.length) rest = rest.replace(/```(?:json|tool)?\s*([\s\S]*?)```/g, (m, j) => (/"name"\s*:/.test(j) && tryAdd(j) ? '' : m));
  if (!calls.length && /^\s*\{[\s\S]*"name"[\s\S]*\}\s*$/.test(rest) && tryAdd(rest)) rest = '';
  return { calls, rest: rest.trim() };
}
function renderMd(src) {
  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const parts = src.split(/```(\w*)\n?([\s\S]*?)(?:```|$)/g); let out = '';
  for (let i = 0; i < parts.length; i += 3) {
    out += esc(parts[i] || '').replace(/`([^`\n]+)`/g, '<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');
    if (i + 2 < parts.length) out += `<pre>${esc(parts[i + 2])}</pre>`;
  }
  return out;
}

// ======================= dock (agent / preview tabs) =======================
F.dock = { show: id => F.layout.reveal(id), tab() {} };   // kept for older call sites

// ======================= live preview =======================
F.preview = {
  file: null, root: null, port: 0, width: '100%',
  init() {
    const pane = F.layout.panels.preview.el;
    pane.append(el('div', { id: 'preview-bar' }, el('span', { id: 'preview-url', text: 'Open an HTML file and press Run' }),
      el('select', { id: 'preview-size', title: 'Viewport', onchange: e => { F.preview.width = e.target.value; $('#preview-frame').style.width = e.target.value; } },
        [['100%', 'Fit'], ['375px', 'Phone'], ['768px', 'Tablet'], ['1280px', 'Desktop']].map(o => el('option', { value: o[0], text: o[1] }))),
      el('button', { class: 'tb-icon', title: 'Reload', html: F.ui('refresh'), onclick: () => forge.preview.reload() }),
      el('button', { class: 'tb-icon', title: 'Open in browser', html: F.ui('external'), onclick: () => F.preview.file && forge.shell.open(F.preview.url()) })),
      el('div', { id: 'preview-frame-wrap' }, el('iframe', { id: 'preview-frame', sandbox: 'allow-scripts allow-forms allow-modals allow-popups allow-same-origin' })));
  },
  url() { return `http://127.0.0.1:${F.preview.port}/` + P.rel(F.preview.file, F.preview.root).split('/').map(encodeURIComponent).join('/'); },
  async show(file) {
    const ws = F.explorer.root, scr = F.explorer.scratchRoot;
    const root = ws && P.inside(file, ws) ? ws : scr && P.inside(file, scr) ? P.dirname(file) : P.dirname(file);
    const r = await forge.preview.start(root); if (r.error) return toast(r.error, 'error');
    F.preview.root = root; F.preview.port = r.port; F.preview.file = file;
    if (/\.(css|js|json)$/i.test(file)) { const sib = ['index.html'].map(n => P.join(root, n))[0]; if ((await forge.fs.stat(sib)).exists) F.preview.file = sib; }
    $('#preview-url').textContent = F.preview.url(); $('#preview-frame').src = F.preview.url();
    for (const d of F.editor.docs.values()) if (d.dirty && P.inside(d.path, root)) forge.preview.overlay(d.path, d.model.getValue());
    F.dock.show('preview');
  },
  onDocChange: debounce(doc => { if (F.preview.file && P.inside(doc.path, F.preview.root)) forge.preview.overlay(doc.path, doc.model.getValue()); }, 150),
  reloadSoon: debounce(() => { if (F.preview.file) forge.preview.reload(); }, 200),
};

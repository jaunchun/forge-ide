// Forge Smart Complete.
// Instead of only continuing the characters you are typing, it works out what you are building:
//   1. INTENT   – comment above the cursor? opened a function body? inside call arguments? plain line?
//   2. CONTEXT  – imported files (signatures), similar code in open tabs, language-server type info,
//                 nearby errors, your recent edits and the project's dependencies
//   3. PROMPT   – repo-level fill-in-the-middle prompt (Qwen2.5-Coder format; comment-style for other models)
//   4. SHAPING  – block-aware trimming, dedupe against the code that follows, overlap fitting
//   5. LEARNING – tracks accepted/ignored suggestions and adapts how eagerly it speaks
// Plus: Alt+\ "deep suggest" with the chat model, and "Fix with Forge AI" quick fixes on errors/warnings.
(function () {
  const FIM = {
    qwen: { repo: true, f: (p, s) => `<|fim_prefix|>${p}<|fim_suffix|>${s}<|fim_middle|>`, stop: ['<|fim_pad|>', '<|endoftext|>', '<|fim_prefix|>', '<|fim_suffix|>', '<|file_sep|>', '<|repo_name|>'] },
    starcoder: { f: (p, s) => `<fim_prefix>${p}<fim_suffix>${s}<fim_middle>`, stop: ['<file_sep>', '<|endoftext|>', '<fim_prefix>', '<fim_suffix>'] },
    deepseek: { f: (p, s) => `<｜fim▁begin｜>${p}<｜fim▁hole｜>${s}<｜fim▁end｜>`, stop: ['<｜end▁of▁sentence｜>', '<｜fim▁begin｜>'] },
    codellama: { f: (p, s) => `<PRE> ${p} <SUF>${s} <MID>`, stop: ['<EOT>', '<PRE>', '<SUF>'] },
  };
  const fimFor = name => { const n = (name || '').toLowerCase(); return /starcoder|stable-code/.test(n) ? FIM.starcoder : /deepseek/.test(n) ? FIM.deepseek : /codellama/.test(n) ? FIM.codellama : FIM.qwen; };
  const HASH_LANGS = new Set(['python', 'shell', 'ruby', 'yaml', 'powershell', 'perl']);
  const cmt = lang => (HASH_LANGS.has(lang) ? '#' : lang === 'lua' || lang === 'sql' ? '--' : '//');
  const STOP_WORDS = new Set('const let var function return this that else true false null undefined new for while if import export from class def self with async await try catch finally throw int char void bool float double static public private struct enum typedef include using namespace std string'.split(' '));
  const norm = p => { const out = []; for (const s of p.replace(/\\/g, '/').split('/')) { if (s === '..') out.pop(); else if (s !== '.') out.push(s); } return out.join('/'); };
  const tokens = text => { const s = new Set(); for (const m of text.matchAll(/[A-Za-z_]\w{2,}/g)) { const w = m[0].toLowerCase(); if (!STOP_WORDS.has(w)) s.add(w); } return s; };
  const jaccard = (a, b) => { let i = 0; for (const x of a) if (b.has(x)) i++; return i / (a.size + b.size - i || 1); };
  // net number of unclosed ( [ { in a snippet (ignores brackets inside strings)
  const netOpen = t => { let d = 0, q = null; for (let k = 0; k < t.length; k++) { const ch = t[k]; if (q) { if (ch === '\\') k++; else if (ch === q) q = null; continue; } if (ch === '"' || ch === "'" || ch === '`') q = ch; else if ('([{'.includes(ch)) d++; else if (')]}'.includes(ch)) d--; } return d; };
  const stripFences = t => t.replace(/^\s*```[\w+-]*\n?/, '').replace(/\n?```\s*$/, '');

  F.smart = {
    cache: new Map(), fileCache: new Map(), hoverCache: new Map(), proj: { at: 0, text: '' }, edits: [], deepHit: null, lastShown: null, lastErr: 0, seq: 0,
    stats: { shown: 0, accepted: 0, partial: 0, recent: [], byMode: {} },

    // ---------------- 1. INTENT ----------------
    detectIntent(model, pos) {
      const lang = model.getLanguageId(), c = cmt(lang), line = model.getLineContent(pos.lineNumber);
      const before = line.slice(0, pos.column - 1), after = line.slice(pos.column - 1), t = before.trim();
      let n = pos.lineNumber - 1; while (n > 0 && !model.getLineContent(n).trim()) n--;
      const prev = n > 0 ? model.getLineContent(n).trim() : '';
      const isComment = s => s.startsWith(c) || s.startsWith('/*') || s.startsWith('*') || (lang === 'python' && (s.startsWith('"""') || s.endsWith('"""')));
      if (!t) {
        if (prev && isComment(prev)) return { mode: 'comment', lang, prevLine: n };
        if (prev && /[{:]$/.test(prev) && !isComment(prev)) return { mode: 'body', lang, prevLine: n };
        if (prev && F.settings.data.autocomplete.insertMode !== false) {   // blank line in the middle of existing code: fill-in-the-middle is what the model is best at
          let nx = pos.lineNumber + 1; const total = model.getLineCount(); while (nx <= total && !model.getLineContent(nx).trim()) nx++;
          const next = nx <= total ? model.getLineContent(nx) : '';
          if (next.trim() && (/^\s+/.test(line) || /^\s+/.test(model.getLineContent(n)) || /^\s+|^\s*[})\]]/.test(next))) return { mode: 'insert', lang, prevLine: n };
        }
        return { mode: 'none', lang };
      }
      const sig = lang === 'python' ? /^(async\s+)?def\s|^class\s|^(if|elif|else|for|while|with|try|except|finally)\b/.test(t) && /:$/.test(t) : /\{$/.test(t) && (/\)\s*(const|noexcept|override)?\s*\{$/.test(t) || /^(class|struct|namespace|enum|else|do|try)\b/.test(t) || /=>\s*\{$/.test(t));
      if (sig && !after.trim()) return { mode: 'body', lang, prevLine: pos.lineNumber, inline: true };
      let depth = 0; for (const ch of before) { if (ch === '(') depth++; else if (ch === ')') depth = Math.max(0, depth - 1); }
      if (depth > 0) return { mode: 'args', lang };
      return { mode: 'line', lang };
    },

    // ---------------- 2. CONTEXT ----------------
    noteEdit(doc, e) { for (const ch of e.changes) { F.smart.edits.push({ path: doc.path, line: ch.range.startLineNumber, t: Date.now() }); } if (F.smart.edits.length > 12) F.smart.edits.splice(0, F.smart.edits.length - 12); },
    async relatedFiles(doc) {
      const model = doc.model, lang = model.getLanguageId(), text = model.getValue().slice(0, 30000), dir = P.dirname(doc.path), root = F.explorer.root || dir, out = new Set();
      const first = async cands => { for (const c of cands) { const st = await forge.fs.stat(c); if (st.exists && !st.dir) { out.add(c); return; } } };
      const J = (...a) => norm(P.join(...a));
      if (lang === 'javascript' || lang === 'typescript') {
        const ex = ['', '.js', '.ts', '.jsx', '.tsx', '.mjs', '/index.js', '/index.ts'];
        for (const m of text.matchAll(/(?:from\s+|require\(\s*|import\s*\(?\s*)['"](\.{1,2}\/[^'"]+)['"]/g)) await first(ex.map(e => J(dir, m[1]) + e));
      } else if (lang === 'python') {
        for (const m of text.matchAll(/^\s*(?:from\s+([\w.]+)\s+import|import\s+([\w.]+))/gm)) { const mod = (m[1] || m[2]).replace(/\./g, '/'); await first([J(dir, mod + '.py'), J(root, mod + '.py'), J(dir, mod, '__init__.py'), J(root, mod, '__init__.py')]); }
      } else if (lang === 'c' || lang === 'cpp') {
        for (const m of text.matchAll(/^\s*#\s*include\s+"([^"]+)"/gm)) await first([J(dir, m[1]), J(root, m[1]), J(root, 'include', m[1])]);
        const stem = P.stem(doc.path), ext = P.ext(doc.path), sib = /^(h|hpp|hh)$/.test(ext) ? ['cpp', 'c', 'cc'] : ['h', 'hpp', 'hh'];
        await first(sib.map(e => J(dir, stem + '.' + e)));
      } else if (lang === 'rust') {
        for (const m of text.matchAll(/^\s*(?:pub\s+)?mod\s+(\w+)\s*;/gm)) await first([J(dir, m[1] + '.rs'), J(dir, m[1], 'mod.rs')]);
      }
      return [...out].filter(p => !P.same(p, doc.path)).slice(0, 5);
    },
    skeleton(text, lang) {
      const RE = {
        javascript: /^\s*(?:export\s+(?:default\s+)?)?(?:async\s+)?(?:function\*?|class|interface|type|enum)\s+\w+.*|^\s*(?:export\s+)?(?:const|let|var)\s+\w+\s*=\s*(?:async\s*)?(?:\(|function|\w+\s*=>).*|^ {2,}(?:async\s+|static\s+|get\s+|set\s+)*[\w$]+\s*\([^)]*\)\s*\{/,
        python: /^\s*(?:async\s+def|def|class)\s+\w+.*:/,
        c: /^(?:[A-Za-z_][\w:<>,*&\s]*\s+[*&]?[A-Za-z_]\w*\s*\([^;{]*\)\s*(?:const)?\s*[;{]?|(?:typedef\s+)?(?:struct|class|enum|union|namespace)\s+\w+.*|#\s*define\s+\w+.*)/,
        go: /^(?:func|type)\s+.*/, rust: /^\s*(?:pub\s+)?(?:fn|struct|enum|trait|impl)\b.*/, java: /^\s*(?:public|private|protected)\s.*[({]\s*$/,
      };
      const re = RE[lang] || RE[lang === 'typescript' ? 'javascript' : lang === 'cpp' ? 'c' : lang];
      if (!re) return text.split('\n').slice(0, 25).join('\n');
      return text.split('\n').filter(l => re.test(l)).map(l => l.replace(/\s*\{\s*$/, ' {…}').slice(0, 160)).slice(0, 45).join('\n');
    },
    async skeletonOf(path) {
      const open = F.editor.getDoc(path), c = F.smart.fileCache.get(path);
      if (open) return F.smart.skeleton(open.model.getValue(), open.model.getLanguageId());
      if (c && Date.now() - c.t < 30000) return c.skel;
      const r = await forge.fs.readFile(path); if (r.error || r.binary) return '';
      const lang = (window.langByExt(P.ext(path)) || {}).monaco || 'plaintext', skel = F.smart.skeleton(r.content, lang);
      F.smart.fileCache.set(path, { t: Date.now(), skel }); return skel;
    },
    similar(doc, model, pos) {
      const L = []; for (let n = Math.max(1, pos.lineNumber - 12); n <= pos.lineNumber; n++) L.push(model.getLineContent(n));
      const q = tokens(L.join('\n')); if (q.size < 3) return [];
      const res = [];
      for (const d of F.editor.docs.values()) {
        if (d === doc) continue; const text = d.model.getValue(); if (text.length > 200000) continue; const lines = text.split('\n');
        let best = null;
        for (let i = 0; i < lines.length; i += 6) { const win = lines.slice(i, i + 16).join('\n'), sc = jaccard(q, tokens(win)); if (sc > 0.12 && (!best || sc > best.score)) best = { path: d.path, text: win, score: sc }; }
        if (best) res.push(best);
      }
      return res.sort((a, b) => b.score - a.score).slice(0, 2);
    },
    async projectInfo() {
      const root = F.explorer.root; let text = '';
      if (F.smart.proj.root === root && Date.now() - F.smart.proj.at < 60000) return F.smart.proj.text;
      if (root) {
        const pj = await forge.fs.readFile(P.join(root, 'package.json'));
        if (pj.content) { try { const j = JSON.parse(pj.content); text = `Node project "${j.name || ''}" using ${Object.keys({ ...j.dependencies, ...j.devDependencies }).slice(0, 12).join(', ')}`; } catch { /* ignore */ } }
        if (!text) { const rq = await forge.fs.readFile(P.join(root, 'requirements.txt')); if (rq.content) text = 'Python project using ' + rq.content.split('\n').map(l => l.split(/[=<>~]/)[0].trim()).filter(Boolean).slice(0, 12).join(', '); }
      }
      F.smart.proj = { at: Date.now(), text, root }; return text;
    },
    async lspInfo(doc, model, pos, intent) {
      if (!doc || !doc.lsp || !F.settings.data.autocomplete.lsp) return '';
      const line = model.getLineContent(pos.lineNumber), before = line.slice(0, pos.column - 1);
      let col = pos.column;
      const mm = /([A-Za-z_]\w*)\s*(?:\.|->|::)\s*\w*$/.exec(before) || (intent.mode === 'args' ? /([A-Za-z_]\w*)\s*\([^()]*$/.exec(before) : null);
      if (mm) col = mm.index + mm[1].length; else { const w = /([A-Za-z_]\w*)$/.exec(before); if (!w) return ''; col = pos.column - 1; }
      const key = doc.lsp.uri + ':' + model.getVersionId() + ':' + pos.lineNumber + ':' + col;
      if (F.smart.hoverCache.has(key)) return F.smart.hoverCache.get(key);
      const r = await Promise.race([F.lsp.rawHover(doc, { lineNumber: pos.lineNumber, column: col }).catch(() => null), sleep(250).then(() => null)]);
      let txt = ''; if (r && r.contents) { const c = r.contents; txt = (typeof c === 'string' ? c : Array.isArray(c) ? c.map(x => x.value || x).join(' ') : c.value || '').replace(/```\w*/g, '').replace(/\s+/g, ' ').trim().slice(0, 240); }
      F.smart.hoverCache.set(key, txt); if (F.smart.hoverCache.size > 60) F.smart.hoverCache.delete(F.smart.hoverCache.keys().next().value);
      return txt;
    },
    async buildContext(doc, model, pos, intent, budget) {
      const ac = F.settings.data.autocomplete, ctx = { blocks: [], hints: [] }, rootDir = F.explorer.root || P.dirname(doc.path);
      if (!ac.projectContext) return ctx;
      const relp = p => P.rel(p, rootDir).replace(/^\//, ''); let used = 0;
      const add = (path, text, kind) => { text = (text || '').trim(); if (!text) return; if (text.length > 1400) text = text.slice(0, 1400); if (used + text.length > budget) return; used += text.length; ctx.blocks.push({ path, text, kind }); };
      const [proj, related, info, rules] = await Promise.all([F.smart.projectInfo(), F.smart.relatedFiles(doc), F.smart.lspInfo(doc, model, pos, intent), F.index.rules()]);
      for (const p of related) add(relp(p), await F.smart.skeletonOf(p), 'related');
      for (const s of F.smart.similar(doc, model, pos)) add(relp(s.path), s.text, 'similar');
      if (ac.projectIndex && F.index.status.ready) {      // relevant code from files you have not opened
        const q = []; for (let n = Math.max(1, pos.lineNumber - 6); n <= pos.lineNumber; n++) q.push(model.getLineContent(n));
        const hits = await F.index.search(q.join('\n'), 2, { path: doc.path, start: 1, end: model.getLineCount() });
        for (const h of hits) if (!ctx.blocks.some(b => b.path === relp(h.path))) add(relp(h.path), h.text, 'semantic');
      }
      if (rules) ctx.hints.push('Project rules: ' + rules.replace(/\s+/g, ' ').slice(0, 700));
      if (proj) ctx.hints.push('Project: ' + proj);
      if (info) ctx.hints.push('Symbol info: ' + info);
      const S = F.editor.monaco.MarkerSeverity;
      for (const mk of F.editor.monaco.editor.getModelMarkers({ resource: model.uri }).filter(x => x.severity >= S.Warning && Math.abs(x.startLineNumber - pos.lineNumber) <= 2).slice(0, 2)) ctx.hints.push(`Problem near cursor (line ${mk.startLineNumber}): ${mk.message.slice(0, 140)}`);
      const now = Date.now(); const seen = new Set();
      for (const e of F.smart.edits.slice().reverse()) {
        if (now - e.t > 300000 || (P.same(e.path, doc.path) && Math.abs(e.line - pos.lineNumber) < 2)) continue;
        const d = F.editor.getDoc(e.path); if (!d || e.line > d.model.getLineCount()) continue; const tx = d.model.getLineContent(e.line).trim(); const k = e.path + e.line;
        if (tx.length > 3 && !seen.has(k)) { seen.add(k); ctx.hints.push(`Recently edited ${P.basename(e.path)}:${e.line}: ${tx.slice(0, 140)}`); }
        if (seen.size >= 3) break;
      }
      return ctx;
    },

    // ---------------- 3. PROMPT ----------------
    textAround(model, pos, rest, sufMax = 1200) {
      const ac = F.settings.data.autocomplete, total = model.getLineCount();
      let prefix = model.getValueInRange({ startLineNumber: 1, startColumn: 1, endLineNumber: pos.lineNumber, endColumn: pos.column });
      if (prefix.length > ac.prefixChars) { prefix = prefix.slice(-ac.prefixChars); const nl = prefix.indexOf('\n'); if (nl > 0 && nl < 300) prefix = prefix.slice(nl + 1); }
      let suffix = model.getValueInRange({ startLineNumber: pos.lineNumber, startColumn: pos.column + rest.length, endLineNumber: total, endColumn: model.getLineMaxColumn(total) });
      if (suffix.length > sufMax) { suffix = suffix.slice(0, sufMax); const nl = suffix.lastIndexOf('\n'); if (nl > 200) suffix = suffix.slice(0, nl); }
      return { prefix, suffix };
    },
    assemble(doc, model, pos, ctx, fim, prefix, suffix) {
      const rootDir = F.explorer.root || P.dirname(doc.path), rel = P.rel(doc.path, rootDir).replace(/^\//, ''), lang = model.getLanguageId(), c = cmt(lang);
      if (fim.repo) {
        let p = `<|repo_name|>${P.basename(rootDir) || 'project'}\n`;
        if (ctx.hints.length) p += `<|file_sep|>notes.txt\n${ctx.hints.join('\n')}\n`;
        for (const b of ctx.blocks) p += `<|file_sep|>${b.path}\n${b.text}\n`;
        return p + `<|file_sep|>${rel}\n` + fim.f(prefix, suffix);
      }
      let head = ''; // other FIM models: put context in comments at the top of the file
      for (const h of ctx.hints) head += `${c} ${h}\n`;
      for (const b of ctx.blocks) head += `${c} --- ${b.path} ---\n` + b.text.split('\n').map(l => `${c} ${l}`).join('\n') + '\n';
      return fim.f(head + prefix, suffix);
    },

    // ---------------- 4. SHAPING ----------------
    // Cut a multi-line suggestion to one logical unit (the block you are in / the thing you described).
    trimBlock(text, lang, intent, indent, maxLines, truncated) {
      let lines = text.replace(/\r/g, '').split('\n');
      if (truncated && lines.length > 1) lines.pop();                 // last line was cut mid-way by the token limit
      const out = [];
      if (lang === 'python') {
        const base = indent;
        let defs = 0;
        for (let i = 0; i < lines.length; i++) {
          const l = lines[i], ind = (/^\s*/.exec(l)[0] || '').length;
          if (!l.trim()) { out.push(l); continue; }
          if (i === 0 && !text.startsWith('\n') && !intent.inline) { out.push(l); continue; }     // continues the current line
          if (intent.mode === 'body' ? ind <= base : ind < base) break;                           // dedent = end of block
          if (intent.mode === 'comment' && /^\s*(def|class)\s/.test(l) && ind === base) { if (++defs > 1) break; }
          out.push(l);
          if (out.length >= maxLines) break;
        }
      } else {
        let depth = intent.mode === 'body' ? 1 : 0, started = false;
        outer: for (let i = 0; i < lines.length; i++) {
          const l = lines[i];
          if (!l.trim() && started && depth <= (intent.mode === 'body' ? 1 : 0) && i > 0) break;   // blank line between units
          let cut = -1;
          for (let k = 0, q = null; k < l.length; k++) {
            const ch = l[k];
            if (q) { if (ch === '\\') k++; else if (ch === q) q = null; continue; }
            if (ch === '"' || ch === "'" || ch === '`') { q = ch; continue; }
            if (ch === '/' && l[k + 1] === '/') break;
            if (ch === '{' || ch === '(' || ch === '[') depth++;
            else if (ch === '}' || ch === ')' || ch === ']') { depth--; if (depth < (intent.mode === 'body' ? 1 : 0)) { cut = k; break; } }
          }
          if (cut >= 0) { const head = l.slice(0, cut).trimEnd(); if (head.trim()) out.push(head); break outer; }   // closing brace of the enclosing block belongs to the editor
          out.push(l); if (l.trim()) started = true;
          if (out.length >= maxLines) break;
        }
      }
      while (out.length && !out[out.length - 1].trim()) out.pop();
      return out.join('\n');
    },
    // the model sometimes starts re-typing the code that already follows the cursor: cut there
    cutRepeat(text, suffix) {
      const seen = new Set(suffix.split('\n').slice(0, 16).map(l => l.trim()).filter(l => l.length > 5)), out = [];
      for (const l of text.split('\n')) { if (l.trim().length > 5 && seen.has(l.trim())) break; out.push(l); }
      while (out.length && !out[out.length - 1].trim()) out.pop();
      return out.join('\n');
    },
    accept(text, after, suffix, mode, lang, prevLines) {
      if (!text || !text.trim()) return null;
      if (/<\|[a-z_]+\|>|<fim_|<｜|<PRE>|<SUF>|<MID>/.test(text)) return null;                       // leaked control tokens
      const nextLine = (suffix.split('\n').find((l, i) => i > 0 && l.trim()) || '').trim();
      const first = text.split('\n').find(l => l.trim()); if (!first) return null;
      if (mode !== 'line' && mode !== 'args' && nextLine && first.trim() === nextLine && text.split('\n').filter(l => l.trim()).length <= 2) return null;   // just repeats the code below
      if (prevLines.length && first.trim().length > 6 && first.trim() === prevLines[prevLines.length - 1].trim()) return null;                          // loops on the previous line
      return window.fitCompletion(text, after);
    },

    // ---------------- 5. COMPLETE ----------------
    async complete(model, pos, token, opts = {}) {
      const S = F.settings.data, ac = S.autocomplete, doc = F.editor.getDoc(model.uri.fsPath || model.uri.path); if (!doc) return null;
      const basic = ac.engine === 'basic', intent = F.smart.detectIntent(model, pos); if (intent.mode === 'none' && !opts.deep) return null;
      if (opts.deep && intent.mode === 'none') intent.mode = 'body';
      const line = model.getLineContent(pos.lineNumber), before = line.slice(0, pos.column - 1), after = line.slice(pos.column - 1);
      if (!opts.deep) {
        if (intent.mode === 'line' && before.trim().length < ac.minChars) return null;
        if ((!ac.blocks || basic) && (intent.mode === 'comment' || intent.mode === 'body')) intent.mode = 'line';
        if (basic && intent.mode === 'insert') return null;
        if (ac.midLine === false && !/^[\w$]*[)\]}'"`;,\s]*$/.test(after)) return null;   // only at the end of a line
      }
      const rest = (after.match(/^[\w$]+/) || [''])[0], { prefix, suffix } = F.smart.textAround(model, pos, rest, intent.mode === 'insert' ? 1800 : 1200);
      const modelName = opts.deep ? S.ollama.chatModel : (ac.model || S.ollama.completionModel), fim = fimFor(modelName), block = intent.mode === 'comment' || intent.mode === 'body' || (intent.mode === 'insert' && ac.blocks);
      const ctx = basic && !opts.deep ? { blocks: [], hints: [] } : await F.smart.buildContext(doc, model, pos, intent, ac.contextChars);
      if (token.isCancellationRequested) return null;
      const t0 = performance.now(), id = 'c' + (++F.smart.seq); token.onCancellationRequested(() => forge.ollama.abort(id));
      let raw, reason, conf = null;
      if (opts.deep) {
        const body = ctx.blocks.map(b => `### ${b.path}\n${b.text}`).join('\n\n'), rel = P.rel(doc.path, F.explorer.root || P.dirname(doc.path)).replace(/^\//, '');
        const prompt = `${ctx.hints.length ? 'Notes:\n' + ctx.hints.join('\n') + '\n\n' : ''}${body ? 'Related code:\n' + body + '\n\n' : ''}File: ${rel}\n${prefix}<CURSOR>${suffix}`;
        const r = await forge.ollama.complete(id, { model: modelName, system: 'You are an expert pair-programmer inside an IDE. Work out what the developer is trying to build and write the code they most likely want at <CURSOR>. Output ONLY the code to insert, no markdown fences and no explanations. Prefer finishing the whole logical unit (function body, loop, handler or the next few related statements). Match the file\'s style, naming and imports, and reuse the functions and types shown in the related code.', prompt, keep_alive: '30m', options: { temperature: 0.2, num_predict: Math.round(ac.blockTokens * 1.5), num_ctx: S.ollama.numCtx } });
        raw = r.error ? null : stripFences(r.text || ''); reason = r.reason; if (r.error) { F.smart.fail(r.error); return null; }
      } else {
        const key = [intent.mode, modelName, prefix.slice(-500), after.slice(0, 80), suffix.slice(0, 200), ctx.blocks.length, ctx.hints.length].join('\u0001');
        if (!opts.sample && F.smart.cache.has(key)) { const hit = F.smart.cache.get(key); F.smart.cache.delete(key); F.smart.cache.set(key, hit); return hit ? { ...hit, cached: true } : null; }
        const prompt = F.smart.assemble(doc, model, pos, ctx, fim, prefix, suffix);
        const stops = [...fim.stop, ...(block ? (intent.mode === 'insert' ? ['\n\n'] : ['\n\n\n']) : ['\n'])];
        const r = await forge.ollama.complete(id, { model: modelName, prompt, raw: true, keep_alive: '30m', ...(ac.confidence !== 'off' ? { logprobs: true } : {}), options: { ...(opts.sample ? { seed: opts.sample.seed } : {}), temperature: opts.sample ? opts.sample.temperature : block ? 0.15 : 0.05, num_predict: block ? (intent.mode === 'insert' ? Math.min(ac.blockTokens, 140) : ac.blockTokens) : intent.mode === 'args' ? 32 : ac.maxTokens, num_ctx: 4096, stop: stops } });
        if (token.isCancellationRequested) return null;
        if (r.error) { F.smart.fail(r.error); return null; }
        raw = r.text || ''; reason = r.reason; F.smart.promptSent = prompt; conf = F.smart.confidenceOf(r.logprobs);
        F.smart.pendingKey = key;
      }
      if (token.isCancellationRequested || raw == null) return null;
      const need = { low: 0.2, medium: 0.4, high: 0.6 }[ac.confidence];
      if (!opts.deep && need && conf !== null && conf < need) { if (!opts.sample) F.smart.cache.set(F.smart.pendingKey, null); return null; }   // the model is unsure: stay quiet
      let text = raw;
      if (block || opts.deep) {
        const indent = (/^\s*/.exec(intent.mode === 'body' && !intent.inline ? model.getLineContent(intent.prevLine) : line)[0] || '').length;
        text = F.smart.trimBlock(text, intent.lang, intent, indent, opts.deep ? 40 : intent.mode === 'insert' ? 8 : 25, reason === 'length');
        text = F.smart.cutRepeat(text, suffix);
      } else text = text.split('\n')[0];
      if (intent.mode === 'insert' && !block) text = text.split('\n')[0];
      if (!before.trim()) {                                          // cursor is on an empty/indented line: don't add blank lines or double the indentation
        text = text.replace(/^(?:[ \t]*\n)+/, '');
        if (before) { const lead = /^[ \t]*/.exec(text)[0]; text = text.slice(Math.min(lead.length, before.length)); }
      }
      const prevLines = []; for (let n = Math.max(1, pos.lineNumber - 3); n < pos.lineNumber; n++) prevLines.push(model.getLineContent(n));
      let fit = F.smart.accept(text, after, suffix, intent.mode, intent.lang, prevLines);
      // mid-line: the suggestion must not change how many brackets the line leaves open (that is what "confused" completions do)
      if (fit && after.trim() && !text.includes('\n') && netOpen(before + fit.text + after.slice(fit.replaceLen)) !== netOpen(before + after)) fit = null;
      const res = fit ? { text: fit.text, replaceLen: fit.replaceLen, conf, mode: intent.mode, ms: Math.round(performance.now() - t0), ctx: ctx.blocks.length + ctx.hints.length } : null;
      if (!opts.deep && !opts.sample) { F.smart.cache.set(F.smart.pendingKey, res); if (F.smart.cache.size > 80) F.smart.cache.delete(F.smart.cache.keys().next().value); }
      F.app.setOllamaStatus(true);
      return res;
    },
    fail(err) { if (!/abort/i.test(err) && Date.now() - F.smart.lastErr > 30000) { F.smart.lastErr = Date.now(); F.app.setOllamaStatus(false, err); } },

    // average token probability of the first tokens (Ollama returns logprobs when asked and supported)
    confidenceOf(lp) {
      if (!Array.isArray(lp) || !lp.length) return null;
      const v = lp.slice(0, 10).map(x => (typeof x === 'number' ? x : x && x.logprob)).filter(x => typeof x === 'number'); if (!v.length) return null;
      return Math.exp(v.reduce((a, b) => a + b, 0) / v.length);
    },
    keyFor(model, pos) { return `${model.uri.toString()}|${model.getVersionId()}|${pos.lineNumber}:${pos.column}`; },
    // more candidates for the same spot (Alt+] / Alt+[)
    async alternatives(model, pos, n = 2) {
      const tok = { isCancellationRequested: false, onCancellationRequested() {} };
      const rs = await Promise.all(Array.from({ length: n }, (_, i) => F.smart.complete(model, pos, tok, { sample: { temperature: 0.7 + 0.15 * i, seed: i + 1 } }).catch(() => null)));
      return rs.filter(Boolean);
    },
    async cycle(dir) {
      const ed = F.editor.ed, model = ed && ed.getModel(); if (!model) return; const pos = ed.getPosition(), key = F.smart.keyFor(model, pos);
      let a = F.smart.alts;
      if (!a || a.key !== key) {
        a = F.smart.alts = { key, list: [], idx: -1 }; const lr = F.smart.lastResult; if (lr && lr.key === key) a.list.push(lr.res);
        F.state.aiBusy = true; F.layout.refreshWidgets();
        try { for (const r of await F.smart.alternatives(model, pos, 2)) if (!a.list.some(x => x.text === r.text)) a.list.push(r); } finally { F.state.aiBusy = false; F.layout.refreshWidgets(); }
        if (a.list.length) a.idx = 0;
      }
      if (a.list.length < 2) return toast('No other suggestions for this spot');
      a.idx = (a.idx + dir + a.list.length) % a.list.length; const res = a.list[a.idx];
      F.smart.deepHit = { uri: model.uri.toString(), version: model.getVersionId(), line: pos.lineNumber, col: pos.column, res };
      ed.trigger('forge', 'editor.action.inlineSuggest.trigger', {}); toast(`Suggestion ${a.idx + 1}/${a.list.length}`);
    },

    // ---------------- 6. ADAPT / LEARN ----------------
    acceptRate() { const r = F.smart.stats.recent; return r.length < 20 ? null : r.filter(Boolean).length / r.length; },
    delayFor(intent, before) {
      const ac = F.settings.data.autocomplete; let d = ac.delayMs;
      if (intent.mode === 'comment' || intent.mode === 'body') d = Math.min(d, 250); else if (/[.(]\s*$/.test(before)) d = Math.min(d, 300);
      if (ac.adaptive) { const r = F.smart.acceptRate(); if (r !== null) d *= r < 0.08 ? 1.8 : r > 0.35 ? 0.7 : 1; }
      return Math.max(120, Math.min(1600, Math.round(d)));
    },
    shown(item) { const s = F.smart.stats, m = item.__mode || 'line'; s.shown++; (s.byMode[m] = s.byMode[m] || { shown: 0, accepted: 0 }).shown++; F.smart.lastShown = { text: item.insertText, mode: m, t: Date.now(), counted: false }; },
    onContentChange(e) {
      const ls = F.smart.lastShown; if (!ls) return;
      if (Date.now() - ls.t > 60000) { F.smart.lastShown = null; return; }
      for (const ch of e.changes) {
        if (ch.text.length <= 2 && ch.text !== '' && ls.text[0] !== ch.text[0]) { F.smart.ignored(); F.smart.lastShown = null; return; }   // kept typing something else
        if (ch.text.length >= 3 && (ch.text === ls.text || (ch.text.length >= ls.text.length * 0.9 && ls.text.startsWith(ch.text.slice(0, 20))))) {
          const s = F.smart.stats; s.accepted++; (s.byMode[ls.mode] = s.byMode[ls.mode] || { shown: 0, accepted: 0 }).accepted++; s.recent.push(1); if (s.recent.length > 40) s.recent.shift();
          F.smart.lastShown = null;
          if (F.settings.data.autocomplete.chain) setTimeout(() => F.editor.ed && F.editor.ed.trigger('forge', 'editor.action.inlineSuggest.trigger', {}), 40);   // keep going: suggest what comes next
          return;
        }
      }
    },
    ignored() { const s = F.smart.stats; s.recent.push(0); if (s.recent.length > 40) s.recent.shift(); },

    // ---------------- 7. DEEP SUGGEST (chat model, on demand) ----------------
    async deep() {
      const ed = F.editor.ed, model = ed && ed.getModel(); if (!model) return toast('Open a file first');
      const pos = ed.getPosition(); F.state.aiBusy = true; F.layout.refreshWidgets();
      try {
        const res = await F.smart.complete(model, pos, { isCancellationRequested: false, onCancellationRequested() {} }, { deep: true });
        if (!res) return toast('No suggestion – try adding a comment about what you want');
        F.smart.deepHit = { uri: model.uri.toString(), version: model.getVersionId(), line: pos.lineNumber, col: pos.column, res };
        ed.trigger('forge', 'editor.action.inlineSuggest.trigger', {});
      } finally { F.state.aiBusy = false; F.layout.refreshWidgets(); }
    },

    // ---------------- 8. FIX WITH AI ----------------
    async fixMarker(uri, mk) {
      const m = F.editor.monaco, model = m.editor.getModel(m.Uri.parse(uri)); if (!model) return;
      const a = mk.startLineNumber, b = Math.max(a, mk.endLineNumber), orig = model.getValueInRange(new m.Range(a, 1, b, model.getLineMaxColumn(b)));
      const lo = Math.max(1, a - 25), hi = Math.min(model.getLineCount(), b + 25), around = model.getValueInRange(new m.Range(lo, 1, hi, model.getLineMaxColumn(hi)));
      const doc = F.editor.getDoc(model.uri.fsPath || model.uri.path);
      const ctx = doc ? await F.smart.buildContext(doc, model, { lineNumber: a, column: 1 }, { mode: 'line' }, 2500) : { blocks: [], hints: [] };
      F.state.aiBusy = true; F.layout.refreshWidgets(); toast('Forge AI is fixing…');
      const S = F.settings.data, id = 'fix' + (++F.smart.seq);
      const r = await forge.ollama.complete(id, { model: S.ollama.chatModel, keep_alive: '30m', system: 'You fix bugs in code. You are given a code excerpt, the problem reported by the compiler/linter, and the exact lines to rewrite. Output ONLY the corrected replacement for those exact lines (same indentation, no fences, no explanations). Change as little as possible.', prompt: `${ctx.blocks.length ? 'Related code:\n' + ctx.blocks.map(x => `### ${x.path}\n${x.text}`).join('\n\n') + '\n\n' : ''}Code excerpt (lines ${lo}-${hi}):\n${around}\n\nProblem on line ${a}: ${mk.message}\n\nRewrite exactly lines ${a}-${b}, which currently are:\n${orig}`, options: { temperature: 0.1, num_predict: 300, num_ctx: S.ollama.numCtx } });
      F.state.aiBusy = false; F.layout.refreshWidgets();
      if (r.error) return toast('Forge AI: ' + r.error, 'error');
      const fixed = stripFences(r.text || '').replace(/\n+$/, '');
      if (!fixed.trim() || fixed === orig) return toast('Forge AI found no change to suggest');
      model.pushEditOperations([], [{ range: new m.Range(a, 1, b, model.getLineMaxColumn(b)), text: fixed }], () => null);
      toast('Applied AI fix – Ctrl+Z to undo');
    },

    // ---------------- Monaco wiring ----------------
    register(m) {
      const provider = {
        async provideInlineCompletions(model, pos, ctx, token) {
          const none = { items: [] }, S = F.settings.data, ac = S.autocomplete;
          const d = F.smart.deepHit;
          if (d && d.uri === model.uri.toString() && d.version === model.getVersionId() && d.line === pos.lineNumber && d.col === pos.column) {
            F.smart.deepHit = null; const r = d.res; return { items: [{ insertText: r.text, range: new m.Range(pos.lineNumber, pos.column, pos.lineNumber, pos.column + r.replaceLen), __mode: 'deep' }] };
          }
          if (!ac.ai) return none;
          const intent = F.smart.detectIntent(model, pos); if (intent.mode === 'none') return none;
          const before = model.getLineContent(pos.lineNumber).slice(0, pos.column - 1);
          await sleep(F.smart.delayFor(intent, before));
          if (token.isCancellationRequested) return none;
          const res = await F.smart.complete(model, pos, token).catch(e => { F.smart.fail(String(e && e.message || e)); return null; });
          if (!res || token.isCancellationRequested) return none;
          F.smart.lastResult = { key: F.smart.keyFor(model, pos), res };
          return { items: [{ insertText: res.text, range: new m.Range(pos.lineNumber, pos.column, pos.lineNumber, pos.column + res.replaceLen), __mode: res.mode }] };
        },
        handleItemDidShow(c, item) { F.smart.shown(item); },
        handlePartialAccept() { F.smart.stats.partial++; },
        freeInlineCompletions() {}, disposeInlineCompletions() {},
      };
      m.languages.registerInlineCompletionsProvider('*', provider);
      // lightbulb: Fix with Forge AI / ask the agent
      m.languages.registerCodeActionProvider('*', {
        provideCodeActions(model, range, ctx) {
          const actions = [];
          for (const mk of (ctx.markers || []).filter(x => x.severity >= m.MarkerSeverity.Warning && x.owner !== 'forge').slice(0, 3)) actions.push({ title: '✦ Fix with Forge AI: ' + mk.message.slice(0, 70), kind: 'quickfix', diagnostics: [mk], command: { id: 'forge.aiFix', title: 'Fix with Forge AI', arguments: [model.uri.toString(), { message: mk.message, startLineNumber: mk.startLineNumber, endLineNumber: mk.endLineNumber }] } });
          if (!range.isEmpty()) actions.push({ title: '✦ Ask Forge Agent to explain this', kind: 'refactor', command: { id: 'forge.aiExplain', title: 'Explain' } }, { title: '✦ Ask Forge Agent to improve this', kind: 'refactor', command: { id: 'forge.aiImprove', title: 'Improve' } });
          return { actions, dispose() {} };
        },
      });
      m.editor.registerCommand('forge.aiFix', (acc, uri, mk) => F.smart.fixMarker(uri, mk));
      m.editor.registerCommand('forge.aiExplain', () => F.agent.ask('Explain the selected code.'));
      m.editor.registerCommand('forge.aiImprove', () => F.agent.ask('Improve the selected code (readability, bugs, edge cases) and apply the change.'));
    },
  };
})();

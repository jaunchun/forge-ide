// Project index: BM25 over code chunks (identifiers are split into sub-words: parseUserName -> parse, user, name).
// No model needed; the renderer can optionally re-rank the top hits with embeddings from Ollama.
const fs = require('fs');
const path = require('path');
const files = require('./files');

const TEXT_EXT = new Set('js mjs cjs jsx ts tsx py c h cpp cc cxx hpp hh java go rs rb php cs kt swift lua sh bash html css scss less json md sql yml yaml toml vue svelte txt cmake'.split(' '));
const STOP = new Set('the and for with this that from const let var function return class def import export new null true false else elif while int void char std include using namespace public private static'.split(' '));
const CHUNK = 30, STEP = 20, MAX_CHUNKS = 40000;

function toks(text) {
  const out = [];
  for (const m of text.matchAll(/[A-Za-z_][A-Za-z0-9_]+/g)) {
    const w = m[0], low = w.toLowerCase(); if (!STOP.has(low)) out.push(low);
    if (/[A-Z_]/.test(w.slice(1))) for (const p of w.split(/(?=[A-Z])|_+/)) if (p.length > 2) { const l = p.toLowerCase(); if (!STOP.has(l)) out.push(l); }
  }
  return out;
}

class Index {
  constructor() { this.reset(); }
  reset() { this.root = null; this.chunks = []; this.df = new Map(); this.total = 0; this.byFile = new Map(); this.ready = false; this.building = false; this.files = 0; }

  addFile(abs, text) {
    this.removeFile(abs);
    const lines = text.split('\n'), mine = [];
    for (let i = 0; i < lines.length && this.chunks.length + mine.length < MAX_CHUNKS; i += STEP) {
      const body = lines.slice(i, i + CHUNK).join('\n'); if (body.trim().length < 20) continue;
      const tf = new Map(); let len = 0; for (const t of toks(body)) { tf.set(t, (tf.get(t) || 0) + 1); len++; }
      mine.push({ path: abs, start: i + 1, end: Math.min(lines.length, i + CHUNK), text: body.slice(0, 1500), tf, len });
      if (i + CHUNK >= lines.length) break;
    }
    for (const c of mine) { this.chunks.push(c); this.total += c.len; for (const t of c.tf.keys()) this.df.set(t, (this.df.get(t) || 0) + 1); }
    this.byFile.set(abs, mine);
  }
  removeFile(abs) {
    const old = this.byFile.get(abs); if (!old) return;
    const set = new Set(old);
    for (const c of old) { this.total -= c.len; for (const t of c.tf.keys()) { const n = (this.df.get(t) || 1) - 1; n > 0 ? this.df.set(t, n) : this.df.delete(t); } }
    this.chunks = this.chunks.filter(c => !set.has(c)); this.byFile.delete(abs);
  }
  async updateFile(abs) {
    if (!this.root || !abs.startsWith(this.root)) return;
    const ext = path.extname(abs).slice(1).toLowerCase();
    try { const st = fs.statSync(abs); if (!TEXT_EXT.has(ext) || st.size > 300000) return this.removeFile(abs); this.addFile(abs, fs.readFileSync(abs, 'utf8')); } catch { this.removeFile(abs); }
  }
  async build(root, onProgress) {
    this.reset(); this.root = root; this.building = true; const t0 = Date.now();
    const list = files.listFiles(root, 8000).filter(f => TEXT_EXT.has(path.extname(f).slice(1).toLowerCase()));
    let n = 0;
    for (const f of list) {
      try { const st = fs.statSync(f); if (st.size <= 300000) this.addFile(f, fs.readFileSync(f, 'utf8')); this.files++; } catch { /* unreadable */ }
      if (++n % 40 === 0) { if (onProgress) onProgress({ done: n, total: list.length }); await new Promise(r => setImmediate(r)); }
    }
    this.building = false; this.ready = true;
    return { files: this.files, chunks: this.chunks.length, ms: Date.now() - t0 };
  }
  search(query, k = 6, opts = {}) {
    if (!this.ready || !this.chunks.length) return [];
    const q = [...new Set(toks(query))]; if (!q.length) return [];
    const N = this.chunks.length, avg = this.total / N || 1, k1 = 1.2, b = 0.75, scored = [];
    for (const c of this.chunks) {
      if (opts.exclude && opts.exclude(c)) continue;
      let s = 0;
      for (const t of q) { const f = c.tf.get(t); if (!f) continue; const df = this.df.get(t) || 0; s += Math.log(1 + (N - df + 0.5) / (df + 0.5)) * (f * (k1 + 1)) / (f + k1 * (1 - b + b * c.len / avg)); }
      if (s > 0) scored.push({ s, c });
    }
    scored.sort((a, b2) => b2.s - a.s);
    return scored.slice(0, k).map(x => ({ path: x.c.path, start: x.c.start, end: x.c.end, text: x.c.text, score: Math.round(x.s * 100) / 100 }));
  }
}
module.exports = Index;

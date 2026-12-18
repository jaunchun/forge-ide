const fs = require('fs');
const path = require('path');

const IGNORE = new Set(['.git', 'node_modules', '.idea', '.vscode', '__pycache__', 'target', 'dist', 'build', '.venv', 'venv', '.next', '.cache']);

function readDir(p) {
  const out = [];
  for (const d of fs.readdirSync(p, { withFileTypes: true })) {
    if (d.name === '.git') continue;
    out.push({ name: d.name, path: path.join(p, d.name), dir: d.isDirectory() });
  }
  out.sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  return out;
}

function isBinary(buf) {
  const n = Math.min(buf.length, 8000);
  for (let i = 0; i < n; i++) if (buf[i] === 0) return true;
  return false;
}

function readFile(p) {
  const st = fs.statSync(p);
  if (st.size > 8 * 1024 * 1024) return { error: 'File is larger than 8 MB' };
  const buf = fs.readFileSync(p);
  if (isBinary(buf)) return { binary: true };
  return { content: buf.toString('utf8'), mtime: st.mtimeMs };
}

function writeFile(p, content) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content, 'utf8');
  return { mtime: fs.statSync(p).mtimeMs };
}

function stat(p) {
  try { const s = fs.statSync(p); return { exists: true, dir: s.isDirectory(), mtime: s.mtimeMs, size: s.size }; }
  catch { return { exists: false }; }
}

function listFiles(root, limit = 8000) {
  const out = [];
  const stack = [root];
  while (stack.length && out.length < limit) {
    const dir = stack.pop();
    let ents;
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const d of ents) {
      if (IGNORE.has(d.name)) continue;
      const full = path.join(dir, d.name);
      if (d.isDirectory()) stack.push(full);
      else out.push(full);
      if (out.length >= limit) break;
    }
  }
  return out;
}

function search(root, query, opts = {}) {
  if (!query) return [];
  let re;
  try {
    re = new RegExp(opts.regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), opts.caseSensitive ? '' : 'i');
  } catch (e) { return { error: e.message }; }
  const results = [];
  for (const file of listFiles(root, 6000)) {
    let st;
    try { st = fs.statSync(file); } catch { continue; }
    if (st.size > 1024 * 1024) continue;
    let buf;
    try { buf = fs.readFileSync(file); } catch { continue; }
    if (isBinary(buf)) continue;
    const lines = buf.toString('utf8').split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (re.test(lines[i])) {
        results.push({ file, line: i + 1, text: lines[i].trim().slice(0, 200) });
        if (results.length >= 500) return results;
      }
    }
  }
  return results;
}

function copyRecursive(src, dest) {
  fs.cpSync(src, dest, { recursive: true });
}

module.exports = { readDir, readFile, writeFile, stat, listFiles, search, copyRecursive, IGNORE };

// Tiny static server with live reload + in-memory overlays, so the preview updates as you type
// (before you save). Bound to 127.0.0.1 only.
const http = require('http');
const fs = require('fs');
const path = require('path');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.wasm': 'application/wasm',
  '.mp4': 'video/mp4', '.mp3': 'audio/mpeg',
};
const INJECT = "<script>(()=>{try{const e=new EventSource('/__forge_reload');e.onmessage=()=>location.reload();}catch(_){}})()</script>";
const key = p => (process.platform === 'win32' ? path.normalize(p).toLowerCase() : path.normalize(p));

class Preview {
  constructor() { this.server = null; this.root = null; this.port = 0; this.overlay = new Map(); this.clients = new Set(); }

  async start(root) {
    if (this.server && this.root === root) return this.port;
    await this.stop();
    this.root = root;
    this.server = http.createServer((req, res) => this.handle(req, res));
    await new Promise((resolve, reject) => { this.server.once('error', reject); this.server.listen(0, '127.0.0.1', resolve); });
    this.port = this.server.address().port;
    return this.port;
  }

  async stop() {
    for (const c of this.clients) { try { c.end(); } catch { /* ignore */ } }
    this.clients.clear();
    this.overlay.clear();
    if (this.server) { const s = this.server; this.server = null; await new Promise(r => s.close(r)); }
  }

  handle(req, res) {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/__forge_reload') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      res.write('retry: 500\n\n');
      this.clients.add(res);
      req.on('close', () => this.clients.delete(res));
      return;
    }
    let rel;
    try { rel = decodeURIComponent(url.pathname); } catch { res.writeHead(400); return res.end('bad request'); }
    let file = path.normalize(path.join(this.root, rel));
    const relCheck = path.relative(this.root, file);
    if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) { res.writeHead(403); return res.end('forbidden'); }
    try { if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html'); } catch { /* ignore */ }

    let data = this.overlay.get(key(file));
    if (data === undefined) {
      try { data = fs.readFileSync(file); } catch { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('404 ' + rel); }
    }
    const ext = path.extname(file).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    if (ext === '.html' || ext === '.htm') {
      let html = Buffer.isBuffer(data) ? data.toString('utf8') : data;
      html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, INJECT + '</body>') : html + INJECT;
      data = html;
    }
    res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
    res.end(data);
  }

  setOverlay(file, content) { this.overlay.set(key(file), content); this.reload(); }
  clearOverlay(file) { this.overlay.delete(key(file)); }
  reload() { for (const c of this.clients) { try { c.write('data: reload\n\n'); } catch { /* ignore */ } } }
}

module.exports = Preview;

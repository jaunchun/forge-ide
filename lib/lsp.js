// Minimal Language Server Protocol host: spawns servers over stdio and exposes request/notify.
// The renderer registers Monaco providers on top of this (src/lsp.js).
const { spawn } = require('child_process');
const path = require('path');
const { pathToFileURL } = require('url');

// when packaged, files inside app.asar that must be executed live in app.asar.unpacked
const unpacked = p => p.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
const BUILTIN = {
  python: [{ node: unpacked(path.join(__dirname, '..', 'node_modules', 'pyright', 'langserver.index.js')), args: ['--stdio'], name: 'pyright' }],
  clangd: ['clangd', 'clangd-20', 'clangd-19', 'clangd-18', 'clangd-17', 'clangd-16', 'clangd-15'].map(c => ({ cmd: c, args: ['--header-insertion=never', '--clang-tidy=false'], name: 'clangd' })),
  go: [{ cmd: 'gopls', args: [], name: 'gopls' }],
  rust: [{ cmd: 'rust-analyzer', args: [], name: 'rust-analyzer' }],
};
const HINTS = {
  clangd: 'Install clangd: Windows `winget install LLVM.LLVM`, Ubuntu `sudo apt install clangd`, macOS `brew install llvm`.',
  go: 'Install gopls: `go install golang.org/x/tools/gopls@latest`.',
  rust: 'Install rust-analyzer: `rustup component add rust-analyzer`.',
  python: 'The bundled pyright could not start.',
};

class Conn {
  constructor(proc, onNotify, onExit, rootUri) {
    this.proc = proc; this.buf = Buffer.alloc(0); this.next = 1; this.pending = new Map(); this.onNotify = onNotify; this.rootUri = rootUri; this.caps = {};
    proc.stdout.on('data', d => this.feed(d));
    proc.stderr.on('data', () => {});
    proc.on('exit', () => { for (const p of this.pending.values()) p.reject(new Error('server exited')); this.pending.clear(); onExit(); });
    proc.stdin.on('error', () => {});
  }
  feed(d) {
    this.buf = Buffer.concat([this.buf, d]);
    for (;;) {
      const i = this.buf.indexOf('\r\n\r\n'); if (i < 0) return;
      const m = /Content-Length: *(\d+)/i.exec(this.buf.slice(0, i).toString('ascii'));
      if (!m) { this.buf = this.buf.slice(i + 4); continue; }
      const len = Number(m[1]); if (this.buf.length < i + 4 + len) return;
      const body = this.buf.slice(i + 4, i + 4 + len).toString('utf8'); this.buf = this.buf.slice(i + 4 + len);
      try { this.handle(JSON.parse(body)); } catch { /* ignore malformed */ }
    }
  }
  send(o) { const s = JSON.stringify(o); try { this.proc.stdin.write(`Content-Length: ${Buffer.byteLength(s)}\r\n\r\n${s}`); } catch { /* server gone */ } }
  request(method, params, timeout = 20000) {
    const id = this.next++;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { this.pending.delete(id); reject(new Error('timeout: ' + method)); }, timeout);
      this.pending.set(id, { resolve: v => { clearTimeout(t); resolve(v); }, reject: e => { clearTimeout(t); reject(e); } });
      this.send({ jsonrpc: '2.0', id, method, params });
    });
  }
  notify(method, params) { this.send({ jsonrpc: '2.0', method, params }); }
  handle(msg) {
    if (msg.id !== undefined && msg.method === undefined) {   // response
      const p = this.pending.get(msg.id); if (!p) return; this.pending.delete(msg.id);
      msg.error ? p.reject(new Error(msg.error.message || 'LSP error')) : p.resolve(msg.result);
    } else if (msg.id !== undefined) {                        // request from the server
      let result = null;
      if (msg.method === 'workspace/configuration') result = (msg.params.items || []).map(() => ({}));
      else if (msg.method === 'workspace/workspaceFolders') result = [{ uri: this.rootUri, name: 'workspace' }];
      this.send({ jsonrpc: '2.0', id: msg.id, result });
    } else this.onNotify(msg);
  }
}

class Lsp {
  constructor(getCfg, emit) { this.getCfg = getCfg; this.emit = emit; this.conns = new Map(); this.starting = new Map(); this.counter = 0; }

  candidates(key) {
    const user = (this.getCfg().servers || {})[key];
    if (user && user.command) return [/\.(c|m)?js$/.test(user.command) ? { node: user.command, args: user.args || [], name: path.basename(user.command) } : { cmd: user.command, args: user.args || [], name: path.basename(user.command) }];
    return BUILTIN[key] || [];
  }
  trySpawn(c, root) {
    return new Promise(resolve => {
      let proc;
      try {
        proc = c.node ? spawn(process.execPath, [c.node, ...c.args], { cwd: root, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true })
          : spawn(c.cmd, c.args, { cwd: root, windowsHide: true });
      } catch { return resolve(null); }
      proc.once('error', () => resolve(null));
      proc.once('spawn', () => resolve(proc));
    });
  }
  async start(key, root) {
    const k = key + '@' + root;
    if (this.conns.has(k)) return { id: k, name: this.conns.get(k).name };
    if (this.starting.has(k)) return this.starting.get(k);
    const p = (async () => {
      if (this.getCfg().enabled === false) return { error: 'Language servers are turned off in settings', disabled: true };
      let proc = null, cand = null;
      for (const c of this.candidates(key)) { proc = await this.trySpawn(c, root); if (proc) { cand = c; break; } }
      if (!proc) return { error: `No language server found for ${key}. ${HINTS[key] || ''}`, missing: true };
      const rootUri = pathToFileURL(root).href;
      const conn = new Conn(proc, msg => this.emit({ id: k, msg }), () => { this.conns.delete(k); this.emit({ id: k, exit: true }); }, rootUri);
      conn.name = cand.name;
      try {
        const init = await conn.request('initialize', {
          processId: process.pid, clientInfo: { name: 'Forge' }, rootUri, rootPath: root, workspaceFolders: [{ uri: rootUri, name: path.basename(root) || 'workspace' }],
          capabilities: {
            textDocument: {
              synchronization: { didSave: true }, publishDiagnostics: { relatedInformation: false },
              completion: { contextSupport: true, completionItem: { snippetSupport: true, documentationFormat: ['markdown', 'plaintext'], deprecatedSupport: false } },
              hover: { contentFormat: ['markdown', 'plaintext'] },
              signatureHelp: { signatureInformation: { documentationFormat: ['markdown', 'plaintext'], parameterInformation: { labelOffsetSupport: false } } },
              definition: {}, references: {}, formatting: {}, rename: {},
            },
            workspace: { configuration: true, workspaceFolders: true },
          },
        }, 30000);
        conn.caps = (init && init.capabilities) || {}; conn.notify('initialized', {});
      } catch (e) { try { proc.kill(); } catch { /* gone */ } return { error: 'Language server failed to start: ' + e.message }; }
      this.conns.set(k, conn);
      return { id: k, name: conn.name, caps: conn.caps };
    })();
    this.starting.set(k, p);
    const r = await p; this.starting.delete(k); return r;
  }
  async request(id, method, params) { const c = this.conns.get(id); if (!c) throw new Error('server not running'); return c.request(method, params); }
  notify(id, method, params) { const c = this.conns.get(id); if (c) c.notify(method, params); }
  async stopAll() {
    for (const c of this.conns.values()) { try { c.request('shutdown', null, 1500).catch(() => {}); c.notify('exit', null); setTimeout(() => { try { c.proc.kill(); } catch { /* gone */ } }, 800); } catch { /* ignore */ } }
    this.conns.clear();
  }
}
module.exports = Lsp;

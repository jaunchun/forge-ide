// Debug Adapter Protocol host: spawns a debug adapter over stdio, correlates requests/responses,
// forwards events to the renderer (src/debug.js drives the session).
const { spawn } = require('child_process');
const NodeAdapter = require('./cdp');

const PY = process.platform === 'win32' ? [['python'], ['py', '-3'], ['python3']] : [['python3'], ['python']];
const ADAPTERS = {
  python: PY.map(c => ({ cmd: c[0], args: [...c.slice(1), '-m', 'debugpy.adapter'], name: 'debugpy' })),
  lldb: ['lldb-dap', 'lldb-dap-20', 'lldb-dap-19', 'lldb-dap-18', 'lldb-dap-17', 'lldb-vscode', 'lldb-vscode-18', 'lldb-vscode-17'].map(c => ({ cmd: c, args: [], name: 'lldb-dap' })),
};
const HINTS = {
  python: 'Install debugpy: `pip install debugpy` (the Python that Forge finds on PATH must be the one you install it into).',
  lldb: 'Install LLVM/lldb: Windows `winget install LLVM.LLVM`, Ubuntu `sudo apt install lldb`, macOS `xcode-select --install`.',
};

class Conn {
  constructor(proc, onEvent, onExit) {
    this.proc = proc; this.buf = Buffer.alloc(0); this.seq = 1; this.pending = new Map(); this.onEvent = onEvent; this.stderr = '';
    proc.stdout.on('data', d => this.feed(d));
    proc.stderr.on('data', d => { this.stderr = (this.stderr + d.toString()).slice(-2000); });
    proc.stdin.on('error', () => {});
    proc.on('exit', code => { for (const p of this.pending.values()) p.reject(new Error('debug adapter exited' + (this.stderr ? ': ' + this.stderr.trim().split('\n').pop() : ''))); this.pending.clear(); onExit(code); });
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
  send(o) { const s = JSON.stringify(o); try { this.proc.stdin.write(`Content-Length: ${Buffer.byteLength(s)}\r\n\r\n${s}`); } catch { /* adapter gone */ } }
  request(command, args, timeout = 30000) {
    const seq = this.seq++;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { this.pending.delete(seq); reject(new Error('timeout: ' + command)); }, timeout);
      this.pending.set(seq, { resolve: v => { clearTimeout(t); resolve(v); }, reject: e => { clearTimeout(t); reject(e); } });
      this.send({ seq, type: 'request', command, arguments: args || {} });
    });
  }
  handle(msg) {
    if (msg.type === 'response') {
      const p = this.pending.get(msg.request_seq); if (!p) return; this.pending.delete(msg.request_seq);
      msg.success ? p.resolve(msg.body || {}) : p.reject(new Error(msg.message || 'request failed'));
    } else if (msg.type === 'event') this.onEvent(msg.event, msg.body || {});
    else if (msg.type === 'request') this.send({ seq: this.seq++, type: 'response', request_seq: msg.seq, success: false, command: msg.command, message: 'not supported by Forge' });
  }
}

class Dap {
  constructor(emit) { this.emit = emit; this.conn = null; this.node = null; }

  trySpawn(c, cwd) {
    return new Promise(resolve => {
      let proc; try { proc = spawn(c.cmd, c.args, { cwd, windowsHide: true }); } catch { return resolve(null); }
      let done = false; const fin = v => { if (!done) { done = true; resolve(v); } };
      proc.once('error', () => fin(null));
      proc.once('exit', () => fin(null));                       // e.g. "No module named debugpy"
      proc.once('spawn', () => setTimeout(() => fin(proc), 450)); // still alive shortly after start = usable
    });
  }
  async start(key, cwd, override) {
    await this.stop();
    if (key === 'node') { this.node = new NodeAdapter(this.emit); return { name: 'node inspector' }; }
    const list = override && override.command ? [{ cmd: override.command, args: override.args || [], name: override.command }] : ADAPTERS[key] || [];
    let proc = null, cand = null;
    for (const c of list) { proc = await this.trySpawn(c, cwd); if (proc) { cand = c; break; } }
    if (!proc) return { error: `No debug adapter available for ${key}. ${HINTS[key] || ''}`, missing: true };
    // events of an adapter that is no longer current (it was stopped, a new session started) must not leak into the new session
    const conn = this.conn = new Conn(proc, (event, body) => { if (this.conn === conn) this.emit({ event, body }); }, code => { if (this.conn === conn) { this.conn = null; this.emit({ exit: true, code }); } });
    return { name: cand.name };
  }
  request(command, args, timeout) { if (this.node) return this.node.request(command, args); if (!this.conn) return Promise.reject(new Error('no debug session')); return this.conn.request(command, args, timeout); }
  async stop() {
    if (this.node) { const n = this.node; this.node = null; await n.stop(); return; }
    const c = this.conn; if (!c) return; this.conn = null;
    try { await c.request('disconnect', { terminateDebuggee: true }, 1500); } catch { /* adapter may already be gone */ }
    setTimeout(() => { try { c.proc.kill(); } catch { /* gone */ } }, 300);
  }
}
module.exports = Dap;

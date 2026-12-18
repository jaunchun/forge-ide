// Node.js debugger: a Debug-Adapter-style facade over the V8 inspector (Chrome DevTools Protocol).
// It exposes the same requests/events as a DAP adapter (initialize, launch, setBreakpoints, stackTrace, ...),
// so the renderer's debug UI works for JavaScript without any external download.
const { spawn } = require('child_process');
const path = require('path');
const { fileURLToPath } = require('url');
const WS = typeof WebSocket !== 'undefined' ? WebSocket : require('ws');

const esc = s => s.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&');
const SCOPE_NAMES = { local: 'Local', closure: 'Closure', block: 'Block', script: 'Script', global: 'Global', catch: 'Catch', with: 'With', module: 'Module', eval: 'Eval', 'wasm-expression-stack': 'Wasm' };

class NodeAdapter {
  constructor(emit) {
    this.emit = emit; this.proc = null; this.ws = null; this.nextId = 1; this.pending = new Map(); this.scripts = new Map();
    this.frames = []; this.refs = new Map(); this.refNext = 1; this.bps = new Map(); this.paused = false; this.exited = false; this.stopOnEntry = false; this.firstPause = true;
  }
  ev(event, body = {}) { if (this.dead) return; this.emit({ event, body }); }

  // ---- CDP plumbing ----
  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++; const t = setTimeout(() => { this.pending.delete(id); reject(new Error('timeout: ' + method)); }, 20000);
      this.pending.set(id, { resolve: v => { clearTimeout(t); resolve(v); }, reject: e => { clearTimeout(t); reject(e); } });
      try { this.ws.send(JSON.stringify({ id, method, params })); } catch (e) { clearTimeout(t); this.pending.delete(id); reject(e); }
    });
  }
  onMessage(data) {
    let m; try { m = JSON.parse(typeof data === 'string' ? data : data.toString()); } catch { return; }
    if (m.id !== undefined) { const p = this.pending.get(m.id); if (!p) return; this.pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result || {}); return; }
    const p = m.params || {};
    if (m.method === 'Debugger.scriptParsed') this.scripts.set(p.scriptId, p.url);
    else if (m.method === 'Debugger.paused') this.onPaused(p);
    else if (m.method === 'Debugger.resumed') { this.paused = false; this.ev('continued', { threadId: 1 }); }
    else if (m.method === 'Runtime.exceptionThrown') { const d = p.exceptionDetails || {}; this.ev('output', { category: 'stderr', output: 'Uncaught ' + ((d.exception && (d.exception.description || d.exception.value)) || d.text || 'exception') + '\n' }); }
  }
  onPaused(p) {
    if (this.firstPause && /Break on start/i.test(p.reason || '') && !this.stopOnEntry) { this.firstPause = false; this.send('Debugger.resume').catch(() => {}); return; }
    this.firstPause = false; this.paused = true; this.frames = p.callFrames || []; this.refs.clear(); this.refNext = 1;
    const reason = (p.hitBreakpoints && p.hitBreakpoints.length) ? 'breakpoint' : p.reason === 'exception' || p.reason === 'promiseRejection' ? 'exception' : p.reason === 'debugCommand' ? 'breakpoint' : 'step';
    this.ev('stopped', { reason, threadId: 1, allThreadsStopped: true, text: p.reason === 'exception' ? (p.data && p.data.description || '').split('\n')[0] : undefined });
  }

  // ---- helpers ----
  ref(objectId) { const r = this.refNext++; this.refs.set(r, objectId); return r; }
  fmt(v) {
    if (!v) return 'undefined';
    if (v.type === 'string') return JSON.stringify(v.value);
    if (v.type === 'object' && v.subtype === 'null') return 'null';
    if (v.type === 'function') return (v.description || 'function').split('\n')[0].slice(0, 80);
    if (v.type === 'undefined') return 'undefined';
    if (v.objectId || v.type === 'object') return v.description || v.className || 'Object';
    return v.value !== undefined ? String(v.value) : String(v.description);
  }
  urlToPath(u) { if (!u) return undefined; if (u.startsWith('file://')) { try { return fileURLToPath(u); } catch { return undefined; } } return undefined; }

  // ---- DAP-style requests ----
  async request(command, a = {}) {
    switch (command) {
      case 'initialize': return { supportsConfigurationDoneRequest: true };
      case 'launch': return this.launch(a);
      case 'setBreakpoints': return this.setBreakpoints(a);
      case 'configurationDone': await this.send('Runtime.runIfWaitingForDebugger').catch(() => {}); if (this.launchResolve) this.launchResolve({}); return {};
      case 'threads': return { threads: [{ id: 1, name: 'main' }] };
      case 'stackTrace': return { stackFrames: this.frames.map((f, i) => { const p = this.urlToPath(this.scripts.get(f.location.scriptId) || f.url); return { id: i, name: f.functionName || (i === 0 && !p ? '(internal)' : '(anonymous)'), source: p ? { path: p, name: path.basename(p) } : undefined, line: f.location.lineNumber + 1, column: (f.location.columnNumber || 0) + 1 }; }), totalFrames: this.frames.length };
      case 'scopes': { const f = this.frames[a.frameId]; if (!f) return { scopes: [] }; return { scopes: f.scopeChain.filter(s => s.object && s.object.objectId).map(s => ({ name: s.name ? `${SCOPE_NAMES[s.type] || s.type}: ${s.name}` : (SCOPE_NAMES[s.type] || s.type), variablesReference: this.ref(s.object.objectId), expensive: s.type === 'global' })) }; }
      case 'variables': {
        const id = this.refs.get(a.variablesReference); if (!id) return { variables: [] };
        const r = await this.send('Runtime.getProperties', { objectId: id, ownProperties: true });
        return { variables: (r.result || []).filter(p => p.name !== '__proto__' && p.value).map(p => ({ name: p.name, value: this.fmt(p.value), type: p.value.subtype || p.value.type, variablesReference: p.value.objectId ? this.ref(p.value.objectId) : 0 })) };
      }
      case 'evaluate': {
        const f = this.paused && a.frameId !== undefined ? this.frames[a.frameId] : null;
        const r = f ? await this.send('Debugger.evaluateOnCallFrame', { callFrameId: f.callFrameId, expression: a.expression }) : await this.send('Runtime.evaluate', { expression: a.expression });
        if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && (r.exceptionDetails.exception.description || r.exceptionDetails.exception.value)) || r.exceptionDetails.text);
        return { result: this.fmt(r.result), variablesReference: r.result && r.result.objectId ? this.ref(r.result.objectId) : 0 };
      }
      case 'continue': await this.send('Debugger.resume'); return {};
      case 'next': await this.send('Debugger.stepOver'); return {};
      case 'stepIn': await this.send('Debugger.stepInto'); return {};
      case 'stepOut': await this.send('Debugger.stepOut'); return {};
      case 'pause': await this.send('Debugger.pause'); return {};
      case 'disconnect': await this.stop(); return {};
      default: throw new Error('not supported: ' + command);
    }
  }

  launch(a) {
    this.stopOnEntry = !!a.stopOnEntry;
    const done = new Promise(r => { this.launchResolve = r; });
    this.proc = spawn(process.execPath, ['--inspect-brk=0', a.program, ...(a.args || [])], { cwd: a.cwd || path.dirname(a.program), env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true });
    let err = '', connected = false;
    this.proc.stdout.on('data', d => this.ev('output', { category: 'stdout', output: d.toString() }));
    this.proc.stderr.on('data', d => {
      const text = d.toString(); err += text;
      if (!connected) { const m = /ws:\/\/[^\s]+/.exec(err); if (m) { connected = true; this.connect(m[0]); } }
      if (/Waiting for the debugger to disconnect/.test(text) && this.ws) { try { this.ws.close(); } catch { /* closed */ } }   // the script finished; node stays alive until the inspector client leaves
      const out = text.split('\n').filter(l => l && !/^Debugger (listening|attached)|^For help, see|^Waiting for the debugger/.test(l.trim())).join('\n');
      if (out) this.ev('output', { category: 'stderr', output: out + '\n' });
    });
    this.proc.on('exit', code => { if (this.exited) return; this.exited = true; this.ev('exited', { exitCode: code == null ? 0 : code }); this.ev('terminated'); if (this.ws) { try { this.ws.close(); } catch { /* closed */ } } });
    this.proc.on('error', e => { this.ev('output', { category: 'stderr', output: 'Could not start node: ' + e.message + '\n' }); this.ev('terminated'); });
    return done;
  }
  connect(url) {
    this.ws = new WS(url);
    this.ws.onmessage = e => this.onMessage(e.data !== undefined ? e.data : e);
    this.ws.onopen = async () => { try { await this.send('Runtime.enable'); await this.send('Debugger.enable'); await this.send('Debugger.setAsyncCallStackDepth', { maxDepth: 16 }).catch(() => {}); this.ev('initialized'); } catch (e) { this.ev('output', { category: 'stderr', output: 'Inspector error: ' + e.message + '\n' }); } };
    this.ws.onerror = () => {};
  }
  async setBreakpoints(a) {
    const file = a.source && a.source.path; if (!file) return { breakpoints: [] };
    for (const id of this.bps.get(file) || []) await this.send('Debugger.removeBreakpoint', { breakpointId: id }).catch(() => {});
    const ids = [], out = [], norm = file.replace(/\\/g, '/'), urlRegex = '^file:\\/\\/\\/?' + esc(norm.replace(/^\//, '')) + '$';
    for (const b of a.breakpoints || []) {
      try { const r = await this.send('Debugger.setBreakpointByUrl', { lineNumber: b.line - 1, urlRegex }); ids.push(r.breakpointId); out.push({ verified: true, line: b.line }); } catch { out.push({ verified: false, line: b.line }); }
    }
    this.bps.set(file, ids); return { breakpoints: out };
  }
  async stop() {
    this.exited = true; this.dead = true;     // late events from this adapter are dropped
    try { if (this.ws) this.ws.close(); } catch { /* closed */ }
    if (this.proc) { try { this.proc.kill(); } catch { /* gone */ } }
  }
}
module.exports = NodeAdapter;

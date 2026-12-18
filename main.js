const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFile, exec } = require('child_process');
const Store = require('./lib/store');
const files = require('./lib/files');
const Preview = require('./lib/preview');
const Ollama = require('./lib/ollama');
const Lsp = require('./lib/lsp');
const Dap = require('./lib/dap');
const Index = require('./lib/indexer');
const doctor = require('./lib/doctor');
const defaults = require('./lib/defaults');

let pty = null;
try { pty = require('@lydell/node-pty'); } catch (e) { console.error('[forge] terminal unavailable:', e.message); }

const SMOKE = !!process.env.FORGE_SMOKE;
let win = null;
let store = null;
const preview = new Preview();
let lsp = null;
let dap = null;
const projectIndex = new Index();
const ollama = new Ollama(() => (store ? store.get().ollama.host : 'http://127.0.0.1:11434').replace(/\/$/, ''));
const ptys = new Map();
let ptyCounter = 0;
let watcher = null;
let scratchRoot = null;

function defaultShell() {
  const s = store.get().shell;
  if (s) return s;
  if (process.platform === 'win32') return 'powershell.exe';
  return process.env.SHELL || '/bin/bash';
}

function createWindow() {
  win = new BrowserWindow({
    width: 1480, height: 920, minWidth: 900, minHeight: 600,
    backgroundColor: '#1e1f22', title: 'Forge', show: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) e.preventDefault(); });
  if (SMOKE) {
    win.webContents.on('console-message', (e, level, message, line, src) => console.log(`[renderer:${level}] ${message} (${(src || '').split('/').pop()}:${line})`));
    win.webContents.on('render-process-gone', (e, d) => { console.log('[smoke] renderer gone', d.reason); app.exit(2); });
  }
}

function setupMenu() {
  if (process.platform === 'darwin') {
    Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]));
  } else Menu.setApplicationMenu(null);
}

function handle(name, fn) {
  ipcMain.handle(name, async (e, ...args) => {
    try { return await fn(...args); } catch (err) { return { error: String(err && err.message || err) }; }
  });
}

function registerIpc() {
  handle('info', () => ({
    platform: process.platform, sep: path.sep, home: os.homedir(), tmp: os.tmpdir(), shell: defaultShell(),
    settingsFile: store.file, userData: app.getPath('userData'), version: app.getVersion(), hasPty: !!pty,
    electron: process.versions.electron, smoke: SMOKE, design: !!process.env.FORGE_DESIGN, only: process.env.FORGE_ONLY || '',
  }));

  // settings
  handle('settings:get', () => store.get());
  handle('settings:set', next => store.set(next));
  handle('settings:reload', () => store.reload());
  handle('settings:defaults', () => defaults);
  handle('settings:reset', () => store.set(JSON.parse(JSON.stringify(defaults))));

  // file system
  handle('fs:readDir', p => files.readDir(p));
  handle('fs:readFile', p => files.readFile(p));
  handle('fs:writeFile', (p, c) => files.writeFile(p, c));
  handle('fs:stat', p => files.stat(p));
  handle('fs:mkdir', p => { fs.mkdirSync(p, { recursive: true }); return true; });
  handle('fs:rename', (a, b) => { fs.renameSync(a, b); return true; });
  handle('fs:trash', async p => { await shell.trashItem(p); return true; });
  handle('fs:copy', (a, b) => { files.copyRecursive(a, b); return true; });
  handle('fs:listFiles', root => files.listFiles(root));
  handle('fs:search', (root, q, o) => files.search(root, q, o));
  handle('fs:reveal', p => { shell.showItemInFolder(p); return true; });
  handle('shell:open', url => { if (/^https?:/.test(url)) shell.openExternal(url); return true; });
  handle('dialog:folder', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });
  handle('dialog:file', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'] });
    return r.canceled ? [] : r.filePaths;
  });
  handle('devtools', () => { win.webContents.toggleDevTools(); return true; });

  // watch workspace
  handle('watch:start', root => {
    if (watcher) { try { watcher.close(); } catch { /* ignore */ } watcher = null; }
    if (!root) return true;
    let t = null;
    try {
      watcher = fs.watch(root, { recursive: true }, (ev, name) => {
        if (name && /(^|[\\/])(\.git|node_modules|__pycache__)([\\/]|$)/.test(name)) return;
        clearTimeout(t);
        t = setTimeout(() => win && !win.isDestroyed() && win.webContents.send('fs:changed'), 300);
      });
      watcher.on('error', () => {});
    } catch { /* recursive watch not supported here */ }
    return true;
  });

  // scratch (temporary) workspace
  handle('scratch:root', () => {
    if (!scratchRoot) {
      scratchRoot = path.join(os.tmpdir(), 'forge-scratch-' + Date.now().toString(36));
      fs.mkdirSync(scratchRoot, { recursive: true });
    }
    return scratchRoot;
  });
  handle('langdir:ensure', p => { fs.mkdirSync(p, { recursive: true }); return p; });

  // git
  handle('git:status', root => new Promise(resolve => {
    execFile('git', ['status', '--porcelain=v1', '-b'], { cwd: root, timeout: 5000 }, (err, stdout) => {
      if (err) return resolve({ repo: false });
      const lines = stdout.split(/\r?\n/).filter(Boolean);
      const head = (lines.shift() || '').replace(/^## /, '');
      const branch = head.split('...')[0].replace(/^No commits yet on /, '');
      const changes = lines.map(l => ({ status: l.slice(0, 2).trim() || '?', path: path.join(root, l.slice(3).replace(/^.* -> /, '').replace(/^"|"$/g, '')) }));
      resolve({ repo: true, branch, changes });
    });
  }));
  handle('git:show', (root, rel) => new Promise(resolve => execFile('git', ['show', 'HEAD:' + rel], { cwd: root, maxBuffer: 20 * 1024 * 1024 }, (err, stdout) => resolve(err ? { missing: true } : { content: stdout }))));
  handle('git:commitAll', (root, msg) => new Promise(resolve => {
    exec('git add -A', { cwd: root }, err => {
      if (err) return resolve({ error: err.message });
      execFile('git', ['commit', '-m', msg], { cwd: root }, (e2, out, errout) => resolve(e2 ? { error: (errout || e2.message).trim() } : { ok: true, out }));
    });
  }));

  // one-shot command execution (used by the agent harness)
  handle('exec:run', (cwd, command, timeoutMs) => new Promise(resolve => {
    const opts = { cwd, timeout: timeoutMs || 60000, maxBuffer: 4 * 1024 * 1024, windowsHide: true };
    if (process.platform === 'win32') opts.shell = 'powershell.exe';
    exec(command, opts, (err, stdout, stderr) => {
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: String(stdout || ''), stderr: String(stderr || ''), killed: !!(err && err.killed) });
    });
  }));

  // terminals
  handle('pty:create', ({ cwd, cols, rows }) => {
    if (!pty) return { error: 'node-pty is not available on this system' };
    const id = ++ptyCounter;
    const shellPath = defaultShell();
    const args = process.platform === 'win32' ? ['-NoLogo'] : [];
    const p = pty.spawn(shellPath, args, { name: 'xterm-256color', cols: cols || 80, rows: rows || 24, cwd: cwd && fs.existsSync(cwd) ? cwd : os.homedir(), env: process.env });
    ptys.set(id, p);
    p.onData(d => win && !win.isDestroyed() && win.webContents.send('pty:data', { id, data: d }));
    p.onExit(e => { ptys.delete(id); win && !win.isDestroyed() && win.webContents.send('pty:exit', { id, code: e.exitCode }); });
    return { id };
  });
  ipcMain.on('pty:write', (e, id, data) => { const p = ptys.get(id); if (p) p.write(data); });
  ipcMain.on('pty:resize', (e, id, cols, rows) => { const p = ptys.get(id); if (p) { try { p.resize(Math.max(2, cols), Math.max(1, rows)); } catch { /* ignore */ } } });
  handle('pty:kill', id => { const p = ptys.get(id); if (p) { try { p.kill(); } catch { /* ignore */ } ptys.delete(id); } return true; });

  // ollama
  handle('ollama:models', async () => { try { return { models: await ollama.models() }; } catch (e) { return { error: e.message }; } });
  handle('ollama:complete', (id, body) => ollama.complete(id, body));
  handle('ollama:abort', id => { ollama.abort(id); return true; });
  handle('ollama:chat', async (id, body) => {
    try {
      await ollama.chat(id, body, chunk => win && !win.isDestroyed() && win.webContents.send('ollama:chunk', { id, chunk }));
      return { done: true };
    } catch (e) { return { error: e.name === 'AbortError' ? 'aborted' : e.message }; }
  });

  handle('doctor:run', () => doctor.check(() => store.get()));

  // project index
  handle('index:build', async root => { const r = await projectIndex.build(root, p => win && !win.isDestroyed() && win.webContents.send('index:progress', p)); return r; });
  handle('index:search', (q, k, ex) => projectIndex.search(q, k || 6, { exclude: ex && ex.path ? (c => c.path === ex.path && c.start <= ex.end && c.end >= ex.start) : null }));
  handle('index:update', p => projectIndex.updateFile(p).then(() => true));
  handle('index:status', () => ({ ready: projectIndex.ready, building: projectIndex.building, files: projectIndex.files, chunks: projectIndex.chunks.length, root: projectIndex.root }));
  handle('ollama:embed', async (model, input) => { try { return { embeddings: await ollama.embed(model, input) }; } catch (e) { return { error: e.message }; } });

  // language servers
  handle('lsp:start', (key, root) => lsp.start(key, root));
  handle('lsp:request', (id, method, params) => lsp.request(id, method, params).then(result => ({ result }), e => ({ error: e.message })));
  ipcMain.on('lsp:notify', (e, id, method, params) => lsp.notify(id, method, params));
  handle('lsp:stopAll', () => lsp.stopAll().then(() => true));

  // debugger
  handle('dap:start', (key, cwd) => dap.start(key, cwd, (store.get().debug || {}).adapters && store.get().debug.adapters[key]));
  handle('dap:request', (cmd, args, timeout) => dap.request(cmd, args, timeout).then(body => ({ body }), e => ({ error: e.message })));
  handle('dap:stop', () => dap.stop().then(() => true));

  // live preview
  handle('preview:start', root => preview.start(root).then(port => ({ port })));
  handle('preview:overlay', (file, content) => { preview.setOverlay(file, content); return true; });
  handle('preview:clear', file => { preview.clearOverlay(file); return true; });
  handle('preview:reload', () => { preview.reload(); return true; });
  handle('preview:stop', () => preview.stop().then(() => true));
}

app.whenReady().then(() => {
  store = new Store(path.join(app.getPath('userData'), 'settings.json'), defaults);
  lsp = new Lsp(() => store.get().lsp || {}, m => win && !win.isDestroyed() && win.webContents.send('lsp:message', m));
  dap = new Dap(m => win && !win.isDestroyed() && win.webContents.send('dap:message', m));
  setupMenu();
  registerIpc();
  createWindow();
  if (SMOKE) setTimeout(() => { console.log('[smoke] timeout reached'); app.exit(0); }, Number(process.env.FORGE_SMOKE_MS || 15000));
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('will-quit', () => {
  for (const p of ptys.values()) { try { p.kill(); } catch { /* ignore */ } }
  preview.stop(); if (lsp) lsp.stopAll(); if (dap) dap.stop();
  if (scratchRoot && store && store.get().scratch.deleteOnExit) { try { fs.rmSync(scratchRoot, { recursive: true, force: true }); } catch { /* ignore */ } }
});
ipcMain.handle('smoke:shot', async (e, name) => { if (!SMOKE) return false; const img = await win.webContents.capturePage(); fs.writeFileSync(path.join(os.tmpdir(), 'forge-shot-' + name + '.png'), img.toPNG()); return true; });
ipcMain.on('smoke:exit', (e, code) => { if (SMOKE) app.exit(code || 0); });

const { contextBridge, ipcRenderer, webFrame } = require('electron');
const inv = (name) => (...a) => ipcRenderer.invoke(name, ...a);
const on = (ch, cb) => { const h = (e, p) => cb(p); ipcRenderer.on(ch, h); return () => ipcRenderer.removeListener(ch, h); };

contextBridge.exposeInMainWorld('forge', {
  info: inv('info'),
  settings: { get: inv('settings:get'), set: inv('settings:set'), reload: inv('settings:reload'), defaults: inv('settings:defaults'), reset: inv('settings:reset') },
  setZoom: z => { try { webFrame.setZoomFactor(Number(z) || 1); } catch { /* ignore */ } },
  fs: {
    readDir: inv('fs:readDir'), readFile: inv('fs:readFile'), writeFile: inv('fs:writeFile'), stat: inv('fs:stat'),
    mkdir: inv('fs:mkdir'), rename: inv('fs:rename'), trash: inv('fs:trash'), copy: inv('fs:copy'),
    listFiles: inv('fs:listFiles'), search: inv('fs:search'), reveal: inv('fs:reveal'),
    watch: inv('watch:start'), onChanged: cb => on('fs:changed', cb),
  },
  dialog: { folder: inv('dialog:folder'), file: inv('dialog:file') },
  shell: { open: inv('shell:open') },
  devtools: inv('devtools'),
  scratch: { root: inv('scratch:root') },
  langdir: { ensure: inv('langdir:ensure') },
  git: { status: inv('git:status'), commitAll: inv('git:commitAll'), show: inv('git:show') },
  exec: inv('exec:run'),
  pty: {
    create: inv('pty:create'), kill: inv('pty:kill'),
    write: (id, d) => ipcRenderer.send('pty:write', id, d),
    resize: (id, c, r) => ipcRenderer.send('pty:resize', id, c, r),
    onData: cb => on('pty:data', cb), onExit: cb => on('pty:exit', cb),
  },
  ollama: {
    models: inv('ollama:models'), complete: inv('ollama:complete'), abort: inv('ollama:abort'),
    chat: inv('ollama:chat'), embed: inv('ollama:embed'), onChunk: cb => on('ollama:chunk', cb),
  },
  lsp: { start: inv('lsp:start'), request: inv('lsp:request'), notify: (id, m, p) => ipcRenderer.send('lsp:notify', id, m, p), stopAll: inv('lsp:stopAll'), onMessage: cb => on('lsp:message', cb) },
  dap: { start: inv('dap:start'), request: inv('dap:request'), stop: inv('dap:stop'), onMessage: cb => on('dap:message', cb) },
  doctor: inv('doctor:run'),
  index: { build: inv('index:build'), search: inv('index:search'), update: inv('index:update'), status: inv('index:status'), onProgress: cb => on('index:progress', cb) },
  preview: { start: inv('preview:start'), overlay: inv('preview:overlay'), clear: inv('preview:clear'), reload: inv('preview:reload'), stop: inv('preview:stop') },
  smokeShot: name => ipcRenderer.invoke('smoke:shot', name),
  smokeExit: code => ipcRenderer.send('smoke:exit', code),
});

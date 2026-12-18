// Default settings. Anything you change is stored in settings.json (Settings -> "Open settings.json").
module.exports = {
  theme: 'forge-dark',            // forge-dark | forge-black | forge-light | forge-darcula
  themeOverrides: {},             // e.g. { "--accent": "#ff5c8a" }
  customCss: '',
  fontFamily: "'JetBrains Mono', 'Cascadia Code', Consolas, 'Courier New', monospace",
  fontSize: 14,
  fontLigatures: false,
  appearance: { accent: '', bar: '', uiZoom: 1 },   // accent colour, top/status bar colour ('' = from theme), interface zoom
  smoothCursor: true,
  cursorStyle: 'line',            // line | block | underline | line-thin | block-outline | underline-thin
  cursorBlinking: 'blink',        // blink | smooth | phase | expand | solid
  lineNumbers: 'on',              // on | off | relative
  renderWhitespace: 'selection',  // none | selection | boundary | all
  stickyScroll: true,
  bracketColors: true,
  minimap: false,
  wordWrap: 'off',
  tabSize: 4,
  autoSave: 'off',                // off | afterDelay
  autoSaveDelayMs: 1200,
  shell: '',                      // empty = auto (PowerShell on Windows, $SHELL elsewhere)
  autocomplete: {
    suggestMode: 'auto',          // auto | manual (only Ctrl+Space)
    ai: true,                     // Ollama ghost-text completions
    model: '',                    // empty = ollama.completionModel
    delayMs: 600,                 // pause before asking the model
    minChars: 3,
    midLine: true,                // also suggest when the cursor is in the middle of a line (fill-in-the-middle)
    insertMode: true,             // suggest on empty lines between existing code
    multiline: false,             // single-line ghost text by default (less noisy)
    maxTokens: 64,
    engine: 'smart',              // smart = intent + project context; the old behaviour is just prefix/suffix
    projectContext: true,         // imported files, similar code in open tabs, project info, recent edits
    blocks: true,                 // whole-block suggestions when the intent is clear (comment above, function body)
    blockTokens: 220,
    lsp: true,                    // ask the language server what the symbol before the cursor is
    contextChars: 3200,           // budget for extra context in the prompt
    prefixChars: 3500,
    confidence: 'low',            // off | low | medium | high – stay quiet when the model is unsure (needs logprobs support in Ollama)
    projectIndex: true,           // pull relevant code from files you have not opened
    adaptive: true,               // speak less when you keep ignoring suggestions, more when you accept them
    chain: true,                  // after accepting, immediately suggest what comes next
  },
  ollama: { host: 'http://127.0.0.1:11434', chatModel: 'qwen2.5-coder:7b', completionModel: 'qwen2.5-coder:7b', numCtx: 8192 },
  index: { enabled: true, embedModel: '' },   // project index; embedModel (e.g. nomic-embed-text) re-ranks the hits semantically
  rules: { enabled: true },       // read FORGE.md / AGENTS.md from the project root
  nextEdit: { enabled: true, ai: true },
  lsp: { enabled: true, servers: {} },   // servers: { python|clangd|go|rust: { command, args } } to override the defaults
  debug: { adapters: {} },               // adapters: { python|lldb: { command, args } } to override
  agent: { permission: 'ask', maxSteps: 14, autoContext: true, contextChars: 16000 },   // ask | edits | auto | readonly
  layout: {
    sidebar: true, sidebarWidth: 270, dock: true, dockWidth: 400, panel: false, panelHeight: 250,
    // Everything is a panel/item you can drag around (Layout editor: ▦ in the top bar, or drag tabs directly).
    zones: { left: ['explorer', 'search', 'git', 'tools'], right: ['agent', 'preview'], bottom: ['terminal', 'problems', 'debug'] },
    active: { left: 'explorer', right: 'agent', bottom: 'terminal' },
    // Panels placed in the top bar / status bar become buttons that open the panel as a floating window.
    toolbar: { left: ['project', 'branch'], center: ['runner', 'run', 'debugBtn', 'stop'], right: ['scratch', 'palette', 'layout', 'settings'] },
    status: { left: ['problemsStat'], right: ['lsp', 'ai', 'ollama', 'pos', 'lang'] },
    customButtons: {},            // id -> { label, icon, kind: command|terminal|url|file|folder, value }
  },
  layouts: {},                    // your saved layout presets
  keybindings: {},                // { "commandId": "Ctrl+Shift+X" }   ("" removes a binding)
  userCommands: [],               // [{ id, name, keys, command, newTerminal }]  terminal shortcuts
  runners: [],                    // [{ id, name, exts:["lua"], steps:["lua ${file}"] }]
  runnerChoice: {},               // remembered runner per extension
  langDirs: {},                   // { "python": "D:/code/py" }
  scratch: { deleteOnExit: true },
  recent: [],
  firstRunDone: false,
};

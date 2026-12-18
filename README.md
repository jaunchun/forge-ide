# ⬢ Forge

A small, hackable, JetBrains-flavoured IDE with a local **Ollama** agent.
Electron + Monaco (the VS Code editor core) + xterm.js. No build step: edit a file, restart, done.

## Run it
Needs Node.js 20+ and (optionally) Ollama.

    npm install
    npm start          (or double-click start.bat / run ./start.sh)

For the agent and ghost-text completions: `ollama pull qwen2.5-coder:7b` and keep `ollama serve` running.
Compiled languages need their toolchain on PATH (gcc/g++, javac, go, rustc…).

## What's inside
- **Look & feel** – JetBrains-New-UI-inspired chrome: file-type icons for ~90 file types and role-coloured folders (src, node_modules, dist, tests, …), SVG toolbar icons, breadcrumbs, draggable tabs, project avatar, bundled fonts (JetBrains Mono for code, Inter for the UI; no install needed). Icons are original drawings in `src/icons.js`; add or recolour entries there.
- **Editor** – Monaco, JetBrains-like dark/Darcula/light themes, sticky scroll, bracket colouring, problems panel, format, rename, go to symbol.
- **Smart autocomplete** – works out what you are *building*, not just what you are typing:
  - *Intent*: a comment above the cursor → a whole function; you just opened a function body → the body; inside call arguments → the arguments; otherwise the rest of the line.
  - *Context*: signatures of the files you import, similar code in your open tabs, type info from the language server for the symbol before the cursor, nearby errors, your recent edits and the project's dependencies (package.json / requirements.txt).
  - *Prompt*: repo-level fill-in-the-middle in Qwen2.5-Coder format (other FIM models get the context as comments).
  - *Shaping*: suggestions are cut to one logical unit (brace/indent aware), de-duplicated against the code that follows, and fitted to the text after your cursor.
  - *Learning*: tracks what you accept/ignore and speaks less or more; after you accept, it immediately suggests what comes next.
  - **Alt+\** = deep suggest with the chat model (thinks about what you want, finishes the whole unit). **Lightbulb → "Fix with Forge AI"** on errors/warnings. Everything is configurable in Settings → AI & Autocomplete (the "Basic" engine is the old prefix/suffix behaviour).
  Quality depends on the model: qwen2.5-coder 7B or larger is recommended.
- **Quiet popups** – no popups inside comments/strings, short delay, `manual` mode (Ctrl+Space only). Snippets + keywords for Python/C/C++/Java/JS. Ghost text: Tab accepts, Ctrl+→ takes one word, Esc dismisses.
- **Settings** (Ctrl+,) – searchable, grouped, live: theme cards (Dark / Black / Darcula / Light), accent colors, black or custom top bar, interface zoom, cursor style, sliders and switches for every AI option, per-setting reset, shortcut editor with conflict detection.
- **Agent** (right dock) – sees your open file (full text), selection and problems automatically; attach more files with the + File chip or `@file` in your message. Streams from Ollama, streams from Ollama, tools: list_dir, read_file, search, write_file, replace_in_file, run_command.
  Harness: workspace path sandbox, approvals with diff preview, 4 permission modes, step limit, repeat-call guard, undo of agent edits,
  text-format fallback for models without native tool calling, context = active file + selection + open tabs.
- **Runners** – built-in for JS, TS, Python, C, C++, Java, Go, Rust, PHP, Ruby, Lua, Shell, PowerShell. Runs in a real terminal (stdin works).
  Add your own in Settings → Runners (tokens: `${file} ${dir} ${out} ${tmp} ${name} ${base} ${py}`), several steps chain and stop on failure.
- **Scratch files** – temporary workspace in your temp folder for trying random stuff; deleted on exit, or "Keep" moves it to its language folder.
- **Language folders** – `~/Forge/<Language>` by default (change in Settings → Folders). New file / New project use them.
- **Live preview** – HTML/CSS/JS served on localhost with live reload, updates as you type (before saving). Phone/tablet/desktop widths.
- **Layout you design** – click ▦ (or Ctrl+Shift+L) for the layout editor: drag panels between the left / right / bottom zones, the top bar and the status bar.
  A panel dropped in the top/status bar becomes a **button** that opens it as a floating window (try "Terminal as a button"). Add your own buttons (any IDE command, terminal command, URL, file or folder),
  hide zones, swap sides, save presets. You can also drag tabs and sidebar icons directly in the UI. Resize by dragging zone edges.
- **Debugger** – click the gutter (or F9) to set breakpoints, Shift+F9 to debug the current file. Step over/into/out (F10/F11/Shift+F11), continue (F8), pause, stop (Ctrl+F2).
  Debug panel: call stack, expandable variables, debug console with expression evaluation, current-line highlight. Python uses **debugpy** (`pip install debugpy`), C/C++ builds with `-g` and uses **lldb-dap** (LLVM/lldb must be installed).
- **Language servers** – real IntelliSense for C/C++ (clangd), Python (pyright, bundled), Go (gopls), Rust (rust-analyzer): completion, hover, signature help, go to definition, formatting, live diagnostics.
  clangd/gopls/rust-analyzer must be installed (the status bar tells you); override commands in Settings → Language servers.
- **Shortcuts** – every command is rebindable (Settings → Keybindings); **terminal shortcuts** (Settings → Commands) turn any shell command into a palette command with its own key.
- Git status/branch/commit, find in files, quick open, multiple terminals, themes + `themeOverrides` + `customCss` in `settings.json`.

## Default keys
Ctrl+Shift+P commands · Ctrl+P go to file · Shift+F10 / F5 run · Ctrl+Shift+N scratch · Ctrl+I agent · Ctrl+Shift+E ask about selection ·
Ctrl+` terminal · Ctrl+B sidebar · Ctrl+Shift+B dock · Ctrl+Shift+V preview · Ctrl+Shift+F search · Ctrl+, settings.
(No Ctrl+Alt+letter defaults, so AltGr keyboards keep working.)

## Also included
- **Next-edit prediction** – rename something and Forge offers every other usage (Tab, Tab, Tab); other edits are predicted by the model. **Alt+] / Alt+[** cycle alternative suggestions. A confidence filter keeps it quiet when the model is unsure. **FORGE.md** in your project root holds rules the autocomplete and agent follow. A keyword/identifier **project index** (optionally re-ranked with an embedding model) feeds relevant code from files you have not opened.
- **Agent safety** – every edit can be reviewed as a side-by-side diff before it is applied; each run is a checkpoint you can restore; **Fix until it passes** runs your tests/build, lets the agent fix failures and re-runs.
- **Split editors** (Ctrl+\\), **git change markers** in the gutter with *Revert this change*, **rename across files / find usages** (F2 / Shift+F12) via the language servers, **JavaScript (Node) debugging** next to Python and C/C++.
- **Check setup** (Settings → Advanced, or on first launch) tells you what is missing (Ollama, models, clangd, debugpy…) with the install command for your OS.

## Build an installer
    npm run pack          # quick unpacked build in dist/
    npm run dist:win      # Windows installer (.exe) – run on Windows
    npm run dist:mac      # macOS .dmg – run on a Mac
    npm run dist:linux    # AppImage + deb
or push a tag / use the "Build installers" GitHub Action for all three.

## Known limits / roadmap
- Debugging covers Python, JavaScript (Node) and C/C++; TypeScript and browser debugging are not included. No extension system yet. Installers are configured but only the Linux build was verified here.
- JS/TS/HTML/CSS/JSON use Monaco's built-in language services; other languages need their language server installed.
- `FORGE_SMOKE=1 electron .` runs the built-in self-test.

// "Check setup": tells you what is installed and how to install what is missing (per OS).
const { execFile } = require('child_process');

const run = (cmd, args, timeout = 4000) => new Promise(resolve => {
  try { execFile(cmd, args, { timeout, windowsHide: true }, (err, stdout, stderr) => resolve(err ? { ok: false, out: String(stderr || err.message).trim() } : { ok: true, out: String(stdout || stderr).trim().split('\n')[0] })); }
  catch (e) { resolve({ ok: false, out: e.message }); }
});
const first = async (cands, args) => { const rs = await Promise.all(cands.map(c => run(c, args))); const i = rs.findIndex(r => r.ok); return i >= 0 ? { ...rs[i], cmd: cands[i] } : { ok: false, out: '' }; };   // probed in parallel; the first candidate that works wins

const H = {
  ollama: { win: 'winget install Ollama.Ollama   (then start the Ollama app)', mac: 'brew install ollama && ollama serve', linux: 'curl -fsSL https://ollama.com/install.sh | sh' },
  model: m => ({ win: `ollama pull ${m}`, mac: `ollama pull ${m}`, linux: `ollama pull ${m}` }),
  git: { win: 'winget install Git.Git', mac: 'brew install git', linux: 'sudo apt install git' },
  python: { win: 'winget install Python.Python.3.12', mac: 'brew install python', linux: 'sudo apt install python3 python3-pip' },
  debugpy: { win: 'pip install debugpy', mac: 'python3 -m pip install debugpy', linux: 'python3 -m pip install debugpy' },
  gcc: { win: 'winget install BrechtSanders.WinLibs.POSIX.UCRT', mac: 'xcode-select --install', linux: 'sudo apt install build-essential' },
  clangd: { win: 'winget install LLVM.LLVM', mac: 'brew install llvm', linux: 'sudo apt install clangd' },
  lldb: { win: 'winget install LLVM.LLVM', mac: 'xcode-select --install', linux: 'sudo apt install lldb' },
};

async function check(getCfg) {
  const cfg = getCfg(), host = (cfg.ollama.host || 'http://127.0.0.1:11434').replace(/\/$/, ''), out = [];
  const add = (id, label, ok, detail, hint, optional) => out.push({ id, label, ok, detail, hint, optional: !!optional });

  let models = null, err = '';
  try { const r = await fetch(host + '/api/tags', { signal: AbortSignal.timeout(3000) }); if (r.ok) models = ((await r.json()).models || []).map(m => m.name); else err = 'HTTP ' + r.status; } catch (e) { err = e.message; }
  add('ollama', 'Ollama server', !!models, models ? `${host} · ${models.length} model${models.length === 1 ? '' : 's'}` : `Not reachable at ${host} (${err})`, H.ollama);
  const has = n => models && models.some(m => m === n || m === n + ':latest' || m.split(':')[0] === n.split(':')[0] && !n.includes(':'));
  if (models) {
    add('chatModel', `Chat/agent model: ${cfg.ollama.chatModel}`, has(cfg.ollama.chatModel), has(cfg.ollama.chatModel) ? 'installed' : 'not installed', H.model(cfg.ollama.chatModel));
    if (cfg.ollama.completionModel !== cfg.ollama.chatModel) add('completionModel', `Completion model: ${cfg.ollama.completionModel}`, has(cfg.ollama.completionModel), has(cfg.ollama.completionModel) ? 'installed' : 'not installed', H.model(cfg.ollama.completionModel));
    if (cfg.index && cfg.index.embedModel) add('embedModel', `Embedding model: ${cfg.index.embedModel}`, has(cfg.index.embedModel), has(cfg.index.embedModel) ? 'installed' : 'not installed', H.model(cfg.index.embedModel), true);
  }
  const [git, py, gcc, gpp, clangd, lldb] = await Promise.all([
    run('git', ['--version']), first(process.platform === 'win32' ? ['python', 'py', 'python3'] : ['python3', 'python'], ['--version']), run('gcc', ['--version']), run('g++', ['--version']),
    first(['clangd', 'clangd-20', 'clangd-19', 'clangd-18', 'clangd-17', 'clangd-16'], ['--version']), first(['lldb-dap', 'lldb-dap-20', 'lldb-dap-19', 'lldb-dap-18', 'lldb-vscode'], ['--version']),
  ]);
  add('node', 'Node.js (bundled with Forge)', true, 'v' + process.versions.node, {}, false);
  add('git', 'Git', git.ok, git.ok ? git.out : 'not found', H.git, true);
  add('python', 'Python', py.ok, py.ok ? py.out : 'not found', H.python, true);
  if (py.ok) { const d = await run(py.cmd, ['-c', 'import debugpy']); add('debugpy', 'debugpy (Python debugging)', d.ok, d.ok ? 'installed' : 'not installed', H.debugpy, true); }
  add('gcc', 'C compiler (gcc)', gcc.ok, gcc.ok ? gcc.out : 'not found', H.gcc, true);
  add('gpp', 'C++ compiler (g++)', gpp.ok, gpp.ok ? gpp.out : 'not found', H.gcc, true);
  add('clangd', 'clangd (C/C++ IntelliSense)', clangd.ok, clangd.ok ? clangd.out : 'not found', H.clangd, true);
  add('lldb', 'lldb-dap (C/C++ debugging)', lldb.ok, lldb.ok ? lldb.out : 'not found', H.lldb, true);
  return out;
}
module.exports = { check };

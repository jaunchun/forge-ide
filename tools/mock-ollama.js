// Tiny fake Ollama used by the self-test: records every request and returns canned completions.
// Usage: node tools/mock-ollama.js [port] [logfile]
const http = require('http'), fs = require('fs');
const port = Number(process.argv[2] || 11555), logFile = process.argv[3] || '/tmp/mock-ollama.jsonl';
fs.writeFileSync(logFile, '');
const prefixOf = prompt => (prompt.split('<|fim_middle|>')[0].split('<|fim_prefix|>')[1] || '').split('<|fim_suffix|>')[0];
function fim(prompt, j) {
  const prefix = prefixOf(prompt), seed = j.options && j.options.seed;
  if (/\/\/ add two numbers\s*\n$/.test(prefix)) return '\nfunction add(a, b) {\n  return a + b;\n}\n\nconsole.log(add(1, 2));\n\nfunction sub(a, b) {\n  return a - b;\n}\n';
  if (/def multiply\(a, b\):$/.test(prefix.trimEnd())) return '\n    return a * b\n\n\ndef unrelated():\n    pass\n';
  if (/const low = $/.test(prefix)) return 'foo();';
  if (/const high = $/.test(prefix)) return 'bar();';
  if (/const total = $/.test(prefix) && seed) return seed === 1 ? 'items.length;' : 'average(items);';
  if (/const total = $/.test(prefix)) return /sumAll/.test(prompt) ? 'sumAll(items);' : 'items.reduce((a, b) => a + b, 0);';
  if (/const names = cart\.items\.map\(item => $/.test(prefix)) return /formatPrice/.test(prompt) ? '`${item.name}: ${formatPrice(item.price)}`);' : 'item.name);';
  if (/const a = 1;\n  $/.test(prefix)) return 'const b = a + 1;\n  console.log(b);\n  return a;';
  if (/foo\(a, $/.test(prefix)) return 'b)';
  if (/bar\(x, $/.test(prefix)) return 'y(';
  if (/std::en$/.test(prefix)) return 'dl;';
  if (/console\.log\($/.test(prefix)) return 'total);\nconsole.log(items);';
  return '';
}
http.createServer((req, res) => {
  let body = ''; req.on('data', d => { body += d; });
  req.on('end', () => {
    let j = {}; try { j = JSON.parse(body || '{}'); } catch { /* ignore */ }
    fs.appendFileSync(logFile, JSON.stringify({ url: req.url, body: j }) + '\n');
    const send = o => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.url === '/api/embed') return send({ embeddings: (j.input || []).map(t => (/sum all|sumAll/i.test(t) ? [1, 0] : [0, 1])) });
    if (req.url === '/api/tags') return send({ models: [{ name: 'qwen2.5-coder:7b' }] });
    if (req.url === '/api/chat') {
      res.writeHead(200, { 'content-type': 'application/x-ndjson' });
      const msgs = j.messages || [], last = msgs[msgs.length - 1] || {}, lastUser = [...msgs].reverse().find(m => m.role === 'user') || { content: '' };
      const call = (name, args) => res.end(JSON.stringify({ message: { role: 'assistant', content: '', tool_calls: [{ function: { name, arguments: args } }] }, done: true }) + '\n');
      if (last.role === 'tool') return res.end(JSON.stringify({ message: { role: 'assistant', content: 'Done.' }, done: true }) + '\n');
      if (/MOCK_EDIT/.test(lastUser.content)) return call('write_file', { path: 'a.txt', content: 'beta\n' });
      if (/failed \(exit code/.test(lastUser.content) && /needs-edit/.test(lastUser.content)) return call('write_file', { path: 'ok.txt', content: 'ok\n' });
      res.write(JSON.stringify({ message: { role: 'assistant', content: 'It returns 42.' }, done: false }) + '\n');
      return res.end(JSON.stringify({ message: { role: 'assistant', content: '' }, done: true }) + '\n');
    }
    if (req.url === '/api/generate') {
      if (j.raw) {
        const r = fim(j.prompt || '', j), pf = prefixOf(j.prompt || '');
        const lp = j.logprobs ? (/const low = $/.test(pf) ? Array(6).fill({ token: 'x', logprob: -2.5 }) : /const high = $/.test(pf) ? Array(6).fill({ token: 'x', logprob: -0.05 }) : undefined) : undefined;
        return send({ response: r, done: true, done_reason: 'stop', ...(lp ? { logprobs: lp } : {}) });
      }
      if (/predict the next edit/.test(j.system || '')) return send({ response: /After: function calc\(a, b\)/.test(j.prompt || '') ? 'LINE 3\n  return b * 2;' : 'NONE', done: true });
      if (/Fix|fix bugs/.test(j.system || '')) return send({ response: '```js\nconst x = 1;\n```', done: true, done_reason: 'stop' });
      if ((j.prompt || '').includes('<CURSOR>')) return send({ response: '```js\n  return a + b;\n```', done: true, done_reason: 'stop' });
      return send({ response: '', done: true });
    }
    res.writeHead(404); res.end('{}');
  });
}).listen(port, '127.0.0.1', () => console.log('mock ollama on', port));

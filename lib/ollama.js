// Thin Ollama client that lives in the main process (no CORS problems, streaming-friendly).
class Ollama {
  constructor(getHost) { this.getHost = getHost; this.aborters = new Map(); }

  async models() {
    const r = await fetch(this.getHost() + '/api/tags', { signal: AbortSignal.timeout(3000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    return (j.models || []).map(m => m.name);
  }

  // Non-streaming /api/generate used for inline completions.
  async complete(id, body) {
    const ac = new AbortController();
    this.aborters.set(id, ac);
    try {
      const r = await fetch(this.getHost() + '/api/generate', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...body, stream: false }), signal: ac.signal,
      });
      if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + (await r.text()).slice(0, 200));
      const j = await r.json();
      return { text: j.response || '', reason: j.done_reason || '', logprobs: j.logprobs || null };
    } finally { this.aborters.delete(id); }
  }

  async embed(model, input) {
    const r = await fetch(this.getHost() + '/api/embed', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model, input }), signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + (await r.text()).slice(0, 200));
    return (await r.json()).embeddings || [];
  }

  // Streaming /api/chat. Calls onChunk for each NDJSON object.
  async chat(id, body, onChunk) {
    const ac = new AbortController();
    this.aborters.set(id, ac);
    try {
      const r = await fetch(this.getHost() + '/api/chat', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...body, stream: true }), signal: ac.signal,
      });
      if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + (await r.text()).slice(0, 300));
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          if (line) { try { onChunk(JSON.parse(line)); } catch { /* ignore partial */ } }
        }
      }
    } finally { this.aborters.delete(id); }
  }

  abort(id) { const a = this.aborters.get(id); if (a) a.abort(); }
}

module.exports = Ollama;

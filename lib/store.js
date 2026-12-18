const fs = require('fs');
const path = require('path');

function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v); }
function merge(base, over) {
  const out = Array.isArray(base) ? base.slice() : { ...base };
  for (const k of Object.keys(over || {})) {
    out[k] = isObj(base[k]) && isObj(over[k]) ? merge(base[k], over[k]) : over[k];
  }
  return out;
}

class Store {
  constructor(file, defaults) {
    this.file = file;
    this.defaults = defaults;
    this.data = this.load();
  }
  load() {
    let user = {};
    try { user = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { /* first run or invalid */ }
    return merge(this.defaults, user);
  }
  reload() { this.data = this.load(); return this.data; }
  get() { return this.data; }
  // Only values that differ from defaults are written, so the file stays small and readable.
  set(next) {
    this.data = merge(this.defaults, next);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(diff(this.defaults, next), null, 2), 'utf8');
    return this.data;
  }
}

function diff(base, cur) {
  const out = {};
  for (const k of Object.keys(cur)) {
    if (isObj(cur[k]) && isObj(base[k])) {
      const d = diff(base[k], cur[k]);
      if (Object.keys(d).length) out[k] = d;
    } else if (JSON.stringify(cur[k]) !== JSON.stringify(base[k])) out[k] = cur[k];
  }
  return out;
}

module.exports = Store;

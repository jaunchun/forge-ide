// Small UI toolkit: DOM helpers, modals, quick-pick, context menu, toasts, path helpers.
window.F = window.F || {};
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k === 'html') n.innerHTML = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(n.style, v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null) n.append(c.nodeType ? c : document.createTextNode(String(c)));
  return n;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
function debounce(fn, ms) { let t; const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; d.cancel = () => clearTimeout(t); return d; }

// ---- paths (renderer has no `path` module) ----
const P = {
  sep: '/',
  norm: p => p.replace(/[\\/]+/g, P.sep),
  join: (...a) => a.filter(Boolean).join(P.sep).replace(/[\\/]+/g, P.sep),
  dirname: p => { const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')); return i <= 0 ? p.slice(0, i + 1) || '/' : p.slice(0, i); },
  basename: p => p.slice(Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')) + 1),
  ext: p => { const b = P.basename(p); const i = b.lastIndexOf('.'); return i <= 0 ? '' : b.slice(i + 1).toLowerCase(); },
  stem: p => { const b = P.basename(p); const i = b.lastIndexOf('.'); return i <= 0 ? b : b.slice(0, i); },
  inside: (p, root) => { const a = p.replace(/\\/g, '/').toLowerCase(), b = root.replace(/\\/g, '/').toLowerCase().replace(/\/$/, ''); return a === b || a.startsWith(b + '/'); },
  rel: (p, root) => (root && P.inside(p, root) ? p.slice(root.length).replace(/^[\\/]+/, '') : p),
  same: (a, b) => a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase(),
};

// ---- overlay / modals ----
let overlayStack = 0;
function openOverlay(content, { onClose, align } = {}) {
  const ov = $('#overlay');
  ov.innerHTML = '';
  ov.hidden = false;
  ov.style.alignItems = align || 'flex-start';
  ov.append(content);
  overlayStack++;
  const close = () => { ov.hidden = true; ov.innerHTML = ''; overlayStack = 0; document.removeEventListener('keydown', esc, true); ov.onmousedown = null; if (onClose) onClose(); if (F.editor && F.editor.ed) F.editor.ed.focus(); };
  const esc = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  document.addEventListener('keydown', esc, true);
  ov.onmousedown = e => { if (e.target === ov) close(); };
  return close;
}
function fuzzy(query, text) {
  if (!query) return 1;
  const q = query.toLowerCase(), t = text.toLowerCase();
  const idx = t.indexOf(q);
  if (idx >= 0) return 1000 - idx - t.length * 0.01;
  let ti = 0, score = 0, last = -2;
  for (const ch of q) {
    const f = t.indexOf(ch, ti);
    if (f < 0) return 0;
    score += f === last + 1 ? 6 : 1; if (f === 0 || '/\\ ._-'.includes(t[f - 1])) score += 4;
    last = f; ti = f + 1;
  }
  return score;
}
// items: [{label, detail?, keys?, value}] or a function(query) -> items
function quickPick(items, { placeholder = 'Type to search…', initial = '' } = {}) {
  return new Promise(resolve => {
    let list = [], sel = 0, done = false;
    const input = el('input', { class: 'qp-input', placeholder, value: initial });
    const box = el('div', { class: 'qp-list' });
    const modal = el('div', { class: 'modal' }, input, box);
    const finish = v => { if (done) return; done = true; close(); resolve(v); };
    const close = openOverlay(modal, { onClose: () => { if (!done) { done = true; resolve(undefined); } } });
    const refresh = () => {
      const q = input.value.trim();
      let src = typeof items === 'function' ? items(q) : items;
      list = typeof items === 'function' ? src.slice(0, 80) : src.map(i => ({ i, s: fuzzy(q, i.label + ' ' + (i.detail || '')) })).filter(x => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 80).map(x => x.i);
      sel = Math.min(sel, Math.max(0, list.length - 1));
      box.innerHTML = '';
      list.forEach((it, n) => {
        const row = el('div', { class: 'qp-item' + (n === sel ? ' sel' : ''), onmousemove: () => { sel = n; $$('.qp-item', box).forEach((r, k) => r.classList.toggle('sel', k === n)); }, onclick: () => finish(it.value !== undefined ? it.value : it) },
          it.icon ? el('span', { class: 'qi', html: it.icon }) : null, el('span', { text: it.label }), it.detail ? el('span', { class: 'd', text: it.detail }) : null, it.keys ? el('span', { class: 'k', text: it.keys }) : null);
        box.append(row);
      });
      if (!list.length) box.append(el('div', { class: 'empty-note', text: 'No matches' }));
    };
    input.addEventListener('input', () => { sel = 0; refresh(); });
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { sel = Math.min(list.length - 1, sel + 1); refresh(); box.children[sel] && box.children[sel].scrollIntoView({ block: 'nearest' }); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); refresh(); box.children[sel] && box.children[sel].scrollIntoView({ block: 'nearest' }); e.preventDefault(); }
      else if (e.key === 'Enter') { const it = list[sel]; if (it) finish(it.value !== undefined ? it.value : it); e.preventDefault(); }
    });
    refresh(); input.focus(); input.select();
  });
}
function askInput(title, value = '', { placeholder = '' } = {}) {
  return new Promise(resolve => {
    let done = false;
    const input = el('input', { value, placeholder, style: { width: '100%' } });
    const ok = () => { done = true; close(); resolve(input.value.trim() || null); };
    const modal = el('div', { class: 'modal', style: { width: '460px' } },
      el('div', { class: 'mh', text: title }), el('div', { class: 'mb' }, input),
      el('div', { class: 'mf' }, el('button', { class: 'btn ghost', text: 'Cancel', onclick: () => close() }), el('button', { class: 'btn', text: 'OK', onclick: ok })));
    const close = openOverlay(modal, { onClose: () => { if (!done) resolve(null); } });
    input.addEventListener('keydown', e => { if (e.key === 'Enter') ok(); });
    input.focus(); input.select();
  });
}
function askConfirm(title, text, okLabel = 'OK', danger = false) {
  return new Promise(resolve => {
    let done = false;
    const modal = el('div', { class: 'modal', style: { width: '440px' } },
      el('div', { class: 'mh', text: title }), el('div', { class: 'mb', text }),
      el('div', { class: 'mf' }, el('button', { class: 'btn ghost', text: 'Cancel', onclick: () => close() }),
        el('button', { class: 'btn' + (danger ? ' danger' : ''), text: okLabel, onclick: () => { done = true; close(); resolve(true); } })));
    const close = openOverlay(modal, { onClose: () => { if (!done) resolve(false); } });
  });
}
function contextMenu(x, y, items) {
  $$('.ctx-menu').forEach(m => m.remove());
  const m = el('div', { class: 'ctx-menu' });
  for (const it of items) {
    if (it === '-') m.append(el('hr'));
    else m.append(el('div', { text: it.label, onclick: () => { m.remove(); it.run(); } }));
  }
  document.body.append(m);
  m.style.left = Math.min(x, innerWidth - m.offsetWidth - 8) + 'px';
  m.style.top = Math.min(y, innerHeight - m.offsetHeight - 8) + 'px';
  const kill = () => { m.remove(); window.removeEventListener('mousedown', kill, true); };
  setTimeout(() => window.addEventListener('mousedown', kill, true), 0);
}
function toast(text, kind = '') {
  const t = el('div', { class: 'toast ' + kind, text });
  $('#toasts').append(t);
  setTimeout(() => t.remove(), kind === 'error' ? 6000 : 3000);
}
Object.assign(window, { $, $$, el, sleep, debounce, P, openOverlay, quickPick, askInput, askConfirm, contextMenu, toast, fuzzy });

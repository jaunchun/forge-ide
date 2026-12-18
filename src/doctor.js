// Setup check window: what is installed, what is missing and the command to install it on this OS.
F.doctor = {
  async open({ first } = {}) {
    const os = F.info.platform === 'win32' ? 'win' : F.info.platform === 'darwin' ? 'mac' : 'linux';
    const body = el('div', { class: 'doc-body' }, el('div', { class: 'empty-note', text: 'Checking…' }));
    const modal = el('div', { class: 'modal doc-modal' }, el('div', { class: 'mh' }, el('span', { text: first ? 'Welcome to Forge – let\'s check your setup' : 'Setup check' }), el('div', { class: 'spacer' }), el('button', { class: 'btn ghost small', text: 'Re-check', onclick: () => draw() })), body,
      el('div', { class: 'mf' }, el('span', { class: 'hint', style: { marginRight: 'auto' }, text: 'Only Ollama is needed for the AI features. Everything else is optional per language.' }), el('button', { class: 'btn', text: 'Done', onclick: () => close() })));
    const close = openOverlay(modal, { align: 'center' });
    const draw = async () => {
      body.replaceChildren(el('div', { class: 'empty-note', text: 'Checking…' }));
      const res = await forge.doctor(); F.doctor.last = res; body.replaceChildren();
      for (const c of res) {
        const hint = c.hint && c.hint[os];
        body.append(el('div', { class: 'doc-row' + (c.ok ? ' ok' : c.optional ? ' opt' : ' bad') },
          el('span', { class: 'doc-ico', html: F.ui(c.ok ? 'check' : c.optional ? 'info' : 'warn') }),
          el('div', { class: 'doc-main' }, el('div', { class: 'doc-title', text: c.label }), el('div', { class: 'hint', text: c.detail }),
            !c.ok && hint ? el('div', { class: 'doc-hint' }, el('code', { text: hint }), el('button', { class: 'btn ghost small', text: 'Copy', onclick: () => { navigator.clipboard.writeText(hint.replace(/\s{2,}\(.*$/, '')); toast('Copied'); } })) : null)));
      }
    };
    draw();
  },
  async firstRun() { if (F.settings.data.firstRunDone || F.info.smoke) return; await F.settings.set('firstRunDone', true); setTimeout(() => F.doctor.open({ first: true }), 900); },
};

/* Brunatækni site editor: edit text, images and sections on the page itself; saves to GitHub through the login service. */
(function () {
  'use strict';
  const CFG = window.BT_EDITOR || {};
  (function labels() {
    const names = { '/': 'Home', '/kontakt/': 'Contact' }; const group = {};
    (CFG.nav || []).forEach((n) => { names[n.url] = n.title + (n.children ? ' (overview)' : ''); group[n.url] = n.title; (n.children || []).forEach((c) => { names[c.url] = c.title; group[c.url] = n.title; }); });
    (CFG.pages || []).forEach((p) => { p.label = names[p.u] || p.u; p.group = group[p.u] || 'Pages'; });
    const order = ['Pages', ...(CFG.nav || []).filter((n) => n.children).map((n) => n.title)];
    CFG.pages.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group) || (a.label.includes('overview') ? -1 : b.label.includes('overview') ? 1 : a.label.localeCompare(b.label, 'is')));
  })();
  const API = (CFG.api || '').replace(/\/$/, '');
  const $ = (s, r = document) => r.querySelector(s);
  const state = { token: sessionStorage.getItem('bt-token'), email: sessionStorage.getItem('bt-email'), files: {}, page: null, doc: null };

  // ---------- helpers ----------
  async function api(path, opts = {}) {
    const r = await fetch(API + path, { ...opts, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (state.token || ''), ...(opts.headers || {}) } });
    const data = await r.json().catch(() => ({}));
    if (r.status === 401 && path !== '/login') { logout(); throw new Error(data.error || 'Session expired'); }
    if (!r.ok) throw new Error(data.error || 'Villa ' + r.status);
    return data;
  }
  function parseFile(path, raw) {
    if (/\.ya?ml$/.test(path)) return { data: jsyaml.load(raw) || {}, body: null };
    const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
    return m ? { data: jsyaml.load(m[1]) || {}, body: m[2] } : { data: {}, body: raw };
  }
  function serialize(f) {
    const y = jsyaml.dump(f.data, { lineWidth: -1, noRefs: true });
    return f.body === null ? y : '---\n' + y + '---\n' + (f.body || '');
  }
  const segs = (p) => p.split('.').map((k) => (/^\d+$/.test(k) ? +k : k));
  function getP(obj, p) { return segs(p).reduce((o, k) => (o == null ? o : o[k]), obj); }
  function setP(obj, p, v) { const s = segs(p); let o = obj; for (let i = 0; i < s.length - 1; i++) { if (o[s[i]] == null) o[s[i]] = typeof s[i + 1] === 'number' ? [] : {}; o = o[s[i]]; } o[s[s.length - 1]] = v; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
  function md(src) {
    const inline = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\*(.+?)\*/g, '<em>$1</em>');
    return String(src || '').split(/\n{2,}/).map((b) => {
      b = b.trim(); if (!b) return '';
      let m;
      if ((m = b.match(/^(#{2,4})\s+(.*)$/))) return `<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`;
      if (/^- /.test(b)) return '<ul>' + b.split('\n').map((l) => `<li>${inline(l.replace(/^- /, ''))}</li>`).join('') + '</ul>';
      return `<p>${inline(b).replace(/\n/g, '<br>')}</p>`;
    }).join('\n');
  }
  function status(msg, kind) { const el = $('#ed-status'); el.textContent = msg; el.dataset.kind = kind || ''; }
  function dirtyCount() { return Object.values(state.files).filter((f) => f.dirty).length; }
  function markDirty(file) { state.files[file].dirty = true; $('#ed-save').disabled = false; status('Unsaved changes', 'warn'); }

  // ---------- login ----------
  function logout() { sessionStorage.removeItem('bt-token'); sessionStorage.removeItem('bt-email'); state.token = null; showLogin(); }
  function showLogin(msg) { $('#ed-app').hidden = true; $('#ed-login').hidden = false; $('#ed-login-err').textContent = msg || ''; }
  async function login(e) {
    e.preventDefault();
    const btn = $('#ed-login button'); btn.disabled = true; $('#ed-login-err').textContent = '';
    try {
      const r = await api('/login', { method: 'POST', body: JSON.stringify({ email: $('#ed-email').value, password: $('#ed-pass').value }) });
      state.token = r.token; state.email = r.email;
      sessionStorage.setItem('bt-token', r.token); sessionStorage.setItem('bt-email', r.email);
      start();
    } catch (err) { $('#ed-login-err').textContent = err.message; }
    btn.disabled = false;
  }

  // ---------- pages ----------
  function start() {
    $('#ed-login').hidden = true; $('#ed-app').hidden = false; $('#ed-user').textContent = state.email;
    const sel = $('#ed-page');
    sel.innerHTML = [...new Set(CFG.pages.map((p) => p.group))].map((g) => `<optgroup label="${esc(g)}">` + CFG.pages.filter((p) => p.group === g).map((p) => `<option value="${esc(p.path)}">${esc(p.label)}</option>`).join('') + '</optgroup>').join('');
    const want = new URLSearchParams(location.hash.slice(1)).get('p');
    if (want && CFG.pages.some((p) => p.path === want)) sel.value = want;
    openPage(sel.value);
  }
  async function openPage(path) {
    if (dirtyCount() && !confirm('You have unsaved changes. Discard them and open another page?')) { $('#ed-page').value = state.page.path; return; }
    state.files = {}; state.page = CFG.pages.find((p) => p.path === path);
    history.replaceState(null, '', '#p=' + encodeURIComponent(path));
    $('#ed-save').disabled = true; closePanel();
    status('Loading page…');
    $('#ed-frame').src = state.page.url + '?ritill=' + Date.now();
  }
  async function loadFile(path) {
    if (state.files[path]) return state.files[path];
    const r = await api('/file?path=' + encodeURIComponent(path));
    const p = parseFile(path, r.content);
    return (state.files[path] = { path, sha: r.sha, data: p.data, body: p.body, dirty: false });
  }

  // ---------- binding the page ----------
  async function onFrameLoad() {
    const frame = $('#ed-frame');
    let doc;
    try { doc = frame.contentDocument; } catch (e) { return; }
    if (!doc || !doc.querySelector('main')) return;
    const here = (frame.contentWindow.location.pathname || '');
    if (state.page && !here.startsWith(new URL(state.page.url, location.href).pathname)) {
      const other = CFG.pages.find((p) => new URL(p.url, location.href).pathname === here);
      if (other) { $('#ed-page').value = other.path; state.files = {}; state.page = other; history.replaceState(null, '', '#p=' + encodeURIComponent(other.path)); }
    }
    state.doc = doc;
    try {
      const paths = [...new Set([...doc.querySelectorAll('[data-file]')].map((e) => e.dataset.file))];
      for (const p of paths) await loadFile(p);
    } catch (err) { status(err.message, 'err'); return; }
    injectStyles(doc);
    bindSections(doc);
    bindFields(doc.body);
    doc.addEventListener('click', onDocClick, true);
    doc.addEventListener('mouseover', onHover);
    status(dirtyCount() ? 'Unsaved changes' : 'Click any text or image to edit it', dirtyCount() ? 'warn' : '');
  }
  function bindSections(doc) {
    const byFile = {};
    doc.querySelectorAll('[data-sec]').forEach((w) => (byFile[w.dataset.file] = byFile[w.dataset.file] || []).push(w));
    Object.entries(byFile).forEach(([file, ws]) => {
      const arr = (state.files[file].data.sections = state.files[file].data.sections || []);
      ws.forEach((w, i) => { w._obj = arr[i]; });
    });
  }
  function target(el) {
    const fileEl = el.closest('[data-file]');
    const file = fileEl ? fileEl.dataset.file : state.page.path;
    const f = state.files[file];
    if (el.dataset.abs) return { file, obj: f.data, path: el.dataset.abs };
    const sec = el.closest('[data-sec]');
    if (sec && sec.dataset.file === file && sec._obj) return { file, obj: sec._obj, path: el.dataset.f };
    return { file, obj: f.data, path: el.dataset.f };
  }
  function bindFields(root) {
    root.querySelectorAll('[data-f],[data-abs]').forEach((el) => {
      if (el._bound) return; el._bound = true;
      if (el.hasAttribute('data-img') || el.hasAttribute('data-md')) { el.classList.add('ed-click'); return; }
      el.setAttribute('contenteditable', 'plaintext-only');
      if (el.contentEditable !== 'plaintext-only') el.setAttribute('contenteditable', 'true');
      el.spellcheck = true; el.classList.add('ed-text');
      el.addEventListener('input', () => { const t = target(el); setP(t.obj, t.path, el.innerText.replace(/\s+\n/g, '\n').trim()); markDirty(t.file); });
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); el.blur(); } });
      el.addEventListener('paste', (e) => { e.preventDefault(); const text = (e.clipboardData || window.clipboardData).getData('text/plain'); el.ownerDocument.execCommand('insertText', false, text.replace(/\s*\n\s*/g, ' ')); });
    });
    root.querySelectorAll('[data-list]').forEach(addListControls);
  }
  function onDocClick(e) {
    const a = e.target.closest('a');
    const img = e.target.closest('[data-img]');
    const mdEl = e.target.closest('[data-md]');
    const bar = e.target.closest('.ed-bar, .ed-list-add, .ed-x');
    if (bar) return;
    if (img) { e.preventDefault(); e.stopPropagation(); editImage(img); return; }
    if (mdEl) { e.preventDefault(); e.stopPropagation(); editMarkdown(mdEl); return; }
    if (a && !e.target.closest('[contenteditable]')) {
      e.preventDefault();
      const href = a.getAttribute('href') || '';
      if (href.startsWith('#') || href.startsWith('tel:') || href.startsWith('mailto:') || /^https?:/.test(href) && !href.startsWith(location.origin)) return;
      const path = new URL(a.href).pathname;
      const p = CFG.pages.find((x) => new URL(x.url, location.href).pathname === path);
      if (p && confirm(`Open “${p.label}” in the editor?`)) { $('#ed-page').value = p.path; openPage(p.path); }
      return;
    }
    if (a) e.preventDefault();
  }

  // ---------- panel: markdown, image, page settings ----------
  function openPanel(title, html) { $('#ed-panel-title').textContent = title; $('#ed-panel-body').innerHTML = html; $('#ed-panel').hidden = false; }
  function closePanel() { $('#ed-panel').hidden = true; $('#ed-panel-body').innerHTML = ''; }
  function editMarkdown(el) {
    const t = target(el);
    openPanel('Text', `<label>Text<textarea id="pn-md" rows="14">${esc(getP(t.obj, t.path) || '')}</textarea></label>
      <p class="hint">Leave a blank line between paragraphs. <b>**bold**</b>, “## Subheading” and “- bullet” work.</p>`);
    const ta = $('#pn-md'); ta.focus();
    ta.addEventListener('input', () => { setP(t.obj, t.path, ta.value); el.innerHTML = md(ta.value); markDirty(t.file); });
  }
  function editImage(img) {
    const t = target(img);
    const altPath = t.path === 'hero' ? 'hero_alt' : t.path.replace(/image$/, 'image_alt');
    openPanel('Image', `<img class="pn-prev" src="${esc(img.currentSrc || img.src)}" alt="">
      <button class="ed-btn" id="pn-pick" type="button">Choose a new image…</button>
      <label>Image description (for screen readers and Google)<input id="pn-alt" value="${esc(getP(t.obj, altPath) || '')}"></label>
      <p class="hint">JPG, PNG or WebP. Large images are resized automatically.</p>`);
    $('#pn-alt').addEventListener('input', (e) => { setP(t.obj, altPath, e.target.value); img.alt = e.target.value; markDirty(t.file); });
    $('#pn-pick').addEventListener('click', () => {
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/jpeg,image/png,image/webp';
      inp.onchange = async () => {
        const file = inp.files[0]; if (!file) return;
        try {
          status('Uploading image…');
          const { data, name } = await shrink(file);
          const r = await api('/upload', { method: 'POST', body: JSON.stringify({ name, data }) });
          setP(t.obj, t.path, r.path); markDirty(t.file);
          const url = 'data:image/jpeg;base64,' + data;
          img.removeAttribute('srcset'); img.src = url; $('.pn-prev').src = url;
          status('Image uploaded. Remember to save.', 'warn');
        } catch (err) { status(err.message, 'err'); }
      };
      inp.click();
    });
  }
  function shrink(file) {
    return new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => {
        const max = 2000, k = Math.min(1, max / Math.max(im.width, im.height));
        const c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        res({ data: c.toDataURL('image/jpeg', 0.84).split(',')[1], name: file.name.replace(/\.[^.]+$/, '') + '.jpg' });
      };
      im.onerror = () => rej(new Error('Couldn’t read that image.'));
      im.src = URL.createObjectURL(file);
    });
  }
  function editSettings() {
    const f = state.files[state.page.path]; if (!f) return;
    const d = f.data;
    openPanel('Page settings', `<label>Title in the browser tab and on Google<input id="pn-title" value="${esc(d.title)}"></label>
      <label>Description on Google<textarea id="pn-desc" rows="4">${esc(d.description)}</textarea></label>
      <p class="hint" id="pn-count"></p>
      <label>Intro text under the main heading (optional)<textarea id="pn-lede" rows="3">${esc(d.lede)}</textarea></label>`);
    const count = () => ($('#pn-count').textContent = `Description: ${($('#pn-desc').value || '').length} characters (best 120–160).`);
    count();
    [['pn-title', 'title'], ['pn-desc', 'description'], ['pn-lede', 'lede']].forEach(([id, key]) => $('#' + id).addEventListener('input', (e) => {
      if (e.target.value.trim()) d[key] = e.target.value; else delete d[key];
      markDirty(f.path); count();
      if (key === 'lede') { const l = state.doc.querySelector('[data-abs="lede"]'); if (l) l.textContent = e.target.value; }
    }));
  }

  // ---------- lists ----------
  function addListControls(list) {
    if (list._ctl) return; list._ctl = true;
    const doc = list.ownerDocument;
    [...list.children].forEach((c) => addX(c, list));
    const add = doc.createElement('button'); add.type = 'button'; add.className = 'ed-list-add'; add.textContent = '+ Add item';
    add.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      const t = listTarget(list); const arr = getP(t.obj, t.path) || [];
      const tpl = list.dataset.item ? JSON.parse(list.dataset.item) : 'New item';
      arr.push(tpl); setP(t.obj, t.path, arr);
      const last = list.lastElementChild; if (!last) return;
      const clone = last.cloneNode(true);
      clone.querySelectorAll('.ed-x').forEach((x) => x.remove());
      [clone, ...clone.querySelectorAll('*')].forEach((n) => { n._bound = false; });
      list.appendChild(clone); reindex(list);
      [clone, ...clone.querySelectorAll('[data-f]')].forEach((n) => {
        if (!n.dataset || !n.dataset.f) return;
        const v = getP(t.obj, n.dataset.f);
        if (n.hasAttribute('data-img')) { n.removeAttribute('srcset'); n.src = CFG.base + (v || ''); } else n.textContent = v == null ? '' : v;
      });
      addX(clone, list); bindFields(clone.parentNode); markDirty(t.file);
    });
    list.after(add);
  }
  function listTarget(list) { const probe = list.querySelector('[data-f]') || list; const t = target(probe); return { ...t, path: list.dataset.list }; }
  function addX(item, list) {
    const x = item.ownerDocument.createElement('button'); x.type = 'button'; x.className = 'ed-x'; x.title = 'Delete'; x.textContent = '×';
    x.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      if (!confirm('Delete this item?')) return;
      const t = listTarget(list); const arr = getP(t.obj, t.path) || [];
      const idx = [...list.children].indexOf(item); arr.splice(idx, 1); item.remove(); reindex(list); markDirty(t.file);
    });
    if (getComputedStyle(item).position === 'static') item.style.position = 'relative';
    item.appendChild(x);
  }
  function reindex(list) {
    const name = list.dataset.list;
    const re = new RegExp('^' + name + '\\.\\d+');
    [...list.children].forEach((c, i) => [c, ...c.querySelectorAll('[data-f]')].forEach((n) => { if (n.dataset && n.dataset.f && re.test(n.dataset.f)) n.dataset.f = n.dataset.f.replace(re, `${name}.${i}`); }));
  }

  // ---------- sections ----------
  let bar, hoverSec;
  const TYPES = {
    text: { label: 'Text', tpl: () => ({ type: 'text', heading: 'New heading', body: 'Write your text here.' }),
      html: (s) => `<section class="prose wrap"><div class="prose-side"><h2 data-f="heading">${esc(s.heading)}</h2></div><div class="prose-body"><div data-f="body" data-md>${md(s.body)}</div></div></section>` },
    cards: { label: 'List in columns', tpl: () => ({ type: 'cards', heading: 'New heading', items: [{ title: 'Item', text: 'Text' }, { title: 'Item', text: 'Text' }, { title: 'Item', text: 'Text' }] }),
      html: (s) => `<section class="grid-section wrap"><h2 data-f="heading">${esc(s.heading)}</h2><div class="grid-body"><dl class="ledger ledger-grid" data-list="items" data-item='{"title":"New heading","text":"Text"}'>${s.items.map((i, k) => `<div><dt data-f="items.${k}.title">${esc(i.title)}</dt><dd data-f="items.${k}.text">${esc(i.text)}</dd></div>`).join('')}</dl></div></section>` },
    image_text: { label: 'Image and text', tpl: () => ({ type: 'image_text', heading: 'New heading', body: 'Write your text here.', image: '/assets/img/burdarvirki-salur-1600.jpg', image_alt: '', image_side: 'right' }),
      html: (s) => `<section><div class="split wrap split-rev"><div><h2 data-f="heading">${esc(s.heading)}</h2><div data-f="body" data-md>${md(s.body)}</div></div><figure><img data-f="image" data-img src="${CFG.base}${s.image}" alt=""></figure></div></section>` },
    photo: { label: 'Full-width image', tpl: () => ({ type: 'photo', image: '/assets/img/burdarvirki-salur-wide.jpg', image_alt: '' }),
      html: (s) => `<figure class="band"><img data-f="image" data-img src="${CFG.base}${s.image}" alt=""></figure>` },
    process: { label: 'Process (4 steps)', tpl: () => ({ type: 'process' }), html: () => `<section class="wrap ed-ph">The process steps appear here after saving.</section>` },
    contact: { label: 'Contact form', tpl: () => ({ type: 'contact' }), html: () => `<section class="wrap ed-ph">The contact form appears here after saving.</section>` },
  };
  function onHover(e) {
    const w = e.target.closest && e.target.closest('[data-sec]');
    if (!w || w === hoverSec || e.target.closest('.ed-bar')) return;
    hoverSec = w; showBar(w);
  }
  function secRect(w) {
    const kids = [...w.children].filter((c) => !c.classList.contains('ed-bar'));
    if (!kids.length) return null;
    const r = kids[0].getBoundingClientRect(); return r;
  }
  function showBar(w) {
    const doc = w.ownerDocument;
    if (!bar || bar.ownerDocument !== doc) {
      bar = doc.createElement('div'); bar.className = 'ed-bar';
      bar.innerHTML = `<span class="ed-bar-label"></span><button data-a="up" title="Move up">↑</button><button data-a="down" title="Move down">↓</button><button data-a="dup">Duplicate</button><button data-a="del">Delete</button><button data-a="add">+ Add section</button>`;
      bar.addEventListener('click', onBar, true);
      doc.body.appendChild(bar);
    }
    const r = secRect(w); if (!r) return;
    bar._sec = w;
    const labels = { text: 'Text', cards: 'List', image_text: 'Image and text', photo: 'Image', process: 'Process', contact: 'Contact form', intro_form: 'Intro and form', projects: 'Projects', services: 'Services', quality: 'Quality', links: 'Links', closing: 'Closing', sersvid_shared: 'Shared (industries)', services_links: 'Service buttons', people: 'Specialists' };
    bar.querySelector('.ed-bar-label').textContent = (labels[w.dataset.type] || w.dataset.type) + (w.dataset.file.startsWith('_data/') ? ' · shared on several pages' : '');
    bar.style.top = (r.top + doc.defaultView.scrollY + 8) + 'px';
    bar.style.display = 'flex';
  }
  function onBar(e) {
    const b = e.target.closest('button'); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const w = bar._sec; const file = w.dataset.file; const arr = state.files[file].data.sections; const i = arr.indexOf(w._obj);
    const sibs = () => [...w.parentNode.children].filter((c) => c.matches('[data-sec]') && c.dataset.file === file);
    const a = b.dataset.a;
    if (a === 'up' || a === 'down') {
      const list = sibs(); const k = list.indexOf(w); const j = a === 'up' ? k - 1 : k + 1;
      if (j < 0 || j >= list.length) return;
      [arr[i], arr[j]] = [arr[j], arr[i]];
      if (a === 'up') w.parentNode.insertBefore(w, list[j]); else w.parentNode.insertBefore(list[j], w);
      w.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    } else if (a === 'del') {
      if (!confirm('Delete this section from the page?')) return;
      arr.splice(i, 1); w.remove(); bar.style.display = 'none';
    } else if (a === 'dup') {
      const copy = JSON.parse(JSON.stringify(w._obj)); arr.splice(i + 1, 0, copy);
      const c = w.cloneNode(true); c.querySelectorAll('.ed-x,.ed-list-add,.ed-bar').forEach((x) => x.remove());
      [c, ...c.querySelectorAll('*')].forEach((n) => { n._bound = false; n._ctl = false; });
      c._obj = copy; w.after(c); bindFields(c);
    } else if (a === 'add') {
      return addMenu(w, b);
    }
    markDirty(file);
  }
  function addMenu(w, btn) {
    const doc = w.ownerDocument;
    const m = doc.createElement('div'); m.className = 'ed-menu';
    m.innerHTML = Object.entries(TYPES).map(([k, t]) => `<button data-t="${k}">${t.label}</button>`).join('');
    bar.appendChild(m);
    m.addEventListener('click', (e) => {
      const k = e.target.dataset.t; if (!k) return;
      e.stopPropagation();
      const file = w.dataset.file; const arr = state.files[file].data.sections;
      const obj = TYPES[k].tpl(); arr.splice(arr.indexOf(w._obj) + 1, 0, obj);
      const nw = doc.createElement('div'); nw.className = 'sec'; nw.setAttribute('data-sec', ''); nw.dataset.type = k; nw.dataset.file = file;
      nw.innerHTML = TYPES[k].html(obj); nw._obj = obj; w.after(nw); bindFields(nw); m.remove(); markDirty(file);
      nw.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
    setTimeout(() => doc.addEventListener('click', function off(ev) { if (!m.contains(ev.target)) { m.remove(); doc.removeEventListener('click', off, true); } }, true));
  }

  // ---------- save ----------
  async function save() {
    const dirty = Object.values(state.files).filter((f) => f.dirty);
    if (!dirty.length) return;
    $('#ed-save').disabled = true; status('Saving…');
    try {
      for (const f of dirty) {
        const r = await api('/file', { method: 'PUT', body: JSON.stringify({ path: f.path, content: serialize(f), sha: f.sha }) });
        f.sha = r.sha; f.dirty = false;
      }
      status('Saved. The site updates in about a minute.', 'ok');
    } catch (err) { status(err.message, 'err'); $('#ed-save').disabled = false; }
  }

  function injectStyles(doc) {
    if (doc.getElementById('ed-style')) return;
    const st = doc.createElement('style'); st.id = 'ed-style';
    st.textContent = `
      .ed-text{outline:1px dashed transparent;outline-offset:3px;border-radius:2px;cursor:text;transition:outline-color .12s}
      .ed-text:hover{outline-color:rgba(37,103,177,.55)}
      .ed-text:focus{outline:2px solid #2567B1;background:rgba(37,103,177,.06)}
      .ed-click{cursor:pointer;outline:1px dashed transparent;outline-offset:3px}
      .ed-click:hover{outline:2px dashed #2567B1}
      img.ed-click:hover{filter:brightness(.92)}
      .ed-bar{position:absolute;right:16px;z-index:1000;display:none;gap:4px;align-items:center;background:#17212B;color:#fff;padding:5px;border-radius:8px;box-shadow:0 6px 20px rgba(14,43,76,.3);font:600 13px/1 Archivo,system-ui,sans-serif}
      .ed-bar-label{padding:0 8px;opacity:.75;font-weight:500}
      .ed-bar button,.ed-menu button{font:inherit;color:#fff;background:#2b3846;border:0;border-radius:5px;padding:7px 10px;cursor:pointer}
      .ed-bar button:hover{background:#2567B1}
      .ed-bar button[data-a=del]:hover{background:#BA2026}
      .ed-menu{position:absolute;right:0;top:calc(100% + 6px);display:grid;background:#17212B;padding:6px;border-radius:8px;gap:4px;min-width:200px}
      .ed-menu button{text-align:left}
      .ed-list-add{display:inline-block;margin:10px 0;font:600 13px Archivo,system-ui,sans-serif;color:#2567B1;background:#fff;border:1px dashed #2567B1;border-radius:6px;padding:7px 12px;cursor:pointer}
      .ed-x{position:absolute;top:-8px;right:-8px;width:24px;height:24px;border-radius:50%;border:0;background:#BA2026;color:#fff;font:700 15px/24px system-ui;cursor:pointer;display:none;z-index:5;padding:0}
      [data-list]>*:hover>.ed-x{display:block}
      .ed-ph{padding:48px 0;margin:24px auto;text-align:center;border:2px dashed #CCD4DB;color:#3B4652;font-weight:600}
      .site-header{position:static!important}`;
    doc.head.appendChild(st);
  }

  // ---------- init ----------
  document.addEventListener('DOMContentLoaded', () => {
    $('#ed-login').addEventListener('submit', login);
    $('#ed-page').addEventListener('change', (e) => openPage(e.target.value));
    $('#ed-save').addEventListener('click', save);
    $('#ed-logout').addEventListener('click', () => { if (!dirtyCount() || confirm('Unsaved changes will be lost. Log out?')) logout(); });
    $('#ed-settings').addEventListener('click', editSettings);
    $('#ed-panel-close').addEventListener('click', closePanel);
    $('#ed-frame').addEventListener('load', onFrameLoad);
    window.addEventListener('beforeunload', (e) => { if (dirtyCount()) { e.preventDefault(); e.returnValue = ''; } });
    window.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); save(); } });
    if (!API) { showLogin('The editor isn’t connected to its login service yet.'); return; }
    if (state.token) start(); else showLogin();
  });
})();

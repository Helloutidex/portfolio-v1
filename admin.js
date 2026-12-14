(async () => {
try {
  const $ = s => document.querySelector(s);

  // What's currently live (site-data.json), so the editor starts from the published site rather than
  // from the defaults. Right after you publish, your own copy wins over the CDN's until it catches up.
  const fetchJSON = async url => {
    try {
      const c = new AbortController(); const t = setTimeout(() => c.abort(), 4000);
      const r = await fetch(url, { cache: 'no-cache', signal: c.signal }); clearTimeout(t);
      return r.ok ? await r.json() : null;
    } catch (e) { return null; }
  };
  const REMOTE = (await fetchJSON('site-data.json')) || {};
  const LAST_PUB_KEY = 'ferricool-last-published';
  let LASTPUB = null; try { LASTPUB = JSON.parse(localStorage.getItem(LAST_PUB_KEY)); } catch (e) {}
  // The editor starts from what is live on GitHub. Only if this browser published something NEWER that GitHub
  // hasn't caught up with yet (the minute right after Publish) does it use its own copy instead.
  const BASE = (LASTPUB && REMOTE.updatedAt && LASTPUB.updatedAt > REMOTE.updatedAt
    && (Date.now() - Date.parse(LASTPUB.updatedAt)) < 15 * 60 * 1000) ? LASTPUB : (REMOTE.updatedAt ? REMOTE : (LASTPUB || REMOTE));
  // Drafts live in this browser's IndexedDB (room for big uploads — localStorage only holds ~5 MB, which is why
  // large pictures used to vanish on reload). Older drafts in localStorage are still read.
  const idb = (() => {
    let dbp = null;
    const open = () => dbp || (dbp = new Promise((res, rej) => { try { const r = indexedDB.open('portfolio-admin', 1); r.onupgradeneeded = () => r.result.createObjectStore('drafts'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); } catch (e) { rej(e); } }));
    const tx = (mode, fn) => open().then(db => new Promise((res, rej) => { const t = db.transaction('drafts', mode), st = t.objectStore('drafts'), out = fn(st); t.oncomplete = () => res(out && out.result); t.onerror = () => rej(t.error); }));
    return {
      all: () => open().then(db => new Promise(res => { const out = {}, t = db.transaction('drafts', 'readonly'), c = t.objectStore('drafts').openCursor(); c.onsuccess = () => { const cur = c.result; if (cur) { out[cur.key] = cur.value; cur.continue(); } else res(out); }; c.onerror = () => res(out); })).catch(() => ({})),
      set: (k, v) => tx('readwrite', st => st.put(JSON.parse(JSON.stringify(v)), k)),
      del: k => tx('readwrite', st => st.delete(k)).catch(() => {}),
    };
  })();
  const IDB_DRAFTS = await idb.all();
  const draftOf = key => { try { const v = JSON.parse(localStorage.getItem(key)); if (v) return v; } catch (e) {} return IDB_DRAFTS[key] || null; };
  const $$ = s => [...document.querySelectorAll(s)];
  function esc(s){ return String(s==null?'':s).replace(/"/g,'&quot;').replace(/</g,'&lt;'); }
  function getPath(obj, path){ return path.split('.').reduce((o,k)=> (o==null?undefined:o[k]), obj); }
  function setPath(obj, path, val){ const parts=path.split('.'); let o=obj; for(let i=0;i<parts.length-1;i++) o=o[parts[i]]; o[parts[parts.length-1]] = val; }
  function setStatus(id, msg){ const el = $('#'+id); if(el) el.textContent = msg; }
  async function copyOrLog(code, statusId){
    try{
      await navigator.clipboard.writeText(code);
      setStatus(statusId, 'Copied — paste it into script.js, then redeploy.');
    }catch(e){
      setStatus(statusId, 'Could not copy automatically — see the browser console for the code.');
      console.log(code);
    }
  }
  // Small non-cryptographic hash — this is a casual deterrent, not real security.
  // See the lock screen copy and the README for what that means in practice.
  function simpleHash(str){
    let h = 5381;
    for (let i=0; i<str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
    return h.toString(36);
  }

  /* ============================================================
     LOCK SCREEN — a light client-side gate, not real security.
     First run: whatever the person types becomes the passphrase
     (its hash is stored in localStorage). After that, they must
     enter the same passphrase to see the editor. Anyone who reads
     admin.js can see exactly how this check works, so it only
     keeps out casual visitors — see the README before relying on
     this for anything that actually needs to stay private.
  ============================================================ */
  const LOCK_KEY = 'ferricool-admin-lock';
  const lockScreen = $('#lockScreen'), appContent = $('#appContent');
  function unlock(){ lockScreen.hidden = true; appContent.hidden = false; sessionStorage.setItem('ferricool-admin-unlocked','1'); }
  function showLock(firstRun){
    appContent.hidden = true; lockScreen.hidden = false;
    $('#lockTitle').textContent = firstRun ? 'Set a passphrase' : 'Enter passphrase';
    $('#lockNote').textContent = firstRun
      ? "Whatever you type here becomes the passphrase for this browser. Remember it — there's no recovery, only \"Reset lock\" from the browser console (see README). This is a casual deterrent, not real security."
      : "This only keeps casual visitors out — it's a client-side check, not real security. For genuine protection, don't publish admin.html/js/css to your public GitHub Pages site (see the README).";
  }
  if (sessionStorage.getItem('ferricool-admin-unlocked') === '1') {
    unlock();
  } else {
    showLock(!localStorage.getItem(LOCK_KEY));
  }
  $('#lockForm').addEventListener('submit', e => {
    e.preventDefault();
    const val = $('#lockInput').value;
    if (!val) return;
    const stored = localStorage.getItem(LOCK_KEY);
    if (!stored) { localStorage.setItem(LOCK_KEY, simpleHash(val)); unlock(); return; }
    if (simpleHash(val) === stored) { unlock(); }
    else { setStatus('lockStatus', 'Wrong passphrase.'); $('#lockInput').value=''; }
  });
  $('#lockOut')?.addEventListener('click', () => { sessionStorage.removeItem('ferricool-admin-unlocked'); showLock(false); });
  $('#lockReset')?.addEventListener('click', () => {
    if (!confirm('This clears the saved passphrase on this browser so you can set a new one. Continue?')) return;
    localStorage.removeItem(LOCK_KEY);
    sessionStorage.removeItem('ferricool-admin-unlocked');
    location.reload();
  });

  /* ---------- shared: theme toggle (same as main site) ---------- */
  const themeBtn = $('#theme');
  if (localStorage.getItem('portfolio-theme') === 'dark') document.body.classList.add('dark');
  function syncThemeBtn(){ if(themeBtn) themeBtn.querySelector('b').textContent = document.body.classList.contains('dark') ? 'White' : 'Black'; }
  syncThemeBtn();
  themeBtn?.addEventListener('click', () => { document.body.classList.toggle('dark'); localStorage.setItem('portfolio-theme', document.body.classList.contains('dark')?'dark':'light'); syncThemeBtn(); });

  /* ---------- tabs ---------- */
  $$('.admin-tab').forEach(tab => tab.addEventListener('click', () => {
    $$('.admin-tab').forEach(t=>t.classList.toggle('active', t===tab));
    $$('.admin-panel').forEach(p => { p.hidden = (p.id !== 'panel-'+tab.dataset.tab); });
  }));

  /* ---------- shared: turn a chosen file into a data URL ---------- */
  function readFileAsDataURL(file){
    return new Promise((resolve,reject)=>{
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  /* ---------- videos: shrink in the browser, make a poster, then store ---------- */
  const isVideoFile = f => /^video\//.test(f.type) || /\.(mp4|m4v|mov|webm)$/i.test(f.name || '');
  const VID_KEEP = 'ferricool-video-keep-sound', VID_Q = 'ferricool-video-quality';
  const mb = n => (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + ' MB';
  async function prepareVideo(file, say){
    const label = file.name;
    if (window.VideoPack && VideoPack.supported()) {
      try {
        const r = await VideoPack.compress(file, { keepSound: localStorage.getItem(VID_KEEP) === '1', quality: localStorage.getItem(VID_Q) || 'balanced' },
          p => say(`Compressing "${label}"… ${Math.round(p * 100)}%`));
        say(r.compressed ? `"${label}" compressed: ${mb(file.size)} → ${mb(r.blob.size)}.` : `"${label}" was already lean — kept as it is (${mb(file.size)}).`);
        return { src: await readFileAsDataURL(r.blob), poster: r.poster, w: r.w, h: r.h };
      } catch (err) { console.warn('video compression failed', err); say(`Could not compress "${label}" here (${err.message || err}) — using the original file.`); }
    } else say('This browser cannot compress video (use Chrome, Edge or Safari 16.4+) — using the original file.');
    let extra = {}; try { extra = await VideoPack.poster(file); } catch (e) {}
    return { src: await readFileAsDataURL(file), poster: extra.poster || '', w: extra.w, h: extra.h };
  }

  /* ============================================================
     CONTENT TAB
  ============================================================ */
  const CONTENT_STORAGE_KEY = 'ferricool-portfolio-content';
  const DEFAULT_CONTENT = {
    nav: { logo: 'SAMUEL ADEDEJI / DESIGN', logoImage: '', logoStyle: 'center', favicon: '', thumbBar: true, links: [{ label: 'About', href: '#about' }, { label: 'Work', href: '#work' }], ctaLabel: "Let's talk", ctaHref: 'contact.html' },
    hero: {
      eyebrow: 'Independent designer · Lagos, Nigeria',
      titlePre: 'Designing ', titleEm: "what's", titlePost: ' next.',
      paragraph: 'I turn ideas into identities, digital experiences and visual systems people can feel.',
      lensLabel: 'Tap to reveal',
      opticNote: 'Tap the lens · reveal the work',
      note: 'The work is hidden in the lens.',
      zoomInstruction: 'Tap to explore',
      lensImage: '', ctaLabel: 'View my work ↗', ctaHref: '#work',
      available: 'Available for hire',
      hireLabel: 'Hire me', whatsapp: '2348065925091', hireMessage: "Hi Samuel, I saw your portfolio and I'd like to hire you for a project.",
    },
    about: {
      label: 'About me', viewCV: 'View CV ↗', downloadCV: 'Download CV ↓',
      portraitImage: 'assets/portrait.jpg', portraitCaption: 'Portrait · tap for colour', cvFile: 'cv.pdf',
      headingPre: 'I design for the space between an ', headingEm: 'idea', headingPost: ' and what it can become.',
      paragraph1: "I'm a multidisciplinary designer working across brand identity, digital design, campaigns and AI / generative visuals.",
      paragraph2: "I'm interested in clear ideas, strong visual systems and work that can live beyond a single screen.",
      signImage: '',
      skills: ['Brand identity','Art direction','Digital design','AI / generative','Visual systems'],
    },
    social: { label: 'Selected collaborators', count: '01 — 05', items: [
      { name:'Urban Food Fest', logo:'' },
      { name:'AWS Community', logo:'' },
      { name:'Ferricool Studios', logo:'' },
      { name:'Shop Soma', logo:'' },
      { name:'Independent Collaborations', logo:'' },
    ]},
    proof: { label: 'Social proof', heading: '', stats: [
      { value: '120+', label: 'Satisfied Clients.' },
      { value: '200+', label: 'Completed Projects.' },
      { value: '5yrs+', label: 'Design Experience.' },
    ]},
    logofolio: { label: 'Logofolio', heading: 'Marks & identities I have designed.', tiles: 'light', frameW: 160, frameH: 160, fit: 'cover', pad: 0, rad: 18, grow: 'grow', items: [] },
    globeExtra: { items: [] },   // add pictures here from admin → Work / gallery → More pictures on the globe
    work: { caseStyle: 'motto', galleryStyle: 'globe', globeHint: 'Drag to spin · double-tap to scatter', gallerySpeed: 1, label: 'Gallery / automatic', description: 'Selected work, continuously moving. Tap any frame to explore.', noteRight: 'Drag to explore · tap a picture to open it', thanks: 'Thank you for viewing.', thanksNote: 'Have a project in mind?', thanksCta: "Let's talk ↗" },
    testimonials: { label: 'Praise', description: 'What collaborators say about working together.', items: [
      { quote: "Sam translated a vague brief into a brand system that felt inevitable — like it always should have looked that way.", name: 'Client name', role: 'Urban Food Fest' },
      { quote: "Fast, sharp, and genuinely collaborative. The kind of designer who makes the whole project easier.", name: 'Client name', role: 'Shop Soma' },
    ]},
    experience: {
      headingLine1: 'Experience', headingLine2: '& practice.',
      rows: [
        { tag: '01 / Now', role: 'Independent designer', meta: 'Identity · Digital · AI' },
        { tag: '02 / Practice', role: 'Brand & visual systems', meta: 'Strategy · Art direction' },
        { tag: '03 / Community', role: 'Design volunteering & mentoring', meta: 'People · Events' },
      ],
    },
    process: { label: 'My process', heading: 'How an idea becomes the work.', page: true, linkLabel: 'See my full process', pageIntro: 'Every project moves through the same four stages — so you always know where we are, what comes next and why.', steps: [
      { title: 'Ideate', text: 'Listen, ask questions and find the real problem.' },
      { title: 'Think', text: 'Shape the strategy before a single pixel.' },
      { title: 'Explore', text: 'Sketch wide and test bold directions.' },
      { title: 'Design', text: 'Craft the system and polish every detail.' },
    ]},
    articles: { enabled: true, label: 'Articles', heading: 'Notes on design, brands and the work behind them.', items: [] },
    resources: { label: 'Resources', heading: 'Books, channels and programs that shaped how I design.', items: [
      { title: 'Incubator', by: 'Design programme', kind: 'Program', image: 'assets/resources/incubator.jpg', url: '' },
      { title: 'Logo Design Love', by: 'David Airey', kind: 'Book', image: 'assets/resources/logo-design-love.jpg', url: '' },
      { title: 'Satori Graphics', by: 'YouTube channel', kind: 'YouTube', image: 'assets/resources/satori-graphics.jpg', url: 'https://www.youtube.com/@SatoriGraphics' },
      { title: 'The Brand Gap', by: 'Marty Neumeier', kind: 'Book', image: 'assets/resources/the-brand-gap.jpg', url: '' },
      { title: 'The Advertising Concept Book', by: 'Pete Barry', kind: 'Book', image: 'assets/resources/advertising-concept-book.jpg', url: '' },
      { title: 'Designing Brand Identity', by: 'Alina Wheeler', kind: 'Book', image: 'assets/resources/designing-brand-identity.jpg', url: '' },
      { title: 'The Futur', by: 'YouTube channel', kind: 'YouTube', image: 'assets/resources/the-futur.jpg', url: 'https://www.youtube.com/@thefutur' },
    ]},
    links: { label: 'Links', description: 'Find the work, the process, or start a conversation.', items: [
      { label: 'Work ↗', href: '#work' }, { label: 'About ↗', href: '#about' }, { label: 'Contact ↗', href: '#contact' },
    ]},
    badge: { style: 'brand', spin: 'scroll', initials: 'AS', ringText: 'ADEDEJI SAMUEL', ringImage: '', size: 96, href: 'contact.html' },
    signature: { name: 'ADEDEJI SAMUEL', font: 'UnifrakturCook', nameColor: '#E8223E', bg: '#141211', textColor: '#faf6ee' },
    contact: { ctaLabel: "Let's talk ↗", pageHeading: "Let's talk.", subheading: 'Tell me about your project.', body: 'Share a little about what you have in mind — the goal, the timeline, anything that helps. I read every message and reply personally.', whatsappLabel: 'WhatsApp number (optional)', backLabel: '← Back home', small: 'Start a project', headingLines: ["Let's make","something","worth seeing."], available: 'Available for selected projects', emailText: 'samuel.s.adedeji@gmail.com ↗', emailHref: 'mailto:samuel.s.adedeji@gmail.com' },
    notes: { enabled: true, label: 'Say hello', heading: 'A few notes pinned for you.', feel: 'How are you feeling today? One word.', build: 'What are you building next?', spark: 'Need a spark?' },
    socials: [
      { kind: 'instagram', label: 'Instagram', url: 'https://www.instagram.com/helloutidex', icon: '' },
      { kind: 'x', label: 'X (Twitter)', url: 'https://x.com/helloutidex', icon: '' },
      { kind: 'linkedin', label: 'LinkedIn', url: 'https://www.linkedin.com/in/samadedeji/', icon: '' },
      { kind: 'link', label: '', url: '', icon: '' },
    ],
    footer: { copyright: '© 2026 Helloutidex. All rights reserved.', left: '© 2026 Adedeji Samuel', right: 'Designed with intention / Lagos', brand: 'Helloutidex', name: 'SAMUEL ADEDEJI' },
    effects: { particles: true, ctaPuzzle: true, scrollMotion: true, intro: true, introStyle: 'poster' },
    poster: { head: "Every project is a\nconversation, this is\nwhere yours begins.", btn: 'Book a Call', tag: "What are you waiting for, let's build bold brands.", sign: 'Helloutidex', signImage: '', image: 'assets/portrait-cutout.webp', mark: 'SA', hold: 8.4,
      socials: [{ label: 'Instagram', url: '' }, { label: 'LinkedIn', url: '' }, { label: 'Linktree', url: '' }] },
    games: { enabled: true, idleMinutes: 2, button: 'Play a game', offline: true, title: 'Taking a break? Play a quick game.', quiz: true, fonts: true, odd: true, memory: true, sudoku: true, words: true },
  };

  function cloneDefaultContent(){ return JSON.parse(JSON.stringify(DEFAULT_CONTENT)); }
  function fixSocials(o){   // the old LinkedIn search placeholder becomes the real profile
    if (o && Array.isArray(o.socials)) o.socials.forEach(x => { if (x && /linkedin\.com\/search\//.test(x.url || '')) x.url = 'https://www.linkedin.com/in/samadedeji/'; });
    return o;
  }
  function mergeContent(saved){
    const d = cloneDefaultContent(), out = {};
    for (const k of Object.keys(d)) {
      const dv = d[k], sv = saved ? saved[k] : undefined;
      if (dv && typeof dv === 'object' && !Array.isArray(dv)) out[k] = { ...dv, ...((sv && typeof sv === 'object') ? sv : {}) };
      else out[k] = sv !== undefined ? sv : dv;
    }
    if (saved && saved.social && Array.isArray(saved.social.names) && !Array.isArray(saved.social.items)) out.social.items = saved.social.names.map(n => ({ name: n, logo: '' }));
    if (!saved || !saved.badge) out.badge.ringText = out.signature.name;
    if (out.proof && Array.isArray(out.proof.stats)) out.proof.stats.forEach(st => {
      if (/satisfied clients/i.test(st.label || '') && st.value === '80+') st.value = '120+';
      if (/completed projects/i.test(st.label || '') && (st.value === '120+' || st.value === '140+')) st.value = '200+';
    });
    return fixSocials(out);
  }
  function loadContent(){
    const saved = draftOf(CONTENT_STORAGE_KEY) || BASE.content;
    return (saved && typeof saved === 'object') ? mergeContent(saved) : cloneDefaultContent();
  }
  let content = loadContent();

  // Pictures are shrunk to the width you give (1920 for work) before being stored / published; taller is fine.
  async function readImageResized(file, maxW, keepFormat){
    const url = await readFileAsDataURL(file);
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return url;
    try {
      const img = await new Promise((res, rej) => {
        const i = new Image(); const t = setTimeout(() => rej(new Error('timeout')), 4000);
        i.onload = () => { clearTimeout(t); res(i); }; i.onerror = () => { clearTimeout(t); rej(new Error('bad image')); }; i.src = url;
      });
      // speed: a big PNG with no see-through parts (a photo / flyer) is saved as a JPEG — looks the same, a fraction of the size.
      // Logos and anything with transparency stay PNG.
      let type = file.type;
      if (!keepFormat && type === 'image/png' && file.size > 300000) {
        const t = document.createElement('canvas'); t.width = 64; t.height = 64; const tg = t.getContext('2d');
        tg.drawImage(img, 0, 0, 64, 64); const px = tg.getImageData(0, 0, 64, 64).data; let opaque = true;
        for (let i = 3; i < px.length; i += 4) if (px[i] < 255) { opaque = false; break; }
        if (opaque) type = 'image/jpeg';
      }
      if (img.width <= maxW && type === file.type) return url;
      const w = Math.min(maxW, img.width), h = Math.round(img.height * (w / img.width));
      if (w * h > 16000000) return url;
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d'); if (type === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); }
      g.drawImage(img, 0, 0, w, h);
      const out = c.toDataURL(type, 0.88);
      return out.startsWith('data:image') ? out : url;
    } catch (e) { return url; }
  }

  const listRow = (i, inner, removeAttr) => `<div class="admin-mini-row" data-index="${i}">${inner}<button class="admin-mini-remove" type="button" ${removeAttr}="${i}">Remove</button></div>`;
  function renderNavLinks(){
    $('#navLinksEditor').innerHTML = content.nav.links.map((l, i) => listRow(i, `
        <label>Label<input data-navlink-field="label" value="${esc(l.label)}"></label>
        <label>Goes to<input data-navlink-field="href" value="${esc(l.href)}" placeholder="#work or contact.html"></label><span></span>`, 'data-navlink-remove')).join('');
  }
  function renderExpRows(){
    $('#expRowsEditor').innerHTML = content.experience.rows.map((r, i) => listRow(i, `
        <label>Tag<input data-exp-field="tag" value="${esc(r.tag)}"></label>
        <label>Role<input data-exp-field="role" value="${esc(r.role)}"></label>
        <label>Meta<input data-exp-field="meta" value="${esc(r.meta)}"></label>`, 'data-exp-remove')).join('');
  }
  function renderLinks(){
    $('#linksEditor').innerHTML = content.links.items.map((it, i) => listRow(i, `
        <label>Label<input data-link-field="label" value="${esc(it.label)}"></label>
        <label>Href<input data-link-field="href" value="${esc(it.href)}"></label><span></span>`, 'data-link-remove')).join('');
  }

  function renderStats(){
    content.proof.stats = content.proof.stats || [];
    $('#statsEditor').innerHTML = content.proof.stats.map((st, i) => listRow(i, `
        <label>Number<input data-stat-field="value" value="${esc(st.value)}" placeholder="80+"></label>
        <label>Label<input data-stat-field="label" value="${esc(st.label)}" placeholder="Satisfied Clients."></label><span></span>`, 'data-stat-remove')).join('');
  }

  // one tidy tile editor for every logo list: the clients strip and the logofolio
  const LOGO_LISTS = { social: '#collabEditor', logofolio: '#logofolioEditor', globeExtra: '#globeExtraEditor' };
  function renderLogoList(key){
    const box = $(LOGO_LISTS[key]); if (!box) return;
    content[key] = content[key] || { items: [] }; content[key].items = content[key].items || [];
    const lf = content.logofolio || {}, pv = key === 'logofolio' ? ` style="--lf-r:${Number(lf.frameW) || 160} / ${Number(lf.frameH) || 160};--lf-fit:${esc(lf.fit || 'cover')};--lf-pad:${Number(lf.pad) || 0}%;--lf-rad:${Number(lf.rad) || 0}px"` : '';
    box.innerHTML = `<div class="admin-logo-grid"${pv}>${content[key].items.map((it, i) => `
      <div class="admin-logo-tile" data-list="${key}" data-index="${i}">
        ${it.logo ? `<img src="${esc(it.logo)}" alt="">` : '<span class="admin-thumb-empty">No logo yet<small>a placeholder shows</small></span>'}
        <input data-ll-field="name" value="${esc(it.name || '')}" placeholder="Name">
        <input type="file" accept="image/*" class="admin-upload-input" data-ll-upload>
        <div class="admin-logo-actions"><button type="button" data-ll-upload-btn>${it.logo ? 'Replace' : 'Upload'}</button><button type="button" data-ll-move="-1" title="Move earlier">←</button><button type="button" data-ll-move="1" title="Move later">→</button><button type="button" data-ll-remove title="Remove">✕</button></div>
      </div>`).join('')}
      <div class="admin-logo-add" data-list="${key}">
        <button type="button" data-ll-add>+ Add one</button>
        <label>+ Upload many<input type="file" accept="image/*" multiple class="admin-upload-input" data-ll-bulk></label>
      </div></div>`;
  }
  const renderLogoLists = () => Object.keys(LOGO_LISTS).forEach(renderLogoList);
  function renderTestimonials(){
    $('#testimonialsEditor').innerHTML = content.testimonials.items.map((t, i) => `
      <div class="admin-mini-row admin-testimonial-row" data-index="${i}">
        <label class="full">Quote<textarea data-testimonial-field="quote">${esc(t.quote)}</textarea></label>
        <label>Name<input data-testimonial-field="name" value="${esc(t.name)}"></label>
        <label>Role / company<input data-testimonial-field="role" value="${esc(t.role)}"></label>
        <button class="admin-mini-remove" type="button" data-testimonial-remove="${i}">Remove</button>
      </div>`).join('');
  }
  // Every [data-image-path] box becomes: preview + path + Upload + Remove (pictures, PNGs and the CV PDF).
  function renderFileFields(){
    $$('#panel-content [data-image-path]').forEach(wrap => {
      const path = wrap.dataset.imagePath, kind = wrap.dataset.kind || 'image', accept = wrap.dataset.accept || 'image/*';
      const val = String(getPath(content, path) || ''), isData = val.startsWith('data:');
      const preview = !val ? `<span class="admin-thumb-empty">None</span>` : kind === 'file' ? `<span class="admin-thumb-empty">${isData ? 'New file' : 'File'}</span>` : `<img src="${esc(val)}" alt="">`;
      wrap.innerHTML = `${preview}
        <input type="text" data-file-text="${path}" value="${isData ? '' : esc(val)}" placeholder="${isData ? 'Uploaded — saved when you publish' : (kind === 'file' ? 'Path such as cv.pdf, or upload' : 'Path / URL, or upload')}">
        <input type="file" accept="${accept}" data-file-upload="${path}" class="admin-upload-input">
        <button type="button" class="admin-upload-btn" data-file-upload-btn>Upload</button>
        <button type="button" class="admin-upload-btn" data-file-clear="${path}">Remove</button>`;
    });
  }
  function renderSteps(){
    content.process.steps = content.process.steps || [];
    $('#processEditor').innerHTML = content.process.steps.map((st, i) => `
      <div class="admin-mini-row admin-res-row admin-art-row admin-step-row" data-index="${i}">
        <div class="admin-image-field">${st.image ? `<img src="${esc(st.image)}" alt="">` : '<span class="admin-thumb-empty">No picture<small>a numbered panel shows</small></span>'}
          <input type="file" accept="image/*" class="admin-upload-input" data-step-upload><button type="button" class="admin-upload-btn" data-step-upload-btn>${st.image ? 'Replace picture' : 'Upload picture (right side)'}</button>${st.image ? '<button type="button" class="admin-upload-btn" data-step-clear>Remove picture</button>' : ''}</div>
        <label>Stage ${i + 1} name<input data-step-field="title" value="${esc(st.title)}" placeholder="Ideate"></label>
        <label>Short line (home page + under the name)<input data-step-field="text" value="${esc(st.text)}"></label>
        <label class="full">The longer story (full process page — leave empty to use the built-in text)<textarea data-step-field="detail" rows="4">${esc(st.detail || '')}</textarea></label>
        <label class="full">What happens here (comma-separated, e.g. Discovery call, Research, Moodboards)<input data-step-field="points" value="${esc(st.points || '')}"></label>
        <button class="admin-mini-remove" type="button" data-step-remove="${i}">Remove stage</button>
      </div>`).join('');
  }
  function renderResources(){
    content.resources.items = content.resources.items || [];
    $('#resourcesEditor').innerHTML = content.resources.items.map((r, i) => `
      <div class="admin-mini-row admin-res-row" data-index="${i}">
        <div class="admin-image-field">${r.image ? `<img src="${esc(r.image)}" alt="">` : '<span class="admin-thumb-empty">No cover</span>'}
          <input type="file" accept="image/*" class="admin-upload-input" data-res-upload><button type="button" class="admin-upload-btn" data-res-upload-btn>${r.image ? 'Replace' : 'Cover'}</button>${r.image ? '<button type="button" class="admin-upload-btn" data-res-clear>Remove cover</button>' : ''}</div>
        <label>Title<input data-res-field="title" value="${esc(r.title)}"></label>
        <label>By / what it is<input data-res-field="by" value="${esc(r.by)}"></label>
        <label>Type<select data-res-field="kind">${['Book', 'YouTube', 'Program', 'Course', 'Podcast', 'Website'].map(k => `<option ${r.kind === k ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
        <label class="full">Link (optional)<input data-res-field="url" value="${esc(r.url)}" placeholder="https://…"></label>
        <button class="admin-mini-remove" type="button" data-res-remove="${i}">Remove</button>
      </div>`).join('');
  }
  function renderArticles(){
    content.articles = content.articles || { items: [] }; content.articles.items = content.articles.items || [];
    const box = $('#articlesEditor'); if (!box) return;
    box.innerHTML = content.articles.items.map((r, i) => `
      <div class="admin-mini-row admin-res-row admin-art-row" data-index="${i}">
        <div class="admin-image-field">${r.cover ? `<img src="${esc(r.cover)}" alt="">` : '<span class="admin-thumb-empty">No cover</span>'}
          <input type="file" accept="image/*" class="admin-upload-input" data-art-upload><button type="button" class="admin-upload-btn" data-art-upload-btn>${r.cover ? 'Replace' : 'Cover picture'}</button>${r.cover ? '<button type="button" class="admin-upload-btn" data-art-clear>Remove cover</button>' : ''}</div>
        <label>Title<input data-art-field="title" value="${esc(r.title)}"></label>
        <label>Date<input type="date" data-art-field="date" value="${esc(r.date)}"></label>
        <label>Topic (e.g. Branding, Process)<input data-art-field="tag" value="${esc(r.tag)}"></label>
        <label>Link (optional — if it's published elsewhere)<input data-art-field="url" value="${esc(r.url)}" placeholder="https://…"></label>
        <label class="full">Short intro (shows on the card)<textarea data-art-field="excerpt" rows="2">${esc(r.excerpt)}</textarea></label>
        <label class="full">Article text <small>— blank line = new paragraph · "## " heading · "> " quote · "- " list</small><textarea data-art-field="body" rows="9">${esc(r.body)}</textarea></label>
        <button class="admin-mini-remove" type="button" data-art-remove="${i}">Remove</button>
      </div>`).join('') || '<p class="admin-help">No articles yet — the section shows a "coming soon" note until you add one.</p>';
  }
  function renderSocials(){
    content.socials = content.socials || [];
    $('#socialsEditor').innerHTML = content.socials.map((s, i) => `
      <div class="admin-mini-row admin-res-row admin-soc-row" data-index="${i}">
        <div class="admin-image-field">${s.icon ? `<img src="${esc(s.icon)}" alt="">` : '<span class="admin-thumb-empty">Built-in icon</span>'}
          <input type="file" accept="image/*" class="admin-upload-input" data-soc-upload><button type="button" class="admin-upload-btn" data-soc-upload-btn>${s.icon ? 'Replace icon' : 'Own icon'}</button>${s.icon ? '<button type="button" class="admin-upload-btn" data-soc-clear>Use built-in</button>' : ''}</div>
        <label>Type<select data-soc-field="kind">${[['instagram', 'Instagram'], ['x', 'X (Twitter)'], ['linkedin', 'LinkedIn'], ['behance', 'Behance'], ['dribbble', 'Dribbble'], ['link', 'Other link']].map(([v, l]) => `<option value="${v}" ${s.kind === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>Name<input data-soc-field="label" value="${esc(s.label)}"></label>
        <label class="full">Link<input data-soc-field="url" value="${esc(s.url)}" placeholder="https://…"></label>
        <button class="admin-mini-remove" type="button" data-soc-remove="${i}">Remove</button>
      </div>`).join('');
  }
  function renderPosterSocials(){
    content.poster.socials = content.poster.socials || [];
    $('#posterSocialsEditor').innerHTML = content.poster.socials.map((it, i) => listRow(i, `
        <label>Label<input data-ps-field="label" value="${esc(it.label)}" placeholder="Instagram"></label>
        <label>Link<input data-ps-field="url" value="${esc(it.url)}" placeholder="https://instagram.com/…"></label><span></span>`, 'data-ps-remove')).join('');
  }
  function fillContentForm(){
    content.logofolio = Object.assign({ frameW: 160, frameH: 160, fit: 'cover', pad: 0, rad: 18, grow: 'grow' }, content.logofolio || {});
    content.poster = content.poster || {}; content.poster.headLines = String(content.poster.head || '').split('\n');
    $$('#panel-content [data-path]').forEach(el => {
      const val = getPath(content, el.dataset.path);
      if (el.type === 'checkbox') el.checked = !!val;
      else if (el.dataset.list === 'comma') el.value = Array.isArray(val) ? val.join(', ') : '';
      else if (el.dataset.list === 'lines') el.value = Array.isArray(val) ? val.join('\n') : '';
      else el.value = val == null ? '' : val;
    });
    renderFileFields(); renderNavLinks(); renderExpRows(); renderLinks(); renderTestimonials(); renderStats(); renderLogoLists(); renderPosterSocials(); renderSteps(); renderResources(); renderSocials(); renderArticles();
  }
  fillContentForm();

  const contentPanel = $('#panel-content');
  contentPanel.addEventListener('input', e => {
    const el = e.target;
    if (el.dataset.path) {
      let val = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value;
      if (el.dataset.list === 'comma') val = el.value.split(',').map(s => s.trim()).filter(Boolean);
      else if (el.dataset.list === 'lines') val = el.value.split('\n').map(s => s.trim()).filter(Boolean);
      setPath(content, el.dataset.path, val);
      if (el.dataset.path === 'poster.headLines') content.poster.head = val.join('\n');
      if (/^logofolio\.(frame|fit|pad|rad)/.test(el.dataset.path)) renderLogoList('logofolio');
    }
    if (el.dataset.fileText) setPath(content, el.dataset.fileText, el.value);
    const row = el.closest('.admin-mini-row'); const idx = row ? Number(row.dataset.index) : -1;
    if (el.dataset.navlinkField) content.nav.links[idx][el.dataset.navlinkField] = el.value;
    if (el.dataset.expField) content.experience.rows[idx][el.dataset.expField] = el.value;
    if (el.dataset.linkField) content.links.items[idx][el.dataset.linkField] = el.value;
    if (el.dataset.testimonialField) content.testimonials.items[idx][el.dataset.testimonialField] = el.value;
    if (el.dataset.statField) content.proof.stats[idx][el.dataset.statField] = el.value;
    if (el.dataset.psField) content.poster.socials[idx][el.dataset.psField] = el.value;
    if (el.dataset.socField) content.socials[idx][el.dataset.socField] = el.value;
    if (el.dataset.stepField) content.process.steps[idx][el.dataset.stepField] = el.value;
    if (el.dataset.resField) content.resources.items[idx][el.dataset.resField] = el.value;
    if (el.dataset.artField) content.articles.items[idx][el.dataset.artField] = el.value;
    if (el.dataset.llField) { const tile = el.closest('.admin-logo-tile'); content[tile.dataset.list].items[Number(tile.dataset.index)][el.dataset.llField] = el.value; }
  });
  contentPanel.addEventListener('click', e => {
    let m; const t = e.target;
    if ((m = t.closest('[data-navlink-remove]'))) { content.nav.links.splice(Number(m.dataset.navlinkRemove), 1); renderNavLinks(); }
    if ((m = t.closest('[data-exp-remove]'))) { content.experience.rows.splice(Number(m.dataset.expRemove), 1); renderExpRows(); }
    if ((m = t.closest('[data-link-remove]'))) { content.links.items.splice(Number(m.dataset.linkRemove), 1); renderLinks(); }
    if ((m = t.closest('[data-testimonial-remove]'))) { content.testimonials.items.splice(Number(m.dataset.testimonialRemove), 1); renderTestimonials(); }
    if ((m = t.closest('[data-soc-remove]'))) { content.socials.splice(Number(m.dataset.socRemove), 1); renderSocials(); }
    if (t.closest('[data-soc-upload-btn]')) t.closest('.admin-soc-row').querySelector('[data-soc-upload]').click();
    if (t.closest('[data-soc-clear]')) { content.socials[Number(t.closest('.admin-soc-row').dataset.index)].icon = ''; renderSocials(); }
    if ((m = t.closest('[data-step-remove]'))) { content.process.steps.splice(Number(m.dataset.stepRemove), 1); renderSteps(); }
    if (t.closest('[data-step-upload-btn]')) t.closest('.admin-step-row').querySelector('[data-step-upload]').click();
    if (t.closest('[data-step-clear]')) { content.process.steps[Number(t.closest('.admin-step-row').dataset.index)].image = ''; renderSteps(); }
    if ((m = t.closest('[data-art-remove]'))) { if (confirm('Remove this article?')) { content.articles.items.splice(Number(m.dataset.artRemove), 1); renderArticles(); } }
    if (t.closest('[data-art-upload-btn]')) t.closest('.admin-art-row').querySelector('[data-art-upload]').click();
    if (t.closest('[data-art-clear]')) { content.articles.items[Number(t.closest('.admin-art-row').dataset.index)].cover = ''; renderArticles(); }
    if ((m = t.closest('[data-res-remove]'))) { content.resources.items.splice(Number(m.dataset.resRemove), 1); renderResources(); }
    if (t.closest('[data-res-upload-btn]')) t.closest('.admin-res-row').querySelector('[data-res-upload]').click();
    if (t.closest('[data-res-clear]')) { content.resources.items[Number(t.closest('.admin-res-row').dataset.index)].image = ''; renderResources(); }
    if ((m = t.closest('[data-ps-remove]'))) { content.poster.socials.splice(Number(m.dataset.psRemove), 1); renderPosterSocials(); }
    if ((m = t.closest('[data-stat-remove]'))) { content.proof.stats.splice(Number(m.dataset.statRemove), 1); renderStats(); }
    const tile = t.closest('.admin-logo-tile'), tlist = tile && content[tile.dataset.list].items, ti = tile ? Number(tile.dataset.index) : -1;
    if (tile && t.closest('[data-ll-upload-btn]')) tile.querySelector('[data-ll-upload]').click();
    if (tile && (m = t.closest('[data-ll-move]'))) { const j = ti + Number(m.dataset.llMove); if (j >= 0 && j < tlist.length) { [tlist[ti], tlist[j]] = [tlist[j], tlist[ti]]; renderLogoList(tile.dataset.list); } }
    if (tile && t.closest('[data-ll-remove]')) { tlist.splice(ti, 1); renderLogoList(tile.dataset.list); }
    if (t.closest('[data-ll-add]')) { const k = t.closest('[data-list]').dataset.list; content[k].items.push({ name: '', logo: '' }); renderLogoList(k); }
    if ((m = t.closest('[data-file-upload-btn]'))) m.parentElement.querySelector('input[type=file]')?.click();
    if ((m = t.closest('[data-file-clear]'))) { setPath(content, m.dataset.fileClear, ''); renderFileFields(); }
  });
  contentPanel.addEventListener('change', async e => {
    const t = e.target;
    if (t.dataset.fileText) renderFileFields();
    if (t.matches('[data-soc-upload]') && t.files[0]) { content.socials[Number(t.closest('.admin-soc-row').dataset.index)].icon = await readImageResized(t.files[0], 200, true); renderSocials(); return; }
    if (t.dataset.socField === 'kind') { content.socials[Number(t.closest('.admin-soc-row').dataset.index)].kind = t.value; return; }
    if (t.matches('[data-step-upload]') && t.files[0]) { content.process.steps[Number(t.closest('.admin-step-row').dataset.index)].image = await readImageResized(t.files[0], 1600); renderSteps(); return; }
    if (t.matches('[data-art-upload]') && t.files[0]) { content.articles.items[Number(t.closest('.admin-art-row').dataset.index)].cover = await readImageResized(t.files[0], 1600); renderArticles(); return; }
    if (t.matches('[data-res-upload]') && t.files[0]) { content.resources.items[Number(t.closest('.admin-res-row').dataset.index)].image = await readImageResized(t.files[0], 900); renderResources(); return; }
    if (t.dataset.resField === 'kind') return;
    if (t.matches('[data-ll-upload]') && t.files[0]) {
      const tile = t.closest('.admin-logo-tile'); content[tile.dataset.list].items[Number(tile.dataset.index)].logo = tile.dataset.list === 'globeExtra' ? await readImageResized(t.files[0], 1600) : await readImageResized(t.files[0], tile.dataset.list === 'logofolio' ? 1400 : 600, true);
      renderLogoList(tile.dataset.list); return;
    }
    if (t.matches('[data-ll-bulk]') && t.files.length) {
      const k = t.closest('[data-list]').dataset.list, files = Array.from(t.files).sort((x, y) => x.name.localeCompare(y.name, undefined, { numeric: true }));
      for (const f of files) content[k].items.push({ name: f.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '), logo: k === 'globeExtra' ? await readImageResized(f, 1600) : await readImageResized(f, k === 'logofolio' ? 1400 : 600, true) });
      renderLogoList(k); setStatus('contentStatus', `Added ${files.length} ${k === 'globeExtra' ? 'picture' : 'logo'}${files.length > 1 ? 's' : ''}. Save, then Publish.`); return;
    }
    if (t.matches('[data-file-upload]') && t.files[0]) {
      const kind = t.parentElement.dataset.kind || 'image';
      setPath(content, t.dataset.fileUpload, kind === 'file' ? await readFileAsDataURL(t.files[0]) : await readImageResized(t.files[0], 1600, /logo|badge|favicon|signImage/i.test(t.dataset.fileUpload)));
      renderFileFields();
    }
  });
  $('#addNavLink').addEventListener('click', () => { content.nav.links.push({ label: '', href: '#' }); renderNavLinks(); });
  $('#addExpRow').addEventListener('click', () => { content.experience.rows.push({ tag: '', role: '', meta: '' }); renderExpRows(); });
  $('#addLink').addEventListener('click', () => { content.links.items.push({ label: '', href: '#' }); renderLinks(); });
  $('#addSocial').addEventListener('click', () => { content.socials.push({ kind: 'link', label: '', url: '', icon: '' }); renderSocials(); });
  $('#addStep').addEventListener('click', () => { content.process.steps.push({ title: '', text: '' }); renderSteps(); });
  $('#addArticle')?.addEventListener('click', () => { content.articles = content.articles || { items: [] }; content.articles.items.unshift({ title: '', date: new Date().toISOString().slice(0, 10), tag: '', excerpt: '', body: '', cover: '', url: '' }); renderArticles(); });
  $('#addResource').addEventListener('click', () => { content.resources.items.push({ title: '', by: '', kind: 'Book', image: '', url: '' }); renderResources(); });
  $('#addPosterSocial').addEventListener('click', () => { content.poster.socials.push({ label: '', url: '' }); renderPosterSocials(); });
  $('#addStat').addEventListener('click', () => { content.proof.stats.push({ value: '', label: '' }); renderStats(); });
  $('#addTestimonial').addEventListener('click', () => { content.testimonials.items.push({ quote: '', name: '', role: '' }); renderTestimonials(); });

  async function saveDraft(key, value, statusId, quiet){
    try { await idb.set(key, value); try { localStorage.removeItem(key); } catch (e) {}
      if (!quiet) setStatus(statusId, 'Saved as a draft in this browser (it survives a reload). Use the Publish tab to put it live on every device.'); }
    catch (e) {
      try { localStorage.setItem(key, JSON.stringify(value)); if (!quiet) setStatus(statusId, 'Saved as a draft in this browser.'); }
      catch (e2) { if (!quiet) setStatus(statusId, 'Could not keep a draft in this browser — Publish now so nothing is lost.'); }
    }
  }
  // every change is kept automatically a moment later, so a reload or a closed tab never loses uploads
  let autoT = null;
  function autosave(){
    clearTimeout(autoT);
    autoT = setTimeout(() => {
      saveDraft(CONTENT_STORAGE_KEY, content, null, true); saveDraft(THEME_STORAGE_KEY, theme, null, true); saveDraft(CATEGORIES_KEY, categories, null, true);
      const b = $('#autosaveNote'); if (b) b.textContent = 'All changes kept in this browser · ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }, 1200);
  }
  // if an unpublished draft was loaded, say so — with a one-click way back to what is live
  setTimeout(() => { if ([CONTENT_STORAGE_KEY, THEME_STORAGE_KEY, CATEGORIES_KEY].some(k => draftOf(k))) {
    const note = $('#autosaveNote');
    if (note) {
      note.innerHTML = 'You are editing your <b>unpublished draft</b> (kept in this browser). Publish it, or <button type="button" class="admin-upload-btn" id="discardDraft">discard it and load the live site</button>';
      $('#discardDraft').addEventListener('click', async () => {
        if (!confirm('Throw away the unpublished draft in this browser and load what is live?')) return;
        for (const k of [CONTENT_STORAGE_KEY, THEME_STORAGE_KEY, CATEGORIES_KEY, LEGACY_PROJECTS_KEY]) { try { localStorage.removeItem(k); } catch (e) {} await idb.del(k); }
        location.reload();
      });
    }
  } }, 0);
  ['input', 'change', 'click'].forEach(ev => document.addEventListener(ev, e => { if (e.target.closest && e.target.closest('.admin-panel') && !e.target.closest('#panel-publish')) autosave(); }, true));

  $('#saveContent').addEventListener('click', () => saveDraft(CONTENT_STORAGE_KEY, content, 'contentStatus'));
  $('#resetContent').addEventListener('click', () => {
    if (!confirm('Reset all text to the defaults? This clears your local edits.')) return;
    localStorage.removeItem(CONTENT_STORAGE_KEY); idb.del(CONTENT_STORAGE_KEY); content = cloneDefaultContent(); fillContentForm(); setStatus('contentStatus', 'Reset to defaults.');
  });

  /* ============================================================
     THEME TAB — mode, a light palette, a dark palette
  ============================================================ */
  const THEME_STORAGE_KEY = 'ferricool-portfolio-theme';
  const DEFAULT_THEME = {
    mode: 'dark', scale: 1,
    light: { paper: '#ffffff', ink: '#141211', muted: '#6b6b6b', line: '#ececec', accent: '#E8223E', contactBg: '#E8223E', contactText: '#ffffff', tint1: '#ffffff', tint2: '#ffffff' },
    dark:  { paper: '#0c0c0d', ink: '#f2f2f2', muted: '#a6a6a6', line: '#242426', accent: '#E8223E', contactBg: '#E8223E', contactText: '#ffffff', tint1: '#0c0c0d', tint2: '#0c0c0d' },
  };
  function migrateTheme(saved){
    const d = JSON.parse(JSON.stringify(DEFAULT_THEME));
    if (!saved || typeof saved !== 'object') return d;
    const out = { mode: ['dark', 'system'].includes(saved.mode) ? saved.mode : 'light', scale: saved.scale != null ? Number(saved.scale) : 1, light: { ...d.light }, dark: { ...d.dark } };
    if (saved.light || saved.dark) { Object.assign(out.light, saved.light || {}); Object.assign(out.dark, saved.dark || {}); }
    else {   // older single-palette shape
      ['paper', 'ink', 'muted', 'line', 'tint1', 'tint2'].forEach(k => { if (saved[k]) out.light[k] = saved[k]; });
      if (saved.contactBg) { out.light.accent = saved.contactBg; out.light.contactBg = saved.contactBg; }
    }
    // older light palettes used grey for the main text — that looked washed out. Keep text near-black.
    const lum = hex => { const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return 0; const n = parseInt(m[1], 16); return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255; };
    if (lum(out.light.ink) > .3) out.light.ink = '#141211';
    if (lum(out.light.muted) > .55 || out.light.muted === out.light.ink) out.light.muted = '#5c5c5c';
    if (lum(out.light.contactText) > .3 && lum(out.light.contactBg) > .7) { out.light.contactBg = '#E8223E'; out.light.contactText = '#ffffff'; }
    return out;
  }

  let theme = migrateTheme(draftOf(THEME_STORAGE_KEY) || BASE.theme);
  function fillThemeForm(){
    $$('#panel-theme [data-tpath]').forEach(el => { el.value = getPath(theme, el.dataset.tpath); });
    $('#scaleValue').textContent = Number(theme.scale).toFixed(2) + '×';
  }
  fillThemeForm();
  $$('#panel-theme [data-tpath]').forEach(el => el.addEventListener('input', () => {
    setPath(theme, el.dataset.tpath, el.type === 'range' ? Number(el.value) : el.value);
    if (el.dataset.tpath === 'scale') $('#scaleValue').textContent = Number(el.value).toFixed(2) + '×';
  }));
  $('#saveTheme').addEventListener('click', () => saveDraft(THEME_STORAGE_KEY, theme, 'themeStatus'));
  $('#resetTheme').addEventListener('click', () => {
    if (!confirm('Reset colours, mode and heading size to the defaults?')) return;
    localStorage.removeItem(THEME_STORAGE_KEY); idb.del(THEME_STORAGE_KEY); theme = migrateTheme(null); fillThemeForm(); setStatus('themeStatus', 'Reset to defaults.');
  });

  /* ============================================================
     SECTIONS TAB — the five (or more) sections on the lens.
     Each one: title, card picture, how its page is laid out, background, lock,
     and either a list of case studies or a list of files.
  ============================================================ */
  const CATEGORIES_KEY = 'ferricool-portfolio-categories';
  const LEGACY_PROJECTS_KEY = 'ferricool-portfolio-projects';
  // ---- tiny AES-GCM helpers: password-locked projects are encrypted before they are published ----
  const toB64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]); return btoa(s); };
  const fromB64 = str => Uint8Array.from(atob(str), c => c.charCodeAt(0));
  async function lockKey(password, salt){
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 200000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function encryptJSON(obj, password){
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await lockKey(password, salt);
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj)));
    return { salt: toB64(salt), iv: toB64(iv), data: toB64(new Uint8Array(ct)) };
  }
  async function decryptJSON(enc, password){
    const key = await lockKey(password, fromB64(enc.salt));
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(enc.iv) }, key, fromB64(enc.data));
    return JSON.parse(new TextDecoder().decode(plain));
  }

  const LAYOUTS = ['cases', 'books', 'book', 'natural', 'grid2', 'grid3', 'stack'];
  const PHOTOS = [
    'https://images.unsplash.com/photo-1518005020951-eccb494ad742',
    'https://images.unsplash.com/photo-1504674900247-0877df9cc836',
    'https://images.unsplash.com/photo-1483985988355-763728e1935b',
    'https://images.unsplash.com/photo-1518770660439-4636190af475',
    'https://images.unsplash.com/photo-1523726491678-bf852e717f6a',
  ];
  const photoUrl = (i, w = 1920, q = 82) => `${PHOTOS[((i % 5) + 5) % 5]}?auto=format&fit=crop&w=${w}&q=${q}`;
  const lockFields = o => { const r = {}; if (o.locked) { r.locked = true; if (o.enc) r.enc = o.enc; if (o.lockNote) r.lockNote = o.lockNote; if (o.password) r.password = o.password; } return r; };
  function migrateCase(s, i){
    const out = { id: s.id || ('case-' + (i + 1)), title: s.title || ('Case study ' + (i + 1)), cover: s.cover || s.image || '', tagline: s.tagline != null ? s.tagline : (s.desc || ''), bg: s.bg || '', tight: s.tight !== false };
    let blocks = s.blocks;
    if (!Array.isArray(blocks)) { const w = s.works && s.works[0] && s.works[0].blocks; blocks = Array.isArray(w) ? w : ((s.locked && s.enc) ? undefined : []); }
    if (blocks) out.blocks = blocks;
    if (Array.isArray(s.details)) out.details = s.details.map(d => ({ label: String(d.label || ''), value: String(d.value || '') }));
    return Object.assign(out, lockFields(s));
  }
  function makeDefaultCategories(){   // empty starter sections — add your own work (no stock photos)
    return [
      { id: 'cat-case', title: 'Case study', layout: 'cases', image: '', intro: 'Selected projects, told from the brief to the result.', bg: '', tight: true, tile: false, items: [] },
      { id: 'cat-editorial', title: 'Editorial', layout: 'natural', image: '', intro: 'Pages, spreads and documents — shown at the size they were made.', bg: '', tight: false, tile: false, items: [] },
      { id: 'cat-campaign', title: 'Campaign ads', layout: 'grid2', image: '', intro: 'Social media and campaign creatives.', bg: '', tight: false, tile: false, items: [] },
      { id: 'cat-logo', title: 'Logo folio', layout: 'grid3', image: '', intro: 'A selection of marks and identities.', bg: '', tight: false, tile: true, items: [] },
      { id: 'cat-events', title: 'Events branding', layout: 'stack', image: '', intro: 'Identity, signage and collateral for events.', bg: '', tight: true, tile: false, items: [] },
    ];
  }

  function migrateCategories(list){
    return list.map((c, i) => {
      const layout = LAYOUTS.includes(c.layout) ? c.layout : 'stack';
      const out = { id: c.id || ('cat-' + (i + 1)), title: c.title || ('Section ' + (i + 1)), layout, image: c.image || '', intro: c.intro || '', bg: c.bg || '', tight: c.tight !== false, tile: !!c.tile, brief: c.brief || '' };
      let items = c.items;
      if (!Array.isArray(items)) items = (c.locked && c.enc) ? undefined : [];
      if (items) out.items = (layout === 'cases' || layout === 'books') ? items.map(migrateCase) : items;
      return Object.assign(out, lockFields(c));
    });
  }
  // Older sites had one flat list of "projects": they become case studies under the first section.
  function categoriesFromLegacyProjects(projects){
    const cases = projects.map(migrateCase);
    const rest = makeDefaultCategories().slice(1).map(c => ({ ...c, items: [] }));
    return [{ id: 'cat-case', title: 'Case study', layout: 'cases', image: '', intro: '', bg: '', tight: true, tile: false, items: cases }, ...rest];
  }

  function loadCategories(){
    const saved = draftOf(CATEGORIES_KEY) || BASE.categories;
    if (Array.isArray(saved) && saved.length) return migrateCategories(JSON.parse(JSON.stringify(saved)));
    const legacy = draftOf(LEGACY_PROJECTS_KEY) || BASE.projects;
    if (Array.isArray(legacy) && legacy.length) return migrateCategories(categoriesFromLegacyProjects(JSON.parse(JSON.stringify(legacy))));
    return makeDefaultCategories();
  }
  let categories = loadCategories();
  let openCat = -1, openCase = -1;

  /* ---------- clean start: find starter samples / test leftovers and remove them in one click ----------
     stock placeholder photos, the sample case studies ("Case study 2" with the starter text), and test
     text like "ddddd". Nothing is removed until you press the button; then Publish puts it live. */
  const isStockSrc = u => /images\.unsplash\.com/.test(u || '');
  const isJunkText = s => { const w = String(s || '').trim().split(/\s+/).filter(Boolean); return !!w.length && w.every(x => /^(\w)\1{2,}$/i.test(x)); };
  const STARTER_TEXT = /^Tell the story in a few lines/;
  const junkBlock = b => b && ((b.type === 'image' && isStockSrc(b.src)) || (b.type === 'text' && (STARTER_TEXT.test(b.body || '') || isJunkText(b.body) && (!b.heading || isJunkText(b.heading) || String(b.heading).trim().split(/\s+/).length <= 2) || (!String(b.body || '').trim() && isJunkText(b.heading)))));
  function findSamples(){
    const found = []; let pics = 0, texts = 0;
    for (const c of categories) {
      if (isStockSrc(c.image)) pics++;
      if (!Array.isArray(c.items)) continue;
      if (c.layout === 'cases' || c.layout === 'books') {
        for (const s of c.items) {
          if (!Array.isArray(s.blocks)) continue;
          const keep = s.blocks.filter(b => !junkBlock(b));
          const ownCover = s.cover && !isStockSrc(s.cover);
          if (!keep.length && !ownCover && s.blocks.length) found.push(`${c.title} → "${s.title}" (sample, no work of yours in it)`);
          else { pics += s.blocks.filter(b => b.type === 'image' && isStockSrc(b.src)).length + (isStockSrc(s.cover) ? 1 : 0); texts += s.blocks.filter(b => b.type === 'text' && junkBlock(b)).length; }
        }
      } else {
        pics += c.items.filter(b => b.type === 'image' && isStockSrc(b.src)).length;
        texts += c.items.filter(b => b.type === 'text' && junkBlock(b)).length;
      }
    }
    if (pics) found.push(`${pics} stock placeholder picture${pics > 1 ? 's' : ''}`);
    if (texts) found.push(`${texts} test / starter text block${texts > 1 ? 's' : ''} (like "ddddd")`);
    return found;
  }
  function removeSamples(){
    for (const c of categories) {
      if (isStockSrc(c.image)) c.image = '';
      if (!Array.isArray(c.items)) continue;
      if (c.layout === 'cases' || c.layout === 'books') {
        c.items = c.items.filter(s => {
          if (!Array.isArray(s.blocks)) return true;
          const had = s.blocks.length; s.blocks = s.blocks.filter(b => !junkBlock(b)); if (isStockSrc(s.cover)) s.cover = '';
          return s.blocks.length || s.cover || !had;   // a brand-new empty case study you just added is kept
        });
      } else c.items = c.items.filter(b => !junkBlock(b));
    }
  }
  function showSampleBanner(){
    const box = $('#sampleBanner'); if (!box) return;
    const found = findSamples();
    if (!found.length) { box.hidden = true; return; }
    box.hidden = false;
    box.innerHTML = `<div><strong>Clean start — sample content found</strong><span>These are starter samples or test leftovers, not your work. Remove them so only your projects show:</span>
      <ul>${found.map(f => `<li>${esc(f)}</li>`).join('')}</ul></div>
      <button type="button" class="admin-primary" id="removeSamplesBtn">Remove all samples</button>`;
    $('#removeSamplesBtn').addEventListener('click', async () => {
      if (!confirm('Remove all of these samples? Your own uploads are kept.')) return;
      removeSamples(); openCat = -1; openCase = -1; renderCategories();
      await saveDraft(CATEGORIES_KEY, categories, null, true);
      box.innerHTML = `<div><strong>Done — samples removed.</strong><span>Go to <b>Publish</b> and press "Publish to live site". Then press "Find &amp; delete unused pictures" to clear old files from GitHub.</span></div><button type="button" class="admin-primary" data-goto-tab="publish">Go to Publish →</button>`;
    });
  }
  const listEl = $('#adminList');
  const pad2 = n => String(n).padStart(2, '0');
  const isData = s => String(s || '').startsWith('data:');
  const LAYOUT_LABELS = { cases: 'Case studies — a vertical list, each opens its own page', books: 'Book shelf — several editorials / magazines; each opens as its own flip book', book: 'Book — cover on its own, then pages side by side that flip like a real book (editorial / PDFs)', natural: 'Natural size — pictures and PDFs as uploaded', grid2: 'Grid, 2 columns (1 on phones) — good for social ads', grid3: 'Grid, 3 columns (2 on phones) — good for logos', stack: 'Stack — one under another' };

  // PDF → page pictures (for Book sections). pdf.js is fetched from cdnjs only when first needed.
  let pdfjsReady = null;
  function loadPdfJs(){
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (!pdfjsReady) pdfjsReady = new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
      s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js'; res(window.pdfjsLib); };
      s.onerror = () => { pdfjsReady = null; rej(new Error('could not load the PDF reader')); }; document.head.appendChild(s);
    });
    return pdfjsReady;
  }
  async function pdfToPages(file, progress){
    const lib = await loadPdfJs(), doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise, out = [];
    for (let i = 1; i <= doc.numPages; i++) {
      progress && progress(i, doc.numPages);
      const page = await doc.getPage(i), base = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: Math.min(3, 1600 / base.width) });
      const cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
      const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
      await page.render({ canvasContext: g, viewport: vp }).promise; out.push(cv.toDataURL('image/jpeg', .86));
    }
    return out;
  }
  function blockHTML(b, withCover){
    const acts = `<div class="admin-block-actions">${withCover && (b.type === 'image' || (b.type === 'video' && b.poster)) ? '<button type="button" data-set-cover>Use as cover</button>' : ''}<button type="button" data-b-move="-1" title="Move up">↑</button><button type="button" data-b-move="1" title="Move down">↓</button><button type="button" data-b-remove>Remove</button></div>`;
    const media = (kind, accept, thumb) => `<div class="admin-image-field">${thumb}
        <input type="text" data-bf="src" value="${isData(b.src) ? '' : esc(b.src || '')}" placeholder="${isData(b.src) ? 'New upload — goes online when you publish' : 'URL or path'}">
        <input type="file" accept="${accept}" class="admin-upload-input" data-b-upload><button type="button" class="admin-upload-btn" data-b-upload-btn>${b.src ? 'Replace' : 'Upload'}</button></div>
        <details class="admin-cap"${(b.captionTitle || b.caption) ? ' open' : ''}><summary>Caption (optional)</summary>
        <input data-bf="captionTitle" placeholder="Caption heading" value="${esc(b.captionTitle || '')}">
        <textarea data-bf="caption" placeholder="Caption text — shown under the picture">${esc(b.caption || '')}</textarea></details>`;
    if (b.type === 'image') return `<div class="admin-block"><div class="admin-block-head"><span>Image</span>${acts}</div>${media('image', 'image/*', b.src ? `<img src="${esc(b.src)}" alt="">` : '<span class="admin-thumb-empty">None</span>')}</div>`;
    if (b.type === 'pdf') return `<div class="admin-block"><div class="admin-block-head"><span>PDF</span>${acts}</div>${media('pdf', 'application/pdf,.pdf', `<span class="admin-thumb-empty">${b.src ? 'PDF' : 'None'}</span>`)}</div>`;
    if (b.type === 'video') return `<div class="admin-block"><div class="admin-block-head"><span>Video</span>${acts}</div>${media('video', 'video/*,.mp4,.mov,.webm', b.poster ? `<img src="${esc(b.poster)}" alt="">` : b.src ? `<video src="${esc(b.src)}" muted preload="metadata" style="width:100%;border-radius:8px"></video>` : '<span class="admin-thumb-empty">None</span>')}
      <label class="admin-vmode">Plays as <select data-bf="mode"><option value="loop"${b.mode === 'loop' ? ' selected' : ''}>Looping clip — autoplay, silent, like a GIF</option><option value="controls"${b.mode !== 'loop' ? ' selected' : ''}>Video with play button and sound</option></select></label></div>`;
    const tags = Array.isArray(b.tags) ? b.tags : (() => { try { const t = JSON.parse(b.tags || '[]'); return Array.isArray(t) ? t : []; } catch (e) { return []; } })();
    if (b.type === 'quote') return `<div class="admin-block admin-block-text admin-block-quote"><div class="admin-block-head"><span>Client quote</span>${acts}</div>
      <textarea data-bf="quote" placeholder="What the client said — shown big, lights up as you scroll">${esc(b.quote || '')}</textarea>
      <div class="admin-row2"><input data-bf="name" placeholder="Name (e.g. Ada Okafor)" value="${esc(b.name || '')}"><input data-bf="role" placeholder="Role, company (e.g. CEO, SwyftSend)" value="${esc(b.role || '')}"></div>
      <div class="admin-row2"><input data-bf="link" placeholder="Optional link (press release, review…)" value="${esc(b.link || '')}"><input data-bf="linkText" placeholder="Link text (e.g. Read the full story)" value="${esc(b.linkText || '')}"></div></div>`;
    return `<div class="admin-block admin-block-text"><div class="admin-block-head"><span>Text · chapter</span>${acts}</div>
      <input data-bf="label" placeholder="Section label — e.g. Overview, Challenge, Strategy, Identity, Applications (shown as / Overview)" value="${esc(b.label || '')}">
      <input data-bf="heading" placeholder="Heading — the big statement (e.g. Making money home feel close.)" value="${esc(b.heading || '')}"><textarea data-bf="body" placeholder="The story — a few lines">${esc(b.body || '')}</textarea>
      <input data-bf="tagsText" placeholder="Tags, comma-separated (e.g. Logo, Colour, Typography)" value="${esc(tags.join(', '))}"></div>`;
  }
  function blocksEditor(arr, withCover, hint){
    const n = (arr || []).filter(b => b.type === 'image').length;
    return `<p class="admin-hint">${hint}</p>
      <div class="admin-block-add">
        <label class="admin-upload-label admin-dropzone"><b>⬆ Upload pictures</b><small>Click to choose — or drag files here. You can pick many at once (JPG, PNG, GIF, MP4, PDF). Videos are compressed for you.</small><input type="file" accept="image/*,video/*,.mp4,.mov,.webm,application/pdf" multiple class="admin-upload-input" data-bulk-upload></label>
        <button type="button" class="admin-add-small" data-add-block="text">+ Add text (a chapter)</button>
        <button type="button" class="admin-add-small" data-add-block="quote">+ Add a client quote</button>
        <button type="button" class="admin-add-small" data-add-block="video">+ Add a video</button>
      </div>
      <div class="admin-vopts"><label>Video quality <select data-video-quality><option value="small"${localStorage.getItem(VID_Q) === 'small' ? ' selected' : ''}>Smallest file</option><option value="balanced"${(localStorage.getItem(VID_Q) || 'balanced') === 'balanced' ? ' selected' : ''}>Balanced (recommended)</option><option value="best"${localStorage.getItem(VID_Q) === 'best' ? ' selected' : ''}>Best quality</option></select></label>
        <label class="admin-check"><input type="checkbox" data-keep-sound ${localStorage.getItem(VID_KEEP) === '1' ? 'checked' : ''}> Keep sound (off = silent clips, smaller files)</label></div>
      ${(arr || []).length ? `<p class="admin-count">${n} picture${n === 1 ? '' : 's'}${(arr || []).length > n ? ` · ${(arr || []).length - n} other item${(arr || []).length - n === 1 ? '' : 's'}` : ''} — new uploads are added at the end</p>` : ''}
      ${(arr || []).length > 1 ? `<div class="admin-reorder"><p class="admin-hint"><b>Drag to reorder</b> — press and hold any item, then drag it where you want it. The numbers are its place on the page. (↑ ↓ on each item below also work.)</p><div class="admin-rgrid">${arr.map((b, i) => `<div class="admin-rthumb" data-ri="${i}" title="Drag me">${rthumb(b)}<i>${i + 1}</i></div>`).join('')}</div></div>` : ''}
      ${(arr || []).map(b => blockHTML(b, withCover)).join('')}`;
  }
  const rthumb = b => b.type === 'image' && b.src ? `<img src="${esc(b.src)}" alt="" draggable="false">`
    : b.type === 'video' ? (b.poster ? `<img src="${esc(b.poster)}" alt="" draggable="false"><b>▶</b>` : '<span>▶ Video</span>')
    : b.type === 'text' ? `<span>Aa ${esc(String(b.heading || '').slice(0, 24))}</span>` : b.type === 'quote' ? '<span>“ ”</span>' : b.type === 'pdf' ? '<span>PDF</span>' : '<span>Item</span>';
  function lockBox(o, label){
    return `<div class="admin-lock-panel">
      <label class="admin-check"><input type="checkbox" data-lock-toggle ${o.locked ? 'checked' : ''}> 🔒 Lock ${label} — it stays visible but opens on its own page that asks for a password</label>
      ${o.locked ? `<div class="admin-row2"><label>Password<input data-lk="password" autocomplete="off" value="${esc(o.password || '')}" placeholder="at least 4 characters"></label>
        <label>Message on the password page (optional)<input data-lk="lockNote" value="${esc(o.lockNote || '')}" placeholder="This work is private…"></label></div>` : ''}</div>`;
  }
  const unlockBox = () => `<div class="admin-lock-panel"><p class="admin-hint">This is locked and its content is hidden here. Enter its password to edit it.</p>
      <div class="admin-image-field"><input data-unlock-pw placeholder="Password" autocomplete="off"><button type="button" class="admin-upload-btn" data-unlock-btn>Unlock to edit</button></div><p class="admin-status" data-unlock-status></p></div>`;
  const bgField = o => `<label class="admin-check"><input type="checkbox" data-bgon ${o.bg ? 'checked' : ''}> Custom page background (light colours are skipped on the dark theme) <input type="color" data-bgcolor value="${o.bg || '#faf6ee'}" ${o.bg ? '' : 'disabled'}></label>`;
  const coverField = (src, label) => `<label>${label}
      <div class="admin-image-field">${src ? `<img src="${esc(src)}" alt="">` : '<span class="admin-thumb-empty">None</span>'}<input type="text" data-cover-text value="${isData(src) ? '' : esc(src || '')}" placeholder="${isData(src) ? 'Uploaded picture' : 'Picture URL, or upload'}">
        <input type="file" accept="image/*,video/*,.mp4,.mov,.webm" class="admin-upload-input" data-cover-upload><button type="button" class="admin-upload-btn" data-cover-btn>Upload</button></div></label>`;
  const rowHead = (n, thumb, title, locked, extra) => `<header class="admin-project-head"><span class="admin-project-num">${pad2(n)}</span>
      ${thumb ? `<img class="admin-project-thumb" src="${esc(thumb)}" alt="">` : '<span class="admin-thumb-empty">No cover</span>'}
      <strong data-title-label>${esc(title || 'Untitled')}${locked ? ' 🔒' : ''}</strong>
      <div class="admin-project-actions"><button type="button" data-move="-1" title="Move up">↑</button><button type="button" data-move="1" title="Move down">↓</button>${extra}<button type="button" data-remove>Remove</button></div></header>`;
  const firstImg = list => { const b = (list || []).find(x => x.type === 'image' && x.src); return b ? b.src : ''; };

  // "Client / Industry / Country / Year / Director / Project Scope" rows at the top of a case study
  const STD_DETAILS = ['Client', 'Industry', 'Country', 'Year', 'Director', 'Project Scope'];
  function detailsEditor(cs){
    const rows = cs.details || [];
    return `<div class="admin-details"><p class="admin-hint"><b>Project details</b> — shown under the title (e.g. Client: Aimford). Rename, add or remove rows; rows with no value are hidden on the site.</p>
      ${rows.map((d, di) => `<div class="admin-mini-row" data-di="${di}">
        <label>Label<input data-df="label" value="${esc(d.label)}" placeholder="Client"></label>
        <label>Value<input data-df="value" value="${esc(d.value)}" placeholder="Aimford"></label>
        <button type="button" class="admin-mini-remove" data-d-move="-1" title="Move up">↑</button><button type="button" class="admin-mini-remove" data-d-move="1" title="Move down">↓</button>
        <button type="button" class="admin-mini-remove" data-d-remove>Remove</button></div>`).join('')}
      <div class="admin-block-add"><button type="button" class="admin-add-small" data-d-add>+ Add a row</button>
      ${rows.length ? '' : `<button type="button" class="admin-add-small" data-d-std>+ Add ${STD_DETAILS.join(', ')}</button>`}</div></div>`;
  }
  function caseHTML(cs, si){
    const open = openCase === si, needs = cs.locked && cs.enc && !Array.isArray(cs.blocks);
    return `<article class="admin-case${open ? ' is-open' : ''}" data-si="${si}">
      ${rowHead(si + 1, cs.cover || firstImg(cs.blocks), cs.title, cs.locked, `<button type="button" data-case-toggle>${open ? 'Close' : 'Edit'}</button>`)}
      ${open ? `<div class="admin-project-body">
        <p class="admin-step">1 · Name it</p>
        <div class="admin-row2"><label>Title<input data-sf="title" value="${esc(cs.title || '')}"></label><label>One-line description (big text under the title)<input data-sf="tagline" value="${esc(cs.tagline || '')}"></label></div>
        <p class="admin-step">2 · Cover picture</p>
        ${coverField(cs.cover, 'Shown at the top of the page and in the list — or press "Use as cover" on any picture or video below')}${cs.coverVideo ? '<p class="admin-hint">▶ Motion cover is on: the top of the page plays this video on a loop (the list shows its still frame). Upload or choose a picture to switch it back to a still.</p>' : ''}
        <p class="admin-step">3 · Pictures and chapters</p>
        ${needs ? unlockBox() : blocksEditor(cs.blocks, true, 'Upload your pictures. Add text to make a numbered chapter: its heading becomes the big statement, and its tags become the list beside it (e.g. Logo, Colour, Typography). Use ↑ ↓ to order.')}
        <details class="admin-more"><summary>Project details & more options <small>(Type, Category, Year · background · lock)</small></summary>
          ${needs ? '' : detailsEditor(cs)}
          <div class="admin-row2"><label class="admin-check"><input type="checkbox" data-sf="tight" ${cs.tight !== false ? 'checked' : ''}> No gaps between pictures (classic look only)</label>${bgField(cs)}</div>
          ${lockBox(cs, 'this case study')}
        </details>
      </div>` : ''}</article>`;
  }
  function categoryHTML(c, i){
    const open = openCat === i, needs = c.locked && c.enc && !Array.isArray(c.items), cases = c.layout === 'cases' || c.layout === 'books';
    const body = !open ? '' : `<div class="admin-project-body">
        <div class="admin-row2"><label>Section name<input data-cf="title" value="${esc(c.title || '')}"></label>
          <label>Page layout<select data-cf="layout">${LAYOUTS.map(l => `<option value="${l}" ${c.layout === l ? 'selected' : ''}>${esc(LAYOUT_LABELS[l])}</option>`).join('')}</select></label></div>
        ${needs ? unlockBox() : cases
          ? `<p class="admin-step">${c.layout === 'books' ? 'Your editorials' : 'Your case studies'}</p><p class="admin-hint">${c.layout === 'books' ? 'Each one opens as its own flip book. The FIRST picture is its cover, the rest are its pages (upload a PDF and every page is added for you).' : 'Each one opens as its own project page. Press Edit on one to fill it in.'}</p>${(c.items || []).map(caseHTML).join('')}<button type="button" class="admin-add-big" data-add-case>${c.layout === 'books' ? '+ Add an editorial' : '+ Add a case study'}</button>`
          : `<p class="admin-step">Your pictures</p>` + blocksEditor(c.items, true, c.layout === 'book' ? 'Book: the FIRST picture is the cover, then the pages follow in pairs. Upload a PDF and every page becomes a picture automatically. Use ↑ ↓ to order.' : 'Best at 1920 px wide, any height (PDFs are fine too). They are added in file-name order; use ↑ ↓ to change it.')}
        <details class="admin-more"><summary>More options <small>(intro text · card picture · questionnaire button · background · lock)</small></summary>
          <label>Short intro on its page (optional)<input data-cf="intro" value="${esc(c.intro || '')}"></label>
          <label>Questionnaire button on its page<select data-cf="brief">${[['', 'Automatic (from the section name)'], ['branding', 'Brand identity'], ['logo', 'Logo design'], ['editorial', 'Editorial / publication'], ['events', 'Event branding'], ['eventdesign', 'Event designs'], ['campaign', 'Campaign / social ads'], ['none', 'No button']].map(([v, l]) => `<option value="${v}" ${(c.brief || '') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          ${coverField(c.image, 'Card picture (floating card + gallery) — empty = its first picture')}
          <div class="admin-row2">${bgField(c)}
            ${c.layout === 'stack' ? `<label class="admin-check"><input type="checkbox" data-cf="tight" ${c.tight ? 'checked' : ''}> No gaps between pictures</label>` : ''}
            ${c.layout === 'grid2' || c.layout === 'grid3' ? `<label class="admin-check"><input type="checkbox" data-cf="tile" ${c.tile ? 'checked' : ''}> Show each picture on a soft tile (good for logos)</label>` : ''}</div>
          ${lockBox(c, 'this whole section')}
        </details>
      </div>`;
    return `<article class="admin-project${open ? ' is-open' : ''}" data-ci="${i}">${rowHead(i + 1, c.image || (cases ? ((c.items || []).map(s => s.cover || firstImg(s.blocks)).find(Boolean) || '') : firstImg(c.items)), c.title, c.locked, `<button type="button" data-cat-toggle>${open ? 'Close' : 'Edit'}</button>`)}${body}</article>`;
  }
  function renderCategories(){ listEl.innerHTML = categories.map(categoryHTML).join(''); renderShareLinks(); }
  // each section / case study gets its own link (same rules as the live site)
  const slugify = t => String(t || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'page';
  const uniqSlugs = (titles, reserved) => { const seen = new Set(reserved || []); return titles.map(t => { const b = slugify(t); let sl = b, n = 2; while (seen.has(sl)) sl = b + '-' + n++; seen.add(sl); return sl; }); };
  function renderShareLinks(){
    const box = $('#linksList'); if (!box) return;
    const base = location.href.replace(/[#?].*$/, '').replace(/[^/]*$/, ''), rows = [['Whole portfolio', base]], sec = uniqSlugs(categories.map(c => c.title), ['games']);
    categories.forEach((c, ci) => {
      rows.push([c.title || 'Section', base + '#/' + sec[ci], 0]);
      if ((c.layout === 'cases' || c.layout === 'books') && Array.isArray(c.items)) { const cs = uniqSlugs(c.items.map(x => x.title)); c.items.forEach((x, si) => rows.push([x.title || 'Case study', base + '#/' + sec[ci] + '/' + cs[si], 1])); }
    });
    if (((content || {}).games || {}).enabled !== false) rows.push(['Games', base + '#/games', 0]);
    box.innerHTML = rows.map(r => `<div class="admin-linkrow${r[2] ? ' sub' : ''}"><span>${esc(r[0])}</span><input readonly value="${esc(r[1])}"><button type="button" class="admin-upload-btn" data-copy-link>Copy</button></div>`).join('');
  }
  document.addEventListener('click', async e => {
    const b = e.target.closest && e.target.closest('[data-copy-link]'); if (!b) return;
    const v = b.parentElement.querySelector('input').value;
    try { await navigator.clipboard.writeText(v); } catch (err) { const i = b.parentElement.querySelector('input'); i.select(); document.execCommand('copy'); }
    const old = b.textContent; b.textContent = 'Copied ✓'; setTimeout(() => { b.textContent = old; }, 1400);
  });
  renderCategories(); showSampleBanner();

  // what an event happened inside: the section, maybe a case study in it, maybe a file/block in that
  function ctx(el){
    const catEl = el.closest('.admin-project'); if (!catEl) return null;
    const ci = Number(catEl.dataset.ci), cat = categories[ci], caseEl = el.closest('.admin-case');
    const si = caseEl ? Number(caseEl.dataset.si) : -1, cs = si >= 0 ? cat.items[si] : null;
    const owner = cs || cat, blockEl = el.closest('.admin-block');
    const arr = cs ? cs.blocks : cat.items;
    const bi = blockEl ? [...blockEl.parentElement.children].filter(x => x.classList.contains('admin-block')).indexOf(blockEl) : -1;
    return { ci, cat, si, cs, owner, arr, bi, catEl, caseEl, field: cs ? 'blocks' : 'items' };
  }
  const caseBlocksOnly = c => (c.cat.layout === 'cases' || c.cat.layout === 'books') && !c.cs;   // (a "cases" section has no direct files)

  listEl.addEventListener('input', e => {
    const c = ctx(e.target); if (!c) return; const t = e.target;
    if (t.dataset.bf !== undefined) {
      const b = c.arr[c.bi];
      if (t.dataset.bf === 'tagsText') b.tags = t.value.split(',').map(s => s.trim()).filter(Boolean); else b[t.dataset.bf] = t.value;
      return;
    }
    if (t.matches('[data-bgon]')) { const col = t.parentElement.querySelector('[data-bgcolor]'); col.disabled = !t.checked; c.owner.bg = t.checked ? col.value : ''; return; }
    if (t.matches('[data-bgcolor]')) { c.owner.bg = t.value; return; }
    if (t.matches('[data-lock-toggle]')) { c.owner.locked = t.checked; if (!t.checked) { delete c.owner.password; delete c.owner.enc; } renderCategories(); return; }
    if (t.dataset.lk) { c.owner[t.dataset.lk] = t.value; return; }
    if (t.matches('[data-cover-text]')) { if (c.cs) { c.cs.cover = t.value; delete c.cs.coverVideo; } else c.cat.image = t.value; return; }
    if (t.dataset.df && c.cs) { const di = Number(t.closest('[data-di]').dataset.di); c.cs.details[di][t.dataset.df] = t.value; return; }
    if (t.dataset.sf) { c.cs[t.dataset.sf] = t.type === 'checkbox' ? t.checked : t.value; if (t.dataset.sf === 'title') c.caseEl.querySelector('[data-title-label]').textContent = (t.value || 'Untitled') + (c.cs.locked ? ' 🔒' : ''); return; }
    if (t.dataset.cf === 'layout') {
      const old = c.cat.layout, neu = t.value, had = (c.cat.items || []).length;
      const grp = l => l === 'cases' || l === 'books';
      // one book → a shelf: the pages you already have become the first editorial (nothing is lost)
      if (old === 'book' && neu === 'books') {
        const pages = c.cat.items || [];
        c.cat.items = pages.length ? [{ id: 'ed-' + Date.now(), title: (c.cat.title || 'Editorial') + ' 1', cover: (pages.find(b => b.type === 'image') || {}).src || '', tagline: '', bg: '', tight: true, blocks: pages }] : [];
        c.cat.layout = neu; renderCategories(); return;
      }
      if (old === 'books' && neu === 'book' && (c.cat.items || []).length === 1) { c.cat.items = c.cat.items[0].blocks || []; c.cat.layout = neu; renderCategories(); return; }
      const incompatible = had && grp(neu) !== grp(old);
      if (incompatible && !confirm('Switching to or from a list of case studies / editorials clears what is in this section. Continue?')) { t.value = old; return; }
      if (incompatible) c.cat.items = [];
      c.cat.layout = neu; renderCategories(); return;
    }
    if (t.dataset.cf) {
      const f = t.dataset.cf; c.cat[f] = t.type === 'checkbox' ? t.checked : t.value;
      if (f === 'title') c.catEl.querySelector(':scope > .admin-project-head [data-title-label]').textContent = (t.value || 'Untitled') + (c.cat.locked ? ' 🔒' : '');
      if (f === 'layout') {
        if (t.value === 'cases' && !(c.cat.items || []).every(x => x.blocks)) c.cat.items = [];
        if (t.value !== 'cases' && (c.cat.items || []).some(x => x.blocks && !x.type)) c.cat.items = [];
        renderCategories();
      }
    }
  });
  listEl.addEventListener('change', async e => {
    if (e.target.matches('[data-keep-sound]')) { localStorage.setItem(VID_KEEP, e.target.checked ? '1' : '0'); return; }
    if (e.target.matches('[data-video-quality]')) { localStorage.setItem(VID_Q, e.target.value); return; }
    const c = ctx(e.target); if (!c) return; const t = e.target;
    if (t.matches('[data-cover-text]')) { renderCategories(); return; }
    if (t.matches('[data-cover-upload]') && t.files[0]) { const f0 = t.files[0]; let u = '';
      if (isVideoFile(f0)) {   // a video cover: the list shows its still frame, the case study page plays it
        let r = null; try { r = await prepareVideo(f0, m => setStatus('sectionsStatus', m)); } catch (err) { r = null; }
        if (!r || !r.poster) { alert('Could not read that video. Choose a JPG or PNG for the cover instead.'); return; }
        if (c.cs) { c.cs.cover = r.poster; c.cs.coverVideo = r.src; } else c.cat.image = r.poster;
        renderCategories(); return;
      }
      u = await readImageResized(f0, 1400);
      if (c.cs) { c.cs.cover = u; delete c.cs.coverVideo; } else c.cat.image = u; renderCategories(); return; }
    if (t.matches('[data-b-upload]') && t.files[0]) {
      const f = t.files[0], blk = c.arr[c.bi];
      if (isVideoFile(f)) { const r = await prepareVideo(f, m => setStatus('sectionsStatus', m)); Object.assign(blk, { src: r.src, poster: r.poster, w: r.w, h: r.h }); if (blk.type !== 'video') { blk.type = 'video'; blk.mode = blk.mode || 'loop'; } }
      else blk.src = f.type === 'application/pdf' ? await readFileAsDataURL(f) : await readImageResized(f, 1920);
      if (f.type === 'application/pdf') blk.type = 'pdf';
      renderCategories(); return;
    }
    if (t.matches('[data-bulk-upload]') && t.files.length) {
      const files = Array.from(t.files).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      setStatus('sectionsStatus', `Adding ${files.length} file${files.length > 1 ? 's' : ''}…`);
      const target = c.cs ? (c.cs.blocks = c.cs.blocks || []) : (c.cat.items = c.cat.items || []);
      const asBook = (!c.cs && c.cat.layout === 'book') || (c.cs && c.cat.layout === 'books');
      for (const f of files) {
        if (f.type === 'application/pdf' && asBook) {   // a PDF in a Book section becomes its pages, in order
          try { for (const src of await pdfToPages(f, (i, n) => setStatus('sectionsStatus', `Turning "${f.name}" into pages… ${i} of ${n}`))) target.push({ type: 'image', src }); }
          catch (err) { setStatus('sectionsStatus', 'Could not read that PDF here (it needs an internet connection the first time): ' + (err.message || err)); target.push({ type: 'pdf', src: await readFileAsDataURL(f) }); }
        }
        else if (f.type === 'application/pdf') target.push({ type: 'pdf', src: await readFileAsDataURL(f) });
        else if (isVideoFile(f)) { const r = await prepareVideo(f, m => setStatus('sectionsStatus', m)); target.push({ type: 'video', src: r.src, poster: r.poster, w: r.w, h: r.h, mode: 'loop', caption: '' }); }
        else target.push({ type: 'image', src: await readImageResized(f, 1920) });
      }
      setStatus('sectionsStatus', `Added ${files.length}. Reorder with the ↑ ↓ buttons, then Publish.`); renderCategories(); return;
    }
    if (t.dataset.bf === 'src') renderCategories();
  });
  // drag-to-reorder: the numbered strip above each list of pictures (mouse, pen and touch)
  let pd = null;
  const scrollParent = el => { for (let n = el.parentElement; n; n = n.parentElement) { const o = getComputedStyle(n).overflowY; if ((o === 'auto' || o === 'scroll') && n.scrollHeight > n.clientHeight + 2) return n; } return document.scrollingElement || document.documentElement; };
  listEl.addEventListener('pointerdown', e => {
    const th = e.target.closest && e.target.closest('.admin-rthumb'); if (!th || (e.pointerType === 'mouse' && e.button !== 0)) return;
    pd = { th, i: Number(th.dataset.ri), arr: ctx(th).arr, x0: e.clientX, y0: e.clientY, on: false, over: null, ghost: null, speed: 0, raf: 0, sc: scrollParent(th), id: e.pointerId };
    try { th.setPointerCapture(e.pointerId); } catch (err) {}
  });
  listEl.addEventListener('pointermove', e => {
    if (!pd || e.pointerId !== pd.id) return;
    if (!pd.on) {
      if (Math.hypot(e.clientX - pd.x0, e.clientY - pd.y0) < 6) return;
      pd.on = true; pd.th.classList.add('is-drag');
      const g = pd.th.cloneNode(true); g.classList.add('admin-rghost'); g.classList.remove('is-drag'); g.style.width = pd.th.offsetWidth + 'px'; document.body.appendChild(g); pd.ghost = g;
      const step = () => { if (!pd || !pd.on) return; if (pd.speed) pd.sc.scrollBy(0, pd.speed); pd.raf = requestAnimationFrame(step); }; pd.raf = requestAnimationFrame(step);
    }
    e.preventDefault();
    pd.ghost.style.transform = `translate(${e.clientX - pd.ghost.offsetWidth / 2}px,${e.clientY - pd.ghost.offsetHeight / 2}px) rotate(3deg)`;
    const el = document.elementFromPoint(e.clientX, e.clientY), over = el && el.closest ? el.closest('.admin-rthumb') : null;
    if (pd.over && pd.over !== over) pd.over.classList.remove('is-over');
    pd.over = over && over !== pd.th && ctx(over).arr === pd.arr ? over : null; if (pd.over) pd.over.classList.add('is-over');
    const box = pd.sc === document.scrollingElement || pd.sc === document.documentElement ? { top: 0, bottom: innerHeight } : pd.sc.getBoundingClientRect();
    pd.speed = e.clientY < box.top + 70 ? -16 : e.clientY > box.bottom - 70 ? 16 : 0;      // near the edge: the page scrolls for you
  });
  const endDrag = e => {
    if (!pd || e.pointerId !== pd.id) return;
    const d = pd; pd = null; cancelAnimationFrame(d.raf);
    if (d.ghost) d.ghost.remove(); d.th.classList.remove('is-drag'); if (d.over) d.over.classList.remove('is-over');
    if (e.type === 'pointerup' && d.on && d.over) {
      const to = Number(d.over.dataset.ri);
      if (to !== d.i) { const [moved] = d.arr.splice(d.i, 1); d.arr.splice(to, 0, moved); renderCategories(); }
    }
  };
  listEl.addEventListener('pointerup', endDrag); listEl.addEventListener('pointercancel', endDrag);

  listEl.addEventListener('click', async e => {
    const t = e.target, c = ctx(t); if (!c) return; let m;
    if (t.closest('[data-cat-toggle]')) { openCat = openCat === c.ci ? -1 : c.ci; openCase = -1; renderCategories(); return; }
    if (t.closest('[data-case-toggle]')) { openCase = openCase === c.si ? -1 : c.si; renderCategories(); return; }
    if (c.cs && t.closest('[data-d-add]')) { (c.cs.details = c.cs.details || []).push({ label: '', value: '' }); renderCategories(); return; }
    if (c.cs && t.closest('[data-d-std]')) { c.cs.details = STD_DETAILS.map(label => ({ label, value: '' })); renderCategories(); return; }
    if (c.cs && t.closest('[data-d-remove]')) { c.cs.details.splice(Number(t.closest('[data-di]').dataset.di), 1); renderCategories(); return; }
    if (c.cs && (m = t.closest('[data-d-move]'))) {
      const arr = c.cs.details, i = Number(m.closest('[data-di]').dataset.di), j = i + Number(m.dataset.dMove);
      if (j >= 0 && j < arr.length) { [arr[i], arr[j]] = [arr[j], arr[i]]; renderCategories(); } return;
    }
    if ((m = t.closest('[data-move]')) && !c.blockEl_) {
      const inCase = !!c.caseEl, list = inCase ? c.cat.items : categories, idx = inCase ? c.si : c.ci, j = idx + Number(m.dataset.move);
      if (j >= 0 && j < list.length) {
        [list[idx], list[j]] = [list[j], list[idx]];
        if (inCase) openCase = openCase === idx ? j : openCase === j ? idx : openCase; else openCat = openCat === idx ? j : openCat === j ? idx : openCat;
        renderCategories();
      }
      return;
    }
    if (t.closest('[data-remove]') && !t.closest('.admin-block')) {
      if (!confirm(`Remove "${(c.cs || c.cat).title}"?`)) return;
      if (c.cs) { c.cat.items.splice(c.si, 1); openCase = -1; } else { categories.splice(c.ci, 1); openCat = -1; }
      renderCategories(); return;
    }
    if (t.closest('[data-cover-btn]')) { t.closest('label').querySelector('[data-cover-upload]').click(); return; }
    if (t.closest('[data-b-upload-btn]')) { t.closest('.admin-block').querySelector('[data-b-upload]').click(); return; }
    if (t.closest('[data-set-cover]')) { const bl = c.arr[c.bi], src = bl.type === 'video' ? bl.poster : bl.src; if (!src) return; if (c.cs) { c.cs.cover = src; if (bl.type === 'video') c.cs.coverVideo = bl.src; else delete c.cs.coverVideo; } else c.cat.image = src; renderCategories(); return; }
    if ((m = t.closest('[data-b-move]'))) { const j = c.bi + Number(m.dataset.bMove); if (j >= 0 && j < c.arr.length) { [c.arr[c.bi], c.arr[j]] = [c.arr[j], c.arr[c.bi]]; renderCategories(); } return; }
    if (t.closest('.admin-block') && t.closest('[data-b-remove]')) { c.arr.splice(c.bi, 1); renderCategories(); return; }
    if ((m = t.closest('[data-add-block]'))) {
      const target = c.cs ? (c.cs.blocks = c.cs.blocks || []) : (c.cat.items = c.cat.items || []);
      const k = m.dataset.addBlock;
      target.push(k === 'video' ? { type: 'video', src: '', caption: '' } : k === 'quote' ? { type: 'quote', quote: '', name: '', role: '', link: '', linkText: '' } : { type: 'text', label: '', heading: '', body: '', tags: [] });
      renderCategories(); return;
    }
    if (t.closest('[data-add-case]')) {
      c.cat.items = c.cat.items || [];
      c.cat.items.push({ id: 'case-' + Date.now(), title: (c.cat.layout === 'books' ? 'Editorial ' : 'Case study ') + (c.cat.items.length + 1), cover: '', tagline: '', bg: '', tight: true, details: STD_DETAILS.map(label => ({ label, value: '' })), blocks: [] });
      openCase = c.cat.items.length - 1; renderCategories(); return;
    }
    if (t.closest('[data-unlock-btn]')) {
      const box = t.closest('.admin-lock-panel'), pw = box.querySelector('[data-unlock-pw]').value, st = box.querySelector('[data-unlock-status]');
      if (!(window.crypto && crypto.subtle)) { st.textContent = 'This browser cannot unlock here (needs https).'; return; }
      try {
        const d = await decryptJSON(c.owner.enc, pw);
        if (c.cs) { c.cs.blocks = d.blocks || []; if (Array.isArray(d.details)) c.cs.details = d.details; } else c.cat.items = (d.items || []).map((x, i) => (c.cat.layout === 'cases' || c.cat.layout === 'books') ? migrateCase(x, i) : x);
        c.owner.password = pw; delete c.owner.enc; renderCategories();
      } catch (err) { st.textContent = 'Wrong password'; }
    }
  });
  $('#addCategory').addEventListener('click', () => {
    categories.push({ id: 'cat-' + Date.now(), title: 'New section', layout: 'stack', image: '', intro: '', bg: '', tight: true, tile: false, items: [] });
    openCat = categories.length - 1; openCase = -1; renderCategories();
    listEl.lastElementChild?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
  $('#saveSections').addEventListener('click', () => saveDraft(CATEGORIES_KEY, categories, 'sectionsStatus'));
  $('#resetSections').addEventListener('click', () => {
    if (!confirm('Reset to the five starter sections? This clears your local draft.')) return;
    localStorage.removeItem(CATEGORIES_KEY); idb.del(CATEGORIES_KEY); categories = makeDefaultCategories(); openCat = -1; openCase = -1; renderCategories(); setStatus('sectionsStatus', 'Reset to the starter sections.');
  });

  /* ============================================================
     PUBLISH TAB — sends your edits to GitHub so every device sees them
     Writes site-data.json (text, colors, work) to the repo, and uploads any
     freshly added images/videos into assets/uploads/. The token is the real
     key: without it nobody can publish, and it never goes into the code.
  ============================================================ */
  const GH_KEY = 'ferricool-github-settings';
  const ghDefaults = { owner:'Helloutidex', repo:'portfolio-v1', branch:'main', token:'' };
  let gh = { ...ghDefaults };
  try { gh = { ...ghDefaults, ...(JSON.parse(localStorage.getItem(GH_KEY)) || {}) }; } catch (e) {}
  ['owner','repo','branch','token'].forEach(k => {
    const el = $('#gh-' + k); if (!el) return;
    el.value = gh[k] || '';
    el.addEventListener('input', () => { gh[k] = el.value.trim(); localStorage.setItem(GH_KEY, JSON.stringify(gh)); });
  });
  $('#ghForget')?.addEventListener('click', () => {
    gh.token = ''; localStorage.setItem(GH_KEY, JSON.stringify(gh)); const t = $('#gh-token'); if (t) t.value = '';
    setStatus('publishStatus', 'Token removed from this device.');
  });
  const b64 = str => btoa(unescape(encodeURIComponent(str)));
  async function ghApi(method, path, body){
    const url = `https://api.github.com/repos/${gh.owner}/${gh.repo}/contents/${path}` + (method === 'GET' ? `?ref=${encodeURIComponent(gh.branch)}` : '');
    const res = await fetch(url, {
      method,
      headers: { 'Authorization': `Bearer ${gh.token}`, 'Accept': 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    let data = null; try { data = await res.json(); } catch (e) {}
    if (!res.ok && !(method === 'GET' && res.status === 404)) {
      const msg = (data && data.message) || res.statusText;
      throw new Error(
        res.status === 401 ? 'GitHub rejected the token (401). Check it was pasted in full and has not expired.' :
        res.status === 403 ? `GitHub refused (403): ${msg}. The token needs "Contents: Read and write" on this repository.` :
        res.status === 404 ? 'Repository not found (404). Check the username and repository name, and that the token has access to this repository.' :
        res.status === 409 || res.status === 422 ? `GitHub could not save the file (${res.status}): ${msg}. Wait a few seconds and try again.` :
        `GitHub error ${res.status}: ${msg}`);
    }
    return { status: res.status, data };
  }
  const EXT = { 'image/jpeg':'jpg','image/jpg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','image/svg+xml':'svg','image/avif':'avif','video/mp4':'mp4','video/webm':'webm','video/quicktime':'mov','application/pdf':'pdf' };
  const uploadCache = new Map(); // data URL -> repo path, so the same file isn't uploaded twice in one session
  function collectDataUrls(v, found = new Set()){
    if (typeof v === 'string') { if (v.startsWith('data:')) found.add(v); }
    else if (Array.isArray(v)) v.forEach(x => collectDataUrls(x, found));
    else if (v && typeof v === 'object') Object.values(v).forEach(x => collectDataUrls(x, found));
    return found;
  }
  async function swapDataUrls(v, progress){
    if (typeof v === 'string' && v.startsWith('data:')) {
      if (uploadCache.has(v)) return uploadCache.get(v);
      const m = v.match(/^data:([^;,]+)(?:;[^,]*)?;base64,(.*)$/);
      if (!m) return v;
      const path = `assets/uploads/${Date.now().toString(36)}-${progress.n}.${EXT[m[1]] || 'bin'}`;
      progress.n++;
      setStatus('publishStatus', `Uploading file ${progress.n} of ${progress.total}…`);
      await ghApi('PUT', path, { message: `Upload ${path} from admin`, content: m[2], branch: gh.branch });
      uploadCache.set(v, path);
      return path;
    }
    if (Array.isArray(v)) { const out = []; for (const x of v) out.push(await swapDataUrls(x, progress)); return out; }
    if (v && typeof v === 'object') { const out = {}; for (const k of Object.keys(v)) { if (k === '__i') continue; out[k] = await swapDataUrls(v[k], progress); } return out; }
    return v;
  }
  $('#publishBtn')?.addEventListener('click', async () => {
    const btn = $('#publishBtn');
    if (!gh.token) { setStatus('publishStatus', 'Paste your GitHub token first — the steps are just below.'); return; }
    btn.disabled = true;
    try {
      setStatus('publishStatus', 'Preparing… keep this page open until it says "Published".');
      const lockedNodes = [];
      for (const c of categories) {
        if (c.locked && Array.isArray(c.items)) lockedNodes.push(c);
        if (c.layout === 'cases' || c.layout === 'books') for (const s of (c.items || [])) if (s.locked && Array.isArray(s.blocks)) lockedNodes.push(s);
      }
      for (const n of lockedNodes) if (String(n.password || '').length < 4) throw new Error(`"${n.title}" is locked but has no password yet — type one of at least 4 characters.`);
      if (lockedNodes.length && !(window.crypto && crypto.subtle)) throw new Error('This browser cannot lock work here (it needs https). Use the live admin page.');
      const payload = JSON.parse(JSON.stringify({ content, theme, categories }));
      const progress = { n: 0, total: [...collectDataUrls(payload)].filter(u => !uploadCache.has(u)).length };
      const clean = await swapDataUrls(payload, progress);
      clean.updatedAt = new Date().toISOString();
      // the files are on GitHub now: keep their new paths in the editor + draft, so a retry never re-uploads or loses them
      content = JSON.parse(JSON.stringify(clean.content)); theme = JSON.parse(JSON.stringify(clean.theme)); categories = JSON.parse(JSON.stringify(clean.categories));
      await saveDraft(CONTENT_STORAGE_KEY, content, null, true); await saveDraft(THEME_STORAGE_KEY, theme, null, true); await saveDraft(CATEGORIES_KEY, categories, null, true);
      // What goes online: locked sections / case studies are encrypted with their password; the password itself is never sent.
      const pubCase = async s => {
        const { password, ...rest } = s;
        if (s.locked && Array.isArray(s.blocks)) { const { blocks, details, ...pub } = rest; return { ...pub, locked: true, enc: await encryptJSON({ blocks, details: details || [] }, password) }; }
        if (s.locked && s.enc) { const { blocks, details, ...pub } = rest; return { ...pub, locked: true }; }
        const { enc, locked, lockNote, ...pub } = rest; return pub;
      };
      const published = { ...clean, categories: [] };
      for (const c of clean.categories) {
        const { password, ...rest } = c; let items = rest.items;
        if (Array.isArray(items) && (c.layout === 'cases' || c.layout === 'books')) { const out = []; for (const s of items) out.push(await pubCase(s)); items = out; }
        if (c.locked && Array.isArray(c.items)) { const { items: _drop, ...pub } = rest; published.categories.push({ ...pub, locked: true, enc: await encryptJSON({ items }, password) }); }
        else if (c.locked && c.enc) { const { items: _drop, ...pub } = rest; published.categories.push({ ...pub, locked: true }); }
        else { const { enc, locked, lockNote, ...pub } = rest; published.categories.push({ ...pub, items }); }
      }
      setStatus('publishStatus', 'Saving your changes to GitHub…');
      // save the page data; if GitHub is busy or the file just changed (e.g. a git push), fetch it again and retry
      let saved = false, lastErr = null;
      for (let attempt = 1; attempt <= 4 && !saved; attempt++) {
        try {
          const existing = await ghApi('GET', 'site-data.json');
          const sha = existing.status === 200 && existing.data ? existing.data.sha : undefined;
          await ghApi('PUT', 'site-data.json', { message: 'Publish site changes from admin', content: b64(JSON.stringify(published, null, 2)), branch: gh.branch, ...(sha ? { sha } : {}) });
          saved = true;
        } catch (e) { lastErr = e; setStatus('publishStatus', `Saving the page data… retrying (${attempt})`); await new Promise(r => setTimeout(r, 1500 * attempt)); }
      }
      if (!saved) throw new Error('your files were uploaded, but the page data could not be saved (' + (lastErr && lastErr.message || lastErr) + '). Nothing is lost — press Publish again.');
      try { localStorage.setItem(LAST_PUB_KEY, JSON.stringify(clean)); } catch (e) {}
      [CONTENT_STORAGE_KEY, THEME_STORAGE_KEY, CATEGORIES_KEY, LEGACY_PROJECTS_KEY].forEach(k => { try { localStorage.removeItem(k); } catch (e) {} idb.del(k); });
      setStatus('publishStatus', `Published at ${new Date().toLocaleTimeString()}. GitHub is rebuilding the site — it should be live on every device in about a minute (some phones can take up to 10).`);
    } catch (err) {
      setStatus('publishStatus', 'Could not publish: ' + (err && err.message ? err.message : err));
      console.error(err);
    } finally { btn.disabled = false; }
  });

  /* ---------- clean up: delete pictures you removed from the site ----------
     Every file in assets/uploads that nothing on the site uses any more (a post you deleted,
     a picture you replaced) is listed, and after you confirm it is deleted from GitHub,
     so deleted work is really gone — not just hidden. Locked work must be open in this
     editor first, so its pictures are never mistaken for unused ones. */
  $('#cleanupBtn')?.addEventListener('click', async () => {
    const btn = $('#cleanupBtn');
    if (!gh.token) { setStatus('cleanupStatus', 'Paste your GitHub token first (above).'); return; }
    const hidden = [];
    for (const c of categories) {
      if (c.locked && !Array.isArray(c.items)) hidden.push(c.title);
      if ((c.layout === 'cases' || c.layout === 'books') && Array.isArray(c.items)) for (const s of c.items) if (s.locked && !Array.isArray(s.blocks)) hidden.push(s.title);
    }
    if (hidden.length) { setStatus('cleanupStatus', `Open the locked work first (${hidden.join(', ')}) — Sections tab → unlock it — so its pictures are kept.`); return; }
    if (collectDataUrls({ content, theme, categories }).size) { setStatus('cleanupStatus', 'You have new uploads that are not published yet. Press Publish first, then clean up.'); return; }
    btn.disabled = true;
    try {
      setStatus('cleanupStatus', 'Checking which pictures are still in use…');
      const used = new Set(), walk = v => {
        if (typeof v === 'string') { (v.match(/assets\/uploads\/[^"'\s?#)]+/g) || []).forEach(p => used.add(p)); }
        else if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') Object.values(v).forEach(walk);
      };
      walk({ content, theme, categories });
      // also keep anything the published file still points to (e.g. edited on another device)
      try { const live = await ghApi('GET', 'site-data.json'); if (live.status === 200 && live.data && live.data.content) walk(decodeURIComponent(escape(atob(live.data.content.replace(/\n/g, ''))))); } catch (e) {}
      // the live site loads light JPG twins of a few heavy PNGs (see LIGHTER in script.js) — keep both
      const TWINS = { 'assets/uploads/mvybotwj-0.png': 'assets/uploads/mvybotwj-0.jpg', 'assets/uploads/mw3sn5ib-0.png': 'assets/uploads/mw3sn5ib-0.jpg', 'assets/uploads/mw3sn94h-1.png': 'assets/uploads/mw3sn94h-1.jpg' };
      Object.keys(TWINS).forEach(p => { if (used.has(p)) used.add(TWINS[p]); });
      const list = await ghApi('GET', 'assets/uploads');
      const files = Array.isArray(list.data) ? list.data.filter(f => f.type === 'file') : [];
      const unused = files.filter(f => !used.has(f.path));
      if (!unused.length) { setStatus('cleanupStatus', `All ${files.length} files in use — nothing to delete.`); return; }
      const names = unused.slice(0, 12).map(f => '• ' + f.name).join('\n') + (unused.length > 12 ? `\n…and ${unused.length - 12} more` : '');
      if (!confirm(`Delete ${unused.length} picture${unused.length > 1 ? 's' : ''} from GitHub that your site no longer uses?\n\n${names}\n\nThis removes them from the live site for good (GitHub keeps them in its history).`)) { setStatus('cleanupStatus', 'Nothing deleted.'); return; }
      let n = 0;
      for (const f of unused) {
        n++; setStatus('cleanupStatus', `Deleting ${n} of ${unused.length}…`);
        await ghApi('DELETE', f.path, { message: `Remove unused ${f.path} from admin`, sha: f.sha, branch: gh.branch });
      }
      setStatus('cleanupStatus', `Done — deleted ${unused.length} unused picture${unused.length > 1 ? 's' : ''}. Only the work on your site is left.`);
    } catch (err) {
      setStatus('cleanupStatus', 'Could not clean up: ' + (err && err.message ? err.message : err));
    } finally { btn.disabled = false; }
  });
} catch (err) {
  // If anything above throws, show it directly on the page — no DevTools needed
  // to see what broke. Always visible regardless of the lock screen's state.
  const banner = document.createElement('div');
  banner.style.cssText = 'position:fixed;inset:16px;z-index:99999;background:#fff;color:#900;border:2px solid #900;border-radius:12px;padding:20px;font:14px/1.5 monospace;overflow:auto;white-space:pre-wrap';
  banner.textContent = 'The admin page hit an error and stopped working:\n\n' + (err && err.stack ? err.stack : String(err)) + '\n\nScreenshot this whole box and send it over.';
  document.body.appendChild(banner);
  console.error(err);
}
})();

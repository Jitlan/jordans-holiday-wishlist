// Jordan's Holiday Wish List
// The secret code is never stored anywhere on this site. The list lives in
// wishlist.enc.js as AES-GCM ciphertext; the code is stretched with PBKDF2 into
// the decryption key. A wrong code simply fails to decrypt.
{
  const $ = (s) => document.querySelector(s);
  const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const normalize = (code) => code.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();

  // ---------- day / night ----------
  const isNightHour = () => { const h = new Date().getHours(); return h >= 17 || h < 7; };
  let override = null;
  const applyMode = () => {
    const night = override ?? isNightHour();
    document.body.classList.toggle('night', night);
    const btn = $('#mode');
    btn.setAttribute('aria-pressed', String(night));
    btn.querySelector('.label').textContent = night ? 'Day' : 'Night';
    btn.setAttribute('aria-label', night ? 'Switch to daytime' : 'Switch to night time');
  };
  $('#mode').addEventListener('click', () => {
    override = !document.body.classList.contains('night');
    applyMode();
  });
  applyMode();
  setInterval(() => { if (override === null) applyMode(); }, 60_000);

  // ---------- snow ----------
  const canvas = $('#snow');
  const ctx = canvas.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let flakes = [];
  let W = 0, H = 0;
  const makeFlake = (y) => ({
    x: Math.random() * W, y: y ?? Math.random() * H,
    r: 0.8 + Math.random() * 2.6, s: 0.35 + Math.random() * 1.0,
    d: Math.random() * Math.PI * 2, w: 0.004 + Math.random() * 0.012, a: 0.45 + Math.random() * 0.5,
  });
  const resize = () => {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.min(240, Math.round((W * H) / 8000));
    flakes = Array.from({ length: n }, () => makeFlake());
    if (still) draw();
  };
  const draw = () => {
    ctx.clearRect(0, 0, W, H);
    for (const f of flakes) {
      ctx.globalAlpha = f.a;
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
    }
  };
  const tick = () => {
    for (const f of flakes) {
      f.d += f.w; f.y += f.s * (0.6 + f.r / 3); f.x += Math.sin(f.d) * 0.5;
      if (f.y > H + 5) Object.assign(f, makeFlake(-5));
      if (f.x > W + 5) f.x = -5; else if (f.x < -5) f.x = W + 5;
    }
    draw();
    requestAnimationFrame(tick);
  };
  addEventListener('resize', resize);
  resize();
  if (!still) requestAnimationFrame(tick);

  // ---------- decrypt ----------
  async function decryptList(code) {
    const enc = window.WISHLIST;
    if (!enc) throw new Error('missing');
    const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(normalize(code)), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: b64(enc.salt), iterations: enc.iterations, hash: 'SHA-256' },
      material, { name: 'AES-GCM', length: 256 }, false, ['decrypt'],
    );
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(enc.iv) }, key, b64(enc.data));
    return JSON.parse(new TextDecoder().decode(plain));
  }

  // ---------- render ----------
  let list = null;
  let unlockedCode = ''; // kept in this tab's memory only, for the share message
  let sortBy = 'picks';
  const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : '');
  const safeImg = (u) => (/^(https?:\/\/|data:image\/(png|jpe?g|gif|webp|svg\+xml);)/i.test(u || '') ? u : '');
  const storeName = (g) => {
    if (g.store) return g.store;
    try { return new URL(g.link).hostname.replace(/^www\./, ''); } catch { return ''; }
  };
  const priceNum = (p) => { const n = parseFloat(String(p ?? '').replace(/[^0-9.]/g, '')); return Number.isFinite(n) ? n : Infinity; };
  const PLACEHOLDER = 'data:image/svg+xml;utf8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><rect width="400" height="300" fill="#1c4fae"/>' +
    '<rect x="130" y="120" width="140" height="110" rx="8" fill="#ffc933"/><rect x="118" y="96" width="164" height="34" rx="6" fill="#ffd659"/>' +
    '<rect x="190" y="96" width="20" height="134" fill="#0d2350"/><path d="M200 96c-30-40-62-20-40 0zM200 96c30-40 62-20 40 0z" fill="none" stroke="#0d2350" stroke-width="10"/></svg>');

  function render() {
    const items = [...(list.items || [])].map((g, i) => ({ ...g, _i: i }));
    if (sortBy === 'low') items.sort((a, b) => priceNum(a.price) - priceNum(b.price) || a._i - b._i);
    else items.sort((a, b) => (b.topPick === true) - (a.topPick === true) || a._i - b._i);

    $('#count').textContent = items.length === 1 ? '1 gift idea' : `${items.length} gift ideas`;
    $('#greeting').textContent = list.message || '';
    $('#gifts').innerHTML = items.length ? items.map((g) => {
      const link = safeUrl(g.link);
      const img = safeImg(g.image) || PLACEHOLDER;
      const store = storeName(g);
      const thumb = `<img src="${esc(img)}" alt="${esc(g.name)}" loading="lazy" referrerpolicy="no-referrer">`;
      return `<article class="gift">
        ${link ? `<a class="thumb${g.fit === 'contain' ? ' contain' : ''}" href="${esc(link)}" target="_blank" rel="noopener noreferrer" tabindex="-1">${thumb}</a>`
               : `<div class="thumb${g.fit === 'contain' ? ' contain' : ''}">${thumb}</div>`}
        ${g.topPick ? '<span class="pick">Top pick</span>' : ''}
        <div class="body">
          <h3>${esc(g.name)}</h3>
          <p class="meta">${g.price ? `<span class="price">${esc(g.price)}</span>` : ''}${store ? `<span>${esc(store)}</span>` : ''}</p>
          ${g.note ? `<p class="note">${esc(g.note)}</p>` : ''}
          ${link ? `<a class="buy" href="${esc(link)}" target="_blank" rel="noopener noreferrer">Get it${store ? ` at ${esc(store)}` : ''} <span aria-hidden="true">&rarr;</span></a>` : ''}
        </div>
      </article>`;
    }).join('') : '<p class="empty">The list is empty for now. Check back soon!</p>';

    for (const im of document.querySelectorAll('#gifts img')) {
      im.addEventListener('error', () => { if (im.src !== PLACEHOLDER) im.src = PLACEHOLDER; }, { once: true });
    }
  }

  for (const b of document.querySelectorAll('[data-sort]')) {
    b.addEventListener('click', () => {
      sortBy = b.dataset.sort;
      for (const o of document.querySelectorAll('[data-sort]')) o.setAttribute('aria-pressed', String(o === b));
      render();
    });
  }

  // ---------- lock / unlock ----------
  const form = $('#unlock');
  const msg = $('#msg');
  const go = $('#go');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = $('#code').value;
    if (!code.trim()) return;
    go.disabled = true; go.textContent = 'Unwrapping…'; msg.className = 'msg'; msg.textContent = '';
    try {
      list = await decryptList(code);
      unlockedCode = code.trim().replace(/\s+/g, ' ');
      msg.className = 'msg ok'; msg.textContent = 'You got it! Come on in.';
      render();
      $('#lock').hidden = true; $('#list').hidden = false;
      $('#code').value = '';
      scrollTo(0, 0);
      document.title = "Jordan's Holiday Wish List";
    } catch (err) {
      msg.textContent = err.message === 'missing'
        ? 'The wish list file is missing. Jordan needs to run the encrypt step.'
        : "Hmm, that's not the code. Try again!";
      form.classList.remove('shake'); void form.offsetWidth; form.classList.add('shake');
      $('#code').select();
    } finally {
      go.disabled = false; go.textContent = 'Unwrap the list';
    }
  });

  $('#relock').addEventListener('click', () => {
    list = null;
    unlockedCode = '';
    $('#shareMsg').value = '';
    $('#gifts').innerHTML = '';
    $('#list').hidden = true; $('#lock').hidden = false;
    msg.textContent = '';
    $('#code').focus();
  });

  // ---------- share ----------
  // The link comes from og:url once tools/set-url.mjs has set it, else from the address bar.
  const shareUrl = () => {
    const og = document.querySelector('meta[property="og:url"]')?.content || '';
    return /^https?:\/\//i.test(og) ? og : location.origin + location.pathname;
  };
  const shareText = (url) =>
    `I made a holiday wish list! Take a peek if you're looking for gift ideas:\n${url}\n\nIt's locked, so you'll need the secret code: ${unlockedCode}`;
  const dlg = $('#shareDlg');
  const status = $('#shareStatus');
  const flash = (t) => { status.textContent = t; clearTimeout(flash.t); flash.t = setTimeout(() => { status.textContent = ''; }, 3500); };
  async function copy(text, okMsg) {
    try { await navigator.clipboard.writeText(text); flash(okMsg); }
    catch {
      const ta = $('#shareMsg');
      if (ta.value !== text) { ta.value = text; }
      ta.focus(); ta.select();
      try { if (document.execCommand('copy')) { flash(okMsg); return; } } catch {}
      flash('Selected. Press Ctrl+C (or Cmd+C) to copy.');
    }
  }
  const openShare = () => {
    if (!unlockedCode) return;
    const url = shareUrl();
    $('#shareMsg').value = shareText(url);
    const a = $('#shareLink'); a.href = url; a.textContent = url;
    $('#nativeShare').hidden = !navigator.share;
    status.textContent = '';
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
  };
  $('#share').addEventListener('click', openShare);
  $('#share2').addEventListener('click', openShare);
  $('#copyMsg').addEventListener('click', () => copy($('#shareMsg').value, 'Message copied! Paste it into a text or email.'));
  $('#copyLink').addEventListener('click', () => copy(shareUrl(), 'Link copied!'));
  $('#nativeShare').addEventListener('click', async () => {
    try { await navigator.share({ title: "Jordan's Holiday Wish List", text: $('#shareMsg').value }); }
    catch (e) { if (e.name !== 'AbortError') copy($('#shareMsg').value, 'Sharing is not available here, so the message was copied instead.'); }
  });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
}

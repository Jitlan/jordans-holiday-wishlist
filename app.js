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
  // v2: the list is encrypted with one random key, which is locked separately under
  // Jordan's own code and the guest code. Whichever slot opens tells us the role.
  // "Remember me" keeps the key the code produces (never the code itself) in this
  // browser, so returning visitors skip the code. It can't be turned back into the code.
  const REMEMBER = 'wishlist-remember';
  const toB64 = (bytes) => btoa(String.fromCharCode(...bytes));
  const remembered = {
    read() { try { return JSON.parse(localStorage.getItem(REMEMBER) || 'null'); } catch { return null; } },
    save(bits) { try { localStorage.setItem(REMEMBER, JSON.stringify({ salt: window.WISHLIST.salt, iterations: window.WISHLIST.iterations, k: toB64(bits) })); } catch {} },
    forget() { try { localStorage.removeItem(REMEMBER); } catch {} },
  };

  async function keyFromCode(code) {
    const enc = window.WISHLIST;
    if (!enc) throw new Error('missing');
    const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(normalize(code)), 'PBKDF2', false, ['deriveBits']);
    return new Uint8Array(await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: b64(enc.salt), iterations: enc.iterations, hash: 'SHA-256' }, material, 256,
    ));
  }

  async function unlock(bits) {
    const enc = window.WISHLIST;
    if (!enc) throw new Error('missing');
    const kek = await crypto.subtle.importKey('raw', bits, 'AES-GCM', false, ['decrypt']);
    for (const slot of enc.slots || []) {
      let opened;
      try { opened = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(slot.iv) }, kek, b64(slot.ct)))); }
      catch { continue; }
      const key = await crypto.subtle.importKey('raw', b64(opened.k), 'AES-GCM', false, ['decrypt']);
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(enc.data.iv) }, key, b64(enc.data.ct));
      return { list: JSON.parse(new TextDecoder().decode(plain)), slot: opened };
    }
    throw new Error('wrong');
  }

  // ---------- claims ----------
  // Guests can claim a gift so nobody buys it twice. Gifts marked "repeat" can't be claimed.
  // Jordan's own code never loads claims, so gifts stay a surprise.
  const mem = new Map(); // fallback when the browser blocks saved data
  const store = {
    get(k) { try { const v = localStorage.getItem(k); if (v !== null) return v; } catch {} return mem.get(k) ?? null; },
    set(k, v) { mem.set(k, v); try { localStorage.setItem(k, v); } catch {} },
  };
  const claims = { mode: 'off', cfg: null, taken: new Map(), busy: new Set(), timer: 0 };
  const myToken = (() => {
    let t = store.get('wishlist-claim-token');
    if (!t || t.length < 16) {
      t = Array.from(crypto.getRandomValues(new Uint8Array(18)), (b) => b.toString(16).padStart(2, '0')).join('');
      store.set('wishlist-claim-token', t);
    }
    return t;
  })();

  async function rpc(fn, body) {
    const res = await fetch(`${claims.cfg.url}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { apikey: claims.cfg.key, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`claims ${res.status}`);
    return res.json();
  }
  const demoRead = () => { try { return JSON.parse(store.get('wishlist-demo-claims') || '{}'); } catch { return {}; } };

  async function loadClaims() {
    if (claims.mode === 'live') {
      const rows = await rpc('list_gift_claims', { p_token: myToken });
      claims.taken = new Map(rows.map((r) => [String(r.item_id), r.mine === true]));
    } else if (claims.mode === 'demo') {
      claims.taken = new Map(Object.entries(demoRead()).map(([id, t]) => [id, t === myToken]));
    }
  }
  async function refreshClaims(quiet) {
    if (claims.mode === 'off' || !list) return;
    try { await loadClaims(); setClaimNote(''); render(); }
    catch { if (!quiet) setClaimNote("Couldn't reach the claim list. Check your connection and try again."); }
  }
  async function setClaim(id, claim) {
    if (claims.busy.has(id)) return;
    claims.busy.add(id); render();
    try {
      if (claims.mode === 'live') {
        const ok = await rpc(claim ? 'claim_gift' : 'unclaim_gift', { p_item: id, p_token: myToken });
        if (!ok && claim) setClaimNote('Someone else just claimed that one.');
        else setClaimNote('');
      } else {
        const all = demoRead();
        if (claim && !all[id]) all[id] = myToken;
        if (!claim && all[id] === myToken) delete all[id];
        store.set('wishlist-demo-claims', JSON.stringify(all));
      }
      await loadClaims();
    } catch {
      setClaimNote("Couldn't save that. Check your connection and try again.");
    } finally {
      claims.busy.delete(id); render();
    }
  }
  function setClaimNote(t) { const n = $('#claimNote'); n.textContent = t; n.hidden = !t; }
  function startClaims(cfg) {
    claims.cfg = cfg && cfg.url && cfg.key ? cfg : null;
    claims.mode = claims.cfg ? 'live' : 'demo';
    claims.taken = new Map();
    $('#demoNote').hidden = claims.mode !== 'demo';
    refreshClaims();
    clearInterval(claims.timer);
    claims.timer = setInterval(() => { if (!document.hidden) refreshClaims(true); }, 30_000);
  }
  function stopClaims() {
    clearInterval(claims.timer);
    claims.mode = 'off'; claims.cfg = null; claims.taken = new Map();
    $('#demoNote').hidden = true; setClaimNote('');
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshClaims(true); });

  // ---------- render ----------
  let list = null;
  let role = '';
  let shareCode = ''; // kept in this tab's memory only, for the share message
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

  // 0 = open, 1 = mine, 2 = someone else's (guests only)
  const claimState = (g) => (role !== 'guest' || g.repeat || !claims.taken.has(g.id) ? 0 : claims.taken.get(g.id) ? 1 : 2);

  function render() {
    if (!list) return;
    const items = [...(list.items || [])].map((g, i) => ({ ...g, _i: i, _c: claimState(g) }));
    items.sort((a, b) => (a._c === 2) - (b._c === 2)
      || (sortBy === 'low' ? priceNum(a.price) - priceNum(b.price) : (b.topPick === true) - (a.topPick === true))
      || a._i - b._i);

    const n = items.length;
    const taken = items.filter((g) => g._c > 0).length;
    $('#count').textContent = (n === 1 ? '1 gift idea' : `${n} gift ideas`) + (taken ? ` · ${taken} claimed` : '');
    $('#greeting').textContent = list.message || '';
    $('#ownerNote').hidden = role !== 'owner';
    $('#gifts').innerHTML = n ? items.map((g) => {
      const link = safeUrl(g.link);
      const img = safeImg(g.image) || PLACEHOLDER;
      const shop = storeName(g);
      const id = esc(g.id || '');
      const busy = claims.busy.has(g.id);
      const thumb = `<img src="${esc(img)}" alt="${esc(g.name)}" loading="lazy" referrerpolicy="no-referrer">`;
      const fit = g.fit === 'contain' ? ' contain' : '';
      let ribbon = g.topPick ? '<span class="pick">Top pick</span>' : '';
      if (g._c === 1) ribbon = '<span class="pick mine">You claimed this</span>';
      if (g._c === 2) ribbon = '<span class="pick taken">Already claimed</span>';

      let action = '';
      if (role === 'guest' && g.repeat) {
        action = '<p class="repeat">Repeat gift: more than one is welcome, so no need to claim it.</p>';
      } else if (role === 'guest' && g.id) {
        if (g._c === 0) action = `<button type="button" class="claim" data-claim="${id}"${busy ? ' disabled' : ''}>${busy ? 'Claiming…' : 'Claim this gift'}</button>`;
        if (g._c === 1) action = `<p class="claimed-msg">It's yours to give. Others will see it's taken.</p><button type="button" class="claim undo" data-unclaim="${id}"${busy ? ' disabled' : ''}>${busy ? 'Releasing…' : 'Unclaim'}</button>`;
        if (g._c === 2) action = '<p class="claimed-msg">Someone already has this one covered.</p>';
      }
      const buy = link
        ? (g._c === 2
          ? `<a class="view" href="${esc(link)}" target="_blank" rel="noopener noreferrer">View it anyway</a>`
          : `<a class="buy" href="${esc(link)}" target="_blank" rel="noopener noreferrer">Get it <span aria-hidden="true">&rarr;</span><span class="sr"> at ${esc(shop || 'the store')}</span></a>`)
        : '';
      return `<article class="gift${g._c === 2 ? ' is-taken' : ''}${g._c === 1 ? ' is-mine' : ''}">
        ${link ? `<a class="thumb${fit}" href="${esc(link)}" target="_blank" rel="noopener noreferrer" tabindex="-1">${thumb}</a>`
               : `<div class="thumb${fit}">${thumb}</div>`}
        ${ribbon}
        <div class="body">
          <h3>${esc(g.name)}</h3>
          <p class="meta">${g.price ? `<span class="price">${esc(g.price)}</span>` : ''}${shop ? `<span>${esc(shop)}</span>` : ''}${role === 'guest' && g.repeat ? '<span class="tag-repeat">Repeat gift</span>' : ''}</p>
          ${g.note ? `<p class="note">${esc(g.note)}</p>` : ''}
          <div class="actions">${buy}${action}</div>
        </div>
      </article>`;
    }).join('') : '<p class="empty">The list is empty for now. Check back soon!</p>';

    for (const im of document.querySelectorAll('#gifts img')) {
      im.addEventListener('error', () => { if (im.src !== PLACEHOLDER) im.src = PLACEHOLDER; }, { once: true });
    }
  }

  $('#gifts').addEventListener('click', (e) => {
    const c = e.target.closest('[data-claim]');
    const u = e.target.closest('[data-unclaim]');
    if (c) setClaim(c.dataset.claim, true);
    if (u) setClaim(u.dataset.unclaim, false);
  });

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
      const bits = await keyFromCode(code);
      const opened = await unlock(bits);
      if ($('#remember').checked) remembered.save(bits); else remembered.forget();
      msg.className = 'msg ok'; msg.textContent = 'You got it! Come on in.';
      enter(opened, code.trim().replace(/\s+/g, ' '));
      $('#code').value = '';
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

  function enter(opened, typed) {
    list = opened.list;
    role = opened.slot.role === 'owner' ? 'owner' : 'guest';
    shareCode = opened.slot.guestCode || (role === 'guest' ? typed : '') || '';
    if (role === 'guest') startClaims(opened.slot.claims); else stopClaims();
    render();
    $('#relock').textContent = remembered.read() ? 'Lock and forget this device' : 'Lock the list';
    $('#lock').hidden = true; $('#list').hidden = false;
    scrollTo(0, 0);
  }

  // Returning visitor on a remembered device: open straight away.
  (async () => {
    const saved = remembered.read();
    const enc = window.WISHLIST;
    if (!saved || !enc) return;
    if (saved.salt !== enc.salt || saved.iterations !== enc.iterations) { remembered.forget(); return; }
    try { enter(await unlock(b64(saved.k)), ''); }
    catch { remembered.forget(); }
  })();

  $('#relock').addEventListener('click', () => {
    remembered.forget();
    list = null; role = ''; shareCode = '';
    stopClaims();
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
  const shareText = (url) => (role === 'owner'
    ? `I made a holiday wish list! Take a peek if you're looking for gift ideas. You can claim a gift there so nobody buys the same thing twice:\n${url}`
    : `Here's Jordan's holiday wish list. Claim a gift there so nobody buys the same thing twice:\n${url}`)
    + `\n\nIt's locked, so you'll need the secret code: ${shareCode}`;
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
    if (!shareCode) return;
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

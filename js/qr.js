/* QR codes des trésors, communs à l'app (js/hunt.js) et à la carte publique (carte/chasse.js).
   Une étiquette porte l'adresse de la carte publique, le numéro du trésor et son code : …/carte/#t=7-K7RMP.
   Créer : QR code version 4, correction Q (lisible avec un quart de l'étiquette abîmé).
   Lire : lecteur du navigateur s'il existe, sinon lib/jsqr (Safari). L'image de la caméra n'est ni gardée ni envoyée. */
const Qr = (() => {
  'use strict';
  const LINK = 'https://app.vigitrail.app/carte/#t=', FORM = /[#&?]t=(\d{1,3})-([A-Z0-9]{5})$/i;
  const LIB = new URL('../lib/jsqr/jsQR.js', document.currentScript.src).href;
  const link = t => `${LINK}${t.n}-${t.code}`;
  // Numéro et code d'une étiquette ; null si ce QR code n'en est pas une.
  const parse = text => { const m = FORM.exec(String(text).trim()); return m && { n: Number(m[1]), code: m[2].toUpperCase() }; };

  /* ---------- Créer ---------- */
  const SIZE = 33, DATA = 24, ECC = 26; // version 4-Q : deux blocs de 24 octets, chacun avec 26 octets de correction
  const EXP = [], LOG = [];
  for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x = x << 1 ^ (x & 128 ? 0x11d : 0); }
  const mul = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);
  const POLY = (() => { // coefficients après le premier, qui vaut 1
    let p = [1];
    for (let i = 0; i < ECC; i++) { const q = [...p, 0]; p.forEach((c, j) => { q[j + 1] ^= mul(c, EXP[i]); }); p = q; }
    return p.slice(1);
  })();
  function correction(block) {
    const r = Array(ECC).fill(0);
    block.forEach(b => { const k = b ^ r.shift(); r.push(0); POLY.forEach((c, i) => { r[i] ^= mul(c, k); }); });
    return r;
  }
  function codewords(text) {
    const bytes = [...new TextEncoder().encode(text)], bits = [];
    if (bytes.length > 2 * DATA - 2) throw new Error('Texte trop long pour ce QR code');
    const put = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push(v >> i & 1); };
    put(4, 4); put(bytes.length, 8);
    bytes.forEach(b => put(b, 8));
    put(0, 4);
    const out = [];
    for (let i = 0; i < bits.length; i += 8) out.push(bits.slice(i, i + 8).reduce((a, b) => a << 1 | b, 0));
    for (let pad = 0xec; out.length < 2 * DATA; pad ^= 0xec ^ 0x11) out.push(pad);
    const a = out.slice(0, DATA), b = out.slice(DATA), ea = correction(a), eb = correction(b);
    return [...a.flatMap((x, i) => [x, b[i]]), ...ea.flatMap((x, i) => [x, eb[i]])];
  }
  const MASKS = [(r, c) => (r + c) % 2, r => r % 2, (r, c) => c % 3, (r, c) => (r + c) % 3, (r, c) => ((r >> 1) + Math.floor(c / 3)) % 2, (r, c) => r * c % 2 + r * c % 3, (r, c) => (r * c % 2 + r * c % 3) % 2, (r, c) => ((r + c) % 2 + r * c % 3) % 2];
  function matrix(text) {
    const grid = () => Array.from({ length: SIZE }, () => Array(SIZE).fill(null)), base = grid(), dark = (g, r, c, v) => { if (r >= 0 && c >= 0 && r < SIZE && c < SIZE) g[r][c] = v; };
    [[0, 0], [0, SIZE - 7], [SIZE - 7, 0]].forEach(([y, x]) => { // trois grands repères
      for (let r = -1; r < 8; r++) for (let c = -1; c < 8; c++) { const d = Math.max(Math.abs(r - 3), Math.abs(c - 3)); dark(base, y + r, x + c, d < 4 && d !== 2); }
    });
    for (let r = -2; r < 3; r++) for (let c = -2; c < 3; c++) base[26 + r][26 + c] = Math.max(Math.abs(r), Math.abs(c)) !== 1; // petit repère
    for (let i = 8; i < SIZE - 8; i++) base[6][i] = base[i][6] = i % 2 === 0;
    const format = (g, mask) => {
      let v = 3 << 3 | mask, rest = v << 10; // 3 : correction Q
      for (let i = 14; i > 9; i--) if (rest >> i & 1) rest ^= 0x537 << (i - 10);
      v = (v << 10 | rest) ^ 0x5412;
      for (let i = 0; i < 15; i++) {
        const on = !!(v >> i & 1);
        if (i < 6) g[i][8] = on; else if (i < 8) g[i + 1][8] = on; else if (i === 8) g[8][7] = on; else g[8][14 - i] = on;
        if (i < 8) g[8][SIZE - 1 - i] = on; else g[SIZE - 15 + i][8] = on;
      }
      g[SIZE - 8][8] = true;
    };
    format(base, 0); // réserve la place
    const words = codewords(text), bit = i => (words[i >> 3] >> (7 - i % 8) & 1) === 1; // au-delà : bits de remplissage, à zéro
    const fill = mask => {
      const g = base.map(r => [...r]);
      let i = 0;
      for (let x = SIZE - 1, up = true; x > 0; x -= 2, up = !up) {
        if (x === 6) x--;
        for (let k = 0; k < SIZE; k++) for (const c of [x, x - 1]) { const r = up ? SIZE - 1 - k : k; if (base[r][c] === null) g[r][c] = bit(i++) !== (MASKS[mask](r, c) === 0); }
      }
      format(g, mask);
      return g;
    };
    // Le masque le plus régulier : c'est celui qui se lit le mieux.
    const cost = g => {
      let n = 0, on = 0;
      for (const get of [(a, b) => g[a][b], (a, b) => g[b][a]]) for (let a = 0; a < SIZE; a++) {
        let run = 0, line = '';
        for (let b = 0; b < SIZE; b++) { const v = get(a, b); run = b && v === get(a, b - 1) ? run + 1 : 1; if (run === 5) n += 3; else if (run > 5) n++; line += v ? 1 : 0; }
        for (let b = 0; b < SIZE - 10; b++) if (/^(10111010000|00001011101)/.test(line.slice(b, b + 11))) n += 40;
      }
      for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) { if (g[r][c]) on++; if (r && c && g[r][c] === g[r - 1][c] && g[r][c] === g[r][c - 1] && g[r][c] === g[r - 1][c - 1]) n += 3; }
      return n + 10 * Math.floor(Math.abs(on * 20 / SIZE / SIZE - 10));
    };
    return MASKS.map((_, i) => fill(i)).reduce((best, g) => { const c = cost(g); return !best || c < best.c ? { g, c } : best; }, null).g;
  }
  // Image du QR code, avec sa marge blanche obligatoire.
  function svg(text) {
    const d = matrix(text).flatMap((row, r) => row.map((v, c) => (v ? `M${c + 4} ${r + 4}h1v1h-1z` : ''))).join('');
    return `<svg class="qr" viewBox="0 0 ${SIZE + 8} ${SIZE + 8}" shape-rendering="crispEdges" role="img" aria-label="QR code"><path fill="#fff" d="M0 0h${SIZE + 8}v${SIZE + 8}H0z"/><path fill="#000" d="${d}"/></svg>`;
  }

  /* ---------- Lire ---------- */
  let loading = null, close = null;
  async function native() {
    try {
      if (!(await window.BarcodeDetector?.getSupportedFormats())?.includes('qr_code')) return null;
      const d = new BarcodeDetector({ formats: ['qr_code'] });
      return async cv => (await d.detect(cv))[0]?.rawValue || '';
    } catch (_) { return null; }
  }
  async function library() {
    loading = loading || new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = LIB; s.onload = resolve; s.onerror = () => { loading = null; s.remove(); reject(new Error('Lecteur non chargé')); };
      document.head.append(s);
    });
    await loading;
    return async (cv, ctx) => { const i = ctx.getImageData(0, 0, cv.width, cv.height); return window.jsQR(i.data, i.width, i.height, { inversionAttempts: 'dontInvert' })?.data || ''; };
  }
  const WHY = {
    NotAllowedError: 'La caméra est refusée. Autorisez-la dans les réglages du téléphone, puis réessayez.', NotFoundError: 'Aucune caméra trouvée sur cet appareil.',
    NotReadableError: 'La caméra est déjà utilisée par une autre app.', none: 'Ce navigateur ne donne pas accès à la caméra.',
  };
  /* Ouvre la caméra et attend une étiquette. accept(étiquette) renvoie un texte pour refuser et continuer à lire.
     Réponse : { n, code }, 'type' (taper le code) ou null (fermée). */
  function scan({ title, sub, type = false, accept = () => '' }) {
    close?.(null);
    return new Promise(resolve => {
      const back = document.activeElement, box = document.createElement('div');
      box.className = 'qr-scan';
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-modal', 'true');
      box.setAttribute('aria-label', title);
      box.innerHTML = `<video playsinline muted autoplay aria-hidden="true"></video><div class="qr-frame" aria-hidden="true"></div>
        <div class="qr-top"><h2></h2><p></p></div><div class="qr-msg" role="status" hidden></div>
        <div class="qr-low">${type ? '<button type="button" class="soft" data-qr="type">Taper le code</button>' : ''}<button type="button" data-qr="">Annuler</button></div>`;
      box.querySelector('h2').textContent = title;
      box.querySelector('p').textContent = sub;
      document.body.append(box);
      const video = box.querySelector('video'), msg = box.querySelector('.qr-msg');
      let stream = null, over = false, timer = 0;
      const say = text => { if (msg.textContent !== text) msg.textContent = text; msg.hidden = !text; };
      const done = v => {
        if (over) return;
        over = true; close = null;
        clearTimeout(timer);
        stream?.getTracks().forEach(t => t.stop());
        video.srcObject = null;
        document.removeEventListener('visibilitychange', away);
        window.removeEventListener('keydown', key, true);
        box.remove();
        back?.focus?.({ preventScroll: true });
        resolve(v);
      };
      const away = () => { if (document.hidden) done(null); }; // jamais de caméra allumée en arrière-plan
      const key = e => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(null); }
        if (e.key === 'Tab') { // le clavier reste dans la fenêtre
          const all = [...box.querySelectorAll('button')], i = all.indexOf(document.activeElement);
          e.preventDefault(); all[(i + (e.shiftKey ? -1 : 1) + all.length) % all.length].focus();
        }
      };
      close = done;
      box.addEventListener('click', e => { const b = e.target.closest('button'); if (b) done(b.dataset.qr || null); });
      document.addEventListener('visibilitychange', away);
      window.addEventListener('keydown', key, true);
      box.querySelector('.qr-low button:last-child').focus({ preventScroll: true });
      (async () => {
        try {
          if (!navigator.mediaDevices?.getUserMedia) throw { name: 'none' };
          const got = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } });
          if (over) { got.getTracks().forEach(t => t.stop()); return; } // fermée pendant la demande d'autorisation
          stream = got;
          video.srcObject = stream;
          await video.play().catch(() => {});
          let read = await native() || await library();
          const cv = document.createElement('canvas'), ctx = cv.getContext('2d', { willReadFrequently: true });
          cv.width = cv.height = 640;
          let bad = 0;
          const look = async () => {
            if (over) return;
            const w = video.videoWidth, h = video.videoHeight, side = Math.min(w, h);
            let text = '';
            if (side) {
              // Le carré lu est centré sur le cadre affiché ; la vidéo déborde de l'écran (object-fit: cover).
              const v = video.getBoundingClientRect(), f = box.querySelector('.qr-frame').getBoundingClientRect(), k = Math.max(v.width / w, v.height / h) || 1;
              const from = (size, frame, screen) => Math.min(size - side, Math.max(0, size / 2 + (frame - screen) / k - side / 2));
              ctx.drawImage(video, from(w, f.left + f.width / 2, v.left + v.width / 2), from(h, f.top + f.height / 2, v.top + v.height / 2), side, side, 0, 0, cv.width, cv.height);
              try { text = await read(cv, ctx); } catch (_) { read = await library().catch(() => read); } // lecteur du navigateur en panne
            }
            if (over) return;
            if (text) {
              const label = parse(text), no = label ? accept(label) : 'Ce QR code n\'est pas celui d\'un trésor.';
              if (!no) { navigator.vibrate?.(60); done(label); return; }
              say(no); bad = Date.now();
            } else if (bad && Date.now() - bad > 2500) { say(''); bad = 0; }
            timer = setTimeout(look, 120);
          };
          look();
        } catch (err) {
          if (over) return;
          stream?.getTracks().forEach(t => t.stop());
          box.classList.add('off');
          say((WHY[err?.name] || 'La caméra ne s\'ouvre pas. Réessayez.') + (type ? ' Vous pouvez aussi taper le code.' : ''));
        }
      })();
    });
  }
  return { link, parse, svg, scan, icon: '<svg viewBox="0 0 24 24" class="i" aria-hidden="true"><path d="M4 8V5.500A1.500 1.500 0 0 1 5.500 4H8M16 4h2.500A1.500 1.500 0 0 1 20 5.500V8M20 16v2.500a1.500 1.500 0 0 1-1.500 1.500H16M8 20H5.500A1.500 1.500 0 0 1 4 18.500V16M7.500 12h9"/></svg>' };
})();

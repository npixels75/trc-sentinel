/* Signaler un problème depuis la carte publique, sans compte.
   Un geste retient la position et l'heure ; la personne complète tout de suite ou plus tard, même sans réseau.
   Le signalement part dès que le réseau est là (send_report, supabase/schema.sql), puis un gestionnaire décide.
   Tout reste sur ce téléphone, sauf ce qui est envoyé : position du problème, heure, catégorie, photo, texte, et un numéro
   tiré au hasard, qui sert à suivre ses signalements et à en limiter le nombre. Il est créé au premier signalement. */
const Signal = (() => {
  'use strict';
  const KEY = 'myReports', LOCK = 'vigitrail-signalements';
  const NEAR = 300, SAME = 60, MAX_DAY = 10; // mètres, mètres, signalements en 24 heures : mêmes limites que dans la base
  const DAY = 864e5;
  const GOOD = 30, FAIR = 100, WAIT = 8000, LAST = 25000; // position prise tout de suite à 30 m près, à 100 m près après 8 secondes, plus rien après 25
  const PHOTO_MAX = 340000; // octets ; la base refuse plus de 350 ko

  const svg = d => `<svg viewBox="0 0 24 24" class="i" aria-hidden="true">${d}</svg>`;
  const KINDS = {
    'Arbre tombé': '<path d="M3 17.500 20 9M8 15l-3.500-4M11.500 13.200 10 8M15 11.500l3.500 4.500M3.500 20h17"/>',
    'Érosion': '<path d="M2 7h5c2 0 2 9 5 9s3-9 5-9h5M9 20h6"/>',
    'Boue': '<path d="M3 8c2-1.600 4-1.600 6 0s4 1.600 6 0 4-1.600 6 0M3 13c2-1.600 4-1.600 6 0s4 1.600 6 0 4-1.600 6 0M3 18c2-1.600 4-1.600 6 0s4 1.600 6 0 4-1.600 6 0"/>',
    'Balisage / panneau': '<path d="M12 3v18M12 5h6l2.500 2.500L18 10h-6M12 12H6l-2.500 2L6 16h6"/>',
    'Passerelle / structure': '<path d="M2 9h20M2 13h20M5 9v10M19 9v10M10 9v4M14 9v4"/>',
    'Autre': '<circle cx="6" cy="12" r="1.300"/><circle cx="12" cy="12" r="1.300"/><circle cx="18" cy="12" r="1.300"/>',
  };
  const PHOTO = svg('<path d="M4 8h3l1.500-2.500h7L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.200"/>');
  const STATES = {
    draft: ['À compléter', 'todo'], queued: ['Pas encore parti', 'late'], wait: ['À valider', 'late'], ok: ['Accepté', 'yes'],
    fixed: ['Réparé', 'done'], closed: ['Clos', ''], no: ['Refusé', ''],
  };
  const HOLDS = {
    limit: `Limite de ${MAX_DAY} signalements par jour atteinte. Celui-ci partira demain, à l'ouverture de la carte.`,
    closed: 'Les signalements sont suspendus pour le moment. Celui-ci partira à la reprise, à l\'ouverture de la carte.',
    pause: 'Maintenance en cours. Il partira ensuite, à l\'ouverture de la carte.',
    busy: 'L\'équipe a déjà beaucoup de signalements à traiter. Il partira plus tard, à l\'ouverture de la carte.',
  };

  let ui = null, data = { phone: '', list: [] }, on = false;
  let view = '', cur = null, photoUrl = '', sending = null, checkedAt = 0, search = 0, saved = Promise.resolve();
  const $ = s => document.querySelector(s);
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)));
  const byId = id => data.list.find(r => r.id === id);
  const title = r => r.category || 'Problème marqué';

  /* ---------- Stockage ---------- */
  const usable = v => ({ phone: typeof v?.phone === 'string' ? v.phone : '', list: (Array.isArray(v?.list) ? v.list : []).filter(r => r && STATES[r.st] && Number.isFinite(r.lat) && Number.isFinite(r.lng)) });
  // Un changement à la fois, sur la dernière version enregistrée : deux onglets ne s'effacent pas l'un l'autre.
  function change(fn) {
    const job = async () => {
      try { data = usable((await DB.meta(KEY)).value || data); } catch (_) { /* stockage interdit : la liste vit avec la page */ }
      fn(data);
      let kept = true;
      try { await DB.setMeta(KEY, { value: data }); } catch (err) { kept = false; console.warn('Signalement gardé en mémoire seulement', err); }
      if (cur) cur = byId(cur.id) || null;
      return kept;
    };
    saved = saved.then(() => (navigator.locks ? navigator.locks.request(LOCK, job) : job()));
    return saved;
  }
  const edit = (id, values) => change(d => { const r = d.list.find(x => x.id === id); if (r) Object.assign(r, values); });
  const drop = id => change(d => { d.list = d.list.filter(x => x.id !== id); });

  /* ---------- Marquer ---------- */
  function nearest(lat, lng) {
    let best = null;
    ui.trails().forEach(t => { const far = Geo.distToLine([lat, lng], t.coords); if (!best || far < best.far) best = { t, far }; });
    return best;
  }
  // Position du téléphone au moment du geste : la première assez précise.
  function locate() {
    const now = ui.gps();
    if (now.latlng && now.acc <= GOOD && Date.now() - now.ts < 6000) return Promise.resolve({ lat: now.latlng.lat, lng: now.latlng.lng, acc: now.acc });
    return new Promise((resolve, reject) => {
      let best = null, watch = null;
      const from = Date.now(), timer = setInterval(() => { const t = Date.now() - from; if (t > LAST || (t > WAIT && best?.acc <= FAIR)) end(); }, 500);
      const end = err => {
        clearInterval(timer);
        if (watch != null) navigator.geolocation.clearWatch(watch);
        if (best?.acc <= FAIR) resolve(best); else reject(err || { code: 3, acc: best?.acc });
      };
      watch = navigator.geolocation.watchPosition(p => {
        const { latitude: lat, longitude: lng, accuracy: acc } = p.coords;
        if (!best || acc < best.acc) best = { lat, lng, acc };
        if (acc <= GOOD) end();
      }, err => { if (err.code === 1 || !best) end(err); /* sinon, signal perdu un instant : il revient seul */ }, { enableHighAccuracy: true, maximumAge: 3000, timeout: 30000 });
    });
  }
  async function mark() {
    if (!ui.gpsReady()) return;
    const made = Date.now(), turn = ++search;
    ui.clear();
    show('search', `<h2 role="status">Recherche de la position…</h2><p>Gardez l'app ouverte quelques secondes.</p>
      <div class="pub-col"><button type="button" class="btn" data-sig="close">Annuler</button></div>`);
    let at;
    try { at = await locate(); } catch (err) {
      if (turn !== search) return;
      show('search', `<h2>${err.acc ? 'Position trop imprécise' : 'Position introuvable'}</h2><p>${err.code === 1 ? 'La localisation est refusée. Autorisez-la dans les réglages du navigateur, puis rechargez la page.'
        : err.acc ? `Le téléphone hésite sur ${ui.km(err.acc)}. Réessayez à découvert, et vérifiez que la position exacte est autorisée pour le navigateur.` : 'Réessayez à découvert.'}</p>
        <div class="pub-col"><button type="button" class="btn primary" data-sig="mark">Réessayer</button><button type="button" class="btn" data-sig="close">Fermer</button></div>`);
      return;
    }
    if (turn !== search) return; // annulé, ou un autre essai a commencé
    const near = nearest(at.lat, at.lng);
    if (!near || near.far > NEAR) {
      show('search', `<h2>Aucun sentier public ici</h2><p>${near ? `Le plus proche, <b>${ui.esc(near.t.name)}</b>, est à ${ui.km(near.far)}. ` : ''}Un signalement se fait sur place, à moins de ${NEAR} m d'un sentier de la carte.</p>
        <div class="pub-col"><button type="button" class="btn primary" data-sig="close">Fermer</button></div>`);
      return;
    }
    const r = { id: uuid(), made, lat: Geo.round6(at.lat), lng: Geo.round6(at.lng), acc: Math.round(at.acc), trail: near.t.id, trailName: near.t.name, category: '', note: '', photo: null, st: 'draft' };
    const kept = await change(d => { d.list.unshift(r); });
    ui.persist();
    navigator.vibrate?.(80);
    if (turn !== search) return;
    cur = byId(r.id);
    ui.show([r.lat, r.lng]);
    show('saved', `<h2>Position enregistrée <span aria-hidden="true">✓</span></h2><small class="pub-to">${ui.esc(where(r))} · précision ${ui.km(Math.max(r.acc, 1), true)}</small>
      <p>${kept ? 'Vous pouvez repartir. Complétez plus tard, au parking.' : 'Ce navigateur ne garde rien : complétez maintenant, avant de fermer la page.'}</p>
      <div class="pub-col"><button type="button" class="btn primary" data-sig="fill">Compléter maintenant</button><button type="button" class="btn" data-sig="close">Plus tard</button></div>
      <div class="pub-al red"><b>Quelqu'un est blessé ?</b>Appelez le <a href="tel:112">112</a>. Un signalement n'est pas un appel au secours.</div>`);
    paint();
  }
  const where = r => `${r.trailName} · ${ui.when(r.made)}`;

  /* ---------- Compléter ---------- */
  // Problème déjà sur la carte à moins de 60 m : de la même catégorie d'abord, sinon le plus proche.
  function known(r) {
    const all = ui.problems().map(p => ({ p, far: Geo.dist([p.lat, p.lng], [r.lat, r.lng]) })).filter(x => x.far <= SAME).sort((a, b) => a.far - b.far);
    return all.find(x => x.p.category === r.category) || all[0];
  }
  const knownHTML = r => {
    const k = known(r);
    return k ? `<div class="pub-al"><b>Déjà signalé ${k.far < 5 ? 'ici' : `à ${ui.km(k.far)}`} : « ${ui.esc(k.p.category === 'Autre' ? 'Problème' : k.p.category)} »</b>Est-ce le même ? <button type="button" class="pub-link" data-sig="same">Oui, c'est le même</button></div>` : '';
  };
  const photoHTML = r => (r.photo ? `<div class="sig-photo"><img src="${photoUrl}" alt="Votre photo"><button type="button" class="btn" data-sig="no-photo">Retirer la photo</button></div>`
    : `<label class="btn sig-add">${PHOTO} Ajouter une photo<input type="file" accept="image/*" data-sig-photo></label><p class="sig-hint">Facultatif, mais très utile à l'équipe. Évitez les visages et les plaques.</p>`);
  function setPhoto(r) {
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    photoUrl = r?.photo ? URL.createObjectURL(r.photo) : '';
  }
  function fill(r) {
    cur = r;
    setPhoto(r);
    show('fill', `<div class="pub-head"><div><h2>Quel problème ?</h2><small>${ui.esc(where(r))}</small></div>${ui.close('close')}</div>
      <div class="sig-kinds" role="group" aria-label="Catégorie">${Object.entries(KINDS).map(([k, d]) => `<button type="button" data-kind="${k}" aria-pressed="${r.category === k}">${svg(d)}<span>${k}</span></button>`).join('')}</div>
      <div id="sig-photo">${photoHTML(r)}</div>
      <div class="field"><label for="sig-note">Un mot de plus (facultatif)</label><input type="text" id="sig-note" maxlength="200" autocomplete="off" enterkeyhint="done" placeholder="Exemple : passage à pied possible" value="${ui.esc(r.note)}"></div>
      <div id="sig-same">${knownHTML(r)}</div>
      <p class="sig-hint">Sont envoyés : la position, l'heure, la catégorie, ce que vous ajoutez et un numéro tiré au hasard pour ce téléphone. Ni nom, ni e-mail.</p>
      <div class="pub-row"><button type="button" class="btn danger-text" data-sig="delete">Supprimer</button><button type="button" class="btn primary" data-sig="send">Envoyer</button></div>`, true);
  }
  async function smaller(file) {
    let out = null;
    for (const [side, quality] of [[1280, .72], [1024, .6], [800, .5]]) {
      out = await UI.compressImage(file, side, quality); // l'image est redessinée : la position et le modèle du téléphone qu'elle contenait disparaissent
      if (out.size <= PHOTO_MAX) return out;
    }
    throw new Error('Cette photo est trop lourde.');
  }
  async function addPhoto(input) {
    const file = input.files[0], id = cur?.id;
    input.value = '';
    if (!file || !id) return;
    try {
      const photo = await smaller(file);
      await edit(id, { photo });
      if (view !== 'fill' || cur?.id !== id) return;
      setPhoto(cur);
      $('#sig-photo').innerHTML = photoHTML(cur);
    } catch (err) { ui.toast(err.message, 'error'); }
  }
  const readNote = () => (view === 'fill' && $('#sig-note') ? { note: $('#sig-note').value.trim() } : {});
  async function ready() {
    await saved; // la catégorie touchée à l'instant
    const id = cur?.id;
    if (!id) return;
    if (!cur.category) { ui.toast('Choisissez d\'abord une catégorie.', 'error'); $('.sig-kinds button').focus(); return; }
    await edit(id, { ...readNote(), st: 'queued', hold: '' });
    hide();
    await flush();
    const r = byId(id);
    if (r?.st === 'wait') ui.toast('Signalement envoyé. Merci !');
    else if (r?.st === 'queued') ui.toast(HOLDS[r.hold] || 'Pas de réseau. Il partira dès que la carte sera ouverte avec du réseau.');
    else if (r?.st === 'no') ui.toast(`Signalement refusé : ${r.reason}.`, 'error');
  }

  /* ---------- Envoyer et suivre ---------- */
  const base64 = blob => new Promise((resolve, reject) => {
    const f = new FileReader();
    f.onload = () => resolve(String(f.result).split(',')[1] || '');
    f.onerror = () => reject(f.error);
    f.readAsDataURL(blob);
  });
  const today = () => data.list.filter(r => r.sentAt > Date.now() - DAY).length;
  function flush() {
    if (!sending) sending = push().catch(err => console.warn('Signalement en attente :', err.message)).finally(() => { sending = null; paint(); });
    return sending;
  }
  async function push() {
    if (!data.list.some(r => r.st === 'queued') || !navigator.onLine) return;
    if (!data.phone) await change(d => { d.phone = d.phone || uuid(); });
    for (const { id } of data.list.filter(r => r.st === 'queued').reverse()) { // le plus ancien d'abord
      const r = byId(id);
      if (r?.st !== 'queued') continue;
      if (today() >= MAX_DAY) { await edit(id, { hold: 'limit' }); continue; }
      const photo = r.photo ? await base64(r.photo).catch(() => '') : '';
      const got = await ui.rpc('send_report', { report: { id, phone: data.phone, made: r.made, lat: r.lat, lng: r.lng, acc: r.acc, category: r.category, note: r.note, ...(photo ? { photo } : {}) } }, 60000);
      if (got?.ok) await edit(id, { st: 'wait', sentAt: Date.now(), hold: '', photo: null }); // la photo n'est plus utile ici
      else if (HOLDS[got?.error]) { await edit(id, { hold: got.error }); return; } // les suivants auraient la même réponse
      else await edit(id, { st: 'no', photo: null, reason: got?.error === 'far' ? 'trop loin d\'un sentier public' : 'contenu refusé' });
    }
  }
  async function check(force = false) {
    const live = data.list.filter(r => r.st === 'wait' || r.st === 'ok');
    if (!live.length || !data.phone || !navigator.onLine || (!force && Date.now() - checkedAt < 60000)) return;
    checkedAt = Date.now();
    let got;
    try { got = await ui.rpc('report_status', { phone_: data.phone }); } catch (_) { return; }
    if (!Array.isArray(got)) return;
    const state = new Map(got.map(x => [x.id, x])), news = [];
    const next = r => {
      const x = state.get(r.id);
      if (x) return STATES[x.state] ? x.state : r.st;
      return r.sentAt < Date.now() - DAY ? 'closed' : r.st; // effacé de la base (sans réponse après 90 jours)
    };
    if (!live.some(r => next(r) !== r.st)) return;
    await change(d => d.list.filter(r => r.st === 'wait' || r.st === 'ok').forEach(r => {
      const st = next(r);
      if (st === r.st) return;
      Object.assign(r, { st, reason: String(state.get(r.id)?.reason || '').slice(0, 120), news: st !== 'closed' });
      if (r.news) news.push(r);
    }));
    if (news.length === 1) ui.toast(`${title(news[0])}, ${news[0].trailName} : ${STATES[news[0].st][0].toLowerCase()}.${news[0].st === 'no' ? '' : ' Merci !'}`);
    else if (news.length) ui.toast(`${news.length} réponses à vos signalements.`);
    paint();
    if (view === 'list') mine();
  }

  /* ---------- Mes signalements ---------- */
  const badge = r => `<span class="pub-b sig-${STATES[r.st][1] || 'none'}">${r.st === 'draft' ? 'Compléter' : STATES[r.st][0]}</span>`;
  function mine() {
    const rows = data.list.map(r => `<button type="button" class="pub-item" data-report="${ui.esc(r.id)}"><span><b>${ui.esc(title(r))}</b><small>${ui.esc(where(r))}${r.st === 'no' && r.reason ? `<br>Motif : ${ui.esc(r.reason)}` : ''}</small></span>${badge(r)}</button>`).join('');
    ui.clear();
    show('list', `<div class="pub-head"><div><h2>Mes signalements</h2><small>Gardés sur ce téléphone</small></div>${ui.close('close')}</div>
      ${rows ? `<div class="pub-g">${rows}</div>` : '<p class="pub-empty">Aucun signalement. Sur place, touchez « Marquer un problème ici ».</p>'}
      <p class="sig-hint">Cette liste se perd si vous effacez les données du navigateur ou changez de téléphone. Un signalement en attente part quand la carte est ouverte avec du réseau.</p>`, true);
    if (data.list.some(r => r.news)) change(d => d.list.forEach(r => { delete r.news; })).then(paint);
    check();
  }
  const TEXTS = {
    wait: 'Un gestionnaire de la région va le regarder.', ok: 'L\'équipe connaît ce problème. Il figure en bref sur la carte.',
    fixed: 'Le problème est réparé. Merci pour votre aide !', closed: 'L\'équipe a retiré ce signalement.', no: 'L\'équipe n\'a pas retenu ce signalement.',
  };
  function detail(r) {
    if (r.st === 'draft') { fill(r); return; }
    cur = r;
    show('detail', `<div class="pub-head"><div><h2>${ui.esc(title(r))}</h2><small>${ui.esc(where(r))}</small></div>${ui.close('list')}</div>
      <div class="pub-tags">${badge(r)}</div>
      <p>${r.st === 'queued' ? HOLDS[r.hold] || 'Il partira dès que la carte sera ouverte avec du réseau.' : TEXTS[r.st]}${r.st === 'no' && r.reason ? ` Motif : ${ui.esc(r.reason)}.` : ''}</p>${r.note ? `<p>« ${ui.esc(r.note)} »</p>` : ''}
      <div class="pub-col">${r.st === 'queued' ? '<button type="button" class="btn primary" data-sig="fill">Modifier</button>' : ''}<button type="button" class="btn" data-sig="where">Voir sur la carte</button>
        <button type="button" class="btn danger-text" data-sig="delete">${r.st === 'queued' ? 'Supprimer' : 'Retirer de ma liste'}</button></div>`);
  }
  async function remove() {
    const r = cur;
    if (!r) return;
    const mineOnly = r.st === 'draft' || r.st === 'queued';
    if (!(await ui.confirmBox(mineOnly ? 'Supprimer ce signalement ?' : 'Retirer de ma liste ?', mineOnly ? 'Il n\'a pas été envoyé : l\'équipe ne le verra pas.' : 'L\'équipe garde ce qui a été envoyé. Vous ne verrez plus sa réponse ici.', mineOnly ? 'Supprimer' : 'Retirer', true))) return;
    await drop(r.id);
    paint();
    if (data.list.length) mine(); else hide();
  }

  /* ---------- Affichage ---------- */
  function show(name, html, tall = false) {
    view = name;
    ui.sheet(html, tall);
    if (name !== 'search') $('#sheet').focus({ preventScroll: true });
  }
  function hide() {
    if (!view) return;
    search++;
    view = ''; cur = null;
    setPhoto(null);
    ui.hideSheet();
  }
  async function close() {
    if (view === 'fill' && cur) { await edit(cur.id, readNote()); if (cur?.note || cur?.category || cur?.photo) ui.toast('Gardé dans « Mes signalements ».'); }
    hide();
    paint();
  }
  function paint() {
    $('#btn-report').hidden = !on;
    document.body.classList.toggle('can-report', on);
    $('#menu [data-act="mine"]').hidden = !on && !data.list.length;
    const todo = data.list.filter(r => r.st === 'draft').length, news = data.list.filter(r => r.news).length;
    const chip = $('#btn-mine');
    chip.hidden = !todo && !news;
    chip.querySelector('b').textContent = [todo && `${todo} signalement${todo > 1 ? 's' : ''} à compléter`, news && `${news} réponse${news > 1 ? 's' : ''}`].filter(Boolean).join(' · ');
  }
  const ACTS = {
    mark, close, list: mine, send: ready, delete: remove, fill: () => cur && fill(cur),
    same: async () => { const r = cur; if (!r) return; await drop(r.id); hide(); paint(); ui.toast('Merci. L\'équipe connaît déjà ce problème.'); },
    where: () => { const r = cur; if (!r) return; hide(); ui.show([r.lat, r.lng], title(r)); },
    'no-photo': async () => { if (!cur) return; await edit(cur.id, { photo: null }); setPhoto(null); if (cur) $('#sig-photo').innerHTML = photoHTML(cur); },
  };
  async function init(o) {
    ui = o;
    const box = $('#sheet');
    $('#btn-report').addEventListener('click', mark);
    $('#btn-mine').addEventListener('click', mine);
    box.addEventListener('click', e => {
      if (!view) return;
      const b = e.target.closest('button');
      if (b?.dataset.sig) ACTS[b.dataset.sig]?.();
      else if (b?.dataset.report) { const r = byId(b.dataset.report); if (r) detail(r); }
      else if (b?.dataset.kind && cur) {
        cur.category = b.dataset.kind;
        box.querySelectorAll('[data-kind]').forEach(x => x.setAttribute('aria-pressed', x === b));
        $('#sig-same').innerHTML = knownHTML(cur);
        edit(cur.id, { category: b.dataset.kind });
      }
    });
    box.addEventListener('change', e => {
      if (e.target.matches('[data-sig-photo]')) addPhoto(e.target);
      else if (e.target.id === 'sig-note' && cur) edit(cur.id, readNote());
    });
    try { data = usable((await DB.meta(KEY)).value); } catch (_) { /* pas de stockage */ }
    const old = Date.now() - 365 * DAY;
    if (data.list.some(r => r.made < old)) await change(d => { d.list = d.list.filter(r => r.made >= old); });
    paint();
    const tick = () => { if (!document.hidden) flush().then(() => check()); };
    window.addEventListener('online', tick);
    document.addEventListener('visibilitychange', tick);
    setInterval(tick, 60000);
    tick();
  }
  return { init, mine, close, isOpen: () => !!view, leave: () => { if (view) { if (view === 'fill' && cur) edit(cur.id, readNote()); view = ''; cur = null; search++; setPhoto(null); } }, allow(v) { on = v; if (ui) paint(); } };
})();

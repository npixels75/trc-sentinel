/* Chasse aux trésors sur la carte publique, sans compte (l'équipe la prépare dans js/hunt.js).
   La page ne demande les chasses que si la carte dit qu'il y en a une. Les trésors n'arrivent qu'à l'heure du début.
   Une trouvaille est gardée sur ce téléphone et part dès que le réseau est là ; le premier envoi reçu gagne.
   Envoyés : le trésor, l'heure, le code de l'étiquette s'il y en a un, et un numéro tiré au hasard pour ce téléphone.
   La position sert ici à vérifier que l'on est sur place : elle n'est pas envoyée. */
const Chasse = (() => {
  'use strict';
  const FINDS = 'myFinds', CACHE = 'publicHunts', LOCK = 'vigitrail-tresors';
  const NEAR = 50, DAY = 864e5, OFTEN = 55000, SELDOM = 5 * 60000; // mètres ; millisecondes
  const svg = d => `<svg viewBox="0 0 24 24" class="i" aria-hidden="true">${d}</svg>`;
  const CHEST = svg('<path d="M4 11V9.500a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4V11M3.500 11h17v8h-17zM10 11v3.200h4V11"/>');
  const STATES = { queued: ['Pas encore parti', 'late'], ok: ['Trouvé', 'done'], free: ['Remis à trouver', ''], no: ['Refusé', ''] };
  const REFUSED = {
    taken: 'quelqu\'un l\'a trouvé avant vous', over: 'la chasse était finie', early: 'la chasse n\'a pas commencé', gone: 'l\'équipe a retiré ce trésor',
    limit: 'vous avez déjà trouvé le nombre de trésors permis par personne', code: 'le code n\'était pas le bon', bad: 'contenu refusé',
  };

  let ui = null, on = false, hunts = [], v = '', offset = 0, askedAt = 0, asking = false;
  let data = { phone: '', list: [], hidden: [] }, saved = Promise.resolve(), sending = null;
  let view = '', cur = '', search = 0, layer = null; // fenêtre ouverte, trésor affiché, recherche de position en cours
  const $ = s => document.querySelector(s);
  const now = () => Date.now() + offset; // heure de la base
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)));
  const plural = (n, one, many = one + 's') => `${n} ${n > 1 ? many : one}`;

  /* ---------- Chasses ---------- */
  const usable = h => h && typeof h.id === 'string' && Number.isFinite(h.start) && Number.isFinite(h.stop);
  const accept = list => (Array.isArray(list) ? list : []).filter(usable).map(h => ({ ...h, name: String(h.name || 'Chasse aux trésors'), where: String(h.where || ''), place: String(h.place || ''),
    treasures: (Array.isArray(h.treasures) ? h.treasures : []).filter(t => t && typeof t.id === 'string' && Number.isFinite(t.lat) && Number.isFinite(t.lng)) }));
  const stage = h => (now() < h.start ? 'soon' : now() <= h.stop ? 'on' : 'over');
  const RANK = { on: 0, soon: 1, over: 2 };
  const sorted = () => [...hunts].sort((a, b) => RANK[stage(a)] - RANK[stage(b)] || a.start - b.start);
  const hideKey = h => `${h.id}:${stage(h)}`; // masquée avant le début, elle revient quand elle commence
  const hidden = h => data.hidden.includes(hideKey(h));
  const huntOf = id => hunts.find(h => h.treasures.some(t => t.id === id));
  const treasure = id => huntOf(id)?.treasures.find(t => t.id === id);
  const foundCount = h => (h.treasures.length ? h.treasures.filter(t => t.found).length : h.found || 0);

  async function poll(force = false) {
    if (!on || asking || document.hidden || !navigator.onLine) return;
    const live = hunts.some(h => stage(h) === 'on' || (stage(h) === 'soon' && h.start - now() < 10 * 60000));
    const begun = hunts.some(h => stage(h) === 'on' && h.state === 'soon'); // elle vient de commencer : les trésors sont à demander
    if (!force && !begun && Date.now() - askedAt < (live ? OFTEN : SELDOM)) return;
    asking = true;
    const from = askedAt = Date.now();
    try {
      const got = await ui.rpc('public_hunts', { known: v || null });
      if (Number.isFinite(got?.now)) offset = Math.abs(got.now - Date.now()) > 3000 ? got.now - Date.now() : 0;
      if (Array.isArray(got?.list)) {
        hunts = accept(got.list);
        v = String(got.v || '');
        DB.setMeta(CACHE, { value: { v, list: hunts } }).catch(() => {});
        await given(from);
        paint();
        refreshView();
      }
    } catch (_) { /* la dernière liste reçue reste */ }
    asking = false;
    paint();
  }
  // L'équipe a remis à trouver un trésor que ce téléphone avait marqué.
  async function given(from) {
    const back = data.list.filter(f => f.st === 'ok' && f.okAt < from && treasure(f.id) && !treasure(f.id).found);
    if (!back.length) return;
    await change(d => d.list.forEach(f => { if (back.some(x => x.id === f.id)) f.st = 'free'; }));
    ui.toast(`${back.length > 1 ? 'Des trésors ont été remis' : `Trésor ${back[0].n} remis`} à trouver par l'équipe.`);
  }

  /* ---------- Trouvailles gardées ici ---------- */
  const clean = x => ({ phone: typeof x?.phone === 'string' ? x.phone : '', list: (Array.isArray(x?.list) ? x.list : []).filter(f => f && typeof f.id === 'string' && STATES[f.st]), hidden: Array.isArray(x?.hidden) ? x.hidden : [] });
  // Un changement à la fois, sur la dernière version enregistrée : deux onglets ne s'effacent pas l'un l'autre.
  function change(fn) {
    const job = async () => {
      try { data = clean((await DB.meta(FINDS)).value || data); } catch (_) { /* stockage interdit : la liste vit avec la page */ }
      fn(data);
      try { await DB.setMeta(FINDS, { value: data }); return true; } catch (_) { return false; }
    };
    saved = saved.then(() => (navigator.locks ? navigator.locks.request(LOCK, job) : job()));
    return saved;
  }
  const mineOf = id => data.list.find(f => f.id === id);
  const edit = (id, values) => change(d => { const f = d.list.find(x => x.id === id); if (f) Object.assign(f, values); });
  const drop = id => change(d => { d.list = d.list.filter(x => x.id !== id); });

  function flush() {
    if (!sending) sending = push().catch(() => { /* pas de réseau : elle partira plus tard */ }).finally(() => { sending = null; });
    return sending;
  }
  async function push() {
    if (!navigator.onLine) return;
    for (const { id } of data.list.filter(f => f.st === 'queued')) {
      const f = mineOf(id);
      if (f?.st !== 'queued') continue;
      const got = await ui.rpc('find_treasure', { find: { treasure: id, phone: data.phone, made: Math.round(f.made), ...(f.code ? { code: f.code } : {}) } }, 12000);
      if (got?.ok) {
        const t = treasure(id);
        if (t) t.found = true;
        await edit(id, { st: 'ok', lot: got.lot || '', okAt: Date.now(), hold: '' });
        if (!f.now) ui.toast(`Trésor ${f.n} : trouvaille envoyée. Bravo !`);
      } else if (got?.error === 'pause' || got?.error === 'wait') await edit(id, { hold: got.error });
      else {
        if (got?.error === 'taken' && treasure(id)) treasure(id).found = true;
        await edit(id, { st: 'no', why: REFUSED[got?.error] ? got.error : 'bad', left: got?.left });
        if (!f.now) ui.toast(`Trésor ${f.n} : ${REFUSED[got?.error] || REFUSED.bad}.`, 'error');
      }
      paint();
    }
  }

  /* ---------- Dates ---------- */
  const hour = ts => { const d = new Date(ts); return `${d.getHours()}\u00a0h${d.getMinutes() ? `\u00a0${String(d.getMinutes()).padStart(2, '0')}` : ''}`; };
  const dayOf = (ts, weekday = 'long') => new Date(ts).toLocaleDateString('fr-FR', { weekday, day: 'numeric', month: 'long' });
  const daysTo = ts => Math.round((new Date(ts).setHours(12, 0, 0, 0) - new Date(now()).setHours(12, 0, 0, 0)) / DAY);
  const near = ts => ({ 0: 'aujourd\'hui', 1: 'demain' })[daysTo(ts)] || '';
  const period = h => (new Date(h.start).toDateString() === new Date(h.stop).toDateString() ? `${near(h.start) || dayOf(h.start)}, ${hour(h.start)} à ${hour(h.stop)}` : `du ${dayOf(h.start)}, ${hour(h.start)}, au ${dayOf(h.stop)}, ${hour(h.stop)}`);
  const pillText = h => ({
    soon: near(h.start) ? `Chasse ${near(h.start)} à ${hour(h.start)}` : `Chasse le ${dayOf(h.start, 'short')}`,
    on: `Trouvés : ${foundCount(h)} sur ${h.total}`, over: 'Chasse terminée',
  })[stage(h)];

  /* ---------- Carte ---------- */
  function area(h) {
    const pts = [...ui.trails(h.region).flatMap(t => t.coords), ...h.treasures.map(t => [t.lat, t.lng])];
    if (!pts.length) return null;
    const c = L.latLngBounds(pts).getCenter(), at = [c.lat, c.lng];
    return { at, r: Math.max(...pts.map(p => Geo.dist(at, p))) + 120, pts };
  }
  const areas = new Map(); // le secteur ne change qu'avec la carte
  function draw() {
    if (!layer) layer = L.layerGroup().addTo(ui.map);
    layer.clearLayers();
    hunts.filter(h => stage(h) !== 'over' && !hidden(h)).forEach(h => {
      if (!areas.has(h.id)) areas.set(h.id, area(h));
      const a = areas.get(h.id);
      if (a) L.circle(a.at, { pane: 'shapes', radius: a.r, color: '#c98a0b', weight: 3, dashArray: '8 7', fillColor: '#f5b82e', fillOpacity: .1, interactive: false }).addTo(layer);
      if (stage(h) !== 'on') return;
      const far = ui.map.getZoom() < 13; // vus de loin, les noms se couvriraient
      h.treasures.forEach(t => L.marker([t.lat, t.lng], {
        icon: L.divIcon({ className: `tr${t.found ? ' ok' : ''}${t.id === cur ? ' sel' : ''}`, html: CHEST + (t.found ? `<em>✓${far ? '' : ' Trouvé'}</em>` : ''), iconSize: far ? [30, 30] : [38, 38] }),
        title: `Trésor ${t.n}${t.found ? ' : trouvé' : ''}`, alt: `Trésor ${t.n}`, zIndexOffset: t.id === cur ? 2000 : t.found ? 800 : 900,
      }).on('click', () => openTreasure(t.id)).addTo(layer));
    });
  }
  function paint() {
    hunts = hunts.filter(h => h.stop > now() - DAY);
    const h = sorted().find(x => !hidden(x)), pill = $('#btn-hunt');
    pill.hidden = !h;
    if (h) pill.querySelector('b').textContent = pillText(h);
    $('#menu [data-act="hunt"]').hidden = !hunts.length && !data.list.length;
    draw();
  }

  /* ---------- Fenêtres ---------- */
  const head = (title, sub, found = false) => `<div class="pub-head"><span class="ch-ic${found ? ' ok' : ''}">${CHEST}</span><div><h2>${title}</h2><small>${sub}</small></div>
    <button type="button" class="pub-x" data-ch="close" aria-label="Fermer">${svg('<path d="M6 6l12 12M18 6 6 18"/>')}</button></div>`;
  const row = (...b) => `<div class="pub-row">${b.filter(Boolean).join('')}</div>`;
  const btn = (act, text, main = false, off = false) => `<button type="button" class="btn${main ? ' primary' : ''}" data-ch="${act}" ${off ? 'disabled' : ''}>${text}</button>`;
  const bigBtn = (act, html) => `<button type="button" class="btn primary ch-big" data-ch="${act}">${html}</button>`; // avec des gants
  function show(name, html, id = '') {
    const moved = id !== cur;
    view = name;
    ui.sheet(html);
    if (name !== 'search') $('#sheet').focus({ preventScroll: true });
    cur = id;
    if (moved) draw();
  }
  function hide() {
    if (!view) return;
    leave();
    ui.hideSheet();
  }
  function leave() {
    if (!view) return;
    search++;
    view = '';
    const was = cur;
    cur = '';
    if (was) draw();
  }
  // Nouvelles reçues pendant qu'une fenêtre est ouverte ; jamais pendant la saisie d'un code.
  function refreshView() {
    if (view === 'treasure') openTreasure(cur, false);
    else if (view === 'hunt' && huntShown) info(hunts.find(h => h.id === huntShown));
  }

  const placeOf = f => { const h = hunts.find(x => x.id === f.hunt); return h ? h.place : f.place || ''; }; // où retirer le lot ; vide : l'objet est à la personne
  const findRow = f => `<button type="button" class="pub-item" data-find="${ui.esc(f.id)}"><span><b>Trésor ${f.n}${f.lot && placeOf(f) ? ` · lot ${ui.esc(f.lot)}` : ''}</b><small>${ui.esc(ui.when(f.made))}${f.st === 'no' ? `<br>${ui.esc(REFUSED[f.why] || REFUSED.bad)}` : ''}</small></span><span class="pub-b sig-${STATES[f.st][1] || 'none'}">${STATES[f.st][0]}</span></button>`;
  let huntShown = '';
  function info(h) {
    if (!h) { mine(); return; }
    huntShown = h.id;
    const s = stage(h), code = h.mode === 'code', finds = data.list.filter(f => f.hunt === h.id), others = sorted().filter(x => x.id !== h.id), n = foundCount(h);
    const step = (i, text) => `<li><i aria-hidden="true">${i}</i><span>${text}</span></li>`, place = h.place ? ` : ${ui.esc(h.place)}` : '';
    const rules = `<ul class="ch-rules">${step(1, s === 'soon' ? `<b>${plural(h.total, 'trésor')}</b> ${h.total > 1 ? 'apparaîtront' : 'apparaîtra'} sur cette carte à ${hour(h.start)}.` : `<b>${plural(Math.max(0, h.total - n), 'trésor')}</b> encore à trouver, sur ${h.total}.`)}
      ${step(2, code ? 'Trouvé ? Touchez le trésor, puis <b>scannez son étiquette</b>.' : 'Trouvé ? Touchez <b>« Je l\'ai trouvé »</b>, sur place.')}
      ${step(3, code && h.place ? `Vous recevez un <b>numéro de lot</b> à montrer${place}.` : '<b>Gardez l\'objet</b> : il est à vous.')}</ul>${h.perPhone ? `<p class="sig-hint">${plural(h.perPhone, 'trésor')} par personne au plus.</p>` : ''}
      <div class="pub-al"><b>Restez sur les sentiers ouverts</b>N'entrez jamais dans une zone fermée. Accident : appelez le <a href="tel:112">112</a>.</div>`;
    show('hunt', `${head(ui.esc(h.name), `${h.where ? ui.esc(h.where) + ' · ' : ''}${ui.esc(s === 'over' ? 'terminée' : period(h))}`, s === 'over')}
      ${s === 'over' ? `<p><b>${plural(n, 'trésor')} ${n > 1 ? 'trouvés' : 'trouvé'}</b> sur ${h.total}. Merci à tous !</p>${code && h.place && finds.some(f => f.st === 'ok') ? `<p>Retirez votre lot${place}.</p>` : ''}` : rules}
      ${finds.length ? `<h3 class="ch-h">Mes trésors</h3><div class="pub-g">${finds.map(findRow).join('')}</div>` : ''}
      ${others.length ? `<h3 class="ch-h">Autres chasses</h3><div class="pub-g">${others.map(x => `<button type="button" class="pub-item" data-hunt="${ui.esc(x.id)}"><span><b>${ui.esc(x.name)}</b><small>${ui.esc(x.where)} · ${ui.esc(pillText(x))}</small></span><span class="pub-go" aria-hidden="true">›</span></button>`).join('')}</div>` : ''}
      ${row(btn(hidden(h) ? 'unhide' : 'hide', hidden(h) ? 'Montrer à nouveau' : 'Ne plus afficher'), s === 'over' ? btn('close', 'Fermer', true) : btn('area', 'Voir le secteur', true))}`);
  }
  function mine() {
    huntShown = '';
    show('mine', `${head('Mes trésors', 'Gardés sur ce téléphone')}${data.list.length ? `<div class="pub-g ch-top">${data.list.map(findRow).join('')}</div>` : '<p class="pub-empty">Aucun trésor trouvé avec ce téléphone.</p>'}
      <p class="sig-hint">Cette liste se perd si vous effacez les données du navigateur ou changez de téléphone.</p>${row(btn('close', 'Fermer', true))}`);
  }

  // À quelle distance ? null : position inconnue ou trop vieille.
  function away(t) {
    const g = ui.gps();
    return g.latlng && Date.now() - g.ts < 30000 ? { d: Geo.dist([g.latlng.lat, g.latlng.lng], [t.lat, t.lng]), acc: g.acc } : null;
  }
  const reached = a => a.d - Math.min(a.acc, NEAR) <= NEAR;
  const farText = a => (a && !reached(a) ? `<div class="pub-al"><b>Vous êtes à ${ui.km(a.d, true)}</b>Le bouton « Je l'ai trouvé » s'allume à moins de ${NEAR} m.</div>` : '');
  function openTreasure(id, move = true) {
    const h = huntOf(id), t = h?.treasures.find(x => x.id === id), f = mineOf(id);
    if (!t) { if (view === 'treasure') hide(); return; }
    if (move) ui.clear();
    if (f && (f.st === 'ok' || f.st === 'queued')) { result(f); if (move) ui.center([t.lat, t.lng]); return; }
    const left = h.treasures.filter(x => !x.found).length, code = h.mode === 'code', a = away(t), hint = t.hint ? `<p><b>Indice :</b> « ${ui.esc(t.hint)} »</p>` : '';
    show('treasure', t.found ? `${head(`Trésor ${t.n}`, 'Déjà trouvé', true)}<p>${left ? `Il en reste <b>${left} à trouver</b>.` : 'Tous les trésors sont trouvés. Bravo à tous !'}</p>${row(btn('close', 'Fermer', !left), left && btn('nearest', 'Le plus proche', true))}`
      : `${head(`Trésor ${t.n}`, 'Pas encore trouvé')}${hint}${code ? `${bigBtn('scan', `${Qr.icon}Scanner le QR code`)}${row(btn('go', 'Y aller'), btn('code', 'Taper le code'))}`
        : `<div id="ch-far">${farText(a)}</div>${row(btn('go', 'Y aller'), btn('found', 'Je l\'ai trouvé', true, !!a && !reached(a)))}`}`, id);
    if (move) ui.center([t.lat, t.lng]);
  }
  function moved() { // la position a changé
    const f = view === 'result' && mineOf(cur), back = $('#ch-back');
    if (f && back) {
      const a = away(f), off = !!a && !reached(a);
      back.textContent = backText(off);
      $('#sheet [data-ch="putback"]').disabled = off;
      return;
    }
    const t = view === 'treasure' && treasure(cur), box = $('#ch-far');
    if (!t || !box) return;
    const a = away(t);
    box.innerHTML = farText(a);
    $('#sheet [data-ch="found"]').disabled = !!a && !reached(a);
  }
  function nearest() {
    const h = huntOf(cur), t = treasure(cur), g = ui.gps();
    if (!t) return;
    const from = g.latlng && Date.now() - g.ts < 60000 ? [g.latlng.lat, g.latlng.lng] : [t.lat, t.lng];
    const next = h.treasures.filter(x => !x.found).sort((a, b) => Geo.dist(from, [a.lat, a.lng]) - Geo.dist(from, [b.lat, b.lng]))[0];
    if (next) openTreasure(next.id);
  }

  /* ---------- Je l'ai trouvé ---------- */
  async function claim(t, code = '') {
    const h = huntOf(t.id);
    await change(d => {
      d.phone = d.phone || uuid();
      d.list = [{ id: t.id, n: t.n, lat: t.lat, lng: t.lng, hunt: h.id, mode: h.mode, place: h.place, stop: h.stop, made: now(), code, st: 'queued', now: true }, ...d.list.filter(x => x.id !== t.id)];
    });
    ui.persist();
    await sending; // un envoi déjà parti ne contient pas celui-ci
    await flush();
    const f = mineOf(t.id);
    if (!f) return null;
    await edit(t.id, { now: false });
    if (f.st === 'no' || f.hold === 'wait') await drop(t.id); // dit tout de suite à l'écran : inutile de le garder
    paint();
    if (f.st === 'ok') { navigator.vibrate?.([80, 60, 160]); poll(true); }
    return f;
  }
  // Vérifie que le téléphone est près de la cachette, sinon l'explique. t : { n, lat, lng } ; retry : geste à refaire.
  async function onSite(t, id, retry) {
    show('search', `<h2 role="status">Vérification de la position…</h2><p>Elle reste sur votre téléphone.</p><div class="pub-col">${btn('back', 'Annuler')}</div>`, id);
    const turn = ++search, no = (title, text) => { show('search', `<h2>${title}</h2><p>${text}</p><div class="pub-col">${btn(retry, 'Réessayer', true)}${btn('back', 'Retour')}</div>`, id); return false; };
    let at;
    try { at = await Signal.locate(); } catch (err) {
      if (turn !== search) return false;
      const why = Signal.lost(err);
      return no(why.title, why.text);
    }
    if (turn !== search) return false;
    const a = { d: Geo.dist([at.lat, at.lng], [t.lat, t.lng]), acc: at.acc };
    return reached(a) || no(`Vous êtes à ${ui.km(a.d, true)}`, `Approchez-vous à moins de ${NEAR} m du trésor ${t.n}, puis réessayez.`);
  }
  async function found() {
    const t = treasure(cur);
    if (!t || !ui.gpsReady() || !(await onSite(t, t.id, 'found'))) return;
    const turn = search, f = await claim(t);
    if (turn === search && f) result(f);
  }
  function result(f) {
    const sub = `Trésor ${f.n} · ${ui.esc(ui.when(f.made))}`, code = f.mode === 'code', [backHint, backBtn] = f.st === 'queued' || f.st === 'ok' ? backParts(f) : ['', ''];
    if (f.st === 'queued') {
      show('result', `${head('Trouvaille gardée', sub)}<div class="pub-al"><b>Pas encore envoyée</b>${f.hold === 'pause' ? 'Maintenance en cours. Elle partira ensuite, VigiTrail ouvert.' : 'Elle partira dès que le téléphone retrouve du réseau, VigiTrail ouvert.'} Si quelqu'un l'envoie avant, le trésor est à lui.</div>${backHint}${row(backBtn, btn('close', 'Voir la carte', true))}`, f.id);
    } else if (f.st === 'ok') {
      const place = placeOf(f);
      show('result', code && place ? `${head('Bravo !', sub)}<div class="ch-win"><small>Votre numéro de lot</small><b class="ch-lot">${ui.esc(f.lot)}</b><small>Montrez cet écran : ${ui.esc(place)}</small></div><p class="sig-hint">Ce numéro reste sur ce téléphone, dans ··· › Chasse aux trésors.</p>${row(btn('close', 'Voir la carte', true))}`
        : `${head('Bravo !', sub)}<div class="ch-win"><b>Le trésor est à vous</b><small>Gardez l'objet. Tout le monde voit maintenant « Trouvé » sur la carte.</small></div>${backHint}${row(backBtn, btn('close', 'Voir la carte', true))}`, f.id);
    } else {
      const t = treasure(f.id), left = huntOf(f.id)?.treasures.some(x => !x.found);
      const why = REFUSED[f.why] || REFUSED.bad;
      show('result', `${head(f.st === 'free' ? 'Remis à trouver' : f.why === 'taken' ? 'Déjà trouvé' : 'Trouvaille refusée', sub, true)}<p>${f.st === 'free' ? 'L\'équipe a remis ce trésor à trouver.' : `${why.charAt(0).toUpperCase() + why.slice(1)}.`}</p>${row(btn('close', 'Fermer', !(t && left)), t && left && btn('nearest', 'Le plus proche', true))}`, f.id);
    }
  }
  // « Remettre en jeu » : la personne n'en veut pas et replace l'objet. Sans code seulement, sur place, tant que la chasse dure.
  const playing = f => { const h = hunts.find(x => x.id === f.hunt); return !!h && stage(h) === 'on'; };
  const canPutBack = f => f.mode !== 'code' && playing(f);
  const backText = off => (off ? `« Remettre en jeu » s'allume à moins de ${NEAR} m de la cachette.` : 'Vous n\'en voulez pas ? Remettez l\'objet dans sa cachette, puis touchez « Remettre en jeu ».');
  function backParts(f) { // [explication, bouton]
    if (!canPutBack(f)) return ['', ''];
    const a = away(f), off = !!a && !reached(a);
    return [`<p class="sig-hint" id="ch-back">${backText(off)}</p>`, btn('putback', 'Remettre en jeu', false, off)];
  }
  async function putBack() {
    const f = mineOf(cur);
    if (!f || !ui.gpsReady() || !(await onSite(f, f.id, 'putback'))) return;
    show('search', `<h2>L'objet est-il dans sa cachette ?</h2><p>Le trésor ${f.n} redevient à trouver pour tout le monde. Remettez l'objet exactement là où il était, avec son étiquette.</p><div class="pub-col">${btn('undo', 'Oui, remettre en jeu', true)}${btn('back', 'Non, je le garde')}</div>`, f.id);
  }
  async function undo() {
    const id = cur, b = $('#sheet [data-ch="undo"]');
    if (b) b.disabled = true;
    await sending; // un envoi en route se termine d'abord : on sait alors si la base a la trouvaille
    const f = mineOf(id);
    if (!f) return;
    if (f.st === 'ok') {
      let done;
      try { done = await ui.rpc('undo_find', { treasure_: f.id, phone_: data.phone }); } catch (_) { if (b) b.disabled = false; ui.toast('Il faut du réseau pour remettre ce trésor en jeu. Réessayez.', 'error'); return; }
      if (!done) { ui.toast('Impossible : la chasse est finie, en pause, ou l\'équipe a déjà confirmé ce trésor.', 'error'); result(f); return; }
      const t = treasure(f.id);
      if (t) t.found = false;
    }
    await drop(f.id);
    paint();
    ui.toast(`Trésor ${f.n} remis en jeu. Merci !`);
    if (treasure(f.id)) openTreasure(f.id, false); else hide();
  }

  /* ---------- Avec QR code ---------- */
  let label = null; // étiquette lue, celle d'un autre trésor
  async function scan() {
    const t = treasure(cur);
    if (!t) return;
    view = 'scan'; // la fenêtre du trésor ne se redessine pas sous la caméra
    const turn = ++search, got = await Qr.scan({ title: `Trésor ${t.n}`, sub: 'Visez le QR code de l\'étiquette', type: true });
    if (turn !== search) return;
    if (got === 'type') codeForm(t);
    else if (!got) openTreasure(t.id, false);
    else if (got.n === t.n) sendLabel(t, got.code);
    else otherLabel(t, got);
  }
  function otherLabel(t, got) {
    const o = huntOf(t.id)?.treasures.find(x => x.n === got.n), f = o && mineOf(o.id), mine = f && (f.st === 'ok' || f.st === 'queued'), free = o && !o.found && !mine;
    label = free ? { id: o.id, code: got.code } : null;
    const text = free ? 'Vous avez trouvé un autre trésor de la chasse. Voulez-vous le marquer ?' : !o ? 'Il n\'est pas dans cette chasse.' : mine ? 'Vous l\'avez déjà marqué.' : 'Quelqu\'un l\'a trouvé avant vous.';
    show('label', `${head('Ce n\'est pas le bon QR code', `Vous cherchez le trésor ${t.n}`)}<div class="pub-al"><b>Étiquette du trésor ${got.n}</b>${text}</div>
      ${free ? bigBtn('other', `Marquer le trésor ${o.n}`) + row(btn('back', 'Retour'), btn('scan', 'Scanner à nouveau')) : bigBtn('scan', `${Qr.icon}Scanner à nouveau`) + row(btn('back', 'Retour'))}`, t.id);
  }
  async function sendLabel(t, code) {
    show('search', `<h2 role="status">Envoi de la trouvaille…</h2><p>Trésor ${t.n}. Sans réseau, elle est gardée et partira plus tard.</p>`, t.id);
    const turn = ++search, f = await claim(t, code);
    if (turn !== search || !f) return;
    const no = (title, text) => show('label', `${head(title, `Trésor ${t.n}`)}<div class="pub-al red">${text}</div>${bigBtn('scan', `${Qr.icon}Scanner à nouveau`)}${row(btn('back', 'Retour'))}`, t.id);
    if (f.hold === 'wait') no('Trop d\'essais', 'Attendez 10 minutes, puis scannez à nouveau.');
    else if (f.st === 'no' && f.why === 'code') no('Étiquette refusée', 'Elle porte le même numéro, mais vient d\'une autre chasse.');
    else { if (treasure(t.id)) ui.center([t.lat, t.lng]); result(f); }
  }
  // En secours : étiquette abîmée ou caméra refusée.
  function codeForm(t, value = '', error = '') {
    show('code', `${head(`Trésor ${t.n}`, 'Tapez le code écrit sous le QR code')}<div class="field"><label for="ch-code">Code, 5 signes</label><input type="text" id="ch-code" class="ch-code" maxlength="7" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" enterkeyhint="done" value="${ui.esc(value)}"></div>
      <div id="ch-err" role="alert">${error}</div>
      <p class="sig-hint">Sont envoyés : le code, l'heure et un numéro tiré au hasard pour ce téléphone. Ni nom, ni e-mail, ni position. ${UI.privacyLink()}</p>${row(btn('back', 'Retour'), btn('send', 'Valider', true))}`, t.id);
    $('#ch-code').focus();
    if (value) $('#ch-code').select();
  }
  async function sendCode() {
    const t = treasure(cur), input = $('#ch-code');
    if (!t || !input) return;
    const code = input.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 5) { $('#ch-err').innerHTML = '<div class="pub-al red">Le code a 5 signes.</div>'; input.focus(); return; }
    const b = $('#sheet [data-ch="send"]'), turn = ++search;
    b.disabled = true;
    const f = await claim(t, code);
    if (turn !== search || !f) return;
    const alert = (title, text) => `<div class="pub-al red"><b>${title}</b>${text}</div>`;
    if (f.hold === 'wait') codeForm(t, code, alert('Trop d\'essais', 'Attendez 10 minutes, puis relisez l\'étiquette.'));
    else if (f.st === 'no' && f.why === 'code') codeForm(t, code, alert('Ce n\'est pas le bon code', `Relisez l'étiquette. ${f.left ? `Il reste ${plural(f.left, 'essai')} avant une pause de 10 minutes.` : 'Attendez 10 minutes avant de réessayer.'}`));
    else result(f);
  }

  const ACTS = {
    close: hide, found, putback: putBack, undo, nearest, scan, send: sendCode,
    other: () => { const t = label && treasure(label.id); if (t) sendLabel(t, label.code); },
    back: () => { const id = cur, f = mineOf(id); search++; if (treasure(id)) openTreasure(id, false); else if (f) result(f); else hide(); }, // la chasse a pu finir entre-temps
    code: () => { const t = treasure(cur); if (t) codeForm(t); },
    go: () => { const t = treasure(cur); if (t) ui.go([t.lat, t.lng]); },
    hide: async () => { const h = hunts.find(x => x.id === huntShown); if (!h) return; await change(d => { d.hidden = [...d.hidden.slice(-30), hideKey(h)]; }); hide(); paint(); ui.toast('Masquée. Elle reste dans le menu ···.'); },
    unhide: async () => { const h = hunts.find(x => x.id === huntShown); if (!h) return; await change(d => { d.hidden = d.hidden.filter(k => !k.startsWith(h.id + ':')); }); paint(); info(h); },
    area: () => { const h = hunts.find(x => x.id === huntShown); hide(); const a = h && area(h); if (a) ui.fit(a.pts); else ui.toast('Le secteur n\'est pas encore sur la carte.'); },
  };
  function openMain() { ui.clear(); info(sorted().find(h => !hidden(h)) || sorted()[0]); }

  async function init(o) {
    ui = o;
    const box = $('#sheet');
    $('#btn-hunt').addEventListener('click', openMain);
    box.addEventListener('click', e => {
      if (!view) return;
      const b = e.target.closest('button');
      if (b?.dataset.ch) ACTS[b.dataset.ch]?.();
      else if (b?.dataset.hunt) info(hunts.find(h => h.id === b.dataset.hunt));
      else if (b?.dataset.find) { const f = mineOf(b.dataset.find); if (f) { result(f); ui.center([f.lat, f.lng]); } }
    });
    box.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'ch-code') { e.preventDefault(); sendCode(); } });
    let zoom = 0;
    ui.map.on('zoomend', () => { const z = ui.map.getZoom() < 13; if (z !== zoom && hunts.length) { zoom = z; draw(); } });
    try {
      data = clean((await DB.meta(FINDS)).value);
      const old = (await DB.meta(CACHE)).value;
      if (old && !v) { hunts = accept(old.list); v = String(old.v || ''); }
    } catch (_) { /* pas de stockage */ }
    if (data.list.some(f => f.made < Date.now() - 60 * DAY)) await change(d => { d.list = d.list.filter(f => f.made >= Date.now() - 60 * DAY); if (!d.list.length) d.phone = ''; });
    paint();
    const tick = () => { if (!document.hidden) flush().then(() => poll()).then(paint); };
    window.addEventListener('online', () => { askedAt = 0; tick(); });
    document.addEventListener('visibilitychange', tick);
    setInterval(tick, 15000);
    tick();
  }
  return {
    init, moved, leave, open: openMain, close: hide, isOpen: () => !!view, any: () => hunts.length > 0 || data.list.length > 0,
    // flag : la carte publique annonce une chasse. Appelée à chaque nouvelle carte.
    allow(flag) {
      const start = flag && !on;
      on = flag;
      areas.clear();
      if (!flag) { hunts = []; v = ''; DB.setMeta(CACHE, { value: null }).catch(() => {}); }
      if (ui) { paint(); if (start) poll(true); }
    },
  };
})();

/* Position des équipiers : ⋯ › Équipiers. Chacun partage la sienne s'il le veut, pour la durée choisie.
   La base garde une seule position par personne, effacée à la fin (supabase/schema.sql, « Position des équipiers »). Les positions des
   autres restent en mémoire, jamais sur l'appareil. Envoi et réception seulement app affichée : un téléphone verrouillé ne dit plus rien,
   les autres voient alors la dernière position avec son heure.
   Meta « partage » : value { share, uid, started, until (vide : sans fin), asked (dernier accord), begun (connu de la base) },
   gone : dernier partage arrêté ici, told : la base l'a effacé, ready : la base connaît cette fonction. */
const Crew = (() => {
  'use strict';
  const KEY = 'partage', TICK = 5000, EVERY = 30000, CALM = 60000, OLD = 15 * 60000, DAY = 864e5;
  const GOOD = 50, WAIT = 10000, WORST = 1000; // mètres : bonne précision, attendue au départ ; au-delà du pire, rien n'est envoyé
  const COLORS = ['#7c3aed', '#c2410c', '#0f766e', '#be185d', '#4338ca', '#15803d', '#b91c1c', '#0e7490', '#92400e'];
  let ui = null, me = null, gone = null, told = true, ready = false;
  let people = [], mine = null, readAt = 0, triedAt = 0, retryAt = 0;
  let fix = null, sentAt = 0, pushAt = 0, trouble = '', watchId = null, watchAt = 0, begunAt = 0, asking = false, later = 0;
  let line = Promise.resolve(), sending = false, reading = false;
  let layer = null, drawn = '', bub = null;

  const $ = s => document.querySelector(s);
  const nb = s => s.replace(/ /g, '\u00a0');
  const hour = ts => { const d = new Date(ts), m = d.getMinutes(); return d.getHours() || m ? nb(`${d.getHours()} h${m ? ` ${String(m).padStart(2, '0')}` : ''}`) : 'minuit'; };
  const until = ts => `jusqu'à ${hour(ts)}`;
  function ago(ms) {
    const m = Math.round(ms / 60000);
    return ms < 90000 ? 'à l\'instant' : nb(m < 60 ? `il y a ${m} min` : `il y a ${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, '0')}` : ''}`);
  }
  const cap = s => s[0].toUpperCase() + s.slice(1);
  const far = m => nb(m < 995 ? `${m < 100 ? Math.max(1, Math.round(m)) : Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`);
  function initials(name) {
    const w = name.trim().split(/[\s-]+/).filter(Boolean), l = s => [...s];
    return (w.length > 1 ? l(w[0])[0] + l(w.at(-1))[0] : l(w[0] || '?').slice(0, 2).join('')).toUpperCase();
  }
  const color = id => COLORS[[...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % COLORS.length];
  const uid = () => Sync.session()?.uid || null;
  const online = () => !!uid() && !['off', 'blocked', 'auth'].includes(Sync.status().state);
  const now = () => Date.now();

  /* ---------- Enregistrement ---------- */
  const save = () => DB.setMeta(KEY, { value: me, gone, told, ready }).catch(err => console.warn('Partage non enregistré', err));
  async function load() {
    const m = await DB.meta(KEY), v = m.value;
    me = v && typeof v.share === 'string' && v.uid === uid() ? v : null;
    gone = m.gone || null;
    told = m.told !== false;
    ready = !!m.ready;
    watch();
    paint();
  }

  /* ---------- Ma position ---------- */
  const paused = () => asking || later > now();
  function watch() {
    const on = !!me && !document.hidden && 'geolocation' in navigator;
    if (on === (watchId != null)) return;
    if (!on) { navigator.geolocation.clearWatch(watchId); watchId = null; fix = null; return; }
    begunAt = now();
    listen();
  }
  function listen() {
    watchAt = now();
    watchId = navigator.geolocation.watchPosition(seen, lost, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
  }
  function seen(pos) {
    if (!me) return;
    const { latitude: lat, longitude: lng, accuracy: acc } = pos.coords;
    fix = { lat, lng, acc, at: now() };
    if (!ui.gps().watching) ui.gpsDot(pos);
    push();
  }
  function lost(err) {
    if (!me) return;
    if (err.code !== 1) { paint(); return; } // signal perdu en forêt : il reviendra
    ui.gpsError(err);
    stop('Partage arrêté : la localisation est refusée.', 'error');
  }
  // Immobile, le suivi peut se taire : il est relancé, pour savoir si la personne est toujours là.
  function nudge() {
    if (watchId == null || now() - Math.max(fix?.at || 0, watchAt) <= EVERY - TICK) return;
    navigator.geolocation.clearWatch(watchId);
    listen();
  }
  const usable = () => !!fix && fix.acc <= WORST && (fix.acc <= GOOD || now() - begunAt > WAIT);

  // Un envoi à la fois ; un arrêt attend la fin de l'envoi en cours, sinon celui-ci remettrait la position.
  const queue = fn => (line = line.then(fn, fn));
  async function push() {
    if (!me || sending || paused() || (due() && !ui.occupied()) || !usable() || !online() || fix.at <= sentAt) return;
    if (now() - pushAt < TICK - 500 || (!trouble && now() - sentAt < EVERY - 1000)) return;
    sending = true;
    pushAt = now();
    const s = me, f = fix;
    try {
      const ok = await queue(() => me !== s ? null : Sync.rpc('share_position', {
        share_: s.share, start_: !s.begun, lat_: f.lat, lng_: f.lng, acc_: f.acc, age_: (now() - f.at) / 1000, left_: s.until ? (s.until - now()) / 1000 : null,
      }));
      if (me !== s || ok === null) return;
      trouble = '';
      if (ok) {
        sentAt = f.at;
        if (!s.begun) { s.begun = true; save(); }
      } else end('Le partage de votre position est terminé.'); // arrêté depuis un autre appareil, ou resté trop longtemps sans nouvelles
    } catch (err) {
      if (me !== s) return;
      if (Sync.refused(err)) end(`Partage impossible : ${err.message}`, 'error');
      else trouble = Sync.offline(err) ? 'net' : 'base';
    } finally {
      sending = false;
      paint();
    }
  }

  function end(msg, kind = '') {
    if (!me) return;
    gone = me.share; told = false;
    me = null; sentAt = pushAt = 0; trouble = ''; later = 0;
    save();
    watch();
    paint();
    if (msg) ui.toast(msg, kind);
  }
  // Demande à la base d'effacer la position. Sans réseau, la demande repart au retour du réseau.
  async function erase() {
    if (told || !gone || !uid()) return true;
    const share = gone;
    try { await queue(() => Sync.rpc('stop_position', { share_: share })); } catch (err) {
      if (!Sync.refused(err)) return false;
    }
    if (gone === share) { told = true; save(); }
    return true;
  }
  async function stop(msg = 'Partage arrêté : votre position est effacée.', kind = '') {
    const s = me;
    if (!s) return;
    end();
    const done = await erase() || !s.begun;
    ui.toast(done ? msg : `Partage arrêté. Sans réseau, votre dernière position reste visible ${s.until ? `${until(s.until)} au plus tard` : 'jusqu\'au retour du réseau'}.`, done ? kind : 'error');
  }
  async function stopElsewhere() {
    try { await queue(() => Sync.rpc('stop_position', {})); } catch (err) { ui.toast(Sync.offline(err) ? 'Pas de réseau : réessayez plus tard.' : err.message, 'error'); return; }
    mine = null;
    paint();
    ui.toast('Partage arrêté : votre position est effacée.');
  }
  // Déconnexion : la base ne saura plus qui parle, l'arrêt part donc avant.
  async function leave() {
    if (me) { end(); await Promise.race([erase(), new Promise(r => setTimeout(r, 6000))]); }
    clear();
  }
  // Plus de compte, ou accès suspendu : la base n'accepte plus rien, et rien ne reste affiché.
  function clear() {
    if (me) end();
    people = []; mine = null; readAt = triedAt = retryAt = 0; ready = false;
    paint();
  }

  async function ask() {
    if (me || !ui.gpsReady()) return;
    const t = now(), d = new Date(t), at = h => new Date(d.getFullYear(), d.getMonth(), d.getDate(), h).getTime();
    const late = d.getHours() >= 19, evening = late ? at(24) : at(20);
    const row = (v, title, sub, on) => `<label class="check"><input type="radio" name="eq-for" value="${v}" ${on ? 'checked' : ''}><span>${title}<small>${sub}</small></span></label>`;
    const admin = !!Team.access() && Team.access().role === 'admin';
    const pick = await ui.formModal({
      title: 'Partager ma position', okLabel: 'Partager',
      html: `<div class="check-list" role="radiogroup" aria-label="Durée">${row('hour', '1 heure', cap(until(t + 3600000)), true)}${row('day', late ? 'Jusqu\'à minuit' : 'Jusqu\'à ce soir', `S'arrête à ${hour(evening)}`)}${row('open', 'Jusqu\'à ce que je l\'arrête', 'L\'app vous le rappelle chaque jour')}</div>
        <p class="eq-who"><b>Qui la voit :</b> ${admin ? 'tous les membres de l\'équipe, car un administrateur est dans toutes les régions.' : 'les membres de vos régions et les administrateurs.'} Jamais le public.</p>
        <p class="hint">Seule votre dernière position est gardée. Elle est effacée à la fin. Elle se met à jour quand l'app est ouverte, écran allumé. En cas d'urgence, appelez le 112.</p>`,
      read: m => m.querySelector('[name="eq-for"]:checked').value,
    });
    if (!pick || me) return;
    const s = now();
    me = { share: crypto.randomUUID ? crypto.randomUUID() : `${s}-${Math.random().toString(36).slice(2)}`, uid: uid(), started: s, until: pick === 'hour' ? s + 3600000 : pick === 'day' ? evening : null, asked: s, begun: false };
    sentAt = pushAt = later = 0; trouble = ''; mine = null;
    save();
    watch();
    paint();
    ui.toast('Partage lancé : gardez l\'app ouverte, écran allumé.');
  }

  // Partage sans fin : un accord par jour. Tant que la personne ne répond pas, plus rien ne part.
  const due = () => !!me && !me.until && now() - me.asked >= DAY;
  async function remind() {
    asking = true;
    const s = me, d = new Date(s.started);
    const go = await ui.modal({
      title: 'Toujours partager votre position ?',
      html: `<p>Vous la partagez depuis le ${nb(d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }))} à ${hour(s.started)}, sans heure de fin.</p>`,
      buttons: [{ label: 'Arrêter', cls: 'ghost', value: false }, { label: 'Continuer', cls: 'primary', value: true }],
    });
    asking = false;
    if (me !== s) return;
    if (go === false) { stop(); return; }
    if (!go) { later = now() + 10 * 60000; paint(); return; }
    // Après 24 heures sans nouvelles, la base a effacé la position : le partage y est alors recréé.
    Object.assign(s, { asked: now(), begun: false });
    later = sentAt = pushAt = 0;
    save();
    push();
    paint();
  }

  /* ---------- Les autres ---------- */
  const number = x => typeof x === 'number' && Number.isFinite(x);
  function person(x, t) {
    if (!x || typeof x.id !== 'string' || !number(x.lat) || !number(x.lng) || Math.abs(x.lat) > 90 || Math.abs(x.lng) > 180) return null;
    return { id: x.id, name: String(x.name || '').trim() || 'Membre', lat: x.lat, lng: x.lng, acc: number(x.acc) ? x.acc : null, at: t - (number(x.age) ? Math.max(0, x.age) : 0) * 1000, until: number(x.left) ? t + x.left * 1000 : null };
  }
  async function read() {
    if (reading || !online() || retryAt > now()) return;
    reading = true;
    triedAt = now();
    const who = uid();
    try {
      const got = await Sync.rpc('team_positions', {});
      if (who !== uid()) return;
      const t = now();
      people = (Array.isArray(got?.people) ? got.people : []).map(x => person(x, t)).filter(Boolean);
      const own = got?.mine && typeof got.mine.share === 'string' ? got.mine : null;
      if (own && own.share === gone) { told = false; erase(); } // envoi arrivé après l'arrêt : effacé aussi
      mine = own && own.share !== gone && own.share !== me?.share ? { until: number(own.left) ? t + own.left * 1000 : null } : null;
      readAt = t;
      if (!ready) { ready = true; save(); }
    } catch (err) {
      // 404 : script Supabase pas encore installé. Autre refus : ce compte n'a pas accès aux positions.
      if (Sync.refused(err)) { retryAt = now() + 10 * 60000; people = []; mine = null; if (ready) { ready = false; save(); } }
    } finally {
      reading = false;
      paint();
    }
  }
  const shown = () => people.filter(p => (!p.until || p.until > now()) && now() - p.at < DAY);

  function here() {
    const g = ui.gps();
    return g.latlng && now() - g.ts < 120000 ? [g.latlng.lat, g.latlng.lng] : null;
  }
  const dist = (p, at) => (at ? Geo.dist(at, [p.lat, p.lng]) : null);

  /* ---------- Carte ---------- */
  function draw() {
    const list = uid() ? shown() : [], marks = list.map(p => ({ p, old: now() - p.at >= OLD, when: ago(now() - p.at) }));
    const key = JSON.stringify(marks.map(m => [m.p.id, m.p.name, m.p.lat, m.p.lng, m.when, m.old]));
    if (key !== drawn) {
      drawn = key;
      layer?.clearLayers();
      if (marks.length && !layer) layer = ui.layer();
      marks.forEach(({ p, old, when }) => L.marker([p.lat, p.lng], {
        icon: L.divIcon({ className: `eq-pin${old ? ' old' : ''}`, html: `<b style="--c:${color(p.id)}">${ui.esc(initials(p.name))}</b><span>${when}</span>`, iconSize: [44, 44] }),
        title: `${p.name}, ${when}`, alt: p.name, zIndexOffset: old ? 1000 : 1100,
      }).on('click', e => { if (!ui.modeClick(e.latlng)) bubble(p.id); }).addTo(layer));
    }
    if (bub) {
      const p = list.find(x => x.id === bub.id);
      if (!p) ui.map.closePopup(bub.pop);
      else {
        if (!bub.pop.getLatLng().equals([p.lat, p.lng])) bub.pop.setLatLng([p.lat, p.lng]);
        const html = bubbleHTML(p);
        if (bub.pop.getContent() !== html) bub.pop.setContent(html);
      }
    }
  }
  function bubbleHTML(p) {
    const d = dist(p, here());
    return `<b>${ui.esc(p.name)}</b>${d == null ? '' : `<p>À ${far(d)} de vous</p>`}<small>${cap(ago(now() - p.at))}${p.acc == null ? '' : `, à ${far(p.acc)} près`}</small>`;
  }
  function bubble(id, pan = true) {
    const p = shown().find(x => x.id === id);
    if (!p) return;
    const pop = L.popup({ className: 'park-bubble eq-bubble', offset: [0, -14], minWidth: 180, maxWidth: 220, autoPan: pan, ...ui.padding() }).setLatLng([p.lat, p.lng]).setContent(bubbleHTML(p));
    pop.on('remove', () => { if (bub?.pop === pop) bub = null; });
    pop.openOn(ui.map);
    pop.options.autoPan = false; // la carte n'est décalée qu'à l'ouverture
    pop.getElement().querySelector('.leaflet-popup-close-button')?.setAttribute('aria-label', 'Fermer');
    bub = { id, pop };
  }
  async function goTo(id) {
    if (!(await ui.guard())) return;
    const p = shown().find(x => x.id === id);
    if (!p) { ui.toast('Cette personne ne partage plus sa position.'); return; }
    ui.closeSidebar();
    if (layer && !ui.map.hasLayer(layer)) layer.addTo(ui.map); // masqué dans le choix des cartes
    ui.focusOn([p.lat, p.lng], Math.max(ui.map.getZoom(), 16));
    bubble(id, false);
  }

  /* ---------- Bandeau ---------- */
  function state() {
    if (paused()) return ['En pause : touchez pour répondre', true];
    if (trouble || !online()) return [!uid() || Sync.status().state === 'auth' ? 'Reconnectez-vous pour partager' : sentAt ? `Pas de réseau. Envoyée ${ago(now() - sentAt)}` : 'Partage : en attente du réseau', true];
    if (!sentAt) return [fix && fix.acc > WORST ? 'Partage : GPS trop imprécis' : 'Partage : recherche GPS…', true];
    if (now() - sentAt > 150000) return [`GPS perdu. Envoyée ${ago(now() - sentAt)}`, true];
    return [me.until ? `Partagée ${until(me.until)}` : 'Position partagée', false];
  }
  function drawBar() {
    const b = $('#sharebar'), was = b.hidden;
    b.hidden = !me;
    if (!me) b.innerHTML = '';
    else {
      if (!b.firstChild) b.innerHTML = '<button type="button" class="tb-info" data-eq="open"></button><button type="button" class="btn" data-eq="stop" aria-label="Arrêter le partage de ma position">Arrêter</button>';
      const [text, weak] = state(), t = b.firstChild;
      b.classList.toggle('weak', weak);
      if (t.textContent !== text) { t.textContent = text; ui.onPlace(); }
    }
    if (was !== b.hidden) ui.onPlace();
  }

  /* ---------- Fenêtre ---------- */
  function boxHTML() {
    const at = here(), list = shown().map(p => ({ p, d: dist(p, at) })).sort((a, b) => (at ? a.d - b.d : b.p.at - a.p.at));
    const other = !me && mine && (!mine.until || mine.until > now()) ? mine : null, cur = me || other;
    const stale = readAt && now() - readAt > 100000, never = !readAt;
    return `${cur ? '<button type="button" class="btn eq-go" data-eq="stop">Arrêter le partage</button>' : '<button type="button" class="btn primary eq-go" data-eq="share">Partager ma position</button>'}
      <p class="hint">${!cur ? 'Votre position n\'est pas partagée.' : `Votre position est partagée${other ? ' depuis un autre appareil' : ''}${cur.until ? ` ${until(cur.until)}` : ', sans heure de fin'}.`}</p>
      ${list.length ? `<h4 class="go-label">Partagent leur position</h4><div class="go-group">${list.map(({ p, d }) => `<button type="button" class="go-row eq-row${now() - p.at >= OLD ? ' old' : ''}" data-id="${ui.esc(p.id)}"><em style="--c:${color(p.id)}" aria-hidden="true">${ui.esc(initials(p.name))}</em><span><b>${ui.esc(p.name)}</b><small>${d == null ? cap(ago(now() - p.at)) : `À ${far(d)}, ${ago(now() - p.at)}`}</small></span><i aria-hidden="true">›</i></button>`).join('')}</div>`
        : never ? '' : '<p>Personne d\'autre ne partage sa position en ce moment.</p>'}
      ${never ? `<p class="hint">${reading ? 'Recherche des équipiers…' : 'Pas de réseau : les positions des équipiers ne peuvent pas être reçues.'}</p>` : stale ? `<p class="hint">Pas de réseau : positions reçues ${ago(now() - readAt)}.</p>` : ''}`;
  }
  function drawBox() {
    const box = $('#modal #eq-box');
    if (!box) return;
    const html = boxHTML();
    if (box.dataset.now === html) return;
    const focus = box.contains(document.activeElement) ? document.activeElement.dataset : null;
    box.dataset.now = html;
    box.innerHTML = html;
    if (focus) (focus.id ? [...box.querySelectorAll('[data-id]')].find(x => x.dataset.id === focus.id) : box.querySelector('[data-eq]'))?.focus({ preventScroll: true });
  }
  function show() {
    ui.modal({ title: 'Équipiers sur le terrain', html: '<div id="eq-box"></div>', buttons: [{ label: 'Fermer', cls: '', value: null }] });
    const m = $('#modal');
    m.querySelector('#eq-box').addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.eq === 'stop') { if (me) stop(); else stopElsewhere(); return; }
      m.querySelector('.modal-actions .btn').click();
      if (b.dataset.eq === 'share') ask(); else goTo(b.dataset.id);
    });
    retryAt = 0;
    read();
    drawBox();
    // Distances : seulement si la localisation est déjà autorisée, jamais de question ici.
    if (!here()) navigator.permissions?.query({ name: 'geolocation' }).then(p => {
      if (p.state === 'granted') navigator.geolocation.getCurrentPosition(pos => { ui.gpsDot(pos); paint(); }, () => {}, { enableHighAccuracy: true, maximumAge: 30000, timeout: 15000 });
    }, () => {});
  }

  function paint() {
    $('#menu-crew').hidden = !uid() || !ready;
    drawBar();
    draw();
    drawBox();
  }
  function tick() {
    if (document.hidden) return;
    if (me?.until && me.until <= now()) { end('Le partage de votre position est terminé.'); }
    if (due() && !paused() && !ui.occupied()) remind().catch(err => { asking = false; console.error(err); });
    if (me) { watch(); nudge(); push(); }
    if (!told && online()) erase();
    if (now() - triedAt >= (people.length || me || $('#modal #eq-box') ? EVERY : CALM)) read();
    paint();
  }

  function init(u) {
    ui = u;
    $('#sharebar').addEventListener('click', e => {
      const act = e.target.closest('[data-eq]')?.dataset.eq;
      if (act === 'stop') stop(); else if (act === 'open') { if (due() && !asking) { later = 0; remind(); } else show(); }
    });
    setInterval(tick, TICK);
    // Une autre fenêtre de l'app a pu lancer ou arrêter le partage : il est relu.
    document.addEventListener('visibilitychange', () => { if (document.hidden) watch(); else load().then(tick, () => {}); });
  }
  return {
    init, load, show, leave, clear,
    check: () => { if (!readAt) read(); }, // premier échange réussi : sans attendre le prochain tour
    keep: () => save(),
    // Proposé au démarrage d'un chrono, jamais imposé.
    offer: () => (ready && uid() && !me && !mine ? { label: 'Partager ma position', run: ask } : null),
  };
})();

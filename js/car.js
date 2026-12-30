/* Mon véhicule : la position où il est garé, pour le retrouver après la sortie.
   Gardée sur cet appareil seulement (magasin « meta », clé « car ») : jamais synchronisée, ni exportée, ni mise
   dans un rapport. Un seul véhicule à la fois. Il s'efface après 24 h, à l'ouverture suivante si l'app est fermée. */
const Car = (() => {
  'use strict';
  const KEY = 'car', LIFE = 24 * 3600e3, WARN = 2 * 3600e3;
  const GOOD_ACC = 10, REFINE = 15000; // la première position est gardée, puis affinée pendant quelques secondes
  const CLOSE_BY = 15, FRESH = 60000;
  const svg = inner => `<svg viewBox="0 0 24 24" class="i" aria-hidden="true">${inner}</svg>`;
  const ICON = svg('<path d="M5.500 11l1.700-4.200A2 2 0 0 1 9 5.600h6a2 2 0 0 1 1.800 1.200L18.500 11l2 1.300V17h-17v-4.700zM5.500 11h13M5.500 17v2M18.500 17v2M7 14h1.500M15.500 14H17"/>');
  const CLOSE = svg('<path d="M6 6l12 12M18 6 6 18"/>');
  const LOCK = svg('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>');
  const WINDS = ['le nord', 'le nord-est', 'l\'est', 'le sud-est', 'le sud', 'le sud-ouest', 'l\'ouest', 'le nord-ouest'];

  let ui = null; // fonctions de l'app (voir init)
  let car = null; // { lat, lng, acc, at, until, note, photo, warned } ; acc : null si placé à la main
  let view = ''; // fiche affichée : '' (aucune), 'placed', 'found' ou 'move'
  let group = null, button = null, marker = null, line = null, photoUrl = null;
  let fixId = null, fixTimer = null, watchId = null, fitted = false;

  const box = () => document.getElementById('carcard');
  const at = c => [c.lat, c.lng];
  const nb = s => s.replace(/ /g, '\u00a0');

  /* ---------- Textes ---------- */
  const hour = d => nb(`${d.getHours()} h ${String(d.getMinutes()).padStart(2, '0')}`);
  function when(ts) {
    const d = new Date(ts), day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const n = Math.round((day(d) - day(new Date())) / 86400e3);
    const name = { '-1': 'hier', 0: 'aujourd\'hui', 1: 'demain' }[n] || 'le ' + nb(d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }));
    return `${name} à ${hour(d)}`;
  }
  const leftText = ms => {
    const m = Math.max(1, Math.round(ms / 60000));
    return nb(m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ' ' + String(m % 60).padStart(2, '0') : ''}` : `${m} min`);
  };
  const distance = m => nb(m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} km`);
  const precision = c => c.acc == null ? 'placé à la main' : nb(`à ${Math.max(1, Math.round(c.acc))} m près`);
  const mapLink = c => `https://www.google.com/maps/search/?api=1&query=${c.lat.toFixed(6)},${c.lng.toFixed(6)}`;
  function message(c) {
    const d = new Date(c.at);
    return `Mon véhicule est ici (posé le ${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })} à ${hour(d)}) :\n${mapLink(c)}${c.note ? `\n${c.note}` : ''}`;
  }

  /* ---------- Enregistrement ---------- */
  function use(value) {
    const photo = value?.photo || null;
    if (photo !== (car?.photo || null)) {
      if (photoUrl) URL.revokeObjectURL(photoUrl);
      photoUrl = photo && URL.createObjectURL(photo);
    }
    car = value || null;
    draw();
  }
  // En mémoire d'abord : une note et une position affinée enregistrées en même temps ne s'effacent pas l'une l'autre.
  async function save(value) {
    const before = car;
    use(value);
    try {
      await DB.setMeta(KEY, { value });
      return true;
    } catch (err) {
      use(before);
      ui.toast('Position du véhicule non enregistrée : ' + err.message, 'error');
      return false;
    }
  }
  // Relit l'appareil : au démarrage, et après un effacement complet.
  async function load() {
    const v = (await DB.meta(KEY)).value;
    stopFix();
    if (view) close();
    use(Number.isFinite(v?.lat) && Number.isFinite(v?.lng) && Number.isFinite(v?.until) ? v : null);
    tick();
  }
  // Une sauvegarde importée remplace les fiches de l'appareil, pas le véhicule.
  const keep = () => car ? DB.setMeta(KEY, { value: car }) : null;

  /* ---------- Poser ---------- */
  function stopFix() {
    if (fixId != null) navigator.geolocation.clearWatch(fixId);
    clearTimeout(fixTimer);
    fixId = null;
  }
  async function place() {
    if (fixId != null || !ui.gpsReady()) return;
    if (car && !(await ui.confirmBox('Déplacer votre véhicule ici ?',
      `Un véhicule est déjà enregistré, posé ${when(car.at)}. Il sera remplacé par votre position actuelle${car.note || car.photo ? ', sans sa photo ni sa note' : ''}.`, 'Remplacer'))) return;
    ui.toast('Recherche de la position…');
    const now = Date.now();
    let saving = false, saved = false;
    fixId = navigator.geolocation.watchPosition(async pos => {
      const { latitude: lat, longitude: lng, accuracy: acc } = pos.coords;
      ui.gpsDot(pos);
      if (saving || (saved && !(acc < car?.acc * .7))) return;
      saving = true;
      const first = !saved;
      const ok = await save({ ...(first ? { at: now, until: now + LIFE, note: '', photo: null, warned: false } : car), lat, lng, acc });
      saving = false;
      if (!ok) { stopFix(); return; }
      saved = true;
      if (first) {
        ui.requestPersist();
        clearTimeout(fixTimer);
        fixTimer = setTimeout(stopFix, REFINE);
        await show('placed');
        if (view !== 'placed') ui.toast('Véhicule enregistré.'); // une autre fiche est restée ouverte
      } else if (view) render();
      if (acc <= GOOD_ACC) stopFix();
    }, err => {
      if (saved) return; // la première position suffit
      stopFix();
      ui.gpsError(err);
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
  }

  /* ---------- Carte ---------- */
  function draw() {
    group.clearLayers();
    marker = line = null;
    if (!car) { button.remove(); if (view) close(); return; }
    if (!button._map) button.addTo(ui.map);
    marker = L.marker(at(car), {
      title: 'Mon véhicule', alt: 'Mon véhicule', zIndexOffset: 900, draggable: view === 'move',
      icon: L.divIcon({ className: '', html: `<div class="car-pin${view === 'move' ? ' move' : ''}">${ICON}</div>`, iconSize: [46, 46], iconAnchor: [23, 55] }),
    }).on('click', e => {
      L.DomEvent.stopPropagation(e);
      if (!ui.modeClick(e.latlng) && !view) show('found');
    }).addTo(group);
    drawLine();
  }
  const here = () => { const g = ui.gps(); return g.latlng && Date.now() - g.ts < FRESH ? [g.latlng.lat, g.latlng.lng] : null; };
  function drawLine() {
    line?.remove();
    line = null;
    const me = here();
    if (car && me && view === 'found') line = L.polyline([me, at(car)], { className: 'car-line', weight: 4, dashArray: '2 9', lineCap: 'round', interactive: false }).addTo(group);
  }
  // Cadre la voiture (et la personne) dans la partie de la carte que la fiche ne couvre pas.
  function fit() {
    const v = ui.visibleBox(), r = box().getBoundingClientRect(), me = view === 'found' && here();
    if (r.width < innerWidth * .6) v.l = Math.max(v.l, r.right); else v.b = Math.min(v.b, r.top);
    const dock = document.querySelector('.dock').getBoundingClientRect();
    if (dock.height) v.b = Math.min(v.b, dock.top);
    ui.stopFollow();
    ui.map.fitBounds(L.latLngBounds([at(car), me || at(car)]), {
      paddingTopLeft: [v.l + 34, v.t + 66], paddingBottomRight: [innerWidth - v.r + 70, innerHeight - v.b + 24], maxZoom: 17,
      animate: false, // pendant une animation, Leaflet ignorerait le cadrage suivant (première position reçue)
    });
    fitted = !!me;
  }
  // Nouvelle position GPS, d'où qu'elle vienne (suivi, parcours ou cette fiche).
  function moved() {
    if (view !== 'found') return;
    const el = box().querySelector('.car-dist');
    if (el) el.innerHTML = distHTML();
    drawLine();
    if (!fitted) fit();
  }

  /* ---------- Fiche ---------- */
  function distHTML() {
    const me = here();
    if (!me) return 'Recherche de votre position…';
    const d = Geo.dist(me, at(car));
    if (d <= CLOSE_BY) return '<b>Vous y êtes</b> : moins de 15&nbsp;m';
    return `<b>${distance(d)}</b> vers ${WINDS[Math.round(Near.bearing(me, at(car)) / 45) % 8]}, à vol d'oiseau`;
  }
  const btn = (act, label, cls = '') => `<button type="button" class="btn ${cls}" data-car="${act}">${label}</button>`;
  const photoInput = (cls, label) => `<label class="${cls}">${label}<input type="file" accept="image/*" hidden data-car-photo></label>`;
  const extras = () => !car.photo && !car.note ? '' : `<div class="car-extra">
      ${car.photo ? `<button type="button" data-car="photo" aria-label="Voir la photo"><img src="${photoUrl}" alt="Photo du lieu"></button>` : ''}
      ${car.note ? `<button type="button" class="car-note" data-car="note" aria-label="Modifier la note : ${ui.esc(car.note)}">${ui.esc(car.note)}</button>` : ''}</div>`;
  const head = (title, sub) => `<div class="car-head"><span class="car-ic">${ICON}</span><div><b>${title}</b><small>${sub}</small></div>
      <button type="button" class="round-btn" data-car="close" aria-label="Fermer">${CLOSE}</button></div>`;
  const VIEWS = {
    placed: () => `${head('Véhicule enregistré', `${when(car.at).replace(/^a/, 'A')} · ${precision(car)}`)}
      ${car.acc > 40 ? '<p class="car-warn">Position peu précise ici. Au besoin, touchez « Déplacer » pour la corriger.</p>' : ''}
      ${extras()}
      <div class="car-row">${photoInput('btn', 'Photo')}${btn('note', 'Note')}${btn('move', 'Déplacer')}</div>
      <p class="car-life">S'efface tout seul ${when(car.until)}.</p>
      <p class="car-priv">${LOCK}<span>Visible par vous seul, sur cet appareil.</span></p>`,
    found: () => `${head('Mon véhicule', `Posé ${when(car.at)}<br>S'efface ${when(car.until)}`)}
      <p class="car-dist">${distHTML()}</p>
      ${extras()}
      ${car.photo && car.note ? '' : `<div class="car-add">${car.photo ? '' : photoInput('text-btn', '＋ Photo')}${car.note ? '' : '<button type="button" class="text-btn" data-car="note">＋ Note</button>'}</div>`}
      <b class="car-label">Me guider à pied</b>
      <div class="guide-links">${guides()}</div>
      <div class="car-row">${btn('share', 'Partager…')}${btn('move', 'Déplacer')}${btn('more', '+ 24 h')}</div>
      ${btn('done', 'J\'ai retrouvé mon véhicule', 'primary car-done')}`,
    move: () => `${head('Déplacer le véhicule', 'Faites glisser la voiture au bon endroit.')}
      <div class="car-row">${btn('move-cancel', 'Annuler')}${btn('move-ok', 'Enregistrer', 'primary')}</div>`,
  };
  // La position n'est transmise à Google ou Apple qu'au moment de l'appui. Waze ne guide pas à pied.
  function guides() {
    const ll = `${car.lat.toFixed(6)},${car.lng.toFixed(6)}`;
    const a = (label, url) => `<a class="btn" target="_blank" rel="noopener noreferrer" href="${ui.esc(url)}">${label}</a>`;
    return a('Google Maps', `https://www.google.com/maps/dir/?api=1&destination=${ll}&travelmode=walking`) +
      (/Android/i.test(navigator.userAgent) ? '' : a('Plans', `https://maps.apple.com/?daddr=${ll}&dirflg=w`));
  }
  function render() {
    box().innerHTML = VIEWS[view]();
    document.body.style.setProperty('--car-h', box().offsetHeight + 'px');
  }
  async function show(v) {
    if (!car || ui.inMode() || !(await ui.guard())) return;
    ui.closeSidebar();
    ui.map.closePopup();
    view = v;
    box().hidden = false;
    document.body.classList.add('car-open');
    render();
    draw();
    fit();
    box().focus({ preventScroll: true });
    // Distance à jour : on suit la position tant que la fiche est ouverte, si rien d'autre ne le fait.
    if (v === 'found' && watchId == null && !ui.gps().watching && 'geolocation' in navigator && window.isSecureContext) {
      watchId = navigator.geolocation.watchPosition(ui.gpsDot, err => {
        const el = box().querySelector('.car-dist');
        if (el && !here()) el.textContent = err.code === 1 ? 'Localisation refusée : la distance ne peut pas être affichée.' : 'Votre position est introuvable pour l\'instant.';
      }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
    }
  }
  function close() {
    if (!view) return;
    view = '';
    fitted = false;
    if (watchId != null) navigator.geolocation.clearWatch(watchId);
    watchId = null;
    box().hidden = true;
    box().innerHTML = '';
    document.body.classList.remove('car-open');
    if (car) draw();
    tick(); // délai passé pendant que la fiche était ouverte
  }

  /* ---------- Actions ---------- */
  async function editNote() {
    const note = await ui.formModal({
      title: 'Note', okLabel: 'Enregistrer',
      html: `<div class="field"><label for="car-note">Où est-il exactement ?</label><textarea id="car-note" rows="3" maxlength="200" placeholder="Ex. : derrière l'église, à côté du mur">${ui.esc(car.note)}</textarea></div>`,
      read: m => ({ text: m.querySelector('#car-note').value.trim() }),
    });
    if (note && car && await save({ ...car, note: note.text })) refresh();
  }
  async function addPhoto(file) {
    if (!file) return;
    try {
      const photo = await ui.compressImage(file);
      if (car && await save({ ...car, photo })) refresh();
    } catch (err) { ui.toast(err.message, 'error'); }
  }
  async function showPhoto() {
    const v = await ui.modal({
      title: 'Photo du lieu', html: `<img class="car-photo" src="${photoUrl}" alt="Photo du lieu">`,
      buttons: [{ label: 'Retirer', cls: 'ghost danger-text', value: 'del' }, { label: 'Fermer', cls: 'primary', value: null }],
    });
    if (v === 'del' && car && await save({ ...car, photo: null })) refresh();
  }
  const refresh = () => { if (view) render(); };
  async function share() {
    const text = message(car), can = !!navigator.share;
    const ok = await ui.modal({
      title: 'Partager la position',
      html: `<p class="car-msg">${ui.esc(text)}</p>
        <p class="car-warn"><b>Le lien ne peut pas être repris.</b> Toute personne qui le reçoit peut voir cette position, même après l'effacement du point dans l'app.</p>
        ${car.photo ? '<p class="hint">La photo n\'est pas envoyée.</p>' : ''}`,
      buttons: [{ label: 'Annuler', cls: 'ghost', value: false }, { label: can ? 'Envoyer…' : 'Copier', cls: 'primary', value: true }],
    });
    if (!ok) return;
    if (can) {
      try { await navigator.share({ text }); return; } catch (err) { if (err.name === 'AbortError') return; }
    }
    try {
      await navigator.clipboard.writeText(text);
      ui.toast('Message copié : collez-le où vous voulez.');
    } catch (_) { ui.toast('Partage impossible sur cet appareil.', 'error'); }
  }
  async function extend() {
    if (await save({ ...car, until: Math.max(car.until, Date.now()) + LIFE, warned: false })) {
      ui.toast(`Position gardée : elle s'effacera ${when(car.until)}.`);
      refresh();
    }
  }
  async function done() {
    const ok = await ui.confirmBox('Véhicule retrouvé ?', `Sa position sera effacée de cet appareil${car.photo || car.note ? ', avec sa photo et sa note' : ''}.`, 'Effacer');
    if (!ok || !car) return;
    stopFix();
    if (await save(null)) ui.toast('Position effacée. Bon retour !');
  }
  function startMove() {
    stopFix(); // une position affinée ne doit pas défaire le déplacement
    view = 'move';
    render();
    draw();
    fit();
  }
  async function endMove(keepIt) {
    const ll = marker.getLatLng(), changed = ll.lat !== car.lat || ll.lng !== car.lng;
    view = '';
    if (keepIt && changed && !(await save({ ...car, lat: Geo.round6(ll.lat), lng: Geo.round6(ll.lng), acc: null }))) { view = 'move'; return; }
    await show('found');
  }
  const ACTIONS = {
    close: () => close(), note: editNote, photo: showPhoto, move: startMove, 'move-cancel': () => endMove(false), 'move-ok': () => endMove(true),
    share, more: extend, done,
  };

  /* ---------- Effacement après 24 h ---------- */
  async function tick() {
    if (!car || view || document.visibilityState !== 'visible') return; // fiche ouverte : on n'efface pas sous les yeux
    const left = car.until - Date.now();
    if (left <= 0) {
      stopFix();
      if (await save(null)) ui.toast('Position de votre véhicule effacée : le délai est passé.');
    } else if (left <= WARN && !car.warned && !ui.busy()) {
      const c = car;
      if (!(await save({ ...c, warned: true }))) return;
      const ok = await ui.modal({
        title: `Votre véhicule s'efface dans ${leftText(left)}`,
        html: `<p>Posé ${when(c.at)}. Voulez-vous garder sa position plus longtemps ?</p>`,
        buttons: [{ label: 'Laisser', cls: 'ghost', value: false }, { label: nb('Garder 24 h de plus'), cls: 'primary', value: true }],
      });
      if (ok && car) extend();
    }
  }

  function init(api) {
    ui = api;
    group = L.layerGroup().addTo(ui.map);
    button = L.control({ position: 'topright' });
    button.onAdd = () => {
      const b = L.DomUtil.create('button', 'car-btn');
      b.type = 'button';
      b.title = 'Mon véhicule';
      b.setAttribute('aria-label', 'Retrouver mon véhicule');
      b.innerHTML = ICON;
      L.DomEvent.disableClickPropagation(b);
      b.addEventListener('click', () => { if (view === 'found') fit(); else if (!view) show('found'); });
      return b;
    };
    box().addEventListener('click', e => { const b = e.target.closest('[data-car]'); if (b && car) ACTIONS[b.dataset.car](); });
    box().addEventListener('change', e => { if (e.target.matches('[data-car-photo]')) addPhoto(e.target.files[0]); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && view && !ui.busy()) { if (view === 'move') endMove(false); else close(); } });
    document.addEventListener('visibilitychange', tick);
    setInterval(tick, 60000);
  }

  return { init, load, keep, place, open: () => show('found'), close, moved, has: () => !!car, isOpen: () => !!view || fixId != null };
})();

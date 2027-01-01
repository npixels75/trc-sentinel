/* VigiTrail — carte publique, sans compte. La page ne reçoit que ce que la base donne à tout le monde
   (public_map, supabase/schema.sql), jamais les fiches de l'équipe. Elle n'envoie que les signalements (signaler.js)
   et les trésors trouvés (chasse.js). La dernière carte reçue reste sur l'appareil, pour
   servir sans réseau. « Mon véhicule » (js/car.js) reste sur l'appareil aussi. */
(() => {
  'use strict';
  const { esc, toast, modal, confirmBox, formModal, compressImage, guideLinks } = UI;
  // Mêmes adresse et clé publique que js/sync.js.
  const API = 'https://iubswyobqmoacmessbzd.supabase.co/rest/v1/rpc/';
  const KEY = 'sb_publishable_xXK4pvCtjsner7aVVn4bDQ_TSBd35LF';
  const EVERY = 5 * 60000; // nouvelle lecture, page ouverte
  const MODE = 'vigitrail.mode', REGION = 'vigitrail.region', BASE = 'vigitrail.base';

  const $ = (s, r = document) => r.querySelector(s);
  const svg = d => `<svg viewBox="0 0 24 24" class="i" aria-hidden="true">${d}</svg>`;
  const CLOSE = svg('<path d="M6 6l12 12M18 6 6 18"/>');
  const store = { // le navigateur peut interdire le stockage
    get: k => { try { return localStorage.getItem(k) || ''; } catch (_) { return ''; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (_) { /* sans mémoire : la page marche quand même */ } },
  };
  const signedIn = () => !!store.get('jalon.session'); // un compte de l'équipe est connecté sur cet appareil
  const isMobile = () => matchMedia('(max-width: 800px)').matches;

  /* ================= Libellés (les mêmes que dans js/app.js) ================= */
  const DIFFICULTIES = {
    facile: { label: 'Facile', color: '#16a34a' }, moyen: { label: 'Moyen', color: '#2563eb' },
    difficile: { label: 'Difficile', color: '#dc2626' }, expert: { label: 'Très difficile', color: '#111827' },
  };
  const LINK = { label: 'Liaison', color: '#ea7a0c' };
  const PRACTICES = { enduro: 'VTT Descente / enduro', vtt: 'VTT', vae: 'Vélo électrique', rando: 'Randonnée', trail: 'Trail / course' };
  const REASONS = { chasse: 'Battue de chasse', travaux: 'Travaux', coupe: 'Coupe de bois', evenement: 'Événement', danger: 'Danger', autre: 'Fermeture' };
  const RED = '#dc2626', STAY_OUT = 'Ne vous y engagez pas, même à pied.';

  const isLink = t => t.type === 'liaison';
  const look = t => (isLink(t) ? LINK : DIFFICULTIES[t.difficulty] || DIFFICULTIES.moyen);
  const num = (n, d = 0) => n.toLocaleString('fr-FR', { maximumFractionDigits: d });
  const km = m => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${num(m / 1000, 1)} km`).replace(' ', '\u00a0');
  const metres = m => `${num(Math.round(m))}\u00a0m`;
  const byName = (a, b) => a.name.localeCompare(b.name, 'fr');

  /* ================= Données ================= */
  const state = {
    map: null, v: '', at: 0, // carte reçue, son empreinte, heure de la dernière lecture réussie
    failed: false, busy: false,
    region: store.get(REGION), tab: 'trails', open: null, // sentier affiché
    gps: { latlng: null, acc: Infinity, ts: 0, watchId: null, follow: false },
  };
  const list = v => (Array.isArray(v) ? v : []);
  const pair = c => Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]) && Math.abs(c[0]) <= 90;
  const place = p => Number.isFinite(p?.lat) && Number.isFinite(p?.lng);
  function accept(m) {
    const trails = list(m?.trails).filter(t => t && typeof t.id === 'string').map(t => ({ ...t, name: String(t.name || '').trim() || 'Sentier sans nom', coords: list(t.coords).filter(pair) })).filter(t => t.coords.length > 1);
    trails.forEach(t => { t.len = Geo.length(t.coords); });
    return {
      reports: m?.reports === true, // l'équipe reçoit les signalements du public
      hunt: m?.hunt === true, // une chasse aux trésors est prévue ou en cours (chasse.js)
      trails: new Map(trails.map(t => [t.id, t])),
      regions: new Map(list(m?.regions).filter(r => r && typeof r.id === 'string').map(r => [r.id, { ...r, name: String(r.name || 'Région') }])),
      closures: list(m?.closures).filter(c => c && /^\d{4}-\d\d-\d\d$/.test(c.from)).map(c => ({ ...c, trails: list(c.trails), regions: list(c.regions), zone: list(c.zone).filter(pair) })),
      problems: list(m?.problems).filter(place),
      parkings: list(m?.parkings).filter(place).map(p => ({ ...p, name: String(p.name || '').trim() || 'Parking' })),
    };
  }
  const all = () => (state.map ? [...state.map.trails.values()] : []);
  const trailById = id => state.map?.trails.get(id);
  const regionById = id => state.map?.regions.get(id);
  const has = (sel, rid) => !sel || rid === sel || regionById(rid)?.parentId === sel;
  const shown = () => all().filter(t => has(state.region, t.regionId));
  const regionLabel = id => regionById(id)?.name || '';

  async function read() {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 20000);
    try {
      const res = await fetch(API + 'public_map' + (state.v ? `?known=${encodeURIComponent(state.v)}` : ''), { headers: { apikey: KEY }, cache: 'no-store', signal: stop.signal });
      if (!res.ok) throw new Error(`Erreur ${res.status}`);
      return await res.json();
    } finally { clearTimeout(timer); }
  }
  // Fonction de la base ouverte sans compte (signalements, chasse aux trésors).
  async function rpc(name, args, ms = 20000) {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), ms);
    try {
      const res = await fetch(API + name, { method: 'POST', headers: { apikey: KEY, 'content-type': 'application/json' }, body: JSON.stringify(args), cache: 'no-store', signal: stop.signal });
      if (!res.ok) throw new Error(`Erreur ${res.status}`);
      return await res.json();
    } finally { clearTimeout(timer); }
  }
  async function refresh(byHand = false) {
    if (state.busy) return;
    state.busy = true;
    try {
      const got = await read();
      state.failed = false;
      state.at = Date.now();
      if (!got.same) {
        state.map = accept(got.map);
        state.v = String(got.v || '');
        DB.setMeta('publicMap', { value: { v: state.v, map: got.map, at: state.at } }).catch(() => {});
        renderAll();
      } else DB.setMeta('publicMap', { value: { ...(await DB.meta('publicMap')).value, at: state.at } }).catch(() => {});
    } catch (err) {
      state.failed = true;
      if (byHand) toast('Toujours pas de réponse. Réessayez plus tard.', 'error');
    }
    state.busy = false;
    renderOff();
    if (!state.map) renderList(); else renderAge();
  }

  /* ================= Fermetures ================= */
  const start = c => new Date(`${c.from}T${c.fromTime || '00:00'}`).getTime();
  const end = c => new Date(`${c.to || c.from}T${c.toTime || '23:59'}`).getTime() + 59999;
  const active = (c, now = Date.now()) => now >= start(c) && now <= end(c);
  const covers = (c, t) => c.trails.includes(t.id) || c.regions.some(r => has(r, t.regionId));
  // La zone fermée passe-t-elle sur ce sentier ? Vérifié tous les 15 m.
  const crossed = new WeakMap();
  function crosses(c, t) {
    if (c.zone.length < 3) return false;
    const known = crossed.get(c) || crossed.set(c, new Map()).get(c);
    if (!known.has(t.id)) {
      const w = Relief.walker(t.coords), n = Math.max(1, Math.ceil(w.len / 15));
      let hit = false;
      for (let i = 0; i <= n && !hit; i++) hit = Geo.inPolygon(w.point(w.len * i / n), c.zone);
      known.set(t.id, hit);
    }
    return known.get(t.id);
  }
  const hour = t => t.replace(/^0/, '').replace(':', '\u00a0h\u00a0').replace(/\u00a000$/, '');
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const longDay = day => new Date(day + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  const shortDay = day => new Date(day + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
  function untilText(c) {
    const day = c.to || c.from;
    if (day === iso(new Date())) return c.toTime ? `jusqu'à ${hour(c.toTime)}` : 'jusqu\'à ce soir';
    return `jusqu'au ${longDay(day)}${c.toTime ? `, ${hour(c.toTime)}` : ''}`;
  }
  function periodText(c) {
    const to = c.to || c.from;
    if (to === c.from) return `${longDay(c.from)}${c.fromTime || c.toTime ? `, de ${hour(c.fromTime || '00:00')} à ${c.toTime ? hour(c.toTime) : 'minuit'}` : ''}`;
    return `du ${shortDay(c.from)}${c.fromTime ? `, ${hour(c.fromTime)}` : ''} au ${shortDay(to)}${c.toTime ? `, ${hour(c.toTime)}` : ''}`;
  }
  const upper = s => s.charAt(0).toUpperCase() + s.slice(1);
  const reason = c => REASONS[c.reason] || REASONS.autre;
  // État d'un sentier : { k: 'open' | 'work' | 'zone' | 'closed', label, title, text }
  function status(t) {
    const now = list(state.map.closures).filter(c => active(c));
    const c = now.filter(x => covers(x, t)).sort((a, b) => end(b) - end(a))[0];
    const why = x => `${x.reason && x.reason !== 'autre' ? reason(x) + '. ' : ''}${STAY_OUT}`;
    if (c) return { k: 'closed', label: 'Fermé', title: `Fermé ${untilText(c)}`, text: why(c) };
    if (t.status === 'ferme') return { k: 'closed', label: 'Fermé', title: 'Sentier fermé', text: STAY_OUT };
    const z = now.filter(x => crosses(x, t)).sort((a, b) => end(b) - end(a))[0];
    if (z) return { k: 'zone', label: 'Zone fermée', title: `Une zone fermée traverse ce sentier, ${untilText(z)}`, text: `${z.reason && z.reason !== 'autre' ? reason(z) + '. ' : ''}N'entrez pas dans la zone hachurée.` };
    if (t.status === 'travaux') return { k: 'work', label: 'Travaux', title: 'Travaux en cours', text: 'Le sentier reste ouvert : roulez prudemment.' };
    return { k: 'open', label: 'Ouvert' };
  }
  const next = t => state.map.closures.filter(c => start(c) > Date.now() && (covers(c, t) || crosses(c, t))).sort((a, b) => start(a) - start(b))[0];
  const inView = c => shown().some(t => covers(c, t) || crosses(c, t));

  /* ================= Carte ================= */
  const OSM = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
  const BASES = {
    'OpenStreetMap': L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, crossOrigin: true, attribution: OSM }),
    'Topographique (OpenTopoMap)': L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
      subdomains: 'abc', maxNativeZoom: 17, maxZoom: 19, crossOrigin: true, attribution: `${OSM}, SRTM | Style © <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)`,
    }),
  };
  const map = L.map('map', { zoomControl: false, maxZoom: 19 }).setView([50.1, 5.4], 8);
  (BASES[store.get(BASE)] || BASES.OpenStreetMap).addTo(map);
  map.on('baselayerchange', e => store.set(BASE, e.name));
  map.createPane('shapes').style.zIndex = 350;
  const zones = L.layerGroup().addTo(map), lines = L.layerGroup().addTo(map), arrows = L.layerGroup().addTo(map), marks = L.layerGroup().addTo(map), extras = L.layerGroup(), me = L.layerGroup().addTo(map);
  L.control.layers(BASES, null, { position: 'topright' }).addTo(map);
  L.control.zoom({ position: 'topright', zoomInTitle: 'Zoomer', zoomOutTitle: 'Dézoomer' }).addTo(map);
  L.control.scale({ imperial: false, position: 'bottomright' }).addTo(map);

  // Partie de la carte que rien ne couvre.
  function visibleBox() {
    const v = { l: 0, t: $('.brandbar').getBoundingClientRect().bottom, r: innerWidth, b: innerHeight };
    const top = $('.pub-top').getBoundingClientRect();
    if (top.height) v.t = Math.max(v.t, top.bottom);
    const sheet = $('#sheet'), dock = $('.dock').getBoundingClientRect();
    if (!isMobile()) v.l = $('#sidebar').getBoundingClientRect().right;
    else if (!sheet.hidden) { const r = sheet.getBoundingClientRect(); if (r.width < innerWidth * .6) v.l = r.right; else v.b = r.top; }
    if (dock.height) v.b = Math.min(v.b, dock.top);
    const report = $('#btn-report').getBoundingClientRect();
    if (report.height) v.b = Math.min(v.b, report.top);
    return v;
  }
  function fit(coords, maxZoom = 16) {
    if (!coords.length) return;
    const v = visibleBox();
    stopFollow();
    map.fitBounds(L.latLngBounds(coords), { paddingTopLeft: [v.l + 26, v.t + 16], paddingBottomRight: [innerWidth - v.r + (v.r - v.l > 500 ? 80 : 60), innerHeight - v.b + 20], maxZoom });
  }
  const fitAll = () => fit(shown().flatMap(t => t.coords));

  const HIT = () => (matchMedia('(pointer: coarse)').matches ? 30 : 14);
  function nearest(cp, fallback) {
    let best = fallback, min = HIT() / 2 + 2;
    shown().forEach(t => {
      const pts = t.coords.map(c => map.latLngToContainerPoint(c));
      for (let i = 1; i < pts.length; i++) { const d = L.LineUtil.pointToSegmentDistance(cp, pts[i - 1], pts[i]); if (d < min) { min = d; best = t.id; } }
    });
    return best;
  }
  const middle = t => { const w = Relief.walker(t.coords); return w.point(w.len / 2); };
  const icon = (cls, html, size) => L.divIcon({ className: cls, html, iconSize: [size, size] });

  function renderMap() {
    [zones, lines, marks, extras].forEach(g => g.clearLayers());
    if (!state.map) return;
    const trails = shown().map(t => ({ t, st: status(t), on: t.id === state.open }));
    trails.sort((a, b) => a.on - b.on || isLink(b.t) - isLink(a.t)); // le sentier choisi par-dessus, les liaisons dessous
    trails.forEach(({ t, st, on }) => {
      const shut = st.k === 'closed', { color } = look(t);
      L.polyline(t.coords, { color: on ? '#ffe27a' : '#fff', weight: on ? 15 : 8, opacity: .95, interactive: false }).addTo(lines);
      L.polyline(t.coords, { color: shut ? RED : color, weight: on ? 6 : 4.5, dashArray: shut ? '9 9' : isLink(t) ? '10 8' : null, lineCap: shut || isLink(t) ? 'butt' : 'round', interactive: false }).addTo(lines);
      L.polyline(t.coords, { color: '#000', opacity: 0, weight: HIT(), className: 'trail-hit' })
        .bindTooltip(esc(t.name) + (st.k === 'open' ? '' : ` : ${st.label.toLowerCase()}`), { sticky: true })
        .on('click', e => { L.DomEvent.stopPropagation(e); openTrail(nearest(e.containerPoint, t.id)); }).addTo(lines);
      if (shut) L.marker(middle(t), { icon: icon('pub-no', '', 28), title: `${t.name} : fermé`, alt: 'Fermé' }).on('click', () => openTrail(t.id)).addTo(marks);
    });
    // Zones et secteurs fermés en ce moment.
    state.map.closures.filter(c => active(c) && inView(c)).forEach(c => {
      const outlines = [...state.map.regions.values()].filter(r => c.regions.some(id => has(id, r.id))).map(r => list(r.outline).filter(pair));
      [c.zone, ...outlines].filter(z => z.length >= 3).forEach(z => L.polygon(z, { pane: 'shapes', className: 'closure-zone', color: '#6b7280', weight: 2.5, dashArray: '6 6', fillOpacity: 1 })
        .bindTooltip(`<b>Fermé ${esc(untilText(c))}</b><br>${esc(reason(c))}`, { sticky: true, className: 'closure-label' }).addTo(zones));
    });
    state.map.problems.filter(p => trails.some(x => x.t.id === p.trailId)).forEach(p => L.marker([p.lat, p.lng], { icon: icon('pub-warn', '!', 28), title: problemText(p), alt: problemText(p) })
      .on('click', () => openTrail(p.trailId)).addTo(extras));
    parkings().forEach(p => L.marker([p.lat, p.lng], { icon: icon('pub-park', 'P', 30), title: p.name, alt: p.name, zIndexOffset: 200 }).on('click', () => openParking(p)).addTo(extras));
    paintExtras();
    renderArrows();
  }
  function renderArrows() {
    arrows.clearLayers();
    const view = map.getPixelBounds().pad(.1), z = map.getZoom();
    shown().filter(t => t.direction === 'unique').forEach(t => {
      const pts = t.coords.map(c => { const p = map.project(c, z); return [p.x, p.y]; }), color = status(t).k === 'closed' ? RED : look(t).color;
      Geo.arrowSpots(pts, 90).filter(s => view.contains([s.x, s.y])).forEach(s => L.marker(map.unproject([s.x, s.y], z), {
        interactive: false, keyboard: false, zIndexOffset: -3000,
        icon: icon('way-arrow', `<svg viewBox="-10 -10 20 20" style="transform: rotate(${Math.round(s.a * 180 / Math.PI)}deg)" aria-hidden="true"><path d="M8 0-6 7-2.5 0-6-7Z" fill="${color}"/></svg>`, 20),
      }).addTo(arrows));
    });
  }
  // Vu de loin, problèmes et parkings se couvriraient : ils apparaissent en approchant.
  const paintExtras = () => { if (map.getZoom() >= 13) extras.addTo(map); else extras.remove(); };
  map.on('moveend', () => { paintExtras(); renderArrows(); });
  map.on('click', () => { if (state.open) closeSheet(); else if (Chasse.isOpen()) Chasse.close(); });
  // Un parking est montré avec la région choisie s'il est à moins de 2 km d'un de ses sentiers.
  const parkings = () => (state.map ? state.map.parkings.filter(p => !state.region || shown().some(t => Geo.distToLine([p.lat, p.lng], t.coords) < 2000)) : []);
  const problemText = p => (p.category && p.category !== 'Autre' ? `${p.category} : problème signalé` : 'Problème signalé');

  function openParking(p) {
    const width = 200, v = visibleBox();
    L.popup({ className: 'park-bubble', offset: [0, -12], minWidth: width, maxWidth: width, autoPanPaddingTopLeft: [v.l + 12, v.t + 12], autoPanPaddingBottomRight: [innerWidth - v.r + 80, innerHeight - v.b + 12] })
      .setLatLng([p.lat, p.lng]).setContent(`<b>${esc(p.name)}</b><div class="guide-links">${guideLinks(p)}</div>`).openOn(map);
    $('.leaflet-popup-close-button')?.setAttribute('aria-label', 'Fermer');
  }

  /* ================= Fiche ================= */
  const box = $('#sheet');
  function showSheet(html, tall = false) { // tall : presque tout l'écran d'un téléphone
    Car.close();
    map.closePopup();
    box.innerHTML = html;
    box.scrollTop = 0;
    box.classList.toggle('tall', tall);
    box.hidden = false;
    document.body.classList.add('sheet-open');
    document.body.style.setProperty('--sheet-h', box.offsetHeight + 'px');
  }
  function hideSheet() {
    Signal.leave();
    Chasse.leave();
    box.hidden = true;
    box.innerHTML = '';
    document.body.classList.remove('sheet-open');
  }
  function closeSheet() {
    state.open = null;
    history.replaceState(null, '', location.pathname);
    hideSheet();
    renderMap();
  }
  const dot = color => `<i class="dot" style="--c:${color}"></i>`;
  const badge = st => `<span class="pub-b ${st.k}">${st.label}</span>`;
  const stat = (value, label) => `<div><b>${value}</b><small>${label}</small></div>`;

  function profileHTML(t) {
    if (!Relief.fresh(t)) return '';
    const { e } = t.profile, lo = Math.min(...e), span = Math.max(30, Math.max(...e) - lo), W = 320, H = 64;
    const pts = e.map((v, i) => `${(i / (e.length - 1) * W).toFixed(1)},${(H - 7 - (v - lo) / span * (H - 16)).toFixed(1)}`).join(' L');
    return `<svg class="pub-profile" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Profil : de ${metres(e[0])} à ${metres(e[e.length - 1])} d'altitude"><path class="area" d="M0,${H} L${pts} L${W},${H}Z"/><path class="line" d="M${pts}"/></svg>`;
  }
  function trailHTML(t) {
    const st = status(t), soon = next(t), p = Relief.fresh(t) ? t.profile : null, d = look(t);
    const closed = st.k === 'closed' || st.k === 'zone';
    const problems = [...new Set(state.map.problems.filter(x => x.trailId === t.id).map(problemText))];
    const tags = [badge(st), `<span class="pub-b">${dot(d.color)}${d.label}</span>`, ...(isLink(t) || !t.tech ? [] : [`<span class="pub-b">Technique ${esc(t.tech)}</span>`]), ...(t.phys ? [`<span class="pub-b">Physique ${esc(t.phys)}/5</span>`] : []),
      ...list(t.practices).filter(k => PRACTICES[k]).map(k => `<span class="pub-b">${PRACTICES[k]}</span>`)];
    return `<div class="pub-head"><div><h2>${esc(t.name)}</h2><small>${esc(regionLabel(t.regionId))}</small></div>
        <button type="button" class="pub-x" data-do="close" aria-label="Fermer">${CLOSE}</button></div>
      <div class="pub-tags">${tags.join('')}</div>
      ${st.title ? `<div class="pub-al ${closed ? 'red' : ''}"><b>${esc(st.title)}</b>${esc(st.text)}</div>` : ''}
      ${soon ? `<div class="pub-al"><b>Fermeture prévue ${esc(periodText(soon))}</b>${soon.reason && soon.reason !== 'autre' ? esc(reason(soon)) + '.' : ''}</div>` : ''}
      <div class="pub-nums">${stat(km(t.len), 'distance')}${p && p.up >= 5 ? stat(`↗ ${metres(p.up)}`, 'montée') : ''}${p && p.down >= 5 ? stat(`↘ ${metres(p.down)}`, 'descente') : ''}${stat(t.direction === 'unique' ? 'Unique' : 'Double', 'sens')}</div>
      ${profileHTML(t)}
      ${problems.length ? `<div class="pub-al"><b>${problems.map(esc).join('<br>')}</b>Repéré sur la carte par « ! ».</div>` : ''}
      <div class="pub-row">${closed ? '<button type="button" class="btn primary" data-do="list">Voir les sentiers ouverts</button>'
        : '<button type="button" class="btn" data-do="share">Partager</button><button type="button" class="btn primary" data-do="go">Y aller</button>'}</div>`;
  }
  function openTrail(id, move = true) {
    const t = trailById(id);
    if (!t) return;
    Signal.leave();
    Chasse.leave();
    state.open = id;
    if (state.region && !has(state.region, t.regionId)) setRegion('', false);
    closeList();
    showSheet(trailHTML(t));
    history.replaceState(null, '', `#s=${encodeURIComponent(id)}`);
    renderMap();
    if (move) fit(t.coords, 17);
    box.focus({ preventScroll: true });
  }
  const welcomeHTML = `<h2>Bienvenue sur VigiTrail</h2><p>Les sentiers ouverts, leur difficulté et les fermetures. Gratuit, sans compte.</p>
    <div class="pub-col"><button type="button" class="btn primary" data-do="visit">Voir les sentiers</button><button type="button" class="btn" data-do="team">Connexion équipe</button></div>`;

  async function share(t) {
    const url = `${location.origin}${location.pathname}#s=${encodeURIComponent(t.id)}`;
    if (navigator.share) {
      try { await navigator.share({ title: t.name, text: `${t.name} sur VigiTrail`, url }); return; } catch (err) { if (err.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(url); toast('Lien copié.'); } catch (_) { toast('Partage impossible sur cet appareil.', 'error'); }
  }
  // Parking le plus proche du départ (2 km au plus), puis le départ lui-même.
  function go([lat, lng], what = 'Départ du sentier', of = 'du départ') {
    const near = state.map.parkings.map(p => ({ p, d: Geo.dist([p.lat, p.lng], [lat, lng]) })).filter(x => x.d < 2000).sort((a, b) => a.d - b.d)[0];
    modal({
      title: 'Y aller en voiture',
      html: `${near ? `<b class="pub-to">${esc(near.p.name)}</b><small class="pub-to">Parking, à ${km(near.d)} ${of} à vol d'oiseau</small><div class="guide-links">${guideLinks(near.p)}</div>` : ''}
        <b class="pub-to">${what}</b>${near ? '' : '<small class="pub-to">Aucun parking connu à proximité : garez-vous sans gêner le passage.</small>'}<div class="guide-links">${guideLinks({ lat, lng })}</div>`,
      buttons: [{ label: 'Fermer', cls: 'ghost', value: null }],
    });
  }
  function team() {
    location.href = signedIn() ? '../' : '../?equipe'; // « ?equipe » : l'app propose la connexion (js/entree.js, js/app.js)
  }
  box.addEventListener('click', e => {
    const act = e.target.closest('[data-do]')?.dataset.do, t = trailById(state.open);
    if (act === 'close') closeSheet();
    else if (act === 'team') team();
    else if (act === 'visit') { store.set(MODE, 'public'); hideSheet(); fitAll(); }
    else if (act === 'list') { closeSheet(); state.tab = 'trails'; renderList(); openList(); }
    else if (act === 'share' && t) share(t);
    else if (act === 'go' && t) go(t.coords[0]);
  });

  /* ================= Liste ================= */
  const side = $('#sidebar');
  const openList = () => { Car.close(); if (Signal.isOpen() || Chasse.isOpen()) hideSheet(); renderList(); side.classList.add('open'); };
  const closeList = () => side.classList.remove('open');
  const row = (attr, mark, title, sub, tail = '<span class="pub-go" aria-hidden="true">›</span>') => `<button type="button" class="pub-item" ${attr}>${mark}<span><b>${title}</b><small>${sub}</small></span>${tail}</button>`;
  const RANK = Object.keys(DIFFICULTIES);
  function trailsHTML() {
    const rank = t => (isLink(t) ? 9 : RANK.indexOf(t.difficulty));
    const trails = shown().sort((a, b) => rank(a) - rank(b) || byName(a, b));
    return trails.map(t => {
      const st = status(t), p = Relief.fresh(t) ? t.profile : null;
      const slope = p && Math.max(p.up, p.down) >= 5 ? (p.up > p.down ? `↗ ${metres(p.up)}` : `↘ ${metres(p.down)}`) : '';
      return row(`data-trail="${esc(t.id)}"`, dot(look(t).color), esc(t.name), [look(t).label, km(t.len), slope, !state.region && esc(regionLabel(t.regionId))].filter(Boolean).join(' · '), st.k === 'open' ? undefined : badge(st));
    }).join('') || empty('Aucun sentier public pour l\'instant.');
  }
  const closureList = () => state.map.closures.filter(c => end(c) >= Date.now() && inView(c)).sort((a, b) => start(a) - start(b));
  function closuresHTML() {
    return closureList().map(c => {
      const names = [...c.regions.map(regionLabel), ...c.trails.map(trailById).filter(t => t && !c.regions.some(r => has(r, t.regionId))).map(t => t.name)].filter(Boolean);
      const where = names.length ? (names.length > 4 ? `${names.slice(0, 4).join(', ')} et ${names.length - 4} autres` : names.join(', ')) : 'Zone hachurée sur la carte';
      return row(`data-closure="${state.map.closures.indexOf(c)}"`, dot(active(c) ? RED : '#d97706'), esc(reason(c)), `${esc(active(c) ? upper(untilText(c)) : upper(periodText(c)))}<br>${esc(where)}`, active(c) ? '<span class="pub-b closed">En cours</span>' : '<span class="pub-b work">À venir</span>');
    }).join('') || empty('Aucune fermeture en cours ou annoncée.');
  }
  const parkingsHTML = () => parkings().sort(byName).map(p => row(`data-parking="${state.map.parkings.indexOf(p)}"`, '<i class="pub-pk">P</i>', esc(p.name), state.gps.latlng ? `À ${km(Geo.dist([state.gps.latlng.lat, state.gps.latlng.lng], [p.lat, p.lng]))} de vous` : 'Itinéraire en voiture')).join('') || empty('Aucun parking indiqué.');
  const empty = text => `<p class="pub-empty">${text}</p>`;
  const ageText = () => { const m = Math.round((Date.now() - state.at) / 60000); return !state.at ? '' : m < 1 ? 'vérifié à l\'instant' : m < 60 ? `vérifié il y a ${m} min` : `vérifié ${whenText(state.at)}`; };
  const renderAge = () => { const el = $('#pub-age'); if (el) el.textContent = [state.region ? regionLabel(state.region) : '', ageText()].filter(Boolean).join(' · '); };
  function renderList() {
    const n = state.map ? closureList().filter(c => active(c)).length : 0;
    const top = $('.pub-scroll', side)?.scrollTop || 0;
    side.innerHTML = `<div class="pub-head"><div><h2>Sentiers</h2><small id="pub-age"></small></div><button type="button" class="pub-x only-mobile" data-list="close" aria-label="Fermer">${CLOSE}</button></div>
      <div class="pub-seg" role="tablist">${[['trails', 'Sentiers'], ['closures', `Fermetures${n ? ` ${n}` : ''}`], ['parkings', 'Parkings']].map(([k, l]) => `<button type="button" role="tab" aria-selected="${state.tab === k}" data-tab="${k}">${l}</button>`).join('')}</div>
      <div class="pub-scroll">${!state.map ? (state.failed ? `<p class="pub-empty">La carte n'a pas pu être chargée. Vérifiez votre réseau.</p><button type="button" class="btn primary" data-list="retry">Réessayer</button>` : empty('Chargement des sentiers…'))
        : `<div class="pub-g">${{ trails: trailsHTML, closures: closuresHTML, parkings: parkingsHTML }[state.tab]()}</div>`}</div>`;
    $('.pub-scroll', side).scrollTop = top;
    renderAge();
  }
  side.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    const { trail, closure, parking, tab, list: act } = b.dataset;
    if (act === 'close') closeList();
    else if (act === 'retry') refresh(true);
    else if (tab) { state.tab = tab; $('.pub-scroll', side).scrollTop = 0; renderList(); $(`[data-tab="${tab}"]`, side).focus(); }
    else if (trail) openTrail(trail);
    else if (parking) { const p = state.map.parkings[parking]; closeList(); if (state.open) closeSheet(); stopFollow(); map.setView([p.lat, p.lng], Math.max(15, map.getZoom()), { animate: false }); openParking(p); }
    else if (closure) {
      const c = state.map.closures[closure], hit = all().filter(t => covers(c, t) || crosses(c, t));
      if (hit.length === 1) openTrail(hit[0].id);
      else { closeList(); if (state.open) closeSheet(); fit([...hit.flatMap(t => t.coords), ...c.zone]); }
    }
  });

  /* ================= Régions ================= */
  function setRegion(id, move = true) {
    state.region = id;
    store.set(REGION, id);
    renderAll();
    if (move) fitAll();
  }
  const tops = () => [...state.map.regions.values()].filter(r => !regionById(r.parentId)).sort(byName);
  function renderRegion() {
    const b = $('#btn-region');
    b.hidden = !state.map || state.map.regions.size < 2;
    $('b', b).textContent = state.region ? regionLabel(state.region) : 'Toutes les régions';
  }
  function pickRegion() {
    const count = id => all().filter(t => has(id, t.regionId)).length;
    const line = (id, name, sub) => `<button type="button" class="pub-item${sub ? ' sub' : ''}${id === state.region ? ' on' : ''}" data-region="${esc(id)}"><span><b>${esc(name)}</b><small>${count(id)} sentier${count(id) > 1 ? 's' : ''}</small></span></button>`;
    modal({
      title: 'Choisir une région',
      html: `<div class="pub-g">${line('', 'Toutes les régions')}${tops().map(r => line(r.id, r.name) + [...state.map.regions.values()].filter(s => s.parentId === r.id).sort(byName).map(s => line(s.id, s.name, true)).join('')).join('')}</div>`,
      buttons: [{ label: 'Fermer', cls: 'ghost', value: null }],
    });
    $('#modal .modal-body').addEventListener('click', e => {
      const b = e.target.closest('[data-region]');
      if (!b) return;
      $('#modal .modal-actions .btn').click();
      if (state.open) closeSheet();
      setRegion(b.dataset.region);
    });
  }

  /* ================= Sans réseau ================= */
  function whenText(ts) {
    const d = new Date(ts), h = hour(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
    return iso(d) === iso(new Date()) ? `aujourd'hui à ${h}` : `le ${shortDay(iso(d))} à ${h}`;
  }
  function renderOff() {
    const el = $('#offbar'), on = state.failed && !!state.map;
    el.hidden = !on;
    if (on) el.innerHTML = `<b>Sans réseau</b>État des sentiers vérifié ${esc(whenText(state.at))}. Une fermeture récente peut manquer.`;
  }

  /* ================= Position ================= */
  const gps = state.gps;
  function gpsReady() {
    if (!('geolocation' in navigator) || !window.isSecureContext) { toast('Ce navigateur ne donne pas la position.', 'error'); return false; }
    return true;
  }
  function gpsError(err) {
    toast(err.code === 1 ? 'Localisation refusée. Autorisez-la dans les réglages du navigateur, puis rechargez la page.' : 'Position introuvable. Réessayez à découvert.', 'error');
  }
  function gpsDot(pos) {
    const { latitude, longitude, accuracy } = pos.coords;
    gps.latlng = L.latLng(latitude, longitude);
    gps.acc = accuracy;
    gps.ts = Date.now();
    me.clearLayers();
    L.circle(gps.latlng, { radius: accuracy, color: '#2563eb', weight: 1, fillOpacity: .1, interactive: false }).addTo(me);
    L.circleMarker(gps.latlng, { radius: 7, color: '#fff', weight: 3, fillColor: '#2563eb', fillOpacity: 1, interactive: false }).addTo(me);
    Car.moved();
    Chasse.moved();
  }
  function paintLocate() {
    const b = $('#btn-locate');
    b.classList.toggle('on', gps.follow);
    b.setAttribute('aria-pressed', gps.follow);
  }
  function stopFollow() { gps.follow = false; paintLocate(); }
  function follow() {
    const v = visibleBox(), z = Math.max(map.getZoom(), 15);
    const off = [innerWidth / 2 - (v.l + v.r) / 2, innerHeight / 2 - (v.t + v.b) / 2];
    map.setView(map.unproject(map.project(gps.latlng, z).add(off), z), z, { animate: false });
  }
  function locate() {
    if (gps.watchId != null) {
      if (gps.follow) { navigator.geolocation.clearWatch(gps.watchId); gps.watchId = null; me.clearLayers(); stopFollow(); return; }
      gps.follow = true;
      paintLocate();
      if (gps.latlng) follow();
      return;
    }
    if (!gpsReady()) return;
    toast('Recherche de la position…');
    gps.follow = true;
    paintLocate();
    let found = false;
    gps.watchId = navigator.geolocation.watchPosition(pos => { found = true; gpsDot(pos); if (gps.follow) follow(); }, err => {
      if (found && err.code !== 1) return; // signal perdu en route : il revient seul
      navigator.geolocation.clearWatch(gps.watchId);
      gps.watchId = null;
      stopFollow();
      gpsError(err);
    }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
  }
  map.on('dragstart', stopFollow);

  /* ================= Menu ================= */
  const legend = () => modal({
    title: 'Lire la carte',
    html: `<div class="pub-legend">${[...Object.values(DIFFICULTIES).map(d => [`<i class="ln" style="--c:${d.color}"></i>`, d.label]), [`<i class="ln dash" style="--c:${LINK.color}"></i>`, 'Liaison entre deux sentiers'], [`<i class="ln dash" style="--c:${RED}"></i>`, 'Sentier fermé : ne pas s\'y engager'],
      ['<i class="pub-no"></i>', 'Fermé en ce moment'], ['<i class="pub-zone"></i>', 'Zone fermée (chasse, travaux…)'], ['<i class="pub-warn">!</i>', 'Problème signalé'], ['<i class="pub-park">P</i>', 'Parking'], ...(Chasse.any() ? [['<i class="tr"></i>', 'Trésor à trouver'], ['<i class="tr ok"></i>', 'Trésor déjà trouvé']] : [])].map(([m, l]) => `<div><span>${m}</span>${l}</div>`).join('')}</div>`,
    buttons: [{ label: 'Compris', cls: 'primary', value: null }],
  });
  // Un point sur la carte, quelques secondes : le problème marqué, ou celui choisi dans « Mes signalements ».
  function center(at) {
    const v = visibleBox(), z = Math.max(map.getZoom(), 16);
    stopFollow();
    map.setView(map.unproject(map.project(at, z).add([innerWidth / 2 - (v.l + v.r) / 2, innerHeight / 2 - (v.t + v.b) / 2]), z), z, { animate: false });
  }
  function showSpot(at, name = '') {
    center(at);
    const m = L.marker(at, { icon: icon('pub-warn sig-spot', '!', 32), title: name || 'Problème marqué', zIndexOffset: 500, interactive: false }).addTo(map);
    setTimeout(() => m.remove(), 12000);
  }
  const about = () => modal({
    title: 'À propos',
    html: `<p><b>VigiTrail</b> montre les sentiers que leurs gestionnaires ont choisi de rendre publics. Sur place, les panneaux et les consignes passent toujours avant cette carte.</p>
      <p><b>Vos données</b> : pas de compte, ni nom, ni e-mail. « Mon véhicule » reste sur votre appareil. Votre position n'est envoyée que si vous signalez un problème.</p>
      ${state.map?.reports ? `<p><b>Un signalement</b> envoie la position du problème, l'heure, la catégorie, la photo et le texte que vous ajoutez, et un numéro tiré au hasard pour ce téléphone. Ce numéro sert à vous montrer la réponse et à limiter le nombre d'envois ; il ne dit pas qui vous êtes. Les gestionnaires des sentiers lisent le signalement et décident. S'il est accepté, seuls la catégorie et l'endroit apparaissent sur la carte publique.</p>
      <p>Un signalement refusé est effacé après 30 jours, sans réponse après 90 jours. Pour faire effacer un signalement, écrivez à l'adresse ci-dessous avec la date et l'endroit. Responsable des données : Benoit Jacoby (NPIXELS).</p>` : ''}
      ${Chasse.any() ? `<p><b>Chasse aux trésors</b> : marquer un trésor envoie l'heure, le code de l'étiquette s'il y en a un, et un autre numéro tiré au hasard pour ce téléphone. L'image de la caméra n'est ni gardée ni envoyée. Votre position est vérifiée sur le téléphone, sans être envoyée. Ce numéro est effacé 30 jours après la chasse.</p>` : ''}
      <p><b>En cas d'accident, appelez le 112.</b></p>
      <p>Le détail, et vos droits : ${UI.privacyLink('page « Vie privée »')}</p>
      <p>Une question : <a href="mailto:support@vigitrail.app">support@vigitrail.app</a></p>`,
    buttons: [{ label: 'Fermer', cls: 'primary', value: null }],
  });
  function bind() {
    const menu = $('#menu'), btn = $('#btn-menu');
    const toggle = on => { menu.hidden = !on; btn.setAttribute('aria-expanded', on); };
    btn.addEventListener('click', e => { e.stopPropagation(); toggle(menu.hidden); });
    document.addEventListener('click', () => toggle(false));
    menu.addEventListener('click', e => { ({ legend, about, team, share: Share.open, mine: () => { closeList(); Signal.mine(); }, hunt: Chasse.open })[e.target.closest('[data-act]')?.dataset.act]?.(); });
    $('#btn-list').addEventListener('click', openList);
    $('#btn-region').addEventListener('click', pickRegion);
    $('#btn-locate').addEventListener('click', locate);
    $('#btn-car').addEventListener('click', () => { closeList(); if (Signal.isOpen() || Chasse.isOpen()) hideSheet(); if (Car.has()) Car.open(); else Car.place(); });
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || !$('#modal').hidden || Car.isOpen()) return;
      if (side.classList.contains('open')) closeList(); else if (state.open) closeSheet(); else if (Signal.isOpen()) Signal.close(); else if (Chasse.isOpen()) Chasse.close();
    });
    window.addEventListener('hashchange', openHash);
  }

  /* ================= Démarrage ================= */
  function renderAll() {
    if (state.region && state.map && !regionById(state.region)) { state.region = ''; store.set(REGION, ''); }
    Signal.allow(!!state.map?.reports);
    Chasse.allow(!!state.map?.hunt);
    renderRegion();
    renderList();
    if (state.open) {
      const t = trailById(state.open);
      if (t) showSheet(trailHTML(t)); else closeSheet(); // retiré du public entre-temps
    }
    renderMap();
  }
  const wanted = () => new URLSearchParams(location.hash.slice(1)).get('s');
  function openHash() {
    const id = wanted();
    if (Qr.parse(location.href)) { // étiquette lue avec l'appareil photo du téléphone
      history.replaceState(null, '', location.pathname);
      toast('Touchez le trésor sur la carte, puis scannez son étiquette.');
      return true;
    }
    if (!id || !state.map || id === state.open) return !!id;
    if (trailById(id)) openTrail(id); else { history.replaceState(null, '', location.pathname); toast('Ce sentier n\'est pas ou plus sur la carte publique.', 'error'); }
    return true;
  }

  async function init() {
    Car.init({
      map, modal, formModal, confirmBox, esc, toast, visibleBox, stopFollow, compressImage, gpsError, gpsReady, gpsDot,
      guard: async () => { if (state.open) closeSheet(); return true; },
      closeSidebar: closeList, modeClick: () => false, inMode: () => false, requestPersist: () => navigator.storage?.persist?.().catch(() => {}),
      gps: () => ({ latlng: gps.latlng, ts: gps.ts, watching: gps.watchId != null }), busy: () => !!state.open || Signal.isOpen() || Chasse.isOpen() || !$('#modal').hidden,
    });
    Signal.init({
      esc, toast, confirmBox, gpsReady, rpc, gps: () => gps, trails: all, problems: () => state.map?.problems || [],
      km: (m, exact) => (exact && m < 1000 ? metres(m) : km(m)), when: whenText, show: showSpot, close: act => `<button type="button" class="pub-x" data-sig="${act}" aria-label="Fermer">${CLOSE}</button>`,
      sheet: showSheet, hideSheet, clear: () => { closeList(); if (state.open) closeSheet(); Chasse.leave(); }, persist: () => navigator.storage?.persist?.().catch(() => {}),
    });
    Chasse.init({
      map, esc, toast, gpsReady, rpc, gps: () => gps, trails: rid => all().filter(t => has(rid, t.regionId)), km: (m, exact) => (exact && m < 1000 ? metres(m) : km(m)), when: whenText,
      sheet: showSheet, hideSheet, center, fit, clear: () => { closeList(); if (state.open) closeSheet(); Signal.leave(); }, persist: () => navigator.storage?.persist?.().catch(() => {}),
      go: at => go(at, 'Endroit du trésor', 'du trésor'),
    });
    bind();
    if (Qr.parse(location.href)) openHash();
    const linked = !!wanted(), first = store.get(MODE) !== 'public' && !signedIn() && !linked;
    renderList();
    if (first) showSheet(welcomeHTML);
    try {
      const old = (await DB.meta('publicMap')).value;
      if (old?.map) { state.map = accept(old.map); state.v = String(old.v || ''); state.at = Number(old.at) || 0; renderAll(); fitAll(); }
      await Car.load();
    } catch (err) { console.warn('Stockage local indisponible', err); }
    const had = !!state.map;
    await refresh();
    if (state.map) { if (!had) fitAll(); if (linked) openHash(); }

    let key = '';
    setInterval(() => { // une fermeture commence ou se termine : la carte suit, sans attendre
      if (document.hidden || !state.map) return;
      const k = state.map.closures.map(c => (active(c) ? 1 : 0)).join('');
      if (key && k !== key) renderAll(); else renderAge();
      key = k || '-';
      if (Date.now() - state.at > EVERY) refresh();
    }, 30000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - state.at > 60000) refresh(); });
    window.addEventListener('online', () => refresh());
    window.addEventListener('offline', () => { state.failed = true; renderOff(); });
    window.addEventListener('resize', () => { if (!box.hidden) document.body.style.setProperty('--sheet-h', box.offsetHeight + 'px'); });
  }
  init();

  if ('serviceWorker' in navigator && window.isSecureContext && window.top === window) {
    window.addEventListener('load', () => navigator.serviceWorker.register('../sw.js').catch(err => console.warn('Service worker non enregistré :', err)));
  }
})();

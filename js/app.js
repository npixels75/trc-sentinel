/* VigiTrail — gestion locale de sentiers.
   Toutes les données restent dans le navigateur (IndexedDB). */
(() => {
  'use strict';
  if (window.vtLeaving) return; // la page part vers la carte publique (js/entree.js)

  /* ================= Icônes (traits) ================= */
  const svg = d => `<svg viewBox="0 0 24 24" class="i">${d}</svg>`;
  const ICON = {
    alert: svg('<path d="M12 3.5 2.5 20h19L12 3.5z"/><path d="M12 10v4.5M12 17.2v.3"/>'),
    wrench: svg('<path d="M14.7 6.3a4 4 0 0 0-5.3 5.3L3.5 17.5l3 3 5.9-5.9a4 4 0 0 0 5.3-5.3l-2.4 2.4-2.6-.5-.5-2.6 2.5-2.3z"/>'),
    camera: svg('<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>'),
    pin: svg('<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>'),
    route: svg('<circle cx="6" cy="18" r="2"/><circle cx="18" cy="6" r="2"/><path d="M8 18h6a3.5 3.5 0 0 0 0-7h-4a3.5 3.5 0 0 1 0-7h6"/>'),
    tasks: svg('<rect x="5" y="4" width="14" height="17" rx="2.5"/><path d="M9 4V3h6v1M9 12.5l2 2 4-4"/>'),
    ruler: svg('<path d="M3.5 16.5 16.5 3.5l4 4-13 13z"/><path d="M7.5 12.5l2 2M10.5 9.5l2 2M13.5 6.5l2 2"/>'),
    dots: svg('<circle cx="6" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18" cy="12" r="1.3"/>'),
    close: svg('<path d="M6 6l12 12M18 6 6 18"/>'),
    back: svg('<path d="M15 5l-7 7 7 7"/>'),
    zone: svg('<path d="M4 7.5 11 4l9 4-2 11-12 1z"/>'),
    line: svg('<path d="M4 18c4-1 5-11 9-11 3 0 4 4 7 3"/>'),
    arrow: svg('<path d="M5 19 19 5M10 5h9v9"/>'),
    text: svg('<path d="M5 7V4.5h14V7M12 4.5V20M9 20h6"/>'),
    bridge: svg('<path d="M2.5 15.5h19M5 15.5v-2.5a7 7 0 0 1 14 0v2.5M9 15.5V11M15 15.5V11M12 15.5v-5"/><path d="M4 19h16"/>'),
    parking: svg('<path d="M8.5 19.5V4.5h5.2a4.3 4.3 0 0 1 0 8.6H8.5" style="stroke-width:2.8"/>'),
    clock: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/>'),
    hours: svg('<path d="M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9s8 4 8 9"/>'),
    check: svg('<path d="M4 7l1.5 1.5L8 6M4 16l1.5 1.5L8 15M11 7.5h9M11 16.5h9"/>'),
    folder: svg('<path d="M3.5 6.5h6l2 2.5h9v10h-17z"/>'),
    lock: svg('<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>'),
    share: svg('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-4 3-6.5 6.5-6.5s6.5 2.5 6.5 6.5M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.2c2.2 1 3.5 3 3.5 5.8"/>'),
    mic: svg('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/>'),
    play: svg('<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>'),
    stop: svg('<rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor"/>'),
    pencil: svg('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>'),
    closed: svg('<circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/>'),
  };

  /* ================= Référentiels ================= */
  const TYPES = {
    probleme: { label: 'Problème', icon: ICON.alert, color: '#c0392b' },
    tache: { label: 'Tâche', icon: ICON.wrench, color: '#2f6fb0' },
    photo: { label: 'Photo', icon: ICON.camera, color: '#7a5bb5' },
    poi: { label: "Point d'intérêt", icon: ICON.pin, color: '#1f4d36' },
  };
  const typeOf = p => TYPES[p.type] || TYPES.poi; // type inconnu (version plus récente ailleurs) : affiché comme un point d'intérêt
  const isWork = type => type === 'probleme' || type === 'tache';
  const CATEGORIES = ['Arbre tombé', 'Érosion', 'Eau / drainage', 'Boue', 'Balisage / panneau',
    'Passerelle / structure', 'Végétation', 'Déchets', 'Autre'];
  const PRIORITIES = {
    critique: { label: 'Critique', color: '#b91c1c', rank: 0 },
    haute: { label: 'Haute', color: '#c2410c', rank: 1 },
    moyenne: { label: 'Moyenne', color: '#ca8a04', rank: 2 },
    basse: { label: 'Basse', color: '#65a30d', rank: 3 },
  };
  const STATUSES = { nouveau: 'Nouveau', en_cours: 'En cours', en_attente: 'En attente', termine: 'Terminé' };
  const DIFFICULTIES = {
    facile: { label: 'Facile', color: '#16a34a' },
    moyen: { label: 'Moyen', color: '#2563eb' },
    difficile: { label: 'Difficile', color: '#dc2626' },
    expert: { label: 'Très difficile', color: '#111827' },
  };
  const TRAIL_TYPES = {
    sentier: { label: 'Sentier' },
    liaison: { label: 'Liaison', color: '#ea7a0c' },
  };
  // Aspect d'un sentier : la couleur suit la difficulté, sauf pour une liaison (orange, en pointillés).
  const isLiaison = t => t.type === 'liaison';
  // Le sens d'un sentier est l'ordre de ses points : départ au premier, arrivée au dernier.
  const TRAIL_WAYS = { double: { label: 'Double sens' }, unique: { label: 'Sens unique' } };
  const trailLook = t => isLiaison(t)
    ? { color: TRAIL_TYPES.liaison.color, dashArray: '10 8', lineCap: 'butt' }
    : { color: (DIFFICULTIES[t.difficulty] || DIFFICULTIES.moyen).color, dashArray: t.status === 'ferme' ? '8 8' : null, lineCap: 'round' };
  const TRAIL_STATUSES = {
    ouvert: { label: 'Ouvert', color: '#16a34a' },
    travaux: { label: 'Travaux', color: '#c2410c' },
    ferme: { label: 'Fermé', color: '#dc2626' },
  };
  const ACTIVITIES = {
    rando: 'Randonnée', trail: 'Trail / course', vtt: 'VTT', raquette: 'Raquette',
    ski: 'Ski de fond', equestre: 'Équestre', multi: 'Multi-activités',
  };
  // Pratiques autorisées sur un sentier (plusieurs possibles). Remplace l'ancienne « activité » unique.
  const PRACTICES = {
    enduro: 'VTT Descente / enduro', vtt: 'VTT', vae: 'Vélo électrique', rando: 'Randonnée', trail: 'Trail / course',
  };
  const practicesOf = t => Array.isArray(t.practices) ? t.practices.filter(k => PRACTICES[k])
    : PRACTICES[t.activity] ? [t.activity] : [];
  // Niveau technique : échelle VTT S0 à S5 (celle d'OpenStreetMap, « mtb:scale »).
  const TECH_LEVELS = {
    S0: { label: 'S0', hint: 'Roulant, sans obstacle' },
    S1: { label: 'S1', hint: 'Petits obstacles : racines, pierres' },
    S2: { label: 'S2', hint: 'Marches et racines plus hautes, virages serrés' },
    S3: { label: 'S3', hint: 'Passages rocheux, marches hautes, épingles' },
    S4: { label: 'S4', hint: 'Très raide, épingles serrées, gros obstacles' },
    S5: { label: 'S5', hint: 'Extrême, réservé aux experts' },
  };
  const PHYS_LEVELS = {
    1: { label: '1', hint: 'Très facile' }, 2: { label: '2', hint: 'Facile' }, 3: { label: '3', hint: 'Moyen' },
    4: { label: '4', hint: 'Soutenu' }, 5: { label: '5', hint: 'Très exigeant' },
  };
  const levelText = t => [TECH_LEVELS[t.tech] && `Technique ${t.tech}`, PHYS_LEVELS[t.phys] && `Physique ${t.phys}/5`].filter(Boolean).join(' · ');
  // Fermetures datées d'un sentier ou d'une zone.
  const CLOSURE_REASONS = {
    chasse: 'Battue de chasse', travaux: 'Travaux', coupe: 'Coupe de bois', evenement: 'Événement', danger: 'Danger', autre: 'Autre',
  };
  const CLOSED_COLOR = '#6b7280';

  const SHAPE_KINDS = {
    zone: { label: 'Zone', icon: ICON.zone, min: 3 },
    ligne: { label: 'Ligne', icon: ICON.line, min: 2 },
    fleche: { label: 'Flèche', icon: ICON.arrow, min: 2 },
    texte: { label: 'Texte', icon: ICON.text, min: 1 },
  };
  const ZONE_CATS = {
    chantier: { label: 'Chantier' }, fermeture: { label: 'Fermeture' }, coupe: { label: 'Coupe de bois' },
    danger: { label: 'Danger' }, parking: { label: 'Stationnement' }, autre: { label: 'Autre' },
  };
  const STRUCT_TYPES = {
    passerelle: { label: 'Passerelle / pont' }, panneau: { label: 'Panneau / balisage' },
    escalier: { label: 'Escalier / marches' }, barriere: { label: 'Barrière / garde-corps' },
    caillebotis: { label: 'Caillebotis / platelage' }, drainage: { label: 'Buse / drainage' },
    mobilier: { label: 'Banc / table' }, abri: { label: 'Abri / refuge' },
    // Parking : pastille bleue et « P » blanc, comme le panneau routier, quel que soit son état.
    parking: { label: 'Parking', color: '#1d5fbf', icon: 'parking' }, autre: { label: 'Autre ouvrage' },
  };
  // Couleur et pictogramme d'un ouvrage : ceux de son type s'il en a, sinon la couleur de son état.
  const structLook = s => {
    const t = STRUCT_TYPES[s.kind];
    return { color: t?.color || (CONDITIONS[s.condition] || CONDITIONS.bon).color, icon: ICON[t?.icon] || ICON.bridge };
  };
  const CONDITIONS = {
    bon: { label: 'Bon', color: '#16a34a' },
    surveiller: { label: 'À surveiller', color: '#ca8a04' },
    degrade: { label: 'Dégradé', color: '#ea580c' },
    dangereux: { label: 'Dangereux', color: '#b91c1c' },
  };
  const INTERVALS = { 0: 'Aucune', 1: 'Tous les mois', 3: 'Tous les 3 mois', 6: 'Tous les 6 mois', 12: 'Tous les ans', 24: 'Tous les 2 ans', custom: 'Personnalisé…' };
  // Fréquence personnalisée : « tous les everyN everyUnit ». Unité : [libellé, durée approximative en jours].
  const EVERY_UNITS = { j: ['jours', 1], s: ['semaines', 7], m: ['mois', 30], a: ['ans', 365] };
  const CHECK_INTERVALS = { 0: 'Sans répétition', 1: 'Tous les mois', 3: 'Tous les 3 mois', 6: 'Tous les 6 mois', 12: 'Tous les ans' };
  const CHECK_MODELS = {
    mensuelle: { name: 'Tournée mensuelle', interval: 1, items: ['Balisage visible et en place', 'Aucun arbre en travers', 'Végétation ne gêne pas le passage', 'Pas d\'érosion ni de ravinement', 'Drainage et buses dégagés', 'Passerelles et barrières en bon état', 'Pas de déchets'] },
    saison: { name: 'Ouverture de saison', interval: 12, items: ['Sentier dégagé sur toute sa longueur', 'Panneaux de départ lisibles', 'Balisage refait si besoin', 'Ouvrages inspectés', 'Bancs et tables en bon état', 'État du sentier mis à jour dans l\'app'] },
    tempete: { name: 'Après tempête', interval: 0, items: ['Arbres tombés ou menaçants', 'Branches suspendues', 'Passerelles et berges', 'Coulées de boue ou éboulements', 'Accès et stationnement'] },
  };
  const SHAPE_COLORS = ['#dc2626', '#f97316', '#eab308', '#16a34a', '#2563eb', '#7c3aed', '#111827'];

  /* ================= Utilitaires ================= */
  const $ = (s, r = document) => r.querySelector(s);
  const { esc, toast, modal, confirmBox, formModal, compressImage, guideLinks } = UI; // communs avec la carte publique (js/ui.js)
  const uid = () => (window.crypto && crypto.randomUUID)
    ? crypto.randomUUID()
    : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
  const fmtDate = ts => ts ? new Date(ts).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
  const fmtDateTime = ts => ts ? new Date(ts).toLocaleString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
  const today = () => new Date().toISOString().slice(0, 10);
  const isMobile = () => window.matchMedia('(max-width: 800px)').matches;
  const plural = (n, s, p) => `${n} ${n > 1 ? (p || s + 's') : s}`;
  const fmtPos = (lat, lng) => `${lat.toFixed(5)}, ${lng.toFixed(5)}`;

  function download(filename, data, mime) {
    const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  const blobToDataURL = blob => new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });
  function dataURLToBlob(dataUrl) {
    const [head, b64] = dataUrl.split(',');
    const mime = (head.match(/data:([^;]+)/) || [])[1] || 'image/jpeg';
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  let persistAsked = false;
  function requestPersist() {
    if (persistAsked || !navigator.storage?.persist) return;
    persistAsked = true;
    navigator.storage.persist().catch(() => {});
  }

  /* ================= État ================= */
  const state = {
    trails: new Map(),
    points: new Map(),
    shapes: new Map(),
    structures: new Map(),
    projects: new Map(),
    checklists: new Map(),
    rounds: new Map(),
    regions: new Map(),
    closures: new Map(),
    region: localStorage.getItem('jalon.region') || '', // région ou secteur choisi ('' : tout le réseau)
    linked: false,     // appareil rattaché au réseau partagé
    returnRound: null, // tournée à rouvrir après un signalement
    placeKind: 'point',
    placePreset: null,
    cal: { y: new Date().getFullYear(), m: new Date().getMonth(), sel: null, color: localStorage.getItem('jalon.calColor') === 'category' ? 'category' : 'priority' },
    mode: null,      // null | 'place' | 'draw' | 'edit' | 'shape' | 'spot'
    draw: null,
    shape: null,
    edit: null,
    form: null,
    tab: 'points',
    filters: { q: '', types: new Set(Object.keys(TYPES)), status: 'all', sort: 'priority', qt: '', trailStatus: 'all', practice: 'all', qs: '', qo: '', structState: 'all', qp: '', qc: '', qf: '', closureState: 'current' },
    gps: { watchId: null, latlng: null, acc: null, ts: 0, follow: false, zoomIn: false, heading: null, headingTs: 0, from: null }, // follow : la carte suit la position
  };

  /* ================= Carte ================= */
  const BASES = {
    'Topographique (OpenTopoMap)': L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
      subdomains: 'abc', maxNativeZoom: 17, maxZoom: 19, crossOrigin: true,
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, SRTM | Style © <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)',
    }),
    'OpenStreetMap': L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxNativeZoom: 19, maxZoom: 19, crossOrigin: true, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }),
  };

  const map = L.map('map', { zoomControl: false, maxZoom: 19, worldCopyJump: true }).setView([46.6, 2.4], 6);
  const savedBase = localStorage.getItem('jalon.base');
  const startBase = BASES[savedBase] ? savedBase : 'Topographique (OpenTopoMap)';
  BASES[startBase].addTo(map);
  map.on('baselayerchange', e => localStorage.setItem('jalon.base', e.name));

  // Les dessins (zones, lignes) passent sous les sentiers pour ne pas gêner les clics.
  map.createPane('shapes').style.zIndex = 350;
  const shapeGroup = L.layerGroup().addTo(map);
  const closureGroup = L.layerGroup().addTo(map); // zones fermées, par-dessus leur dessin
  const trailGroup = L.layerGroup().addTo(map);
  const arrowGroup = L.layerGroup(); // sens de parcours, affiché avec les sentiers
  const structGroup = L.layerGroup().addTo(map);
  const pointGroup = L.layerGroup().addTo(map);
  const editGroup = L.layerGroup().addTo(map);
  const tempGroup = L.layerGroup().addTo(map);
  // Ma position : au-dessus des sentiers et de leurs flèches, même quand ils sont redessinés, et sous les repères. Aucun toucher.
  Object.assign(map.createPane('ways').style, { zIndex: 580, pointerEvents: 'none' });
  Object.assign(map.createPane('me').style, { zIndex: 590, pointerEvents: 'none' });
  const gpsGroup = L.layerGroup().addTo(map);
  const profileGroup = L.layerGroup().addTo(map);
  const trackGroup = L.layerGroup().addTo(map);

  const layersControl = L.control.layers(BASES, { 'Sentiers': trailGroup, 'Points': pointGroup, 'Ouvrages': structGroup, 'Dessins': shapeGroup }, { position: 'topright' }).addTo(map);
  L.control.zoom({ position: 'topright', zoomInTitle: 'Zoomer', zoomOutTitle: 'Dézoomer' }).addTo(map);
  L.control.scale({ imperial: false, position: 'bottomright' }).addTo(map);
  map.on('moveend', () => {
    const c = map.getCenter();
    localStorage.setItem('jalon.view', JSON.stringify({ lat: c.lat, lng: c.lng, z: map.getZoom() }));
    renderArrows();
  });

  const VTX_ICON = L.divIcon({ className: 'vtx-wrap', html: '<i></i>', iconSize: [30, 30] });
  const VTX_SEL = L.divIcon({ className: 'vtx-wrap sel', html: '<i></i>', iconSize: [30, 30] });
  const MID_ICON = L.divIcon({ className: 'mid-wrap', html: '<i></i>', iconSize: [26, 26] });

  // Zone de carte réellement visible (hors panneaux flottants).
  function visibleBox() {
    const W = window.innerWidth, H = window.innerHeight;
    const box = { l: 0, t: 0, r: W, b: H };
    const panel = $('#panel'), side = $('#sidebar'), brand = $('.brandbar');
    box.t = Math.max(...[brand, $('#trackbar'), $('#chronobar'), $('#sharebar')].map(el => el.getBoundingClientRect().bottom));
    if (isMobile()) {
      if (!panel.hidden) box.b = Math.min(box.b, sheetForm() ? H - snapHeight(state.form.snap) : panel.getBoundingClientRect().top);
      else if (side.classList.contains('open')) box.b = Math.min(box.b, side.getBoundingClientRect().top);
    } else {
      box.l = side.getBoundingClientRect().right;
      if (!panel.hidden) box.r = panel.getBoundingClientRect().left;
    }
    return box;
  }
  function focusOn(latlng, zoom) {
    const z = zoom ?? map.getZoom();
    const v = visibleBox();
    const off = [window.innerWidth / 2 - (v.l + v.r) / 2, window.innerHeight / 2 - (v.t + v.b) / 2];
    const pt = map.project(latlng, z).add(off);
    // Aller voir un élément loin de soi arrête le suivi de la position.
    const me = state.gps.latlng;
    if (me && map.project(me, z).distanceTo(map.project(latlng, z)) > Math.min(window.innerWidth, window.innerHeight) / 2) stopFollow();
    map.setView(map.unproject(pt, z), z);
  }
  function fitPadding() {
    const v = visibleBox();
    const sheet = sheetForm(), side = isMobile() ? 22 : 40;
    // Smartphone : une fiche haute ne laisse qu'une bande de carte. Cadrer dedans dézoomerait
    // beaucoup trop, donc on cadre sur toute la carte, visible une fois la fiche fermée.
    if (isMobile() && v.b - v.t < 300 && (!sheet || sheet.snap === 'high')) v.b = window.innerHeight;
    return {
      paddingTopLeft: [v.l + side, v.t + 30],
      paddingBottomRight: [window.innerWidth - v.r + side, window.innerHeight - v.b + (sheet && sheet.snap !== 'high' ? 30 : 90)],
      maxZoom: 17,
    };
  }
  function fitCoords(coords) {
    if (!coords.length) return;
    const bounds = L.latLngBounds(coords);
    if (state.gps.latlng && !bounds.pad(.3).contains(state.gps.latlng)) stopFollow();
    map.fitBounds(bounds, fitPadding());
  }
  function fitAll() {
    const coords = [];
    state.trails.forEach(t => { if (inRegion.trail(t)) coords.push(...t.coords); });
    state.points.forEach(p => { if (inRegion.place(p)) coords.push([p.lat, p.lng]); });
    state.shapes.forEach(s => { if (inRegion.place(s)) coords.push(...s.coords); });
    state.structures.forEach(s => { if (inRegion.place(s)) coords.push([s.lat, s.lng]); });
    if (coords.length === 1) map.setView(coords[0], 15);
    else if (coords.length) fitCoords(coords);
  }

  /* ================= Régions ================= */
  // Deux niveaux : une région et ses secteurs (parentId). Un sentier est rangé dans l'une ou l'autre.
  const byName = (a, b) => (a.name || '').localeCompare(b.name || '', 'fr');
  const regionById = id => (id && state.regions.get(id)) || null;
  const regionLabel = id => { const r = regionById(id); if (!r) return ''; const p = regionById(r.parentId); return p ? `${p.name} › ${r.name}` : r.name; };
  const topRegions = () => [...state.regions.values()].filter(r => !regionById(r.parentId)).sort(byName);
  const sectorsOf = id => [...state.regions.values()].filter(r => r.parentId === id).sort(byName);
  // Couleur d'une région dans les listes (.rg de css/app.css). Dans l'ordre de création : une région ajoutée ne change pas celle des autres.
  const REGION_HUES = 6;
  function regionHues() {
    const order = topRegions().sort((a, b) => (a.created || 0) - (b.created || 0) || (a.id < b.id ? -1 : 1));
    return new Map(order.map((r, i) => [r.id, i % REGION_HUES]));
  }
  // Une région et ses secteurs dans un même cadre. line(r, sub) écrit une ligne ; tag : 'li' dans une liste, sinon 'div'.
  function regionGroups(line, tag = 'li') {
    const hues = regionHues();
    return topRegions().map(r => {
      const rows = line(r, false) + sectorsOf(r.id).map(s => line(s, true)).join('');
      return `<${tag} class="rg rg-${hues.get(r.id)}">${tag === 'li' ? `<ul>${rows}</ul>` : rows}</${tag}>`;
    }).join('');
  }
  // Ce qui est rangé dans regionId fait-il partie de la région choisie sel ('' : tout le réseau) ?
  function regionHas(sel, regionId) {
    if (!sel) return true;
    const r = regionById(regionId);
    return !!r && (r.id === sel || r.parentId === sel);
  }
  const trailRegion = t => (t && regionById(t.regionId)) ? t.regionId : null;
  // Points, ouvrages, dessins : la région de leur sentier, sinon celle du sentier le plus proche (3 km au plus).
  const placeCache = new Map();
  function placeRegion(x) {
    if (!state.regions.size) return null;
    if (x.trailId && state.trails.has(x.trailId)) return trailRegion(state.trails.get(x.trailId));
    const at = x.coords ? (x.coords.length ? Geo.centroid(x.coords) : null) : [x.lat, x.lng];
    if (!at || !Number.isFinite(at[0]) || !Number.isFinite(at[1])) return null;
    const key = `${at[0].toFixed(5)},${at[1].toFixed(5)}`;
    if (placeCache.has(key)) return placeCache.get(key);
    // Dans le contour d'un secteur (ou à défaut d'une région) : il est rangé là.
    const inside = [...state.regions.values()].filter(r => hasOutline(r) && Geo.inPolygon(at, r.outline))
      .sort((a, b) => (a.parentId ? 0 : 1) - (b.parentId ? 0 : 1))[0];
    if (inside) { placeCache.set(key, inside.id); return inside.id; }
    let best = null, min = 3000;
    state.trails.forEach(t => {
      const d = Geo.distToLine(at, t.coords);
      if (d < min) { min = d; best = trailRegion(t); }
    });
    placeCache.set(key, best);
    return best;
  }
  const inRegion = {
    trail: t => !state.region || regionHas(state.region, trailRegion(t)),
    place: x => !state.region || regionHas(state.region, placeRegion(x)),
    closure: c => !state.region || closureTrails(c).some(t => inRegion.trail(t)) || (!!closureZone(c) && inRegion.place(closureZone(c)))
      || closureRegions(c).some(rid => regionHas(state.region, rid) || regionHas(rid, state.region)),
    checklist: c => !state.region || c.targets.includes('all') || c.targets.some(id => state.trails.has(id) && inRegion.trail(state.trails.get(id))),
    project: pr => { if (!state.region) return true; const tasks = projectTasks(pr.id); return !tasks.length || tasks.some(inRegion.place); },
  };
  // Fiche enregistrée mais masquée par la région choisie : le dire, sinon elle semble perdue.
  function savedToast(text, store, id) {
    const x = state[store].get(id), seen = inRegion[store === 'trails' ? 'trail' : store === 'closures' ? 'closure' : 'place'];
    if (!x || seen(x)) { toast(text); return; }
    toast(`${text}, mais hors de la région affichée.`, '', { label: 'Tout afficher', run: () => {
      setRegion('');
      const at = x.coords || (Number.isFinite(x.lat) ? [[x.lat, x.lng]] : null);
      if (at?.length && !state.form && !state.mode) { if (at.length > 1) fitCoords(at); else focusOn(at[0], 16); }
    } });
  }
  const regPoints = () => [...state.points.values()].filter(inRegion.place);
  const regStructs = () => [...state.structures.values()].filter(inRegion.place);

  /* ================= Fermetures datées ================= */
  const closureStart = c => new Date(`${c.from}T${c.fromTime || '00:00'}`).getTime();
  const closureEnd = c => new Date(`${c.to || c.from}T${c.toTime || '23:59'}`).getTime() + 59999;
  const closureState = (c, now = Date.now()) => !c.from ? 'none' : now < closureStart(c) ? 'future' : now > closureEnd(c) ? 'past' : 'active';
  // Régions ou secteurs fermés en entier : leurs sentiers, y compris ceux rangés après coup.
  const closureRegions = c => (c.regionIds || []).filter(id => regionById(id));
  const closureHasTrail = (c, t) => (c.trailIds || []).includes(t.id) || closureRegions(c).some(rid => regionHas(rid, trailRegion(t)));
  const closureTrails = c => [...state.trails.values()].filter(t => closureHasTrail(c, t));
  const ownTrails = c => (c.trailIds || []).map(id => state.trails.get(id)).filter(Boolean); // cochés un par un
  // Contour permanent d'une région ou d'un secteur (dessiné dans ⋯ › Régions et secteurs).
  const hasOutline = r => Array.isArray(r?.outline) && r.outline.length >= 3;
  // Contours couverts par une fermeture : ceux des régions et secteurs fermés, et des secteurs d'une région fermée.
  const closureOutlines = c => {
    const out = new Map();
    closureRegions(c).forEach(rid => [regionById(rid), ...sectorsOf(rid)].forEach(r => { if (hasOutline(r)) out.set(r.id, r); }));
    return [...out.values()];
  };
  const closureZone = c => { const s = c.zoneId && state.shapes.get(c.zoneId); return s && s.kind === 'zone' && s.coords?.length >= 3 ? s : null; };
  const activeClosures = () => [...state.closures.values()].filter(c => closureState(c) === 'active');

  /* ================= Droits du compte ================= */
  // Régions d'une fiche, comme private.regions_of dans la base. null : une partie de la fiche n'a pas de région.
  const topRegion = id => { const r = regionById(id); return r ? (regionById(r.parentId) ? r.parentId : r.id) : null; };
  const trailTop = id => topRegion(trailRegion(state.trails.get(id)));
  function placesOf(store, x) {
    let out;
    if (store === 'trails') return [topRegion(x.regionId)];
    if (store === 'regions') return [x.parentId ? topRegion(x.parentId) : x.id];
    if (['points', 'structures', 'shapes'].includes(store)) return [topRegion(placeRegion(x))];
    if (store === 'projects') out = [...state.points.values()].filter(p => p.projectId === x.id && !p.private).map(p => topRegion(placeRegion(p)));
    else if (store === 'checklists') out = (x.targets || []).map(trailTop);
    else if (store === 'rounds') out = [trailTop(x.target)];
    else {
      const zone = x.zoneId && state.shapes.get(x.zoneId);
      out = [...(x.trailIds || []).map(trailTop), ...(x.regionIds || []).map(topRegion), ...(zone ? [topRegion(placeRegion(zone))] : [])];
    }
    return out.length ? [...new Set(out)] : [null];
  }
  const awayRegion = top => !!top && !Team.free() && !Team.regions().includes(top); // région d'une autre équipe
  const ownTrail = t => !awayRegion(topRegion(trailRegion(t)));
  const regionNames = ids => ids.map(id => `« ${regionById(id)?.name || '?'} »`).join(', ');
  // Droits sur une fiche telle qu'elle est enregistrée. Sans fiche : droit d'en créer une, la région étant vérifiée à l'enregistrement.
  function levelOf(store, cur) {
    const fresh = !cur || !!cur._denied;
    const o = { fresh, author: fresh || Sync.author(cur), places: fresh ? [] : placesOf(store, cur) };
    return { ...Team.edit(store, cur || {}, o), del: !!cur && (!!cur._denied || Team.remove(store, cur, o)), places: o.places, author: o.author };
  }
  // Pourquoi cette fiche ne peut pas être enregistrée ainsi ('' : elle peut l'être).
  function refusal(store, x) {
    if (Team.free()) return '';
    const lv = levelOf(store, x.id ? state[store].get(x.id) : null);
    if (!lv.all) return lv.limited.length ? '' : 'Vos droits ne permettent pas ce changement.';
    const places = placesOf(store, x), away = places.filter(awayRegion);
    if (away.length) return `Impossible ici : c'est dans la région ${regionNames(away)}, qui n'est pas la vôtre.`;
    return places.includes(null) && !lv.author ? 'Cette fiche doit rester dans une de vos régions.' : '';
  }
  const refused = (store, x) => { const why = refusal(store, x); if (why) toast(why, 'error'); return !!why; };

  // Ce qu'un droit limité permet dans une fiche : champs, actions, ajout de fichiers.
  const LIMITS = {
    tache: { fields: ['status'], acts: ['add-time', 'rm-time', 'chrono-start', 'chrono-stop', 'stage-photo', 'rec-voice', 'stop-voice', 'rm-photo', 'rm-voice'], files: true, label: 'l\'avancement, les heures, vos photos et vos notes vocales' },
    projets: { fields: ['projectId'], acts: [], label: 'le projet' },
    etat: { fields: ['status'], acts: [], label: 'l\'état du sentier' },
    controle: { fields: ['condition'], acts: ['add-insp', 'rm-insp', 'rec-voice', 'stop-voice', 'rm-photo', 'rm-voice'], files: true, label: 'l\'état, les inspections, vos photos et vos notes vocales' },
  };
  const READ_ACTS = new Set(['close', 'view', 'play-voice', 'open-item', 'snap-profile', 'snap-full', 'profile', 'show-points']);
  const canRegions = () => Team.can('secteurs') || Team.can('fermetures');
  // Photo ou note vocale : chacun peut toujours retirer ou annoter les siennes, tant qu'il peut agir sur la fiche.
  const ownFile = (f, x) => f.level.all || (!!x && f.level.limited.some(k => LIMITS[k].files) && (x.isNew || Sync.author(x)));
  function mayAct(f, act, el) {
    if (Team.free() || READ_ACTS.has(act)) return true;
    const lv = f.level || levelOf(f.kind + 's', null), away = lv.places.some(awayRegion);
    if (act === 'save') return lv.all || lv.limited.length > 0;
    if (act === 'delete') return lv.del;
    if (act === 'report') return Team.can('rapport');
    if (act === 'trail-gpx') return Team.can('export');
    if (act === 'make-task') return Team.can('signaler') && !away;
    if (act === 'close-trail') return Team.can('fermetures') && !away;
    if (act === 'manage-regions') return canRegions();
    if (act === 'proj-new-task' || act === 'round-report') return Team.can('signaler') && lv.all;
    if (act === 'start-round') {
      const { cid, target } = el.dataset, c = state.checklists.get(cid);
      return (!!c && !!checkStatus(c, target).open) || (Team.can('controle') && !awayRegion(trailTop(target)));
    }
    if (act === 'rm-photo' || act === 'stage-photo') return act === 'stage-photo' ? lv.all || lv.limited.includes('tache') : ownFile(f, f.photos?.find(x => x.id === el.dataset.pid));
    if (act === 'rm-voice') return ownFile(f, f.voices?.find(x => x.id === el.dataset.vid));
    return lv.all || lv.limited.some(k => LIMITS[k].acts.includes(act));
  }
  // Dernière touche d'une fiche affichée : ce que le compte ne peut pas changer est retiré ou verrouillé.
  function lockPanel() {
    const f = state.form, box = $('#panel');
    if (!f) return;
    f.level = levelOf(f.kind + 's', f.id ? state[f.kind + 's'].get(f.id) : null);
    const lv = f.level, cur = f.id && state[f.kind + 's'].get(f.id), full = Team.free();
    let note = '';
    if (!full) {
      box.querySelectorAll('[data-act]').forEach(b => { if (!mayAct(f, b.dataset.act, b)) b.remove(); });
      if (!lv.all) {
        const fields = new Set(lv.limited.flatMap(k => LIMITS[k].fields)), files = lv.limited.some(k => LIMITS[k].files);
        box.querySelectorAll('[data-full]').forEach(el => el.remove());
        box.querySelectorAll('input, select, textarea, .seg button, [data-color]').forEach(el => {
          if (fields.has(el.closest('[data-field]')?.dataset.field)) return;
          if (el.type === 'file') { if (!files) el.closest('label').remove(); return; }
          el.disabled = true;
        });
        const away = lv.places.filter(awayRegion);
        note = lv.limited.length ? `Vous pouvez changer ${lv.limited.map(k => LIMITS[k].label).join(', et ')}. Le reste est en lecture seule.`
          : away.length ? `Lecture seule : cette fiche est dans la région ${regionNames(away)}.`
          : lv.places.includes(null) && !lv.author ? 'Lecture seule : cette fiche n\'a pas de région. Son auteur et les administrateurs peuvent la modifier.'
          : 'Lecture seule : votre rôle ne permet pas de modifier cette fiche.';
        const foot = $('.panel-foot', box), quit = foot && $('[data-act="close"]', foot);
        if (quit && !$('[data-act="save"]', foot)) quit.textContent = 'Fermer';
      }
    }
    const warn = cur?._denied;
    if (warn) note = 'Cette fiche est seulement sur cet appareil : vos droits ne permettent pas de la partager. ' + (lv.all ? 'Changez sa région, ou voyez avec un administrateur.' : 'Voyez avec un administrateur.');
    $('.lock-note', box)?.remove();
    if (note) $('.panel-body', box)?.insertAdjacentHTML('afterbegin', `<p class="lock-note${warn ? ' warn' : ''}">${esc(note)}</p>`);
  }
  // Boutons de l'écran principal : data-need liste les droits dont un seul suffit.
  function paintRights() {
    document.querySelectorAll('[data-need]').forEach(el => el.classList.toggle('no-need', !el.dataset.need.split(' ').some(Team.can)));
  }
  function applyAccess(a) {
    if (JSON.stringify(a) === JSON.stringify(Team.access())) return;
    Team.set(a);
    paintRights();
    if (state.mode === 'place') renderPlaceBar();
    if (state.form && !state.form.saving) renderForm();
    renderAll();
  }
  // Fermeture en cours sur ce sentier (celle qui dure le plus longtemps s'il y en a plusieurs).
  function trailClosure(t) {
    let best = null;
    activeClosures().forEach(c => { if (closureHasTrail(c, t) && (!best || closureEnd(c) > closureEnd(best))) best = c; });
    return best;
  }
  const closureTitle = c => CLOSURE_REASONS[c.reason] || 'Fermeture';
  // Distance d'alerte à l'approche, propre à chaque fermeture. Par défaut plus large pour une battue.
  const CLOSURE_ALERTS = [100, 300, 500, 1000];
  const closureAlertDefault = c => (c.reason === 'chasse' ? 500 : 100);
  const closureAlert = c => Number(c.alertRadius) || closureAlertDefault(c);
  const fmtDist = m => (m >= 1000 ? `${m / 1000} km` : `${m} m`);
  const dayShort = iso => new Date(iso + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  const hhmm = t => t ? t.replace(':', ' h ').replace(' h 00', ' h') : '';
  function untilText(c) {
    const day = c.to || c.from;
    if (day === today()) return c.toTime ? `jusqu'à ${hhmm(c.toTime)}` : 'jusqu\'à ce soir';
    return `jusqu'au ${dayShort(day)}${c.toTime ? `, ${hhmm(c.toTime)}` : ''}`;
  }
  function periodText(c) {
    const to = c.to || c.from;
    if (to === c.from) return `Le ${fmtDay(c.from)}${c.fromTime || c.toTime ? `, ${hhmm(c.fromTime) || '0 h'} – ${hhmm(c.toTime) || '24 h'}` : ''}`;
    return `Du ${fmtDay(c.from)}${c.fromTime ? `, ${hhmm(c.fromTime)}` : ''} au ${fmtDay(to)}${c.toTime ? `, ${hhmm(c.toTime)}` : ''}`;
  }
  const regionKind = id => regionById(regionById(id)?.parentId) ? 'Secteur' : 'Région';
  // Lieux fermés : régions et secteurs entiers, puis les autres sentiers cochés, puis la zone.
  const closurePlaces = (c, keep = () => true) => {
    const regs = closureRegions(c);
    return [...regs.map(id => `${regionKind(id)} : ${regionLabel(id)}`),
      ...ownTrails(c).filter(t => keep(t) && !regs.some(rid => regionHas(rid, trailRegion(t)))).map(t => t.name || 'Sentier sans nom'),
      ...(closureZone(c) && keep(closureZone(c)) ? [`Zone : ${shapeTitle(closureZone(c))}`] : [])];
  };
  const closureWhere = c => closurePlaces(c).join(', ');

  /* ================= Rendu : sentiers ================= */
  // Cadenas des fiches privées, dans les listes et sur la carte.
  const lock = r => r.private ? `<span class="lock" role="img" aria-label="Privé">${ICON.lock}</span>` : '';
  const trailName = id => (id && state.trails.get(id)?.name) || '';
  const trailLen = t => Geo.length(t.coords);

  function trailMatches(t) {
    const f = state.filters;
    if (!inRegion.trail(t)) return false;
    if (f.trailStatus !== 'all' && t.status !== f.trailStatus) return false;
    if (f.practice !== 'all' && !practicesOf(t).includes(f.practice)) return false;
    if (f.qt && !(`${t.name} ${t.notes || ''}`).toLowerCase().includes(f.qt)) return false;
    return true;
  }

  // Toucher un sentier : le trait ne fait que 4 px, trop fin pour un doigt. Une bande invisible plus large
  // reçoit le toucher, puis on prend le sentier le plus proche du point touché (sentiers voisins).
  const HIT_W = () => (matchMedia('(pointer: coarse)').matches ? 30 : 14);
  function trailHit(t, tip) {
    const hit = L.polyline(t.coords, { color: '#000', opacity: 0, weight: HIT_W(), lineCap: 'round', lineJoin: 'round', className: 'trail-hit' });
    hit.bindTooltip(tip, { sticky: true });
    hit.on('click', e => { L.DomEvent.stopPropagation(e); onTrailClick(nearestTrailAt(e.containerPoint, t.id), e.latlng); });
    return hit;
  }
  function nearestTrailAt(cp, fallback) {
    const hidden = state.draw?.trailId || state.edit?.trailId, max = HIT_W() / 2 + 2;
    let best = fallback, bestD = Infinity;
    state.trails.forEach(t => {
      if (t.id === hidden || !trailMatches(t) || !t.coords?.length) return;
      const pts = t.coords.map(c => map.latLngToContainerPoint(c));
      let d = pts.length === 1 ? cp.distanceTo(pts[0]) : Infinity;
      for (let i = 1; i < pts.length && d > 0; i++) d = Math.min(d, L.LineUtil.pointToSegmentDistance(cp, pts[i - 1], pts[i]));
      if (d <= max && d < bestD) { bestD = d; best = t.id; }
    });
    return best;
  }

  function renderTrails() {
    trailGroup.clearLayers();
    const hidden = state.draw?.trailId || state.edit?.trailId;
    const selected = state.form?.kind === 'trail' ? state.form.id : null;
    state.trails.forEach(t => {
      if (t.id === hidden || !trailMatches(t)) return;
      const sel = t.id === selected;
      const closed = trailClosure(t);
      if (closed) { // fermeture en cours : pointillés gris
        const line = L.polyline(t.coords, { color: CLOSED_COLOR, weight: sel ? 6 : 4, opacity: 1, dashArray: '3 9', lineCap: 'round', interactive: false });
        const hit = trailHit(t, `${lock(t)}${esc(t.name || 'Sentier sans nom')} : fermé ${esc(untilText(closed))} · ${esc(closureTitle(closed))}`);
        L.layerGroup([L.polyline(t.coords, { color: '#fff', weight: sel ? 12 : 8, opacity: .95, interactive: false }), line, hit]).addTo(trailGroup);
        return;
      }
      const casingColor = t.status === 'travaux' ? '#c2410c' : t.status === 'ferme' ? '#ef4444' : '#ffffff';
      // Liaison en travaux ou fermée : un fond blanc garde les pointillés orange lisibles entre les bords colorés.
      const inner = isLiaison(t) && t.status !== 'ouvert' ? [L.polyline(t.coords, { color: '#fff', weight: sel ? 9 : 7, interactive: false })] : [];
      const casing = L.polyline(t.coords, { color: casingColor, weight: (sel ? 12 : 8) + (inner.length ? 4 : 0), opacity: .95, interactive: false });
      const line = L.polyline(t.coords, {
        ...trailLook(t), weight: sel ? 6 : 4, opacity: 1, interactive: false,
      });
      L.layerGroup([casing, ...inner, line, trailHit(t, lock(t) + esc(t.name || 'Sentier sans nom'))]).addTo(trailGroup);
    });
    arrowGroup.addTo(trailGroup);
    renderArrows();
  }

  // Flèches des sentiers à sens unique ; pour le sentier ouvert, toujours le sens, le départ et l'arrivée.
  function renderArrows() {
    arrowGroup.clearLayers();
    if (!map._loaded) return;
    const hidden = state.draw?.trailId || state.edit?.trailId;
    const f = state.form?.kind === 'trail' ? state.form : null;
    const list = [...state.trails.values()].filter(t => t.direction === 'unique' && t.id !== f?.id && t.id !== hidden && trailMatches(t));
    if (f) list.push(f.data);
    const view = map.getPixelBounds();
    const z = map.getZoom();
    const add = (p, html, size, cls) => L.marker(map.unproject(p, z), {
      pane: 'ways', interactive: false, keyboard: false, icon: L.divIcon({ className: cls, html, iconSize: [size, size] }),
    }).addTo(arrowGroup);
    const inView = (x, y) => x > view.min.x - 60 && x < view.max.x + 60 && y > view.min.y - 60 && y < view.max.y + 60;
    list.forEach(t => {
      const pts = t.coords.map(c => { const p = map.project(c, z); return [p.x, p.y]; });
      const color = trailLook(t).color;
      Geo.arrowSpots(pts, 90).forEach(s => {
        if (inView(s.x, s.y)) add([s.x, s.y], `<svg viewBox="-10 -10 20 20" style="transform: rotate(${Math.round(s.a * 180 / Math.PI)}deg)" aria-hidden="true"><path d="M8 0-6 7-2.5 0-6-7Z" fill="${color}"/></svg>`, 20, 'way-arrow');
      });
      if (t !== f?.data) return;
      const a = pts[0], b = pts[pts.length - 1];
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 24) add(a, 'D/A', 34, 'way-end start'); // boucle
      else { add(b, 'A', 26, 'way-end'); add(a, 'D', 26, 'way-end start'); }
    });
  }

  /* ================= Rendu : dessins ================= */
  const shapeTitle = s => s.label || (s.kind === 'zone' && ZONE_CATS[s.category]?.label) || SHAPE_KINDS[s.kind]?.label || 'Dessin';

  function shapeMatches(s) {
    if (!inRegion.place(s)) return false;
    const q = state.filters.qs;
    if (!q) return true;
    return [s.label, s.notes, ZONE_CATS[s.category]?.label, SHAPE_KINDS[s.kind]?.label].join(' ').toLowerCase().includes(q);
  }

  // Pointe de flèche : l'angle en projection Mercator ne dépend pas du zoom.
  function arrowHead(coords, color, sel) {
    const n = coords.length;
    const a = map.project(coords[n - 2], 0), b = map.project(coords[n - 1], 0);
    const ang = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
    const size = sel ? 30 : 24;
    return L.marker(coords[n - 1], {
      pane: 'shapes', interactive: false, keyboard: false,
      icon: L.divIcon({
        className: 'arrow-head', iconSize: [size, size], iconAnchor: [size / 2, size / 2],
        html: `<svg viewBox="0 0 20 20" style="transform:rotate(${ang}deg)"><path d="M0 3 10 10 0 17 3 10z" fill="${color}" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>`,
      }),
    });
  }

  function shapeLayers(s, sel) {
    const color = s.color || SHAPE_COLORS[0];
    const out = [];
    if (s.kind === 'texte') {
      out.push(L.marker(s.coords[0], {
        keyboard: false, draggable: sel && (Team.free() || !!state.form?.level?.all), zIndexOffset: sel ? 500 : 0,
        icon: L.divIcon({
          className: 'map-text-wrap', iconSize: [0, 0],
          html: `<span class="map-text${sel ? ' sel' : ''}" style="--c:${color}">${lock(s)}${esc(s.label || 'Texte')}</span>`,
        }),
      }));
      return out;
    }
    if (s.kind === 'zone') {
      const poly = L.polygon(s.coords, {
        pane: 'shapes', color, weight: sel ? 4 : 2.5, fillColor: color, fillOpacity: sel ? .3 : .18,
        dashArray: s.category === 'fermeture' ? '7 6' : null,
      });
      if (s.label && !(s.id && closedZones.has(s.id))) poly.bindTooltip(lock(s) + esc(s.label), { permanent: true, direction: 'center', className: 'shape-label' });
      else poly.bindTooltip(lock(s) + esc(shapeTitle(s)), { sticky: true });
      out.push(poly);
      return out;
    }
    out.push(L.polyline(s.coords, { pane: 'shapes', color: '#fff', weight: sel ? 11 : 8, opacity: .9, interactive: false, lineCap: 'round' }));
    const line = L.polyline(s.coords, { pane: 'shapes', color, weight: sel ? 6 : 4, lineCap: 'round', lineJoin: 'round' });
    line.bindTooltip(lock(s) + esc(shapeTitle(s)), { sticky: true });
    out.push(line);
    if (s.kind === 'fleche' && s.coords.length >= 2) out.push(arrowHead(s.coords, color, sel));
    return out;
  }

  // Zones fermées en ce moment : hachurées, avec la fermeture en étiquette.
  let closedZones = new Map();
  function renderClosures() {
    closureGroup.clearLayers();
    // Contour du secteur choisi : un simple trait, pour voir ses limites.
    if (state.region && !state.mode) {
      [regionById(state.region), ...sectorsOf(state.region)].filter(hasOutline).forEach(r => {
        L.polygon(r.outline, { pane: 'shapes', color: '#1f4d36', weight: 2, dashArray: '2 6', fill: false, interactive: false }).addTo(closureGroup);
      });
    }
    // Secteurs fermés qui ont un contour : hachurés comme une zone fermée.
    const shownOutlines = new Set();
    activeClosures().forEach(c => closureOutlines(c).forEach(r => {
      if (shownOutlines.has(r.id)) return;
      shownOutlines.add(r.id);
      const poly = L.polygon(r.outline, { pane: 'shapes', className: 'closure-zone', color: CLOSED_COLOR, weight: 2.5, dashArray: '6 6', fillColor: CLOSED_COLOR, fillOpacity: 1 });
      poly.bindTooltip(`<b>Fermé ${esc(untilText(c))}</b><br>${esc(closureTitle(c))} · ${esc(r.name)}`, { permanent: true, direction: 'center', className: 'shape-label closure-label' });
      poly.on('click', e => { L.DomEvent.stopPropagation(e); if (modeClick(e.latlng) || state.mode) return; openClosure(c.id); });
      poly.addTo(closureGroup);
    }));
    closedZones = new Map();
    activeClosures().forEach(c => { const z = closureZone(c); if (z && !closedZones.has(z.id)) closedZones.set(z.id, c); });
    closedZones.forEach((c, zid) => {
      const z = state.shapes.get(zid);
      if (!shapeMatches(z)) return;
      const poly = L.polygon(z.coords, { pane: 'shapes', className: 'closure-zone', color: CLOSED_COLOR, weight: 2.5, dashArray: '6 6', fillColor: CLOSED_COLOR, fillOpacity: 1 });
      poly.bindTooltip(`<b>Fermé ${esc(untilText(c))}</b><br>${esc(closureTitle(c))}${z.label && z.label !== closureTitle(c) ? ` · ${esc(z.label)}` : ''}`, { permanent: true, direction: 'center', className: 'shape-label closure-label' });
      poly.on('click', e => { L.DomEvent.stopPropagation(e); if (modeClick(e.latlng) || state.mode) return; openClosure(c.id); });
      poly.addTo(closureGroup);
    });
  }

  function renderShapes() {
    shapeGroup.clearLayers();
    const f = state.form?.kind === 'shape' ? state.form : null;
    const items = new Map(state.shapes);
    if (f) items.set(f.id || '__new', f.data);
    items.forEach((s, key) => {
      if (key === state.edit?.shapeId || !s.coords?.length) return;
      const sel = !!f && (f.id || '__new') === key;
      if (!sel && !shapeMatches(s)) return;
      shapeLayers(s, sel).forEach(l => {
        if (sel && s.kind === 'texte') {
          l.on('dragend', ev => {
            const ll = ev.target.getLatLng();
            f.data.coords = [[Geo.round6(ll.lat), Geo.round6(ll.lng)]];
            f.dirty = true;
          });
        }
        l.on('click', e => {
          L.DomEvent.stopPropagation(e);
          if (modeClick(e.latlng) || sel || !s.id) return;
          openShape(s.id, isMobile());
        });
        l.addTo(shapeGroup);
      });
    });
  }

  /* ================= Rendu : ouvrages ================= */
  const structTitle = s => s.name || STRUCT_TYPES[s.kind]?.label || 'Ouvrage';
  const isoDay = d => d.toISOString().slice(0, 10);

  // Échéance d'inspection : { state: 'none' | 'jamais' | 'retard' | 'bientot' | 'ok', next, last }
  // Fréquence d'un ouvrage : { n, unit } (unité de EVERY_UNITS), ou null sans inspection périodique.
  function inspectionEvery(s) {
    if (s.interval === 'custom') {
      const n = Math.round(Number(s.everyN));
      return n >= 1 && EVERY_UNITS[s.everyUnit] ? { n, unit: s.everyUnit } : null;
    }
    const months = Number(s.interval) || 0;
    return months > 0 ? { n: months, unit: 'm' } : null;
  }
  function inspectionDue(s) {
    const every = inspectionEvery(s);
    const dates = (s.inspections || []).map(i => i.date).filter(Boolean).sort();
    const last = dates[dates.length - 1] || null;
    if (!every) return { state: 'none', next: null, last };
    if (!last) return { state: 'jamais', next: null, last };
    const { n, unit } = every;
    let next;
    if (unit === 'm' || unit === 'a') next = addMonths(last, unit === 'a' ? n * 12 : n);
    else { const d = new Date(last + 'T12:00:00'); d.setDate(d.getDate() + n * EVERY_UNITS[unit][1]); next = isoDay(d); }
    const t = today();
    // « Bientôt » : 30 jours avant l'échéance, ou la moitié de la période si elle est plus courte.
    const soon = new Date(); soon.setDate(soon.getDate() + Math.min(30, Math.floor(n * EVERY_UNITS[unit][1] / 2)));
    return { state: next < t ? 'retard' : next <= isoDay(soon) ? 'bientot' : 'ok', next, last };
  }
  const needsInspection = s => ['retard', 'jamais'].includes(inspectionDue(s).state);
  const dueLabel = due => ({
    none: 'Pas d\'inspection périodique', jamais: 'Jamais inspecté',
    retard: `Inspection en retard (prévue le ${fmtDate(Date.parse(due.next))})`,
    bientot: `Inspection à faire avant le ${fmtDate(Date.parse(due.next))}`,
    ok: `Prochaine inspection : ${fmtDate(Date.parse(due.next))}`,
  })[due.state];

  function structIcon(s, sel) {
    const { color: c, icon } = structLook(s);
    const cls = ['pin', 'square'];
    if (needsInspection(s)) cls.push('late');
    if (s.condition === 'dangereux') cls.push('crit');
    if (sel) cls.push('sel');
    return L.divIcon({
      className: 'pin-wrap',
      html: `<div class="${cls.join(' ')}" style="--c:${c}"><span>${icon}</span>${lock(s)}</div>`,
      iconSize: [36, 36], iconAnchor: [18, 18], tooltipAnchor: [0, -20],
    });
  }

  function structMatches(s) {
    const f = state.filters;
    if (!inRegion.place(s)) return false;
    if (f.structState === 'inspect' && !['retard', 'jamais', 'bientot'].includes(inspectionDue(s).state)) return false;
    if (f.structState === 'risk' && !['degrade', 'dangereux'].includes(s.condition)) return false;
    if (f.qo) {
      const hay = [s.name, s.notes, s.material, STRUCT_TYPES[s.kind]?.label, CONDITIONS[s.condition]?.label, trailName(s.trailId)].join(' ').toLowerCase();
      if (!hay.includes(f.qo)) return false;
    }
    return true;
  }

  function renderStructures() {
    structGroup.clearLayers();
    const editing = state.form?.kind === 'structure' ? state.form.id : null;
    state.structures.forEach(s => {
      if (s.id === editing || !structMatches(s)) return;
      const m = L.marker([s.lat, s.lng], { icon: structIcon(s, false), keyboard: false, riseOnHover: true });
      m.bindTooltip(esc(structTitle(s)), { direction: 'top' });
      m.on('click', e => {
        L.DomEvent.stopPropagation(e);
        if (modeClick(e.latlng)) return;
        if (s.kind === 'parking') { openBubble(s.id); m.closeTooltip(); } else openStructure(s.id);
      });
      // Le nom est déjà dans la bulle : pas d'étiquette en plus au survol.
      m.on('tooltipopen', () => { if (bubble?.sid === s.id) m.closeTooltip(); });
      m.addTo(structGroup);
    });
    refreshBubble();
  }

  // Marges d'une bulle : ni sous les barres, ni sous les boutons ronds de la carte.
  function bubblePadding() {
    const v = visibleBox(), right = isMobile() ? 70 : 80, dock = $('.dock').getBoundingClientRect();
    if (dock.height) v.b = Math.min(v.b, dock.top);
    return { autoPanPaddingTopLeft: [v.l + 12, v.t + 12], autoPanPaddingBottomRight: [window.innerWidth - v.r + right, window.innerHeight - v.b + 12] };
  }
  // Bulle d'un parking touché sur la carte : le guidage tout de suite, la fiche par « Détails ».
  let bubble = null;
  const bubbleHTML = s => `<b>${esc(structTitle(s))}</b>
      <div class="guide-links">${guideLinks(s)}</div>
      <button type="button" class="btn" data-act="bubble-details">Détails</button>`;
  function openBubble(id) {
    const s = state.structures.get(id);
    if (!s) return;
    const flat = window.innerHeight < 500, width = flat ? 290 : 200; // téléphone couché : boutons côte à côte
    bubble = L.popup({
      className: `park-bubble${flat ? ' flat' : ''}`, offset: [0, -12], minWidth: width, maxWidth: width,
      ...bubblePadding(),
    }).setLatLng([s.lat, s.lng]).setContent(bubbleHTML(s));
    bubble.sid = id;
    bubble.openOn(map);
    bubble.options.autoPan = false; // la carte n'est décalée qu'à l'ouverture
    bubble.getElement().querySelector('.leaflet-popup-close-button')?.setAttribute('aria-label', 'Fermer');
    bubble.getElement().addEventListener('click', e => {
      if (!e.target.closest('[data-act="bubble-details"]')) return;
      map.closePopup();
      openStructure(id);
    });
  }
  // Après une synchronisation ou un filtre : la bulle suit son parking, ou se ferme avec lui.
  function refreshBubble() {
    if (!bubble) return;
    const s = state.structures.get(bubble.sid);
    if (!s || s.kind !== 'parking' || !structMatches(s)) { map.closePopup(); return; }
    if (!bubble.getLatLng().equals([s.lat, s.lng])) bubble.setLatLng([s.lat, s.lng]);
    const html = bubbleHTML(s);
    if (bubble.getContent() !== html) bubble.setContent(html);
  }
  map.on('popupclose', () => { bubble = null; });
  map.on('autopanstart', () => stopFollow()); // comme un déplacement à la main
  structGroup.on('remove', () => map.closePopup());

  /* ================= Heures, projets, checklists : calculs ================= */
  const fmtDay = iso => iso ? fmtDate(Date.parse(iso + 'T12:00:00')) : '—';
  const dayOf = ts => { const d = new Date(ts); return ymd(d.getFullYear(), d.getMonth(), d.getDate()); };
  const fmtHours = h => `${(Math.round(h * 100) / 100).toLocaleString('fr-FR')} h`;
  const entryHours = t => (Number(t.hours) || 0) * (Number(t.people) || 1);
  const hoursOf = p => (p.times || []).reduce((s, t) => s + entryHours(t), 0);
  const timeEntries = () => [...state.points.values()].flatMap(p =>
    (p.times || []).map(t => ({ date: t.date, total: entryHours(t), trailId: p.trailId, pointId: p.id })));
  const regTimeEntries = () => state.region ? timeEntries().filter(e => inRegion.place(state.points.get(e.pointId))) : timeEntries();
  // Ajoute n mois à une date AAAA-MM-JJ, en restant dans le mois visé (31 janvier + 1 mois = 28 février).
  function addMonths(iso, n) {
    const [y, m, d] = iso.split('-').map(Number);
    const first = new Date(y, m - 1 + n, 1);
    const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    return ymd(first.getFullYear(), first.getMonth(), Math.min(d, last));
  }
  const progressBar = (done, total) => {
    const pct = total ? Math.round(done / total * 100) : 0;
    return `<div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i style="width:${pct}%"></i></div>`;
  };

  const projectName = id => (id && state.projects.get(id)?.name) || '';
  const projectTasks = id => [...state.points.values()].filter(p => p.projectId === id && isWork(p.type));
  function projectInfo(pr) {
    const tasks = projectTasks(pr.id);
    const done = tasks.filter(p => p.status === 'termine').length;
    const total = tasks.length;
    return {
      tasks, done, total, pct: total ? Math.round(done / total * 100) : 0,
      hours: tasks.reduce((s, p) => s + hoursOf(p), 0),
      finished: total > 0 && done === total,
      late: !!pr.due && pr.due < today() && done < total,
    };
  }

  // Une checklist s'applique à des sentiers (identifiants) et/ou à tout le réseau ('all').
  const checkTargets = c => (c.targets || []).filter(t => t === 'all' || state.trails.has(t));
  const targetName = t => t === 'all' ? 'Tout le réseau' : trailName(t) || 'Sentier supprimé';
  const roundProgress = r => ({ ok: r.items.filter(i => i.ok).length, total: r.items.length });
  function checkStatus(c, target) {
    const rounds = [...state.rounds.values()].filter(r => r.checklistId === c.id && r.target === target);
    const open = rounds.filter(r => !r.doneAt).sort((a, b) => b.created - a.created)[0] || null;
    const last = rounds.filter(r => r.doneAt).map(r => dayOf(r.doneAt)).sort().pop() || null;
    const months = Number(c.interval) || 0;
    const next = last && months ? addMonths(last, months) : null;
    const t = today();
    const todo = !last || (!!next && next <= t); // jamais faite, ou échéance atteinte
    const label = open ? 'En cours' : !last ? 'À faire' : !next ? 'Faite' : next < t ? 'En retard' : next === t ? 'À faire' : 'À jour';
    return { open, last, next, todo, label, late: !!next && next < t };
  }
  const checksTodo = () => [...state.checklists.values()].filter(c => inRegion.checklist(c)).reduce((n, c) =>
    n + checkTargets(c).filter(t => checkStatus(c, t).todo && (t === 'all' || inRegion.trail(state.trails.get(t)))).length, 0);

  /* ================= Rendu : points ================= */
  function pointIcon(p, sel) {
    const t = TYPES[p.type] || TYPES.poi;
    const cls = ['pin'];
    if (isWork(p.type) && p.status === 'termine') cls.push('done');
    if (isWork(p.type) && p.priority === 'critique' && p.status !== 'termine') cls.push('crit');
    if (sel) cls.push('sel');
    return L.divIcon({
      className: 'pin-wrap',
      html: `<div class="${cls.join(' ')}" style="--c:${t.color}"><span>${t.icon}</span>${lock(p)}</div>`,
      iconSize: [36, 36], iconAnchor: [18, 18], tooltipAnchor: [0, -20],
    });
  }

  // Problème ou tâche terminé depuis plus de 15 jours : retiré de la carte et de la liste, jamais effacé.
  const DONE_KEPT = 15 * 86400000;
  const isOldDone = p => isWork(p.type) && p.status === 'termine' && Date.now() - (p.doneAt || p.updated || 0) > DONE_KEPT;
  // On le retrouve par la recherche, le filtre « Terminé » ou « Afficher » en bas de la liste.
  const hidesOldDone = () => !state.showOldDone && !state.filters.q && state.filters.status === 'all';

  const pointMatches = p => pointFits(p) && !(hidesOldDone() && isOldDone(p));

  function pointFits(p) {
    const f = state.filters;
    if (!inRegion.place(p)) return false;
    if (!f.types.has(p.type)) return false;
    if (f.status === 'open' && (!isWork(p.type) || p.status === 'termine')) return false;
    if (f.status === 'late' && !isLateTask(p)) return false;
    if (!['all', 'open', 'late'].includes(f.status) && (!isWork(p.type) || p.status !== f.status)) return false;
    if (f.q) {
      const hay = [p.title, p.description, p.category, trailName(p.trailId), projectName(p.projectId), TYPES[p.type]?.label].join(' ').toLowerCase();
      if (!hay.includes(f.q)) return false;
    }
    return true;
  }

  function renderPoints() {
    pointGroup.clearLayers();
    const editing = state.form?.kind === 'point' ? state.form.id : null;
    state.points.forEach(p => {
      if (p.id === editing || !pointMatches(p)) return;
      const m = L.marker([p.lat, p.lng], { icon: pointIcon(p, false), keyboard: false, riseOnHover: true });
      m.bindTooltip(esc(p.title || TYPES[p.type]?.label), { direction: 'top' });
      m.on('click', e => {
        L.DomEvent.stopPropagation(e);
        if (state.mode === 'draw' || state.mode === 'shape') { modeClick(e.latlng); return; }
        if (state.mode) return;
        openPoint(p.id);
      });
      m.addTo(pointGroup);
    });
  }

  /* ================= Rendu : liste et stats ================= */
  function sortPoints(a, b) {
    if (state.filters.sort === 'recent') return (b.updated || 0) - (a.updated || 0);
    const done = p => (isWork(p.type) && p.status === 'termine') ? 1 : 0;
    const rank = p => isWork(p.type) ? (PRIORITIES[p.priority]?.rank ?? 4) : 5;
    return done(a) - done(b) || rank(a) - rank(b) || (b.updated || 0) - (a.updated || 0);
  }

  function renderList() {
    const count = (store, fn) => [...state[store].values()].filter(fn).length;
    $('#count-points').textContent = count('points', inRegion.place);
    $('#count-trails').textContent = count('trails', inRegion.trail);
    $('#count-shapes').textContent = count('shapes', inRegion.place);
    $('#count-structures').textContent = count('structures', inRegion.place);
    $('#count-projects').textContent = count('projects', inRegion.project);
    $('#count-checklists').textContent = count('checklists', inRegion.checklist);
    $('#count-closures').textContent = count('closures', c => inRegion.closure(c) && closureState(c) !== 'past');
    const list = $('#list');
    const selId = state.form?.id;
    if (state.tab === 'projects') {
      const arr = [...state.projects.values()].filter(p => inRegion.project(p) && `${p.name} ${p.notes || ''}`.toLowerCase().includes(state.filters.qp))
        .map(p => ({ p, i: projectInfo(p) })).sort((a, b) => a.i.finished - b.i.finished || a.p.name.localeCompare(b.p.name, 'fr'));
      list.innerHTML = arr.length ? arr.map(({ p, i }) => `<button class="item col${p.id === selId ? ' sel' : ''}" data-kind="project" data-id="${esc(p.id)}">
          <span class="proj-line"><b>${esc(p.name)}</b><span>${i.pct} %</span></span>${progressBar(i.done, i.total)}
          <small>${i.done} / ${plural(i.total, 'tâche')}${i.hours ? ` · ${fmtHours(i.hours)}` : ''}${p.due ? ` · <span class="${i.late ? 'late-txt' : ''}">échéance ${fmtDay(p.due)}</span>` : ''}</small></button>`).join('')
        : state.projects.size ? '<div class="empty"><b>Aucun projet ne correspond à la recherche.</b></div>'
          : '<div class="empty"><b>Aucun projet pour l\'instant.</b>Un projet regroupe des tâches, par exemple « réfection du sentier du lac », et affiche leur avancement.</div>';
      return;
    }
    if (state.tab === 'checklists') {
      const arr = [...state.checklists.values()].filter(c => inRegion.checklist(c) && `${c.name} ${c.items.join(' ')}`.toLowerCase().includes(state.filters.qc))
        .map(c => ({ c, st: checkTargets(c).map(t => checkStatus(c, t)) }))
        .map(x => ({ ...x, todo: x.st.filter(s => s.todo).length, open: x.st.filter(s => s.open).length }))
        .sort((a, b) => b.todo - a.todo || a.c.name.localeCompare(b.c.name, 'fr'));
      list.innerHTML = arr.length ? arr.map(({ c, todo, open }) => `<button class="item${c.id === selId ? ' sel' : ''}" data-kind="checklist" data-id="${esc(c.id)}">
          <span class="ico" style="--c:var(--brand)">${ICON.tasks}</span>
          <span class="txt"><b>${esc(c.name)}</b><small>${plural(c.items.length, 'point')} · ${CHECK_INTERVALS[c.interval] || ''}${c.targets.includes('all') ? ' · tout le réseau' : ''}</small></span>
          ${open ? `<span class="badge en_cours">${open} en cours</span>` : todo ? `<span class="badge soon">${todo} à faire</span>` : '<span class="badge termine">À jour</span>'}</button>`).join('')
        : state.checklists.size ? '<div class="empty"><b>Aucune checklist ne correspond à la recherche.</b></div>'
          : '<div class="empty"><b>Aucune checklist pour l\'instant.</b>Créez une liste de points à vérifier sentier par sentier : tournée mensuelle, ouverture de saison…</div>';
      return;
    }
    if (state.tab === 'structures') {
      const order = { retard: 0, jamais: 1, bientot: 2, ok: 3, none: 4 };
      const risk = { dangereux: 0, degrade: 1, surveiller: 2, bon: 3 };
      const arr = [...state.structures.values()].filter(structMatches).map(s => ({ s, due: inspectionDue(s) }))
        .sort((a, b) => (risk[a.s.condition] ?? 4) - (risk[b.s.condition] ?? 4) || order[a.due.state] - order[b.due.state]
          || structTitle(a.s).localeCompare(structTitle(b.s), 'fr'));
      if (!arr.length) {
        list.innerHTML = state.structures.size
          ? '<div class="empty"><b>Aucun ouvrage ne correspond aux filtres.</b></div>'
          : '<div class="empty"><b>Aucun ouvrage pour l\'instant.</b>Touchez « ＋ Ouvrage » ci-dessus, puis la carte pour recenser une passerelle, un panneau, un escalier…</div>';
        return;
      }
      list.innerHTML = arr.map(({ s, due }) => {
        const c = CONDITIONS[s.condition] || CONDITIONS.bon;
        const meta = [STRUCT_TYPES[s.kind]?.label || 'Ouvrage'];
        if (s.trailId && trailName(s.trailId)) meta.push(esc(trailName(s.trailId)));
        if (due.last) meta.push('inspecté le ' + fmtDate(Date.parse(due.last + 'T12:00:00')));
        const flag = { retard: '<span class="badge late">En retard</span>', jamais: '<span class="badge late">À inspecter</span>',
          bientot: '<span class="badge soon">Bientôt</span>' }[due.state] || '';
        return `<button class="item${s.id === selId ? ' sel' : ''}" data-kind="structure" data-id="${esc(s.id)}">
          <span class="ico sq" style="--c:${structLook(s).color}">${structLook(s).icon}</span>
          <span class="txt"><b>${lock(s)}${esc(structTitle(s))}</b><small><span class="dot" style="--c:${c.color}"></span>${c.label} · ${meta.join(' · ')}</small></span>
          ${flag}
        </button>`;
      }).join('');
      return;
    }
    if (state.tab === 'closures') {
      const f = state.filters, rank = { active: 0, future: 1, past: 2, none: 3 };
      const arr = [...state.closures.values()].filter(c => inRegion.closure(c))
        .map(c => ({ c, st: closureState(c) }))
        .filter(({ c, st }) => (f.closureState === 'all' || st !== 'past')
          && (!f.qf || [closureTitle(c), closureWhere(c), c.contact, c.notes].join(' ').toLowerCase().includes(f.qf)))
        .sort((a, b) => rank[a.st] - rank[b.st] || (a.st === 'past' ? b.c.from.localeCompare(a.c.from) : (a.c.from || '').localeCompare(b.c.from || '')));
      list.innerHTML = arr.length ? arr.map(({ c, st }) => `<button class="item${c.id === selId ? ' sel' : ''}${st === 'past' ? ' done' : ''}" data-kind="closure" data-id="${esc(c.id)}">
          <span class="ico sq" style="--c:${CLOSED_COLOR}">${ICON.closed}</span>
          <span class="txt"><b>${esc(closureTitle(c))}</b><small>${esc(periodText(c))}${closureWhere(c) ? ` · ${esc(closureWhere(c))}` : ''}</small></span>
          <span class="badge ${{ active: 'late', future: 'soon', past: 'termine' }[st] || ''}">${{ active: 'En cours', future: 'À venir', past: 'Passée' }[st] || ''}</span></button>`).join('')
        : state.closures.size ? '<div class="empty"><b>Aucune fermeture à afficher.</b>Choisissez « Toutes » pour voir aussi les fermetures passées.</div>'
          : '<div class="empty"><b>Aucune fermeture pour l\'instant.</b>Une fermeture datée (battue, travaux, coupe…) grise les sentiers concernés sur la carte pendant la période, et prévient à l\'approche.</div>';
      return;
    }
    if (state.tab === 'shapes') {
      const arr = [...state.shapes.values()].filter(shapeMatches).sort((a, b) => (b.updated || 0) - (a.updated || 0));
      if (!arr.length) {
        list.innerHTML = state.shapes.size
          ? '<div class="empty"><b>Aucun dessin ne correspond à la recherche.</b></div>'
          : '<div class="empty"><b>Aucun dessin pour l\'instant.</b>Touchez « Dessin » (sous ＋ sur smartphone) pour tracer une zone, une ligne, une flèche ou poser un texte sur la carte.</div>';
        return;
      }
      list.innerHTML = arr.map(s => {
        const k = SHAPE_KINDS[s.kind] || SHAPE_KINDS.ligne;
        const meta = [k.label];
        if (s.kind === 'zone') {
          if (ZONE_CATS[s.category]) meta.push(ZONE_CATS[s.category].label);
          meta.push(Geo.fmtArea(Geo.area(s.coords)));
        } else if (s.kind !== 'texte') meta.push(Geo.fmtLen(Geo.length(s.coords)));
        meta.push(fmtDate(s.updated));
        return `<button class="item${s.id === selId ? ' sel' : ''}" data-kind="shape" data-id="${esc(s.id)}">
          <span class="swatch" style="--c:${esc(s.color)}">${k.icon}</span>
          <span class="txt"><b>${lock(s)}${esc(shapeTitle(s))}</b><small>${meta.join(' · ')}</small></span>
        </button>`;
      }).join('');
      return;
    }
    if (state.tab === 'points') {
      const arr = [...state.points.values()].filter(pointMatches).sort(sortPoints);
      // Ligne du bas : combien de terminés sont masqués, et de quoi les afficher ou les masquer à nouveau.
      const old = !state.filters.q && state.filters.status === 'all' ? [...state.points.values()].filter(p => isOldDone(p) && pointFits(p)).length : 0;
      const oldLine = old ? `<div class="old-done"><span>${state.showOldDone
        ? `${plural(old, 'terminé')} depuis plus de 15 jours` : `${plural(old, 'terminé')} ${old > 1 ? 'masqués' : 'masqué'}`}</span>
        <button type="button" class="btn" data-old-done>${state.showOldDone ? 'Masquer' : 'Afficher'}</button></div>` : '';
      if (!arr.length) {
        list.innerHTML = old ? `<div class="empty"><b>Aucun point à afficher.</b>Les points terminés depuis plus de 15 jours sont masqués.</div>${oldLine}`
          : state.points.size ? '<div class="empty"><b>Aucun point ne correspond aux filtres.</b></div>'
          : '<div class="empty"><b>Aucun point pour l\'instant.</b>Touchez « ＋ Point » puis la carte pour signaler un problème, une tâche ou une photo.</div>';
        return;
      }
      list.innerHTML = arr.map(p => {
        const t = TYPES[p.type] || TYPES.poi;
        const work = isWork(p.type);
        const meta = [];
        if (work) {
          const pr = PRIORITIES[p.priority];
          if (pr) meta.push(`<span class="dot" style="--c:${pr.color}"></span>${pr.label}`);
          if (p.category) meta.push(esc(p.category));
          if (p.due) meta.push(isLateTask(p) ? `<span class="late-txt">prévu le ${fmtDate(Date.parse(p.due + 'T12:00:00'))}</span>` : `prévu le ${fmtDate(Date.parse(p.due + 'T12:00:00'))}`);
        } else meta.push(t.label);
        if (p.trailId && trailName(p.trailId)) meta.push(esc(trailName(p.trailId)));
        if (p.photoIds?.length) meta.push('📷 ' + p.photoIds.length);
        if (p.voiceIds?.length) meta.push('🎤 ' + p.voiceIds.length);
        meta.push(fmtDate(p.updated));
        const done = work && p.status === 'termine';
        return `<button class="item${done ? ' done' : ''}${p.id === selId ? ' sel' : ''}" data-kind="point" data-id="${esc(p.id)}">
          <span class="ico" style="--c:${t.color}">${t.icon}</span>
          <span class="txt"><b>${lock(p)}${esc(p.title || t.label)}</b><small>${meta.join(' · ')}</small></span>
          ${work ? `<span class="badge ${esc(p.status)}">${STATUSES[p.status] || ''}</span>` : ''}
        </button>`;
      }).join('') + oldLine;
    } else {
      const arr = [...state.trails.values()].filter(trailMatches)
        .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'fr'));
      if (!arr.length) {
        list.innerHTML = state.trails.size
          ? '<div class="empty"><b>Aucun sentier ne correspond aux filtres.</b></div>'
          : '<div class="empty"><b>Aucun sentier pour l\'instant.</b>Touchez « Sentier » (sous ＋ sur smartphone) pour tracer, ou importez un fichier GPX / KML (⋯ › Importer / exporter).</div>';
        return;
      }
      list.innerHTML = arr.map(t => {
        const d = DIFFICULTIES[t.difficulty] || DIFFICULTIES.moyen;
        const open = [...state.points.values()].filter(p => p.trailId === t.id && isWork(p.type) && p.status !== 'termine').length;
        const closed = trailClosure(t);
        const meta = [...(isLiaison(t) ? ['Liaison'] : []), d.label, TECH_LEVELS[t.tech] && t.tech, Geo.fmtLen(trailLen(t)), ...(t.direction === 'unique' ? ['Sens unique'] : []),
          practicesOf(t).map(k => PRACTICES[k]).join(', '), !state.region && regionLabel(t.regionId), t.public && !t.private && 'Public'];
        if (open) meta.push(`${open} à faire`);
        return `<button class="item${t.id === selId ? ' sel' : ''}" data-kind="trail" data-id="${esc(t.id)}">
          <span class="swatch" style="--c:${closed ? CLOSED_COLOR : trailLook(t).color}">${ICON.route}</span>
          <span class="txt"><b>${lock(t)}${esc(t.name || 'Sentier sans nom')}</b><small>${meta.filter(Boolean).map(esc).join(' · ')}</small></span>
          ${closed ? `<span class="badge late">Fermé</span>` : `<span class="badge ${esc(t.status)}">${TRAIL_STATUSES[t.status]?.label || ''}</span>`}
        </button>`;
      }).join('');
    }
  }

  const statCard = (icon, label, value, cls = '') =>
    `<div class="stat ${cls}"><span class="ic">${icon}</span><small>${label}</small><b>${value}</b></div>`;
  const shortKm = m => m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toLocaleString('fr-FR', { maximumFractionDigits: m < 100000 ? 1 : 0 })} km`;

  function renderStats() {
    const work = regPoints().filter(p => isWork(p.type) && p.status !== 'termine');
    const crit = work.filter(p => p.priority === 'critique').length;
    const insp = regStructs().filter(needsInspection).length;
    const late = work.filter(isLateTask).length;
    const checks = checksTodo();
    const projects = [...state.projects.values()].filter(p => inRegion.project(p) && !projectInfo(p).finished).length;
    const month = dayOf(Date.now()).slice(0, 7);
    const hours = regTimeEntries().filter(e => (e.date || '').startsWith(month)).reduce((s, e) => s + e.total, 0);
    let km = 0;
    state.trails.forEach(t => { if (inRegion.trail(t)) km += trailLen(t); });
    $('#stat-cards').innerHTML =
      statCard(ICON.tasks, 'À faire', work.length) +
      statCard(ICON.clock, 'En retard', late, late ? 'alert' : '') +
      statCard(ICON.alert, 'Critiques', crit, crit ? 'alert' : '') +
      statCard(ICON.bridge, 'À inspecter', insp, insp ? 'alert' : '') +
      statCard(ICON.check, 'Checklists', checks, checks ? 'alert' : '') +
      statCard(ICON.folder, 'Projets', projects) +
      statCard(ICON.hours, 'Heures/mois', fmtHours(Math.round(hours * 10) / 10)) +
      statCard(ICON.ruler, 'Réseau', shortKm(km));
    renderChart();
    renderBreakdown();
    renderHours();
    renderRegionStats();
    $('#more-stats').hidden = $('#breakdown').hidden && $('#hours').hidden && $('#region-stats').hidden;
  }

  // Tableau par région : réseau, travaux, ouvrages, heures et fermetures. Une ligne touchée choisit la région.
  function renderRegionStats() {
    const el = $('#region-stats');
    const tops = topRegions();
    el.hidden = !tops.length;
    if (!tops.length) return;
    const year = addMonths(today(), -12);
    const entries = timeEntries().filter(e => (e.date || '') >= year);
    const row = (id, name, cls) => {
      const has = x => regionHas(id, x), trails = [...state.trails.values()].filter(t => id === null ? !trailRegion(t) : has(trailRegion(t)));
      const pts = [...state.points.values()].filter(p => id === null ? !placeRegion(p) : has(placeRegion(p)));
      const work = pts.filter(p => isWork(p.type) && p.status !== 'termine');
      const insp = [...state.structures.values()].filter(s => (id === null ? !placeRegion(s) : has(placeRegion(s))) && needsInspection(s)).length;
      const ptIds = new Set(pts.map(p => p.id));
      const hours = entries.filter(e => ptIds.has(e.pointId)).reduce((s, e) => s + e.total, 0);
      const closed = id === null ? 0 : activeClosures().filter(c => closureTrails(c).some(t => has(trailRegion(t))) || (closureZone(c) && has(placeRegion(closureZone(c))))).length;
      if (id === null && !trails.length && !pts.length) return '';
      const crit = work.filter(p => p.priority === 'critique').length;
      const fig = (n, one, many, alert) => `<span class="${n ? (alert ? 'alert' : '') : 'zero'}">${n} ${n > 1 ? many : one}</span>`;
      const body = `<span class="rs-head"><b>${esc(name)}</b><em>${shortKm(trails.reduce((s, t) => s + trailLen(t), 0))}</em></span>
        <span class="rs-figs">${fig(work.length, 'à faire', 'à faire')}${fig(crit, 'critique', 'critiques', true)}${fig(insp, 'à inspecter', 'à inspecter', true)}
          <span class="${hours ? '' : 'zero'}">${fmtHours(Math.round(hours * 10) / 10)}</span>${id === null ? '' : fig(closed, 'fermeture', 'fermetures', true)}</span>`;
      return id ? `<button type="button" class="rs-row ${cls}${state.region === id ? ' on' : ''}" data-region="${id}">${body}</button>` : `<div class="rs-row ${cls}">${body}</div>`;
    };
    el.innerHTML = `<div class="chart-head"><h3>Par région</h3></div>
      <div class="rs-list">${regionGroups((r, sub) => row(r.id, r.name, sub ? 'sub' : 'top'), 'div')}${row(null, 'Sans région', 'none')}</div>
      <p class="hint">Heures des 12 derniers mois ; fermetures en cours. Touchez une région pour n'afficher qu'elle.</p>`;
  }

  // Barres horizontales avec libellé et valeur : la couleur n'est jamais la seule information.
  function hbars(rows, fmt = v => v) {
    const max = Math.max(...rows.map(r => r.value), 1);
    return rows.map(r => `<div class="hbar" title="${esc(r.label)} : ${fmt(r.value)}"><span>${esc(r.label)}</span>
      <div><i style="width:${r.value / max * 100}%;--c:${r.color || 'var(--brand-2)'}"></i></div><b>${fmt(r.value)}</b></div>`).join('');
  }

  // Répartition des travaux à faire : type, priorité, catégorie.
  function renderBreakdown() {
    const el = $('#breakdown');
    const work = regPoints().filter(p => isWork(p.type) && p.status !== 'termine');
    el.hidden = !work.length;
    if (!work.length) return;
    const count = fn => work.filter(fn).length;
    const cats = CATEGORIES.map(c => ({ label: c, value: count(p => p.category === c) }));
    cats.push({ label: 'Sans catégorie', value: count(p => !CATEGORIES.includes(p.category)) });
    el.innerHTML = `<div class="chart-head"><h3>Travaux à faire : répartition</h3></div>
      <h4>Par type</h4>${hbars(['probleme', 'tache'].map(k => ({ label: TYPES[k].label, value: count(p => p.type === k), color: TYPES[k].color })))}
      <h4>Par priorité</h4>${hbars(Object.entries(PRIORITIES).map(([k, v]) => ({ label: v.label, value: count(p => p.priority === k), color: v.color })))}
      <h4>Par catégorie</h4>${hbars(cats.filter(r => r.value).sort((a, b) => b.value - a.value))}`;
  }

  // Heures passées : six derniers mois, ou total par sentier.
  function renderHours() {
    const el = $('#hours');
    const entries = regTimeEntries();
    el.hidden = !entries.length;
    if (!entries.length) return;
    const byTrail = state.hoursView === 'T';
    const now = new Date();
    const month = dayOf(now).slice(0, 7);
    const sum = list => list.reduce((s, e) => s + e.total, 0);
    let rows;
    if (byTrail) {
      const map2 = new Map();
      entries.forEach(e => { const k = trailName(e.trailId) || 'Sans sentier'; map2.set(k, (map2.get(k) || 0) + e.total); });
      rows = [...map2].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
      if (rows.length > 8) rows = [...rows.slice(0, 7), { label: 'Autres sentiers', value: rows.slice(7).reduce((s, r) => s + r.value, 0) }];
    } else {
      rows = [5, 4, 3, 2, 1, 0].map(i => {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const key = ymd(d.getFullYear(), d.getMonth(), 1).slice(0, 7);
        return { label: d.toLocaleDateString('fr-FR', { month: 'short', year: '2-digit' }), value: sum(entries.filter(e => (e.date || '').startsWith(key))) };
      });
    }
    el.innerHTML = `<div class="chart-head"><div><h3>Heures passées</h3>
        <div class="big">${fmtHours(byTrail ? sum(entries) : sum(entries.filter(e => (e.date || '').startsWith(month))))}<small>${byTrail ? 'au total' : 'ce mois'}</small></div></div>
        <div class="period wide"><button data-hours="M" class="${byTrail ? '' : 'on'}">Mois</button><button data-hours="T" class="${byTrail ? 'on' : ''}">Sentier</button></div></div>
      ${hbars(rows, fmtHours)}`;
  }

  // Histogramme des signalements créés (12 dernières semaines ou 12 derniers mois).
  function renderChart() {
    const weeks = state.chartPeriod !== 'M';
    const n = 12;
    const now = new Date();
    const buckets = [];
    if (weeks) {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
      for (let i = n - 1; i >= 0; i--) {
        const from = new Date(start); from.setDate(start.getDate() - 7 * i);
        const to = new Date(from); to.setDate(from.getDate() + 7);
        buckets.push({ from: +from, to: +to });
      }
    } else {
      for (let i = n - 1; i >= 0; i--) {
        const from = new Date(now.getFullYear(), now.getMonth() - i, 1);
        buckets.push({ from: +from, to: +new Date(from.getFullYear(), from.getMonth() + 1, 1) });
      }
    }
    const pts = regPoints();
    const counts = buckets.map(b => pts.filter(p => p.created >= b.from && p.created < b.to).length);
    const max = Math.max(1, ...counts);
    const shade = i => {
      const t = i / (n - 1);
      const cls = document.body.classList;
      if (cls.contains('theme-blason') && i === n - 1) return '#f2a71b'; // période en cours en orange balise
      if (cls.contains('theme-citron') && i === n - 1) return '#b9cc2f';
      const [a, z] = cls.contains('theme-citron') ? [[211, 229, 216], [20, 71, 42]]
        : cls.contains('theme-blason') ? [[196, 216, 196], [22, 58, 34]]
        : [[176, 224, 166], [31, 77, 54]];
      return `rgb(${a.map((v, k) => Math.round(v + (z[k] - v) * t)).join(',')})`;
    };
    const cur = counts[n - 1], prev = counts[n - 2];
    const trend = cur === prev ? '' : `<span class="trend ${cur < prev ? 'down' : ''}">${cur > prev ? '↑' : '↓'}</span>`;
    const fmt = ts => new Date(ts).toLocaleDateString('fr-FR', weeks ? { day: 'numeric', month: 'short' } : { month: 'short', year: '2-digit' });
    $('#chart').innerHTML = `
      <div class="chart-head">
        <div><h3>Signalements</h3>
          <div class="big">${cur}<small>${weeks ? 'cette semaine' : 'ce mois'}</small>${trend}</div></div>
        <div class="period">
          <button data-period="S" class="${weeks ? 'on' : ''}" title="Par semaine">S</button>
          <button data-period="M" class="${weeks ? '' : 'on'}" title="Par mois">M</button>
        </div>
      </div>
      <div class="bars">${counts.map((c, i) => `<i style="height:${Math.max(6, c / max * 100)}%;--c:${shade(i)}" title="${c}"></i>`).join('')}</div>
      <div class="chart-foot"><span>${fmt(buckets[0].from)}</span><span>${fmt(buckets[n - 1].from)}</span></div>`;
  }

  /* ================= Calendrier ================= */
  const CAT_COLORS = {
    'Arbre tombé': '#8b5a2b', 'Érosion': '#b45309', 'Eau / drainage': '#0284c7', 'Boue': '#78716c',
    'Balisage / panneau': '#7c3aed', 'Passerelle / structure': '#0f766e', 'Végétation': '#16a34a',
    'Déchets': '#db2777', 'Autre': '#64748b',
  };
  const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const pad2 = n => String(n).padStart(2, '0');
  const ymd = (y, m, d) => `${y}-${pad2(m + 1)}-${pad2(d)}`;
  const isLateTask = p => isWork(p.type) && p.status !== 'termine' && p.due && p.due < today();

  function taskColor(p) {
    if (state.cal.color === 'category') return CAT_COLORS[p.category] || '#94a3b8';
    return (PRIORITIES[p.priority] || PRIORITIES.moyenne).color;
  }

  // Éléments datés : tâches (date prévue) et prochaines inspections d'ouvrages.
  function calendarItems() {
    const byDay = new Map();
    const add = (day, it) => { if (!byDay.has(day)) byDay.set(day, []); byDay.get(day).push(it); };
    regPoints().forEach(p => {
      if (!isWork(p.type) || !p.due) return;
      const done = p.status === 'termine';
      add(p.due, {
        kind: 'point', id: p.id, title: p.title || TYPES[p.type].label, color: taskColor(p), done, late: isLateTask(p),
        sub: [PRIORITIES[p.priority]?.label, p.category, trailName(p.trailId)].filter(Boolean).join(' · '),
        rank: done ? 9 : (PRIORITIES[p.priority]?.rank ?? 4),
      });
    });
    regStructs().forEach(s => {
      const due = inspectionDue(s);
      if (!due.next) return;
      add(due.next, {
        kind: 'structure', id: s.id, title: 'Inspection : ' + structTitle(s), color: structLook(s).color,
        done: false, late: due.state === 'retard', insp: true,
        sub: [STRUCT_TYPES[s.kind]?.label, CONDITIONS[s.condition]?.label].filter(Boolean).join(' · '), rank: 5,
      });
    });
    state.checklists.forEach(c => checkTargets(c).forEach(t => {
      if (t !== 'all' && !inRegion.trail(state.trails.get(t))) return;
      const st = checkStatus(c, t);
      if (st.next) add(st.next, { kind: 'checklist', id: c.id, title: c.name, color: '#475569', done: false, late: st.late, insp: true, sub: targetName(t), rank: 6 });
    }));
    // Fermetures : chaque jour de la période (un an au plus).
    state.closures.forEach(c => {
      if (!c.from || !inRegion.closure(c)) return;
      const d = new Date(c.from + 'T12:00:00'), end = c.to && c.to > c.from ? c.to : c.from;
      for (let i = 0; i < 366; i++) {
        const day = ymd(d.getFullYear(), d.getMonth(), d.getDate());
        if (day > end) break;
        add(day, { kind: 'closure', id: c.id, title: `Fermeture : ${closureTitle(c)}`, color: CLOSED_COLOR, done: closureState(c) === 'past', late: false, closed: true,
          sub: [periodText(c), closureWhere(c)].filter(Boolean).join(' · '), rank: -1 });
        d.setDate(d.getDate() + 1);
      }
    });
    byDay.forEach(list => list.sort((a, b) => a.rank - b.rank));
    return byDay;
  }

  function renderCalendar() {
    const el = $('#calendar');
    if (!el) return;
    const c = state.cal;
    const items = calendarItems();
    const first = new Date(c.y, c.m, 1);
    const lead = (first.getDay() + 6) % 7; // semaine commençant le lundi
    const days = new Date(c.y, c.m + 1, 0).getDate();
    const t = today();
    const lateCount = regPoints().filter(isLateTask).length;
    let cells = '';
    for (let i = 0; i < lead; i++) cells += '<span class="cal-cell empty"></span>';
    for (let d = 1; d <= days; d++) {
      const key = ymd(c.y, c.m, d);
      const list = items.get(key) || [];
      const open = list.filter(it => !it.done);
      const cls = ['cal-cell'];
      if (key === t) cls.push('today');
      if (key === c.sel) cls.push('sel');
      if (open.some(it => it.late)) cls.push('late');
      if (list.some(it => it.closed)) cls.push('closed');
      const dots = list.filter(it => !it.closed).slice(0, 4).map(it =>
        `<i class="${it.insp ? 'sq' : ''}${it.done ? ' done' : ''}" style="--c:${it.color}"></i>`).join('');
      cells += `<button type="button" class="${cls.join(' ')}" data-cal-day="${key}" aria-label="${d} ${MONTHS[c.m]}${list.length ? ', ' + plural(list.length, 'élément') : ''}">
        <span class="n">${d}</span><span class="dots">${dots}${list.filter(it => !it.closed).length > 4 ? `<em>+${list.filter(it => !it.closed).length - 4}</em>` : ''}</span></button>`;
    }
    const sel = c.sel ? (items.get(c.sel) || []) : [];
    const selDate = c.sel ? new Date(c.sel + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) : '';
    el.innerHTML = `
      <div class="chart-head">
        <div><h3>Calendrier des travaux</h3>
          ${lateCount ? `<div class="cal-late">${plural(lateCount, 'tâche')} en retard</div>` : ''}</div>
        <div class="period">
          <button data-cal-color="priority" class="${c.color === 'priority' ? 'on' : ''}" aria-label="Couleur selon la priorité" data-tip="Priorité : pastilles colorées selon l'urgence (critique, haute, moyenne, basse)">P</button>
          <button data-cal-color="category" class="${c.color === 'category' ? 'on' : ''}" aria-label="Couleur selon la catégorie" data-tip="Catégorie : pastilles colorées selon le type de travaux (arbre tombé, érosion, balisage…)">C</button>
        </div>
      </div>
      <div class="cal-nav">
        <button type="button" data-cal-nav="-1" aria-label="Mois précédent">‹</button>
        <b>${MONTHS[c.m]} ${c.y}</b>
        <button type="button" data-cal-nav="1" aria-label="Mois suivant">›</button>
        <button type="button" class="cal-today" data-cal-nav="0">Aujourd'hui</button>
      </div>
      <div class="cal-grid">${['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(x => `<span class="cal-wd">${x}</span>`).join('')}${cells}</div>
      <div class="cal-legend">${c.color === 'priority'
        ? Object.values(PRIORITIES).map(p => `<span><i style="--c:${p.color}"></i>${p.label}</span>`).join('')
        : Object.entries(CAT_COLORS).map(([k, v]) => `<span><i style="--c:${v}"></i>${esc(k)}</span>`).join('')}
        <span><i class="sq" style="--c:#64748b"></i>Inspection / checklist</span>
        <span><i class="bar"></i>Fermeture</span>
        <button type="button" class="link-btn cal-ics" data-cal-ics>Exporter vers un agenda (.ics)</button></div>
      ${c.sel ? `<div class="cal-day">
        <div class="cal-day-head"><b>${esc(selDate)}</b>
          ${Team.can('signaler') ? `<button type="button" class="btn" data-cal-add="${c.sel}">＋ Tâche ce jour</button>` : ''}</div>
        ${sel.length ? sel.map(it => `<button class="item cal-item${it.done ? ' done' : ''}" data-kind="${esc(it.kind)}" data-id="${esc(it.id)}">
            <span class="cal-dot ${it.insp ? 'sq' : ''}${it.closed ? ' bar' : ''}" style="--c:${it.color}"></span>
            <span class="txt"><b>${esc(it.title)}</b><small>${esc(it.sub)}</small></span>
            ${it.closed ? (it.done ? '<span class="badge termine">Passée</span>' : '<span class="badge late">Fermé</span>') : it.done ? '<span class="badge termine">Terminé</span>' : it.late ? '<span class="badge late">En retard</span>' : ''}
          </button>`).join('') : '<p class="hint">Rien de prévu ce jour.</p>'}
      </div>` : '<p class="hint cal-hint">Touchez un jour pour voir ses travaux. Ajoutez une « date prévue » dans la fiche d\'une tâche pour la placer ici.</p>'}`;
  }

  function bindCalendar() {
    $('#calendar').addEventListener('click', async e => {
      const c = state.cal;
      const nav = e.target.closest('[data-cal-nav]');
      if (nav) {
        const n = Number(nav.dataset.calNav);
        if (n === 0) { const d = new Date(); c.y = d.getFullYear(); c.m = d.getMonth(); c.sel = today(); } else {
          const d = new Date(c.y, c.m + n, 1); c.y = d.getFullYear(); c.m = d.getMonth();
        }
        return renderCalendar();
      }
      if (e.target.closest('[data-cal-ics]')) return exportICS();
      const col = e.target.closest('[data-cal-color]');
      if (col) {
        c.color = col.dataset.calColor; localStorage.setItem('jalon.calColor', c.color);
        if (matchMedia('(hover: none)').matches) toast(col.dataset.tip); // pas de survol au doigt : on affiche l'explication
        return renderCalendar();
      }
      const day = e.target.closest('[data-cal-day]');
      if (day) { c.sel = c.sel === day.dataset.calDay ? null : day.dataset.calDay; return renderCalendar(); }
      const addBtn = e.target.closest('[data-cal-add]');
      if (addBtn) {
        if (state.mode || !(await guard())) return;
        return startPlace('point', { type: 'tache', due: addBtn.dataset.calAdd });
      }
      const it = e.target.closest('.item[data-kind]');
      if (it && !state.mode) {
        closeSidebar();
        openItem(it.dataset.kind, it.dataset.id);
      }
    });
  }

  function renderAll() {
    // Les sentiers ou les régions ont changé : la région déduite des points est à recalculer.
    let sig = `${state.trails.size}:${state.regions.size}`;
    state.trails.forEach(t => { sig += `,${t.updated}`; });
    state.regions.forEach(r => { sig += `,${r.updated}`; });
    if (sig !== placeCache.sig) { placeCache.clear(); placeCache.sig = sig; }
    renderRegionPick();
    renderShapes();
    renderClosures();
    renderTrails();
    renderStructures();
    renderPoints();
    renderList();
    renderStats();
    renderCalendar();
  }

  /* ================= Modes (placement / tracé / édition) ================= */
  function setMode(m) {
    state.mode = m;
    if (m) { map.closePopup(); Car.close(); }
    document.body.classList.toggle('has-mode', !!m);
    $('#map').classList.toggle('crosshair', ['place', 'draw', 'shape', 'spot'].includes(m));
    if (m === 'draw' || m === 'shape') map.doubleClickZoom.disable(); else map.doubleClickZoom.enable();
  }

  function showModebar(html, buttons) {
    const mb = $('#modebar');
    mb.innerHTML = `<div class="mb-text">${html}</div><div class="mb-actions"></div>`;
    const act = mb.querySelector('.mb-actions');
    buttons.forEach(b => {
      const el = document.createElement('button');
      el.className = 'btn ' + (b.cls || '');
      el.textContent = b.label;
      el.disabled = !!b.disabled;
      el.onclick = b.fn;
      act.appendChild(el);
    });
    mb.hidden = false;
  }

  function exitMode() {
    state.draw = null;
    state.edit = null;
    state.shape = null;
    editGroup.clearLayers();
    setMode(null);
    $('#modebar').hidden = true;
    renderTrails();
    renderShapes();
  }

  async function guard() {
    if (!state.form) return true;
    return requestClosePanel();
  }

  // --- Placement d'un point ---
  async function startPlace(kind, preset = null) {
    if (state.mode || !(await guard())) return;
    closeSidebar();
    if (kind) state.placeKind = kind;
    if (!Team.can(PLACE_NEEDS[state.placeKind])) state.placeKind = state.placeKind === 'point' ? 'structure' : 'point';
    state.placePreset = preset;
    setMode('place');
    renderPlaceBar();
  }

  const PLACE_NEEDS = { point: 'signaler', structure: 'ouvrages' };
  function renderPlaceBar() {
    const k = state.placeKind;
    const kinds = [['point', ICON.pin, 'Point'], ['structure', ICON.bridge, 'Ouvrage']].filter(x => Team.can(PLACE_NEEDS[x[0]]));
    showModebar(
      (kinds.length < 2 ? '' : `<div class="tool-row">${kinds.map(([key, icon, label]) => `<button type="button" data-place-kind="${key}" class="${k === key ? 'on' : ''}">${icon}<span>${label}</span></button>`).join('')}</div>`) +
      `<b>${k === 'structure' ? 'Nouvel ouvrage' : state.placePreset?.due ? `Nouvelle tâche pour le ${fmtDate(Date.parse(state.placePreset.due + 'T12:00:00'))}` : 'Nouveau point'}</b> — touchez la carte à l'endroit voulu.`, [
        { label: 'Ma position', fn: () => withGPS(ll => placeAt(ll)) },
        { label: 'Annuler', cls: 'ghost', fn: cancelPlace },
      ]);
  }

  function cancelPlace() {
    state.placePreset = null;
    exitMode();
    const round = state.returnRound;
    state.returnRound = null;
    if (round) openRound(round);
  }

  function placeAt(latlng) {
    const kind = state.placeKind;
    // Hors de ses régions : dit tout de suite, plutôt qu'après avoir rempli la fiche.
    const at = topRegion(placeRegion({ lat: latlng.lat, lng: latlng.lng, trailId: state.placePreset?.trailId || nearestTrailId(latlng.lat, latlng.lng) }));
    if (awayRegion(at)) { toast(`Cet endroit est dans la région ${regionNames([at])}, qui n'est pas la vôtre. Choisissez-en un autre.`, 'error'); return; }
    exitMode();
    const preset = state.placePreset;
    state.placePreset = null;
    if (kind === 'structure') openStructureForm(null, latlng); else openPointForm(null, latlng, preset);
  }

  // --- Un endroit choisi sur la carte (chasse aux trésors) : la position, ou null si la personne annule ---
  let spotDone = null;
  async function pickSpot(html) {
    if (state.mode || !(await guard())) return null;
    closeSidebar();
    setMode('spot');
    showModebar(html, [{ label: 'Ma position', fn: () => withGPS(endSpot) }, { label: 'Annuler', cls: 'ghost', fn: () => endSpot(null) }]);
    return new Promise(resolve => { spotDone = resolve; });
  }
  function endSpot(latlng) {
    if (state.mode !== 'spot') return; // position reçue après « Annuler »
    exitMode();
    spotDone(latlng && { lat: latlng.lat, lng: latlng.lng });
  }
  // Amène la carte sur une région si elle montre autre chose, ou de trop loin pour viser.
  function showRegion(id) {
    const coords = [...state.trails.values()].filter(t => regionHas(id, trailRegion(t))).flatMap(t => t.coords);
    if (coords.length && (map.getZoom() < 13 || !map.getBounds().intersects(L.latLngBounds(coords)))) fitCoords(coords);
  }
  // Centre la carte sur un endroit, d'assez près pour viser.
  const aimAt = p => map.setView([p.lat, p.lng], Math.max(map.getZoom(), 17), { animate: false });
  // Autour d'un trésor : sentier le plus proche, sentier public le plus proche, sentier ou zone fermés pendant la chasse.
  function aroundSpot(p, from, to) {
    const at = [p.lat, p.lng], during = [...state.closures.values()].filter(c => c.from && closureStart(c) <= to && closureEnd(c) >= from);
    const out = { near: null, open: null, shut: null };
    const closer = (k, t, far) => { if (!out[k] || far < out[k].far) out[k] = { name: t.name || 'Sentier sans nom', far }; };
    state.trails.forEach(t => {
      if (t.private) return;
      const far = Geo.distToLine(at, t.coords);
      closer('near', t, far);
      if (t.public) closer('open', t, far);
      if (t.status === 'ferme' || during.some(c => closureHasTrail(c, t))) closer('shut', t, far);
    });
    out.zone = during.some(c => [closureZone(c)?.coords, ...closureOutlines(c).map(r => r.outline)].some(z => z && Geo.inPolygon(at, z)));
    return out;
  }

  // --- Tracé d'un sentier ---
  async function startDraw(trailId = null, coords = null) {
    if (!trailId && (state.mode || !(await guard()))) return;
    closeSidebar();
    const t = trailId ? state.trails.get(trailId) : null;
    const base = coords || (t ? t.coords : []);
    state.draw = { trailId, coords: base.map(c => [...c]), base: base.length };
    setMode('draw');
    renderTrails();
    renderDraw();
  }

  function renderDraw() {
    const d = state.draw;
    editGroup.clearLayers();
    const n = d.coords.length;
    if (n) {
      L.polyline(d.coords, { color: '#fff', weight: 8, interactive: false }).addTo(editGroup);
      L.polyline(d.coords, { color: '#e11d48', weight: 4, interactive: false }).addTo(editGroup);
      d.coords.forEach((c, i) => {
        const last = i === n - 1;
        if (n > 300 && !last && i !== 0) return;
        L.circleMarker(c, { radius: last ? 7 : 4, color: '#e11d48', weight: 2, fillColor: last ? '#e11d48' : '#fff', fillOpacity: 1, interactive: false }).addTo(editGroup);
      });
    }
    showModebar(
      `<b>${d.trailId ? 'Prolonger le sentier' : 'Nouveau sentier'}</b> — touchez la carte pour ajouter des points.<br><small>${plural(n, 'point')} · ${Geo.fmtLen(Geo.length(d.coords))}</small>`,
      [
        { label: '↶ Retirer', fn: undoVertex, disabled: n <= d.base },
        ...(state.track ? [] : [{ label: '● Suivre au GPS', fn: trackFromDraw }]),
        { label: '✓ Terminer', cls: 'primary', fn: finishDraw, disabled: n < 2 },
        { label: 'Annuler', cls: 'ghost', fn: cancelDraw },
      ]);
  }

  function addVertex(latlng) {
    if (state.mode !== 'draw') return;
    state.draw.coords.push([Geo.round6(latlng.lat), Geo.round6(latlng.lng)]);
    renderDraw();
  }
  function undoVertex() {
    const d = state.draw;
    if (d.coords.length > d.base) { d.coords.pop(); renderDraw(); }
  }

  async function finishDraw() {
    const d = state.draw;
    if (!d || d.coords.length < 2) return;
    const coords = d.coords;
    const trailId = d.trailId;
    exitMode();
    if (trailId) {
      await updateTrailGeometry(trailId, coords);
      openTrailForm(trailId);
    } else {
      openTrailForm(null, coords);
    }
  }

  async function cancelDraw() {
    const d = state.draw;
    if (d && d.coords.length - d.base > 2 &&
      !(await confirmBox('Abandonner le tracé ?', 'Les points ajoutés seront perdus.', 'Abandonner', true))) return;
    const trailId = d?.trailId;
    exitMode();
    if (trailId) openTrailForm(trailId);
  }

  // --- Parcours enregistré au GPS ---
  // Indépendant des modes : on peut noter un point ou un ouvrage en route.
  // Sauvegardé à chaque position dans « meta » : rien n'est perdu si l'app se ferme.
  let wakeLock = null, trackTimer = null, releaseTab = null, trackFailed = false;

  async function keepAwake() {
    if (!state.track?.since || wakeLock || document.hidden || !navigator.wakeLock) return;
    try {
      const l = await navigator.wakeLock.request('screen');
      if (!state.track?.since || wakeLock) { l.release(); return; }
      wakeLock = l;
      l.addEventListener('release', () => { if (wakeLock === l) wakeLock = null; });
    } catch (_) { /* refusé (économie d'énergie) : nouvel essai au prochain toucher */ }
  }
  function letSleep() { wakeLock?.release().catch(() => {}); wakeLock = null; }

  function saveTrack(done = false) {
    const t = state.track;
    if (!t) return Promise.resolve();
    const { started, trailId, head, pts, gaps } = t;
    return DB.setMeta('track', { on: true, done, started, trailId, head, pts, gaps, ms: Track.elapsed(t), at: Date.now() }).catch(err => {
      if (!trackFailed) toast('Sauvegarde du parcours impossible : ' + err.message, 'error');
      trackFailed = true;
    });
  }
  const clearTrack = () => DB.setMeta('track', { on: false, trailId: null, head: [], pts: [], gaps: [] }).catch(err => console.warn(err));

  const trackTrail = t => t.trailId ? state.trails.get(t.trailId) : null;
  const trackOrigin = t => t.head[t.head.length - 1] || trackTrail(t)?.coords.slice(-1)[0] || null;

  async function startTrack(trailId = null, head = []) {
    if (state.track || !gpsAvailable()) return;
    if (await offerTrack()) return;
    const t = { started: Date.now(), trailId, head, pts: [], gaps: [], ms: 0 };
    t.cut = !!trackOrigin(t); // on part peut-être d'un autre endroit que la fin du tracé
    runTrack(t);
    toast(navigator.wakeLock ? 'Parcours lancé : gardez l\'app ouverte, écran allumé.'
      : 'Parcours lancé. Cet appareil peut éteindre l\'écran : le suivi s\'arrêterait.');
  }
  function trackFromDraw() {
    const { trailId, coords, base } = state.draw;
    if (!gpsAvailable()) return;
    exitMode();
    startTrack(trailId, coords.slice(base));
  }

  function watchTrack(t) {
    if (t.watchId != null) navigator.geolocation.clearWatch(t.watchId);
    t.watchId = navigator.geolocation.watchPosition(pos => {
      if (state.track !== t || !t.since) return;
      t.lost = false;
      updateGpsDot(pos);
      followMe();
      checkNearby();
      const { latitude: lat, longitude: lng, accuracy: acc } = pos.coords;
      const r = Track.add(t, { lat, lng, acc, time: Date.now() }, trackOrigin(t));
      if (r) {
        saveTrack();
        renderTrackLine();
        if (r.gap) toast(`Suivi coupé : ${Geo.fmtLen(r.gap)} reliés en ligne droite.`, 'error');
      }
      renderTrackBar();
    }, err => {
      if (state.track !== t) return;
      if (err.code === 1) { pauseTrack(); gpsError(err); return; }
      t.lost = true;
      renderTrackBar();
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
  }
  function runTrack(t) {
    state.track = t;
    t.since = t.begun = Date.now();
    t.acc = null;
    t.lost = false;
    state.gps.follow = state.gps.zoomIn = true;
    document.body.classList.add('tracking');
    watchTrack(t);
    keepAwake();
    // Signale aux autres fenêtres que ce parcours est suivi ici.
    if (!releaseTab && navigator.locks) navigator.locks.request('vigitrail-track', () => new Promise(r => { releaseTab = r; })).catch(() => {});
    clearInterval(trackTimer);
    trackTimer = setInterval(renderTrackBar, 1000);
    saveTrack();
    renderFollow();
    renderTrackLine();
    renderTrackBar();
  }
  function haltTrack(t) {
    t.ms = Track.elapsed(t);
    t.since = null;
    if (t.watchId != null) navigator.geolocation.clearWatch(t.watchId);
    t.watchId = null;
    clearInterval(trackTimer);
    letSleep();
    renderFollow();
  }
  function pauseTrack() {
    const t = state.track;
    if (!t?.since) return;
    Track.close(t);
    haltTrack(t);
    t.cut = true;
    saveTrack();
    renderTrackLine();
    renderTrackBar();
  }
  function endTrack() {
    haltTrack(state.track);
    state.track = null;
    releaseTab?.();
    releaseTab = null;
    document.body.classList.remove('tracking');
    trackGroup.clearLayers();
    renderTrackBar();
  }

  async function finishTrack() {
    const t = state.track;
    if (!t) return;
    const ok = t.pts.length > 0 && t.pts.length + t.head.length + (trackTrail(t) ? 1 : 0) > 1;
    const choice = await modal({
      title: 'Terminer le parcours ?',
      html: ok
        ? `<p><b>${Geo.fmtLen(Geo.length(t.pts))}</b> en ${Track.words(Track.elapsed(t))}.${t.gaps.length ? ` Le suivi a été coupé ${t.gaps.length} fois : ces passages sont en ligne droite, à vérifier ensuite avec « Modifier le tracé ».` : ''}</p>`
        : '<p>Trop peu de positions pour faire un tracé. Continuez à marcher à découvert, ou abandonnez.</p>',
      buttons: [
        { label: 'Continuer', cls: 'ghost', value: null },
        { label: 'Abandonner', cls: 'ghost danger-text', value: 'drop' },
        ...(ok ? [{ label: trackTrail(t) ? 'Prolonger le sentier' : 'Créer le sentier', cls: 'primary', value: 'make' }] : []),
      ],
    });
    if (!choice || state.track !== t) return;
    if (choice === 'drop') {
      if (ok && !(await confirmDrop())) return;
      endTrack();
      await clearTrack();
      return;
    }
    if (!(await guard())) return;
    if (t.since) Track.close(t);
    await saveTrack(true);
    endTrack();
    await trackToTrail(t);
  }
  const confirmDrop = () => confirmBox('Abandonner le parcours ?', 'Le tracé enregistré sera perdu.', 'Abandonner', true);

  // Le parcours sauvegardé n'est effacé qu'une fois le sentier enregistré.
  async function trackToTrail(t) {
    const tr = trackTrail(t);
    const coords = [...(tr ? tr.coords : []), ...t.head, ...Track.clean(t.pts, t.gaps)];
    if (tr) {
      if (!(await updateTrailGeometry(tr.id, coords))) return;
      await clearTrack();
      openTrailForm(tr.id);
    } else {
      openTrailForm(null, coords);
      state.form.fromTrack = true;
    }
    showOnMap(coords);
  }

  // Un parcours n'a pas été terminé (app fermée, téléphone éteint) : renvoie true s'il reste à traiter ou a été repris.
  async function offerTrack(atStart = false) {
    const s = await DB.meta('track');
    if (!s.on) return false;
    const held = (await navigator.locks?.query?.())?.held || [];
    if (held.some(l => l.name === 'vigitrail-track')) {
      if (!atStart) toast('Un parcours est déjà en cours dans une autre fenêtre.', 'error');
      return true;
    }
    if (s.pts.length < 2) { await clearTrack(); return false; }
    const choice = await modal({
      title: 'Parcours non terminé',
      html: `<p><b>${Geo.fmtLen(Geo.length(s.pts))}</b> en ${Track.words(s.ms)}, jusqu'au ${fmtDateTime(s.at)}.</p>${s.done ? '' : '<p class="hint">Si vous reprenez ailleurs, les deux bouts seront reliés en ligne droite.</p>'}`,
      buttons: [
        { label: 'Abandonner', cls: 'ghost danger-text', value: 'drop' },
        { label: 'Créer le sentier', cls: s.done ? 'primary' : '', value: 'make' },
        ...(s.done ? [] : [{ label: 'Reprendre', cls: 'primary', value: 'resume' }]),
      ],
    });
    if (choice === 'drop') {
      if (!(await confirmDrop())) return true;
      await clearTrack();
      return false;
    }
    const t = { started: s.started, trailId: s.trailId, head: s.head, pts: s.pts, gaps: s.gaps, ms: s.ms, cut: true };
    if (choice === 'resume' && gpsAvailable()) runTrack(t);
    else if (choice === 'make') await trackToTrail(t);
    return true;
  }

  function renderTrackLine() {
    const t = state.track;
    trackGroup.clearLayers();
    if (!t) return;
    const o = trackOrigin(t), all = [...(t.head.length ? t.head : o ? [o] : []), ...t.pts], off = all.length - t.pts.length;
    const cuts = t.gaps.map(i => i + off);
    const line = (pts, opt) => {
      L.polyline(pts, { color: '#fff', weight: 8, interactive: false }).addTo(trackGroup);
      L.polyline(pts, { color: '#e11d48', weight: 4, interactive: false, ...opt }).addTo(trackGroup);
    };
    let from = 0;
    [...cuts, all.length].forEach(i => {
      if (i - from > 1) line(all.slice(from, i));
      if (i < all.length && i > 0) line([all[i - 1], all[i]], { dashArray: '2 9' });
      from = i;
    });
    if (all.length) L.circleMarker(all[0], { radius: 6, color: '#e11d48', weight: 3, fillColor: '#fff', fillOpacity: 1, interactive: false }).addTo(trackGroup);
  }
  function renderTrackBar() {
    const bar = $('#trackbar'), t = state.track;
    bar.hidden = !t;
    if (!t) { bar.innerHTML = ''; placeSolved(); return; }
    if (!bar.firstChild) {
      bar.innerHTML = `<div class="tb-info"><b></b><small></small></div>
        <button type="button" class="btn" data-track="pause"></button><button type="button" class="btn primary" data-track="stop">Terminer</button>`;
    }
    const on = !!t.since;
    const gps = !on ? 'En pause' : t.lost ? 'GPS perdu' : t.acc == null ? 'Recherche GPS…' : t.acc > Track.MAX_ACC ? 'GPS faible' : '';
    bar.classList.toggle('on', on);
    bar.classList.toggle('weak', !!gps);
    bar.querySelector('b').textContent = Geo.fmtLen(Geo.length(t.pts));
    bar.querySelector('small').textContent = [Track.clock(Track.elapsed(t)), gps].filter(Boolean).join(' · ');
    const b = bar.querySelector('[data-track="pause"]');
    const label = on ? 'Mettre en pause' : 'Reprendre';
    if (b.getAttribute('aria-label') !== label) { b.setAttribute('aria-label', label); b.textContent = on ? '❚❚' : '▶︎'; }
    placeSolved();
  }
  function bindTrack() {
    $('#trackbar').addEventListener('click', e => {
      const act = e.target.closest('[data-track]')?.dataset.track;
      if (act === 'stop') finishTrack();
      else if (act === 'pause') { if (state.track.since) pauseTrack(); else runTrack(state.track); }
    });
    document.addEventListener('visibilitychange', () => {
      const t = state.track;
      if (!t?.since) return;
      if (document.hidden) { saveTrack(); return; }
      keepAwake();
      watchTrack(t); // iOS n'envoie parfois plus rien après un passage en arrière-plan
    });
    document.addEventListener('pointerdown', keepAwake, { passive: true });
  }

  // --- Dessin libre (zone, ligne, flèche, texte) ---
  function shapeTool() {
    try {
      const t = JSON.parse(localStorage.getItem('jalon.shapeTool') || '{}');
      return { kind: SHAPE_KINDS[t.kind] ? t.kind : 'zone', color: SHAPE_COLORS.includes(t.color) ? t.color : SHAPE_COLORS[0] };
    } catch (_) { return { kind: 'zone', color: SHAPE_COLORS[0] }; }
  }

  async function startShape() {
    if (state.mode || !(await guard())) return;
    closeSidebar();
    state.shape = { ...shapeTool(), coords: [] };
    setMode('shape');
    renderShapeDraw();
  }

  function renderShapeDraw() {
    const d = state.shape;
    editGroup.clearLayers();
    const n = d.coords.length;
    if (n) {
      if (d.kind === 'zone' && n >= 3) L.polygon(d.coords, { color: d.color, weight: 3, fillColor: d.color, fillOpacity: .2, interactive: false }).addTo(editGroup);
      else {
        L.polyline(d.coords, { color: '#fff', weight: 8, interactive: false }).addTo(editGroup);
        L.polyline(d.coords, { color: d.color, weight: 4, dashArray: d.kind === 'zone' ? '6 6' : null, interactive: false }).addTo(editGroup);
      }
      if (d.kind === 'fleche' && n >= 2) arrowHead(d.coords, d.color).addTo(editGroup);
      d.coords.forEach((c, i) => {
        const last = i === n - 1;
        L.circleMarker(c, { radius: last ? 7 : 4.5, color: d.color, weight: 2, fillColor: last ? d.color : '#fff', fillOpacity: 1, interactive: false }).addTo(editGroup);
      });
    }
    const k = SHAPE_KINDS[d.kind];
    if (d.forClosure || d.forRegion) {
      const what = d.forRegion ? `Contour de « ${esc(regionById(d.forRegion)?.name || '')} »` : 'Zone fermée';
      showModebar(`<b>${what}</b> — touchez la carte pour poser les coins${d.forRegion ? ', en suivant ses limites' : ' de la zone'}.<br><small>${plural(n, 'point')}${n >= 3 ? ' · ' + Geo.fmtArea(Geo.area(d.coords)) : ''}</small>`, [
        { label: '↶ Retirer', fn: undoShapeVertex, disabled: !n },
        { label: '✓ Terminer', cls: 'primary', fn: finishShape, disabled: n < k.min },
        { label: 'Annuler', cls: 'ghost', fn: cancelShape },
      ]);
      return;
    }
    const hint = d.kind === 'texte' ? 'touchez la carte à l\'endroit du texte.'
      : d.kind === 'zone' ? 'touchez la carte pour poser les coins de la zone.'
        : 'touchez la carte pour ajouter des points.';
    const size = d.kind === 'zone' ? (n >= 3 ? ' · ' + Geo.fmtArea(Geo.area(d.coords)) : '')
      : d.kind !== 'texte' && n >= 2 ? ' · ' + Geo.fmtLen(Geo.length(d.coords)) : '';
    showModebar(
      `<div class="tool-row">${Object.entries(SHAPE_KINDS).map(([key, v]) =>
        `<button type="button" data-shape-kind="${key}" class="${key === d.kind ? 'on' : ''}" ${n && key !== d.kind ? 'disabled' : ''}>${v.icon}<span>${v.label}</span></button>`).join('')}</div>` +
      `<div class="color-row">${SHAPE_COLORS.map(c =>
        `<button type="button" data-shape-color="${c}" class="${c === d.color ? 'on' : ''}" style="--c:${c}" aria-label="Couleur ${c}"></button>`).join('')}</div>` +
      `<b>${k.label}</b> — ${hint}` + (d.kind !== 'texte' ? `<br><small>${plural(n, 'point')}${size}</small>` : ''),
      d.kind === 'texte'
        ? [{ label: 'Annuler', cls: 'ghost', fn: cancelShape }]
        : [
          { label: '↶ Retirer', fn: undoShapeVertex, disabled: !n },
          { label: '✓ Terminer', cls: 'primary', fn: finishShape, disabled: n < k.min },
          { label: 'Annuler', cls: 'ghost', fn: cancelShape },
        ]);
  }

  function setShapeTool(kind, color) {
    const d = state.shape;
    if (!d) return;
    if (kind && !d.coords.length) d.kind = kind;
    if (color) d.color = color;
    localStorage.setItem('jalon.shapeTool', JSON.stringify({ kind: d.kind, color: d.color }));
    renderShapeDraw();
  }

  function addShapeVertex(latlng) {
    const d = state.shape;
    if (!d) return;
    d.coords.push([Geo.round6(latlng.lat), Geo.round6(latlng.lng)]);
    if (d.kind === 'texte') { finishShape(); return; }
    renderShapeDraw();
  }
  function undoShapeVertex() {
    if (state.shape?.coords.length) { state.shape.coords.pop(); renderShapeDraw(); }
  }

  function finishShape() {
    const d = state.shape;
    if (!d || d.coords.length < SHAPE_KINDS[d.kind].min) return;
    const { kind, color, coords } = d;
    exitMode();
    if (d.forClosure) return closureZoneDrawn(d);
    if (d.forRegion) return regionOutlineDrawn(d);
    openShapeForm(null, { kind, color, coords });
  }

  async function cancelShape() {
    const d = state.shape;
    if (d && d.coords.length > 2 &&
      !(await confirmBox('Abandonner le dessin ?', 'Les points posés seront perdus.', 'Abandonner', true))) return;
    exitMode();
    if (d?.forClosure) showClosureForm(d.forClosure.id, d.forClosure.data, true);
    if (d?.forRegion) manageRegions();
  }

  // --- Modification du tracé ---
  function startEdit(trailId, coords) {
    const t = state.trails.get(trailId);
    closeSidebar();
    state.edit = { trailId, shapeId: null, closed: false, coords: (coords || t.coords).map(c => [...c]), sel: null, tol: 1 };
    setMode('edit');
    renderTrails();
    renderEdit();
  }

  function startShapeEdit(shapeId) {
    const s = state.shapes.get(shapeId);
    if (!s) return;
    closeSidebar();
    state.edit = { trailId: null, shapeId, closed: s.kind === 'zone', coords: s.coords.map(c => [...c]), sel: null, tol: 1 };
    setMode('edit');
    renderShapes();
    renderEdit();
  }

  function renderEdit() {
    const e = state.edit;
    editGroup.clearLayers();
    const Shape = e.closed ? L.polygon : L.polyline;
    const casing = Shape(e.coords, { color: '#fff', weight: 8, fill: false, interactive: false }).addTo(editGroup);
    const line = Shape(e.coords, { color: '#e11d48', weight: 4, fillOpacity: .12, interactive: false }).addTo(editGroup);
    const n = e.coords.length;
    const heavy = n > 600;
    const minV = e.closed ? 3 : 2;
    if (!heavy) {
      for (let i = 0; i < (e.closed ? n : n - 1); i++) {
        const a = e.coords[i], b = e.coords[(i + 1) % n];
        const idx = i + 1;
        const m = L.marker([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], { icon: MID_ICON, draggable: true, keyboard: false }).addTo(editGroup);
        const insert = () => {
          const ll = m.getLatLng();
          e.coords.splice(idx, 0, [Geo.round6(ll.lat), Geo.round6(ll.lng)]);
          e.sel = idx;
          renderEdit();
        };
        m.on('dragend', insert);
        m.on('click', insert);
      }
      e.coords.forEach((c, i) => {
        const v = L.marker(c, { icon: i === e.sel ? VTX_SEL : VTX_ICON, draggable: true, keyboard: false, zIndexOffset: 100 }).addTo(editGroup);
        v.on('drag', ev => {
          const ll = ev.target.getLatLng();
          e.coords[i] = [Geo.round6(ll.lat), Geo.round6(ll.lng)];
          line.setLatLngs(e.coords);
          casing.setLatLngs(e.coords);
        });
        v.on('dragend', () => { e.sel = i; renderEdit(); });
        v.on('click', () => { e.sel = e.sel === i ? null : i; renderEdit(); });
      });
    }
    const size = e.closed ? Geo.fmtArea(Geo.area(e.coords)) : Geo.fmtLen(Geo.length(e.coords));
    showModebar(
      `<b>${e.shapeId ? 'Modifier la forme' : 'Modifier le tracé'}</b> — faites glisser les carrés ; touchez un carré pour le sélectionner, un rond gris pour ajouter un point.` +
      `<br><small>${plural(n, 'sommet')} · ${size}` +
      (heavy ? ' · <span class="warn">tracé trop détaillé pour l\'édition : utilisez « Simplifier »</span>' : '') + '</small>',
      [
        { label: '✕ Supprimer le sommet', fn: deleteVertex, disabled: e.sel == null || n <= minV },
        ...(e.trailId ? [{ label: '⇢ Prolonger', fn: () => { const ed = state.edit; exitModeKeep(); startDraw(ed.trailId, ed.coords); } }] : []),
        { label: '≈ Simplifier', fn: simplifyEdit, disabled: n <= minV },
        { label: '✓ Valider', cls: 'primary', fn: validateEdit },
        { label: 'Annuler', cls: 'ghost', fn: cancelEdit },
      ]);
  }

  // Quitte le mode édition sans réafficher (pour enchaîner sur un autre mode).
  function exitModeKeep() {
    state.edit = null;
    editGroup.clearLayers();
  }

  function deleteVertex() {
    const e = state.edit;
    if (e.sel == null || e.coords.length <= (e.closed ? 3 : 2)) return;
    e.coords.splice(e.sel, 1);
    e.sel = null;
    renderEdit();
  }

  function simplifyEdit() {
    const e = state.edit;
    const before = e.coords.length;
    let out = e.coords;
    while (e.tol <= 64) {
      e.tol *= 2;
      out = Geo.simplify(e.coords, e.tol);
      if (e.closed && out.length < 3) { out = e.coords; break; }
      if (out.length < before) break;
    }
    e.coords = out;
    e.sel = null;
    toast(`Tracé simplifié : ${before} → ${out.length} sommets (tolérance ${e.tol} m)`);
    renderEdit();
  }

  async function validateEdit() {
    const { trailId, shapeId, coords } = state.edit;
    exitMode();
    if (shapeId) {
      await updateShapeGeometry(shapeId, coords);
      openShapeForm(shapeId);
    } else {
      await updateTrailGeometry(trailId, coords);
      openTrailForm(trailId);
    }
  }

  function cancelEdit() {
    const { trailId, shapeId } = state.edit;
    exitMode();
    if (shapeId) openShapeForm(shapeId); else openTrailForm(trailId);
  }

  async function updateTrailGeometry(id, coords) {
    const t = state.trails.get(id);
    if (!t) return;
    t.coords = coords;
    t.updated = Date.now();
    try {
      await DB.put('trails', t);
      toast('Tracé enregistré');
    } catch (err) {
      toast('Échec de l\'enregistrement : ' + err.message, 'error');
      return false;
    } finally {
      renderAll();
    }
    planProfiles();
    return true;
  }

  // Clic sur la carte ou un objet pendant un mode : renvoie true si le mode l'a consommé.
  function modeClick(latlng, fromTouch = false) {
    // Le « click » qui suit un toucher déjà traité ne doit rien faire de plus.
    if (!fromTouch && touchTap.last && Date.now() - touchTap.last.t < 800 &&
      map.latLngToContainerPoint(latlng).distanceTo(touchTap.last.pt) < 30) return true;
    if (state.mode === 'draw') { addVertex(latlng); return true; }
    if (state.mode === 'shape') { addShapeVertex(latlng); return true; }
    if (state.mode === 'place') { placeAt(latlng); return true; }
    if (state.mode === 'spot') { endSpot(latlng); return true; }
    return !!state.mode;
  }

  function onTrailClick(id, latlng) {
    if (modeClick(latlng)) return;
    openTrail(id, isMobile());
  }

  map.on('click', e => modeClick(e.latlng));

  // Écran tactile : iOS ne déclenche pas le « click » d'un toucher qui suit de près le précédent.
  // En tracé et en dessin, on pose donc le point dès que le doigt se lève (toucher court, sans glisser).
  const touchTap = { pts: new Map(), last: null };
  const mapEl = map.getContainer();
  mapEl.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse') return;
    touchTap.pts.set(e.pointerId, { x: e.clientX, y: e.clientY, t: Date.now(), multi: false });
    if (touchTap.pts.size > 1) touchTap.pts.forEach(p => { p.multi = true; }); // pincement : pas un toucher
  });
  const endTouch = e => {
    const p = touchTap.pts.get(e.pointerId);
    touchTap.pts.delete(e.pointerId);
    if (!p || e.type !== 'pointerup' || p.multi) return;
    if (state.mode !== 'draw' && state.mode !== 'shape') return;
    if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10 || Date.now() - p.t > 600) return;
    if (e.target.closest('.leaflet-control')) return;
    touchTap.last = { t: Date.now(), pt: map.mouseEventToContainerPoint(e) };
    modeClick(map.mouseEventToLatLng(e), true);
  };
  mapEl.addEventListener('pointerup', endTouch);
  mapEl.addEventListener('pointercancel', endTouch);

  /* ================= Panneau ================= */
  function openPanel() {
    map.closePopup();
    Car.close();
    $('#panel').hidden = false;
    document.body.classList.add('panel-open');
    closeSidebar();
    applySnap();
  }

  /* ---------- Fiche à trois hauteurs (smartphone) ---------- */
  // Pour ce qui se trouve sur la carte : réduite (low), moyenne (mid) ou haute (high).
  const MAP_KINDS = new Set(['trail', 'point', 'shape', 'structure']);
  const SNAPS = ['low', 'mid', 'high'];
  const sheetForm = () => isMobile() && MAP_KINDS.has(state.form?.kind) ? state.form : null;

  function snapHeight(snap) {
    const H = window.innerHeight, high = Math.round(H * .76);
    if (snap === 'high') return high;
    if (snap === 'mid') return Math.min(high, Math.max(Math.round(H * .5), 260));
    const parts = ['.panel-grab', '.panel-head', '.panel-peek', ...(state.form.dirty ? ['.panel-foot'] : [])];
    return parts.reduce((h, s) => h + ($('#panel ' + s)?.offsetHeight || 0), 2);
  }
  function applySnap() {
    const p = $('#panel'), f = sheetForm();
    if (!f) {
      delete p.dataset.snap;
      p.style.height = '';
      document.body.style.removeProperty('--panel-h');
      return;
    }
    p.classList.toggle('dirty', f.dirty); // fiche réduite : « Enregistrer » n'apparaît que s'il y a un changement
    p.dataset.snap = f.snap;
    const h = snapHeight(f.snap);
    p.style.height = `${h}px`;
    document.body.style.setProperty('--panel-h', `${f.snap === 'high' ? 80 : h}px`);
  }
  function setSnap(snap) {
    const f = sheetForm();
    if (!f) return;
    f.snap = snap;
    applySnap();
    keepInView();
  }
  function watchForm(f) {
    if (f.snap) return;
    f.snap = f.id ? 'low' : 'mid';
    let dirty = f.dirty;
    Object.defineProperty(f, 'dirty', {
      get: () => dirty,
      set(v) { if (v === dirty) return; dirty = v; if (state.form === f) applySnap(); },
    });
  }

  const formCoords = f => f.data.coords || [[f.data.lat, f.data.lng]];
  function overflow(coords) {
    const v = visibleBox(), pts = coords.map(c => map.latLngToContainerPoint(c)), m = 16;
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    const l = Math.min(...xs) - v.l - m, r = Math.max(...xs) - v.r + m, t = Math.min(...ys) - v.t - m, b = Math.max(...ys) - v.b + m;
    return { in: l >= 0 && r <= 0 && t >= 0 && b <= 0, fits: r - l <= 0 && b - t <= 0, dx: l < 0 ? l : Math.max(0, r), dy: t < 0 ? t : Math.max(0, b) };
  }
  // Garde l'élément visible au-dessus de la fiche. Le zoom n'est changé que si la personne n'a pas touché à la carte.
  function keepInView() {
    const f = sheetForm();
    if (!f || f.snap === 'high') return;
    const coords = formCoords(f), o = overflow(coords);
    if (o.in) return;
    if (o.fits) map.panBy([o.dx, o.dy]);
    else if (f.fitted) fitCoords(coords);
  }
  // Cadre un élément qu'on vient d'ouvrir. Touché sur la carte et déjà visible : rien ne bouge.
  function showOnMap(coords, keepView) {
    if (!keepView || !overflow(coords).in) fitCoords(coords);
    if (state.form) state.form.fitted = true;
  }
  ['pointerdown', 'wheel'].forEach(n => map.getContainer().addEventListener(n, () => { if (state.form) state.form.fitted = false; }, { passive: true, capture: true }));

  // Fiche réduite : l'essentiel et les actions sur la carte.
  function peekHTML(f) {
    const d = f.data, full = '<button type="button" class="btn" data-act="snap-full">Fiche</button>';
    let info = [], acts = full, hint = '';
    if (f.kind === 'trail') {
      const p = Relief.fresh(d) ? d.profile : null;
      const closed = d.id && trailClosure(d);
      info = [closed ? `Fermé ${untilText(closed)} · ${closureTitle(closed).toLowerCase()}` : TRAIL_STATUSES[d.status]?.label, isLiaison(d) && 'Liaison', d.tech, shortKm(trailLen(d)), p && `↗ ${fmtAlt(p.up)} ↘ ${fmtAlt(p.down)}`, d.direction === 'unique' && 'Sens unique'];
      acts = `<button type="button" class="btn" data-act="edit-geom">✏️ Tracé</button><button type="button" class="btn" data-act="reverse" aria-label="Inverser le sens">⇄ Sens</button><button type="button" class="btn" data-act="snap-profile">Profil</button>${full}`;
    } else if (f.kind === 'shape') {
      const k = SHAPE_KINDS[d.kind] || SHAPE_KINDS.ligne;
      info = [k.label, d.kind === 'zone' ? Geo.fmtArea(Geo.area(d.coords)) : d.kind === 'texte' ? '' : shortKm(Geo.length(d.coords))];
      if (d.kind === 'texte') hint = 'Faites glisser le texte pour le déplacer.';
      else acts = `<button type="button" class="btn" data-act="edit-geom">✏️ Modifier la forme</button>${full}`;
    } else {
      hint = 'Faites glisser le marqueur pour le déplacer.';
      info = f.kind === 'structure'
        ? [STRUCT_TYPES[d.kind]?.label, CONDITIONS[d.condition]?.label, dueLabel(inspectionDue(d))]
        : [TYPES[d.type]?.label, ...(isWork(d.type) ? [PRIORITIES[d.priority]?.label, STATUSES[d.status], d.due && `prévu le ${fmtDay(d.due)}`] : [])];
    }
    return `<p>${info.filter(Boolean).map(esc).join(' · ')}</p>${hint ? `<div class="peek-row"><span class="hint" data-full>${hint}</span>${acts}</div>` : `<div class="peek-row">${acts}</div>`}`;
  }
  function renderPeek() {
    const box = $('#panel .panel-peek');
    if (!box) return;
    box.innerHTML = peekHTML(state.form);
    if (state.form.level) box.querySelectorAll('[data-act]').forEach(b => { if (!mayAct(state.form, b.dataset.act, b)) b.remove(); });
    if (!$('#panel').hidden) applySnap();
  }
  // Profil et sentier visibles ensemble.
  function showProfile() {
    if (sheetForm()) setSnap('mid');
    const body = $('#panel .panel-body'), el = $('#trail-profile');
    if (body && el) body.scrollTop += el.getBoundingClientRect().top - body.getBoundingClientRect().top - 6;
  }

  // Glisser la poignée ou le titre change la hauteur ; le contenu, lui, défile normalement.
  function bindSheet(panel) {
    let drag = null, skipClick = false;
    panel.addEventListener('pointerdown', e => {
      skipClick = false;
      const zone = e.target.closest('.panel-grab, .panel-head');
      if (!zone || !sheetForm() || e.button > 0 || e.target.closest('.round-btn')) return;
      drag = { id: e.pointerId, y: e.clientY, h: panel.offsetHeight, low: snapHeight('low'), moved: false, last: e.clientY, at: e.timeStamp, v: 0 };
      try { zone.setPointerCapture(e.pointerId); } catch (_) { /* pointeur déjà levé */ }
    });
    panel.addEventListener('pointermove', e => {
      if (!drag || e.pointerId !== drag.id || !sheetForm()) return;
      if (!drag.moved && Math.abs(e.clientY - drag.y) < 7) return;
      drag.moved = true;
      panel.classList.add('dragging');
      const dt = Math.max(1, e.timeStamp - drag.at);
      drag.v = .6 * drag.v + .4 * (drag.last - e.clientY) / dt; // px/ms, positif vers le haut
      drag.last = e.clientY;
      drag.at = e.timeStamp;
      const h = Math.min(snapHeight('high'), Math.max(drag.low - 90, drag.h + drag.y - e.clientY));
      panel.dataset.snap = h < drag.low + 40 ? 'low' : 'mid';
      panel.style.height = `${h}px`;
    });
    const end = e => {
      if (!drag || e.pointerId !== drag.id) return;
      const d = drag;
      drag = null;
      panel.classList.remove('dragging');
      if (!d.moved || !sheetForm()) return;
      skipClick = true;
      if (e.type === 'pointercancel') return applySnap();
      const v = e.timeStamp - d.at > 120 ? 0 : d.v; // doigt immobile avant de lâcher : pas d'élan
      const goal = d.h + d.y - d.last + v * 180;
      if (goal < d.low - 60) { applySnap(); requestClosePanel(); return; }
      setSnap(SNAPS.reduce((a, b) => Math.abs(snapHeight(b) - goal) < Math.abs(snapHeight(a) - goal) ? b : a));
    };
    panel.addEventListener('pointerup', end);
    panel.addEventListener('pointercancel', end);
    panel.addEventListener('click', e => {
      const f = sheetForm();
      if (skipClick || !f) { skipClick = false; return; }
      if (e.target.closest('.panel-grab')) setSnap(SNAPS[(SNAPS.indexOf(f.snap) + 1) % 3]);
      else if (f.snap === 'low' && e.target.closest('.panel-head') && !e.target.closest('button')) setSnap('mid');
    });
    // Le clavier prend la moitié de l'écran : la fiche monte pour laisser voir le champ.
    panel.addEventListener('focusin', e => {
      if (sheetForm() && state.form.snap !== 'high' && e.target.matches('textarea, input[type="text"], input[type="number"], input:not([type])')) setSnap('high');
    });
    window.addEventListener('resize', applySnap);
  }

  function closePanel() {
    const f = state.form;
    state.form = null;
    state.returnRound = null;
    $('#panel').hidden = true;
    document.body.classList.remove('panel-open');
    $('#panel').innerHTML = '';
    applySnap();
    tempGroup.clearLayers();
    profileGroup.clearLayers();
    if (f?.fromTrack) clearTrack(); // sentier enregistré, ou abandonné après confirmation
    if (f?.recording) Voice.cancel();
    Voice.stop();
    if (f?.photos) [...f.photos, ...f.voices].forEach(x => URL.revokeObjectURL(x.url));
    renderAll();
  }

  // Titre d'une fiche, avec le nom du membre qui l'a ajoutée (connu après la première synchronisation).
  const formTitle = (title, r) => {
    const n = r.id && r._cby && Sync.name(r._cby);
    return `<div class="ttl"><h2>${title}</h2>${n ? `<small>Ajouté par ${esc(n)}</small>` : ''}</div>`;
  };
  const byWho = r => { const n = r._by && Sync.name(r._by); return n ? ` par ${esc(n)}` : ''; };

  async function requestClosePanel() {
    if (state.form?.saving) return false;
    if (state.form?.dirty &&
      !(await confirmBox('Abandonner les modifications ?', 'Les changements non enregistrés seront perdus.', 'Abandonner', true))) return false;
    closePanel();
    return true;
  }

  function renderForm() {
    const f = state.form;
    if (!f) return;
    profileGroup.clearLayers();
    const body = $('#panel .panel-body');
    const scroll = body ? body.scrollTop : 0;
    watchForm(f);
    const sheet = MAP_KINDS.has(f.kind);
    $('#panel').innerHTML = (sheet ? '<button type="button" class="panel-grab" aria-label="Changer la hauteur de la fiche"><i></i></button>' : '') + ({
      point: pointFormHTML, shape: shapeFormHTML, structure: structureFormHTML, trail: trailFormHTML,
      project: projectFormHTML, checklist: checklistFormHTML, round: roundFormHTML, closure: closureFormHTML,
    })[f.kind](f);
    if (sheet) $('#panel .panel-head').insertAdjacentHTML('afterend', `<div class="panel-peek">${peekHTML(f)}</div>`);
    if (f.kind === 'trail') renderProfile();
    lockPanel();
    const nb = $('#panel .panel-body');
    if (nb) nb.scrollTop = scroll;
    if (!$('#panel').hidden) applySnap();
  }

  // options : objet, ou liste de paires [clé, valeur] quand l'ordre compte (clés numériques).
  const seg = (field, options, current) => `<div class="seg" data-field="${field}">` +
    (Array.isArray(options) ? options : Object.entries(options)).map(([k, v]) =>
      `<button type="button" data-v="${k}" class="${current === k ? 'on' : ''}" style="--c:${v.color || 'var(--accent)'}">${v.icon ? v.icon + ' ' : ''}${esc(v.label)}</button>`).join('') +
    '</div>';

  /* ---------- Formulaire point ---------- */
  // Choix Partagé / Privé, proposé une fois l'appareil relié au réseau partagé.
  const VISIBILITY = { partage: { label: 'Partagé', icon: ICON.share }, prive: { label: 'Privé', icon: ICON.lock } };
  function visibilityHTML(f) {
    if (!state.linked) return '';
    const r = f.data;
    if (f.id && !Sync.mine(r)) {
      return `<div class="field"><span class="label">Visibilité</span><span class="hint">Partagé. Seul le créateur (${esc(Sync.name(r._cby) || 'un autre membre')}) peut rendre cette fiche privée.</span></div>`;
    }
    const via = !r.private && r.trailId && state.trails.get(r.trailId)?.private;
    return `<div class="field"><span class="label">Visibilité</span>${seg('visibility', VISIBILITY, r.private ? 'prive' : 'partage')}
      <span class="hint">${r.private ? `Visible par vous seul, sur tous vos appareils.${f.photos ? ' Les photos et les notes vocales aussi.' : ''}` : Team.access() ? 'Visible par tous les membres, modifiable selon leurs droits.' : 'Visible et modifiable par tous les membres.'}${via ? ' Le sentier lié est privé : les autres ne verront pas son nom.' : ''}</span></div>`;
  }

  function nearestTrailId(lat, lng) {
    let best = null, min = 60;
    state.trails.forEach(t => {
      if (!ownTrail(t)) return;
      const d = Geo.distToLine([lat, lng], t.coords);
      if (d < min) { min = d; best = t.id; }
    });
    return best;
  }

  async function openPoint(id) {
    if (!(await guard())) return;
    await openPointForm(id);
    const p = state.points.get(id);
    if (p) focusOn([p.lat, p.lng], Math.max(map.getZoom(), 16));
  }

  async function openPointForm(id, latlng, preset = null) {
    let p;
    if (id) {
      p = { ...state.points.get(id) };
      p.photoIds = [...(p.photoIds || [])];
      if (p.times) p.times = p.times.map(t => ({ ...t }));
    } else {
      const lat = Geo.round6(latlng.lat), lng = Geo.round6(latlng.lng);
      p = {
        id: null, type: 'probleme', title: '', category: '', priority: 'moyenne', status: 'nouveau',
        trailId: nearestTrailId(lat, lng), description: '', lat, lng, photoIds: [], ...(preset || {}),
      };
    }
    const photos = [];
    const after = new Set(p.afterIds || []);
    for (const pid of p.photoIds) {
      try {
        const ph = await loadPhoto(pid);
        if (ph) photos.push({ ...ph, stage: after.has(pid) ? 'apres' : 'avant' });
      } catch (_) { /* photo manquante */ }
    }
    const voices = await loadVoices(p.voiceIds);
    state.form = { kind: 'point', id: id || null, data: p, photos, voices, removed: [], dirty: !id };
    const marker = L.marker([p.lat, p.lng], { icon: pointIcon(p, true), draggable: levelOf('points', id ? state.points.get(id) : null).all, zIndexOffset: 1000, keyboard: false }).addTo(tempGroup);
    marker.on('dragend', () => {
      const ll = marker.getLatLng();
      p.lat = Geo.round6(ll.lat); p.lng = Geo.round6(ll.lng);
      state.form.dirty = true;
      const el = $('#pos-text');
      if (el) el.textContent = fmtPos(p.lat, p.lng);
    });
    state.form.marker = marker;
    renderForm();
    openPanel();
    renderPoints();
    renderList();
    if (!id) focusOn([p.lat, p.lng]);
  }

  function pointFormHTML(f) {
    const p = f.data;
    const t = TYPES[p.type] || TYPES.poi;
    const work = isWork(p.type);
    const trails = [...state.trails.values()].filter(x => ownTrail(x) || x.id === p.trailId).sort(byName);
    return `
      <div class="panel-head"><button class="round-btn" data-act="close" aria-label="Fermer">${ICON.back}</button>
        ${formTitle(f.id ? esc(p.title || t.label) : 'Nouveau point', p)}</div>
      <div class="panel-body">
        ${pointHeroHTML(f)}
        <div class="field"><span class="label">Type</span>${seg('type', TYPES, p.type)}</div>
        <div class="field"><label for="f-title">Titre</label>
          <input type="text" id="f-title" data-field="title" value="${esc(p.title)}" placeholder="${work ? 'Ex. : arbre en travers du sentier' : 'Ex. : belvédère, source…'}"></div>
        ${visibilityHTML(f)}
        ${work ? `
        <div class="field"><label for="f-cat">Catégorie</label>
          <select id="f-cat" data-field="category"><option value="">— Choisir —</option>
          ${CATEGORIES.map(c => `<option ${p.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
        <div class="field"><span class="label">Priorité</span>${seg('priority', PRIORITIES, p.priority)}</div>
        <div class="field"><label for="f-due">Date prévue</label>
          <input type="date" id="f-due" data-field="due" value="${esc(p.due || '')}"></div>
        <div class="field"><label for="f-status">Statut</label>
          <select id="f-status" data-field="status">${Object.entries(STATUSES).map(([k, v]) => `<option value="${k}" ${p.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        ${state.projects.size ? `<div class="field"><label for="f-proj">Projet</label>
          <select id="f-proj" data-field="projectId"><option value="">— Aucun —</option>
          ${[...state.projects.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr')).map(pr => `<option value="${esc(pr.id)}" ${p.projectId === pr.id ? 'selected' : ''}>${esc(pr.name)}</option>`).join('')}</select></div>` : ''}
        ${timesHTML(p)}
        ` : ''}
        <div class="field"><label for="f-trail">Sentier</label>
          <select id="f-trail" data-field="trailId"><option value="">— Aucun —</option>
          ${trails.map(tr => `<option value="${esc(tr.id)}" ${p.trailId === tr.id ? 'selected' : ''}>${esc(tr.name || 'Sentier sans nom')}</option>`).join('')}</select></div>
        <div class="field"><label for="f-desc">Description</label>
          <textarea id="f-desc" data-field="description" rows="4" placeholder="Détails, matériel nécessaire, accès…">${esc(p.description)}</textarea></div>
        ${pointPhotosHTML(f)}
        ${voicesHTML(f)}
        <div class="field"><span class="label">Position</span>
          <div class="pos"><span id="pos-text">${fmtPos(p.lat, p.lng)}</span>
            <button type="button" class="btn" data-act="pos-gps">Ma position</button></div>
          <span class="hint" data-full>Faites glisser le marqueur sur la carte pour ajuster.</span></div>
        ${f.id ? `<div class="meta">Créé le ${fmtDateTime(p.created)} · modifié le ${fmtDateTime(p.updated)}${byWho(p)}${p.doneAt && p.status === 'termine' ? ` · terminé le ${fmtDate(p.doneAt)}` : ''}${p.from === 'public' ? ' · signalé depuis la carte publique' : ''}</div>` : ''}
      </div>
      <div class="panel-foot">
        ${f.id ? '<button class="btn ghost danger-text" data-act="delete">Supprimer</button>' : ''}
        <span class="spacer"></span>
        <button class="btn ghost" data-act="close">Annuler</button>
        <button class="btn primary" data-act="save">Enregistrer</button>
      </div>`;
  }

  async function addPhotos(files, stage) {
    const f = state.form;
    if (!f || (f.kind !== 'point' && f.kind !== 'structure')) return;
    f.dirty = true;
    for (const file of files) {
      try {
        const blob = await compressImage(file);
        f.photos.push({ id: uid(), blob, url: URL.createObjectURL(blob), isNew: true, stage: stage === 'apres' ? 'apres' : 'avant' });
        f.dirty = true;
      } catch (err) {
        toast(err.message, 'error');
      }
    }
    renderForm();
  }

  async function savePoint() {
    const f = state.form;
    const p = f.data;
    if (refused('points', p)) return;
    const now = Date.now();
    if (!p.title.trim()) p.title = (isWork(p.type) && p.category) || TYPES[p.type].label;
    p.title = p.title.trim();
    if (!p.id) { p.id = uid(); p.created = now; }
    p.updated = now;
    if (isWork(p.type) && p.status === 'termine') p.doneAt = p.doneAt || now; else delete p.doneAt;
    if (!isWork(p.type) || !p.due) delete p.due;
    if (!isWork(p.type) || !p.projectId) delete p.projectId;
    if (!p.times?.length) delete p.times;
    p.trailId = p.trailId || null;
    try {
      await DB.bulkPut('photos', newFiles(f, p.id, now));
      await saveMarks(f, now);
      await DB.del('photos', f.removed);
      p.photoIds = f.photos.map(ph => ph.id);
      keepVoiceIds(p, f);
      p.afterIds = isWork(p.type) ? f.photos.filter(ph => ph.stage === 'apres').map(ph => ph.id) : [];
      await DB.put('points', p);
    } catch (err) {
      toast('Échec de l\'enregistrement : ' + (err.name === 'QuotaExceededError' ? 'stockage plein' : err.message), 'error');
      return;
    }
    state.points.set(p.id, p);
    f.dirty = false;
    const round = state.returnRound;
    closePanel();
    savedToast('Point enregistré', 'points', p.id);
    requestPersist();
    if (round) openRound(round);
  }

  // Signalement du public accepté : il devient un problème ordinaire (js/reports.js).
  async function createReported(r, blobs) {
    const now = Date.now(), photos = blobs.map(blob => ({ id: uid(), pointId: r.id, blob, created: r.created, updated: now }));
    const p = { type: 'probleme', priority: 'moyenne', status: 'nouveau', from: 'public', ...r, updated: now, photoIds: photos.map(ph => ph.id), afterIds: [] };
    await DB.bulkPut('photos', photos);
    await DB.put('points', p);
    state.points.set(p.id, p);
    renderAll();
  }
  // Montre l'endroit d'un signalement ou d'un trésor ; le bouton de la bulle y ramène.
  async function showReported(r, label, back, text = 'Revenir au signalement') {
    if (!(await guard())) return;
    closeSidebar();
    focusOn([r.lat, r.lng], Math.max(map.getZoom(), 16));
    const el = document.createElement('div');
    el.innerHTML = `<b>${esc(label)}</b><div class="guide-links"><button type="button" class="btn">${text}</button></div>`;
    const pop = L.popup({ className: 'park-bubble', minWidth: 210, maxWidth: 210, autoPan: false }).setLatLng([r.lat, r.lng]).setContent(el).openOn(map);
    el.querySelector('button').onclick = () => { map.closePopup(pop); back(); };
  }

  async function deletePoint() {
    const p = state.form.data;
    if (!(await confirmBox('Supprimer ce point ?', `« ${esc(p.title || 'Sans titre')} », avec ses photos et notes vocales, sera supprimé définitivement.`, 'Supprimer', true))) return;
    await DB.del('photos', [...(p.photoIds || []), ...(p.voiceIds || [])]);
    await DB.del('points', p.id);
    state.points.delete(p.id);
    state.form.dirty = false;
    closePanel();
    toast('Point supprimé');
  }

  /* ---------- Heures passées sur une tâche ---------- */
  function timesHTML(p) {
    const times = [...(p.times || [])].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    return `<div class="insp-box">
      <div class="insp-head"><b>Heures passées</b><span class="due">${times.length ? `Total : ${fmtHours(hoursOf(p))}` : 'Aucune heure saisie'}</span></div>
      ${!p.id ? '<p class="hint">Enregistrez d\'abord cette fiche pour lancer un chrono.</p>'
        : Chrono.isOf(p.id) ? `<p class="ch-sum">Chrono ${Chrono.paused() ? 'en pause' : 'en cours'}, démarré ${esc(Chrono.since())}</p><button type="button" class="btn primary ch-go" data-act="chrono-stop">Terminer le chrono</button>`
          : `<button type="button" class="btn primary ch-go" data-act="chrono-start"><svg viewBox="0 0 24 24" class="i" aria-hidden="true"><circle cx="12" cy="13.500" r="7.500"/><path d="M12 9.500v4l2.500 1.500M9.500 2.500h5M12 2.500V6"/></svg>Démarrer le chrono</button>`}
      <div class="actions-row"><button type="button" class="btn" data-act="add-time">＋ Saisir un temps à la main</button></div>
      ${times.length ? `<ul class="insp-list">${times.map(t => `<li><div class="insp-line"><b>${fmtDay(t.date)}</b>
          <span class="badge">${fmtHours(Number(t.hours))}${t.people > 1 ? ` × ${esc(t.people)} pers.` : ''}</span>
          ${t.who ? `<small>${esc(t.who)}</small>` : ''}
          <button type="button" class="link-btn" data-act="rm-time" data-tid="${esc(t.id)}" aria-label="Supprimer ce temps">✕</button></div>
          ${t.note ? `<p>${esc(t.note)}</p>` : ''}</li>`).join('')}</ul>` : ''}
    </div>`;
  }

  // « 1,5 », « 1.5 », « 1 h 30 », « 1:30 » ou « 45 min », en heures. NaN si ce n'est pas une durée.
  function parseHours(text) {
    const v = String(text).trim().toLowerCase();
    let m = /^(\d+)\s*(?:h|:)\s*(?:(\d{1,2})\s*(?:min|m)?)?$/.exec(v);
    if (m) return Number(m[1]) + Number(m[2] || 0) / 60;
    m = /^(\d+)\s*(?:min|m)$/.exec(v);
    if (m) return Number(m[1]) / 60;
    return /^(\d+([.,]\d*)?|[.,]\d+)$/.test(v) ? parseFloat(v.replace(',', '.')) : NaN;
  }
  // Fenêtre commune à la saisie à la main et au chrono. Renvoie le temps à ranger, 'drop' (supprimer le chrono) ou null.
  async function askTime({ title, okLabel, sub = '', date = Date.now(), minutes = 0, drop = false }) {
    const me = Sync.session()?.uid, last = localStorage.getItem('jalon.inspector') || '';
    const crew = me ? Sync.team().filter(x => x.name).sort((a, b) => (b.id === me) - (a.id === me) || a.name.localeCompare(b.name, 'fr', { numeric: true })) : [];
    const read = m => {
      const names = [...m.querySelectorAll('[data-crew]:checked')].map(x => crew[x.dataset.crew].name);
      const other = $('#t-who', m).value.trim(), typed = parseInt($('#t-people', m).value, 10);
      const n = typed > 0 ? typed : other ? 1 : 0;
      const who = [...names, other ? other + (crew.length && n > 1 ? ` (${n})` : '') : crew.length && n ? plural(n, 'autre') : ''].filter(Boolean).join(', ');
      return { date: $('#t-date', m).value || today(), hours: parseHours($('#t-hours', m).value), people: names.length + n, who, note: $('#t-note', m).value.trim() };
    };
    const done = formModal({
      title, okLabel, read,
      html: `${sub ? `<p class="hint">${esc(sub)}</p>` : ''}<div class="modal-fields"><div class="two-cols">
          <div><label for="t-date">Date</label><input type="date" id="t-date" value="${dayOf(date)}"></div>
          <div><label for="t-hours">Durée (heures)</label><input type="text" inputmode="decimal" id="t-hours" autocomplete="off" placeholder="1,5" value="${minutes ? (minutes / 60).toLocaleString('fr-FR', { maximumFractionDigits: 2, useGrouping: false }) : ''}"></div></div>
        ${crew.length ? `<div class="field" role="group" aria-labelledby="t-crew"><span class="label" id="t-crew">Qui était là ?</span><div class="check-list scroll">${crew.map((x, i) =>
          `<label class="check"><input type="checkbox" data-crew="${i}"${x.id === me ? ' checked' : ''}><span>${esc(x.name)}${x.id === me ? '<small>Vous</small>' : ''}</span></label>`).join('')}</div></div>` : ''}
        <div class="two-cols">
          <div><label for="t-who">${crew.length ? 'Autres, sans compte' : 'Qui'}</label><input type="text" id="t-who" maxlength="80" value="${crew.length ? '' : esc(last)}" placeholder="Nom ou équipe"></div>
          <div><label for="t-people">${crew.length ? 'Combien' : 'Personnes'}</label><input type="text" inputmode="numeric" id="t-people" value="${crew.length ? '' : 1}"></div></div>
        <div class="field"><label for="t-note">Remarque</label><input type="text" id="t-note" placeholder="Facultatif"></div></div>
        <p class="ch-sum" aria-live="polite"></p>${drop ? '<button type="button" class="btn ghost danger-text" id="t-drop">Supprimer ce temps</button>' : ''}`,
    });
    const m = $('#modal'), body = $('.modal-body', m);
    let dropped = false;
    const check = () => {
      const t = read(m), ok = t.hours > 0 && t.people > 0, one = t.hours * 3600000;
      $('.ch-sum', m).textContent = !(t.hours > 0) ? 'Indiquez la durée, par exemple 1,5 ou 1 h 30.' : !t.people ? 'Indiquez qui était là.'
        : t.people > 1 ? `${t.people} personnes × ${Track.words(one)} = ${Track.words(one * t.people)}` : `Total : ${Track.words(one)}`;
      $('.modal-actions .primary', m).disabled = !ok;
    };
    body.addEventListener('input', check);
    $('#t-drop', m)?.addEventListener('click', () => { dropped = true; m.click(); }); // referme la fenêtre
    check();
    const t = await done;
    if (dropped) return 'drop';
    if (!t || !(t.hours > 0) || !t.people) return null;
    if (!crew.length && t.who) localStorage.setItem('jalon.inspector', t.who);
    return t;
  }

  async function addTime() {
    const f = state.form, t = await askTime({ title: 'Ajouter du temps', okLabel: 'Ajouter' });
    if (!t || state.form !== f) return;
    f.data.times = [...(f.data.times || []), { id: uid(), ...t }];
    f.dirty = true;
    renderForm();
  }
  // Temps du chrono : rangé tout de suite dans la tâche. Si sa fiche est ouverte, elle le reçoit aussi, sinon elle l'effacerait en s'enregistrant.
  async function addTimeTo(id, t) {
    const p = state.points.get(id), entry = { id: uid(), ...t };
    if (!p || refused('points', p)) return false;
    const next = { ...p, times: [...(p.times || []), entry], updated: Date.now() };
    try { await DB.put('points', next); } catch (err) { toast('Échec de l\'enregistrement : ' + err.message, 'error'); return false; }
    state.points.set(id, next);
    const f = state.form;
    if (f?.kind === 'point' && f.id === id) { f.data.times = [...(f.data.times || []), { ...entry }]; renderForm(); }
    renderAll();
    return true;
  }

  /* ---------- Photos d'un point (avant / après pour les travaux) ---------- */
  // Une photo prise sur un autre appareil peut ne pas être encore téléchargée : elle garde sa place dans la fiche.
  async function loadPhoto(id) {
    const ph = await DB.get('photos', id);
    if (!ph?.blob && !state.linked) return null;
    return { id, _cby: ph?._cby, marks: ph?.marks, blob: ph?.blob || null, url: ph?.blob ? URL.createObjectURL(ph.blob) : '', missing: !ph?.blob, isNew: false };
  }
  const photoImg = ph => ph.missing ? `<div class="photo-wait" data-pic="${esc(ph.id)}">Photo à venir</div>`
    : `<div class="pic" data-pic="${esc(ph.id)}"><img src="${ph.url}" alt="" data-act="view" data-pid="${esc(ph.id)}">${Annot.layer(ph.marks)}</div>`;
  const showPhoto = ph => document.querySelectorAll('#panel [data-pic]').forEach(el => { if (el.dataset.pic === ph.id) el.outerHTML = photoImg(ph); });
  // Plein écran. Les annotations rejoignent la fiche et sont enregistrées avec elle.
  function viewPhoto(ph) {
    if (!ph?.url) return;
    if (!Team.free() && !ownFile(state.form, ph)) { Annot.open({ url: ph.url, marks: ph.marks }); return; } // regarder seulement
    Annot.open({
      url: ph.url, marks: ph.marks,
      confirm: () => confirmBox('Abandonner les annotations ?', 'Les changements faits sur cette photo seront perdus.', 'Abandonner', true),
      onSave: marks => {
        const cur = state.form?.photos?.find(x => x.id === ph.id); // la fiche a pu être rechargée entre-temps
        if (!cur) { toast('La fiche a été fermée : annotations non gardées.', 'error'); return; }
        cur.marks = marks;
        cur.marked = true;
        state.form.dirty = true;
        showPhoto(cur);
        toast('Annotations prêtes : touchez « Enregistrer » pour les garder.');
      },
    });
  }
  const thumbHTML = (ph, stage) => `<div class="thumb">${photoImg(ph)}
    <button type="button" data-act="rm-photo" data-pid="${esc(ph.id)}" aria-label="Retirer la photo">✕</button>
    ${stage ? `<button type="button" class="move" data-act="stage-photo" data-pid="${esc(ph.id)}" aria-label="Déplacer vers « ${stage === 'apres' ? 'avant' : 'après'} »">⇄</button>` : ''}</div>`;
  const addPhotoHTML = (stage = '') => `<label class="add-photo">＋ Ajouter<br>une photo<input type="file" accept="image/*" multiple hidden data-act-file="photos" data-stage="${stage}"></label>`;

  function pointPhotosHTML(f) {
    if (!isWork(f.data.type)) {
      return `<div class="field"><span class="label">Photos</span><div class="photos">${f.photos.map(ph => thumbHTML(ph)).join('')}${addPhotoHTML()}</div></div>`;
    }
    const block = (stage, label, hint) => `<div class="field"><span class="label">${label}</span>
      <div class="photos">${f.photos.filter(ph => (ph.stage === 'apres') === (stage === 'apres')).map(ph => thumbHTML(ph, stage)).join('')}${addPhotoHTML(stage)}</div>
      ${hint ? `<span class="hint">${hint}</span>` : ''}</div>`;
    const noProof = f.data.status === 'termine' && !f.photos.some(ph => ph.stage === 'apres');
    return block('avant', 'Photos avant travaux') + block('apres', 'Photos après travaux', noProof ? 'Ajoutez une photo « après » comme preuve de réparation.' : '');
  }

  function pointHeroHTML(f) {
    if (!f.photos.length) return '';
    const img = photoImg;
    const after = f.photos.find(ph => ph.stage === 'apres'), before = f.photos.find(ph => ph.stage !== 'apres');
    if (isWork(f.data.type) && before && after) {
      return `<div class="compare"><figure>${img(before)}<figcaption>Avant</figcaption></figure><figure>${img(after)}<figcaption>Après</figcaption></figure></div>`;
    }
    return `<div class="hero">${img(f.photos[0])}</div>`;
  }

  /* ---------- Notes vocales (points et ouvrages) ---------- */
  const fmtDur = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  async function loadVoices(ids) {
    const list = [];
    for (const id of ids || []) {
      const v = await DB.get('photos', id).catch(() => null);
      if (!v?.blob && !state.linked) continue;
      list.push({ id, dur: v?.dur || 0, created: v?.created, _cby: v?._cby, blob: v?.blob || null, url: v?.blob ? URL.createObjectURL(v.blob) : '', missing: !v?.blob });
    }
    return list;
  }
  const voiceRow = v => {
    const on = Voice.playing() === v.id;
    const info = [v.dur ? fmtDur(v.dur) : '', v.created ? fmtDateTime(v.created) : '', esc(Sync.name(v._cby))].filter(Boolean).join(' · ');
    return `<div class="voice" data-voice="${esc(v.id)}">
      <button type="button" class="play" data-act="play-voice" data-vid="${esc(v.id)}" aria-label="${on ? 'Arrêter la lecture' : 'Écouter la note vocale'}" ${v.missing ? 'disabled' : ''}>${on ? ICON.stop : ICON.play}</button>
      <div class="vtxt"><div class="vbar"><i></i></div><small>${v.missing ? 'Note vocale à venir' : info}</small></div>
      <button type="button" class="link-btn" data-act="rm-voice" data-vid="${esc(v.id)}" aria-label="Retirer la note vocale">✕</button></div>`;
  };
  function voicesHTML(f) {
    if (!f.voices.length && !Voice.supported()) return '';
    const button = !Voice.supported() ? '' : f.recording
      ? `<button type="button" class="btn rec-on" data-act="stop-voice"><i></i>Terminer la note · <span id="rec-time">${fmtDur(f.recTime || 0)}</span> / ${fmtDur(Voice.MAX)}</button>`
      : `<button type="button" class="btn" data-act="rec-voice">${ICON.mic} Ajouter une note vocale</button>`;
    return `<div class="field"><span class="label">Notes vocales</span><div class="voices">${f.voices.map(voiceRow).join('')}</div>
      <div class="actions-row">${button}</div></div>`;
  }
  async function recordVoice(f) {
    if (f.recording) return;
    f.recording = true;
    f.recTime = 0;
    f.dirty = true;
    const job = (async () => {
      try {
        const { done } = await Voice.record(s => {
          if (state.form !== f) return false; // fiche fermée : le micro est coupé
          f.recTime = s;
          const el = $('#rec-time');
          if (el) el.textContent = fmtDur(s);
        });
        if (state.form !== f) Voice.cancel(); else renderForm();
        const note = await done;
        if (state.form !== f) return;
        if (note) f.voices.push({ id: uid(), ...note, created: Date.now(), url: URL.createObjectURL(note.blob), isNew: true });
        else toast('Rien n\'a été enregistré.', 'error');
      } catch (err) {
        if (state.form === f) toast(err.message, 'error');
      } finally {
        f.recording = false;
        if (state.form === f) renderForm();
      }
    })();
    f.pending = Promise.all([f.pending, job]); // « Enregistrer » attend la fin de la note
  }
  function playVoice(v) {
    if (!v?.url) return;
    if (Voice.playing() === v.id) { Voice.stop(); return; }
    let shown = null;
    Voice.play(v.id, v.url, v.dur, at => {
      const row = document.querySelector(`#panel [data-voice="${esc(v.id)}"]`);
      if (!row) return;
      const on = at != null;
      if (on !== shown) {
        shown = on;
        const b = row.querySelector('.play');
        b.innerHTML = on ? ICON.stop : ICON.play;
        b.setAttribute('aria-label', on ? 'Arrêter la lecture' : 'Écouter la note vocale');
      }
      row.querySelector('.vbar i').style.width = `${(at || 0) * 100}%`;
    }, () => toast('Cet appareil ne sait pas lire cette note vocale.', 'error'));
  }
  // Fichiers à ajouter au magasin des photos, qui contient aussi les notes vocales.
  const newFiles = (f, parentId, now) => [
    ...f.photos.filter(ph => ph.isNew).map(ph => ({ id: ph.id, pointId: parentId, ...(ph.marks ? { marks: ph.marks } : {}), blob: ph.blob, created: now, updated: now })),
    ...f.voices.filter(v => v.isNew).map(v => ({ id: v.id, pointId: parentId, kind: 'audio', dur: v.dur, blob: v.blob, created: v.created, updated: now })),
  ];
  // Annotations changées sur des photos déjà enregistrées. Le fichier de la photo n'est pas renvoyé.
  async function saveMarks(f, now) {
    for (const ph of f.photos.filter(x => x.marked && !x.isNew)) {
      const rec = await DB.get('photos', ph.id);
      if (!rec) continue;
      if (ph.marks) rec.marks = ph.marks; else delete rec.marks;
      rec.updated = now;
      await DB.put('photos', rec);
    }
    f.photos.forEach(x => { x.marked = false; });
  }
  function keepVoiceIds(r, f) {
    if (f.voices.length) r.voiceIds = f.voices.map(v => v.id); else delete r.voiceIds;
  }

  /* ---------- Formulaire projet ---------- */
  const taskRow = p => `<button type="button" class="item${p.status === 'termine' ? ' done' : ''}" data-act="open-item" data-kind="point" data-id="${esc(p.id)}">
      <span class="ico" style="--c:${typeOf(p).color}">${typeOf(p).icon}</span>
      <span class="txt"><b>${esc(p.title || typeOf(p).label)}</b><small>${[PRIORITIES[p.priority]?.label, esc(trailName(p.trailId)), hoursOf(p) ? fmtHours(hoursOf(p)) : ''].filter(Boolean).join(' · ')}</small></span>
      <span class="badge ${esc(p.status)}">${STATUSES[p.status] || ''}</span></button>`;

  async function openProject(id) {
    if (!(await guard())) return;
    const pr = id ? { ...state.projects.get(id) } : { id: null, name: '', due: '', notes: '' };
    state.form = { kind: 'project', id: id || null, data: pr, dirty: !id };
    renderForm();
    openPanel();
    renderList();
    if (id) fitCoords(projectTasks(id).map(p => [p.lat, p.lng]));
  }

  function projectFormHTML(f) {
    const pr = f.data;
    const i = f.id ? projectInfo(pr) : null;
    return `
      <div class="panel-head"><button class="round-btn" data-act="close" aria-label="Fermer">${ICON.back}</button>
        <h2>${f.id ? esc(pr.name) : 'Nouveau projet'}</h2></div>
      <div class="panel-body">
        ${i ? `<div class="proj-sum"><div class="proj-line"><b>${i.pct} %</b><span>${i.done} / ${plural(i.total, 'tâche')} terminée${i.total > 1 ? 's' : ''}${i.hours ? ` · ${fmtHours(i.hours)}` : ''}</span></div>${progressBar(i.done, i.total)}</div>` : ''}
        <div class="field"><label for="f-pname">Nom</label>
          <input type="text" id="f-pname" data-field="name" value="${esc(pr.name)}" placeholder="Ex. : réfection du sentier du lac"></div>
        <div class="field"><label for="f-pdue">Échéance</label>
          <input type="date" id="f-pdue" data-field="due" value="${esc(pr.due || '')}"></div>
        <div class="field"><label for="f-pnotes">Notes</label>
          <textarea id="f-pnotes" data-field="notes" rows="3" placeholder="Objectif, partenaires, budget…">${esc(pr.notes)}</textarea></div>
        <div class="field"><span class="label">Tâches du projet</span>
          <div class="actions-row">
            <button type="button" class="btn" data-act="proj-new-task">＋ Nouvelle tâche</button>
            <button type="button" class="btn" data-act="proj-add-tasks">Ajouter des tâches existantes</button>
          </div>
          ${i?.total ? `<div class="list">${[...i.tasks].sort(sortPoints).map(taskRow).join('')}</div>` : '<span class="hint">Aucune tâche pour l\'instant.</span>'}</div>
        ${f.id ? `<div class="meta">Créé le ${fmtDateTime(pr.created)} · modifié le ${fmtDateTime(pr.updated)}${byWho(pr)}</div>` : ''}
      </div>
      ${footHTML(f)}`;
  }

  const footHTML = f => `<div class="panel-foot">
        ${f.id ? '<button class="btn ghost danger-text" data-act="delete">Supprimer</button>' : ''}
        <span class="spacer"></span>
        <button class="btn ghost" data-act="close">Annuler</button>
        <button class="btn primary" data-act="save">Enregistrer</button>
      </div>`;

  // Enregistre une fiche simple (projet, checklist, tournée) sans fermer le panneau. Renvoie l'id ou null.
  async function saveRecord(store, f, record) {
    if (refused(store, record)) return null;
    const now = Date.now();
    if (!record.id) { record.id = uid(); record.created = now; }
    record.updated = now;
    try {
      await DB.put(store, record);
    } catch (err) {
      toast('Échec de l\'enregistrement : ' + err.message, 'error');
      return null;
    }
    state[store].set(record.id, structuredClone(record));
    f.id = record.id;
    f.dirty = false;
    requestPersist();
    return record.id;
  }

  async function saveProject() {
    const f = state.form;
    f.data.name = (f.data.name || '').trim() || `Projet ${state.projects.size + (f.id ? 0 : 1)}`;
    if (!f.data.due) delete f.data.due;
    return saveRecord('projects', f, f.data);
  }

  async function deleteProject() {
    const pr = state.form.data;
    const linked = [...state.points.values()].filter(p => p.projectId === pr.id);
    if (!(await confirmBox('Supprimer ce projet ?', `« ${esc(pr.name)} » sera supprimé. ${linked.length ? `${plural(linked.length, 'tâche')} conservée${linked.length > 1 ? 's' : ''}, sans projet.` : ''}`, 'Supprimer', true))) return;
    const now = Date.now();
    linked.forEach(p => { delete p.projectId; p.updated = now; });
    await DB.bulkPut('points', linked);
    await DB.del('projects', pr.id);
    state.projects.delete(pr.id);
    state.form.dirty = false;
    closePanel();
    toast('Projet supprimé');
  }

  async function projectAddTasks() {
    const f = state.form;
    const id = f.dirty || !f.id ? await saveProject() : f.id;
    if (!id) return;
    const mayMove = p => { const lv = levelOf('points', p); return lv.all || lv.limited.includes('projets'); };
    const free = [...state.points.values()].filter(p => isWork(p.type) && !p.projectId && mayMove(p)).sort(sortPoints);
    if (!free.length) { renderForm(); toast('Toutes les tâches sont déjà dans un projet.'); return; }
    const ids = await formModal({
      title: 'Ajouter des tâches', okLabel: 'Ajouter',
      html: `<div class="check-list">${free.map(p => `<label class="check"><input type="checkbox" value="${esc(p.id)}"><span>${esc(p.title || TYPES[p.type].label)}
        <small>${[STATUSES[p.status], esc(trailName(p.trailId))].filter(Boolean).join(' · ')}</small></span></label>`).join('')}</div>`,
      read: m => [...m.querySelectorAll('.check input:checked')].map(i => i.value),
    });
    if (ids?.length) {
      const now = Date.now();
      const list = ids.map(pid => state.points.get(pid)).filter(Boolean);
      list.forEach(p => { p.projectId = id; p.updated = now; });
      await DB.bulkPut('points', list);
      toast(`${plural(list.length, 'tâche')} ajoutée${list.length > 1 ? 's' : ''} au projet`);
    }
    if (state.form === f) renderForm();
    renderList(); renderStats();
  }

  /* ---------- Formulaire checklist (modèle) ---------- */
  async function openChecklist(id) {
    if (!(await guard())) return;
    const cur = id ? state.checklists.get(id) : null;
    const c = cur ? structuredClone(cur) : { id: null, name: '', interval: 1, items: [], targets: ['all'], notes: '' };
    state.form = { kind: 'checklist', id: id || null, data: c, itemsText: c.items.join('\n'), dirty: !id };
    renderForm();
    openPanel();
    renderList();
  }

  function checkRowHTML(c, target, label) {
    const st = checkStatus(c, target);
    const info = [st.last ? `faite le ${fmtDay(st.last)}` : 'jamais faite', st.next ? `prochaine le ${fmtDay(st.next)}` : ''].filter(Boolean).join(' · ');
    return `<div class="check-row"><span class="txt"><b>${esc(label)}</b><small>${info}</small></span>
      <span class="badge ${st.open ? 'en_cours' : st.late ? 'late' : st.todo ? 'soon' : 'termine'}">${st.label}</span>
      <button type="button" class="btn${st.todo || st.open ? ' primary' : ''}" data-act="start-round" data-cid="${esc(c.id)}" data-target="${esc(target)}">${st.open ? 'Reprendre' : 'Commencer'}</button></div>`;
  }

  function checklistFormHTML(f) {
    const c = f.data;
    const trails = [...state.trails.values()].filter(x => ownTrail(x) || c.targets.includes(x.id)).sort(byName);
    const saved = f.id ? state.checklists.get(f.id) : null;
    const targets = saved ? checkTargets(saved) : [];
    const history = f.id ? [...state.rounds.values()].filter(r => r.checklistId === f.id && r.doneAt).sort((a, b) => b.doneAt - a.doneAt).slice(0, 12) : [];
    const box = (v, label) => `<label class="check"><input type="checkbox" data-target-check="${esc(v)}" ${c.targets.includes(v) ? 'checked' : ''}><span>${esc(label)}</span></label>`;
    return `
      <div class="panel-head"><button class="round-btn" data-act="close" aria-label="Fermer">${ICON.back}</button>
        <h2>${f.id ? esc(c.name) : 'Nouvelle checklist'}</h2></div>
      <div class="panel-body">
        ${saved ? `<div class="field"><span class="label">Tournées</span>
          ${targets.length ? targets.map(t => checkRowHTML(saved, t, targetName(t))).join('') : '<span class="hint">Cochez au moins un sentier ci-dessous, puis enregistrez.</span>'}</div>` : `
        <div class="field"><span class="label">Partir d'un modèle</span>
          <div class="actions-row">${Object.entries(CHECK_MODELS).map(([k, m]) => `<button type="button" class="btn" data-act="check-model" data-model="${k}">${m.name}</button>`).join('')}</div></div>`}
        <div class="field"><label for="f-cname">Nom</label>
          <input type="text" id="f-cname" data-field="name" value="${esc(c.name)}" placeholder="Ex. : tournée mensuelle"></div>
        <div class="field"><label for="f-cint">Répétition</label>
          <select id="f-cint" data-field="interval">${Object.entries(CHECK_INTERVALS).map(([k, v]) => `<option value="${k}" ${String(c.interval) === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div class="field"><label for="f-citems">À vérifier (une ligne par point)</label>
          <textarea id="f-citems" data-items rows="7" placeholder="Balisage visible&#10;Arbres en travers&#10;Passerelles en bon état">${esc(f.itemsText)}</textarea></div>
        <div class="field"><span class="label">Sentiers concernés</span>
          <div class="check-list">${box('all', 'Tout le réseau (une seule tournée)')}${trails.map(t => box(t.id, t.name || 'Sentier sans nom')).join('')}</div></div>
        ${history.length ? `<div class="field"><span class="label">Historique</span><div class="list">${history.map(r => {
          const p = roundProgress(r);
          return `<button type="button" class="item" data-act="open-item" data-kind="round" data-id="${esc(r.id)}">
            <span class="txt"><b>${fmtDate(r.doneAt)}</b><small>${esc(r.target === 'all' ? 'Tout le réseau' : trailName(r.target) || r.targetName)}${r.who ? ' · ' + esc(r.who) : ''}</small></span>
            <span class="badge ${p.ok === p.total ? 'termine' : 'soon'}">${p.ok} / ${p.total}</span></button>`;
        }).join('')}</div></div>` : ''}
      </div>
      ${footHTML(f)}`;
  }

  async function saveChecklist() {
    const f = state.form;
    const c = f.data;
    c.name = (c.name || '').trim() || 'Checklist';
    c.interval = Number(c.interval) || 0;
    c.items = f.itemsText.split('\n').map(x => x.trim()).filter(Boolean);
    if (!c.items.length) { toast('Ajoutez au moins un point à vérifier.', 'error'); return null; }
    if (!c.targets.length) { toast('Cochez au moins un sentier, ou « Tout le réseau ».', 'error'); return null; }
    return saveRecord('checklists', f, c);
  }

  async function deleteChecklist() {
    const c = state.form.data;
    const rounds = [...state.rounds.values()].filter(r => r.checklistId === c.id).map(r => r.id);
    if (!(await confirmBox('Supprimer cette checklist ?', `« ${esc(c.name)} »${rounds.length ? ` et son historique (${plural(rounds.length, 'tournée')})` : ''} seront supprimés définitivement.`, 'Supprimer', true))) return;
    await DB.del('rounds', rounds);
    await DB.del('checklists', c.id);
    rounds.forEach(id => state.rounds.delete(id));
    state.checklists.delete(c.id);
    state.form.dirty = false;
    closePanel();
    toast('Checklist supprimée');
  }

  /* ---------- Tournée : une checklist en cours ou terminée ---------- */
  function startRound(checklistId, target) {
    const c = state.checklists.get(checklistId);
    if (!c) return;
    const open = checkStatus(c, target).open;
    showRound(open ? structuredClone(open) : {
      id: null, checklistId, target, name: c.name, targetName: targetName(target),
      items: c.items.map(text => ({ text, ok: false })), who: localStorage.getItem('jalon.inspector') || '', notes: '',
    });
  }
  async function openRound(id) {
    if (!state.rounds.has(id) || !(await guard())) return;
    showRound(structuredClone(state.rounds.get(id)));
  }
  function showRound(r) {
    state.form = { kind: 'round', id: r.id, data: r, dirty: false };
    renderForm();
    openPanel();
    renderList();
    const t = state.trails.get(r.target);
    if (t) fitCoords(t.coords);
  }

  function roundFormHTML(f) {
    const r = f.data;
    const p = roundProgress(r);
    const ro = r.doneAt ? 'disabled' : '';
    return `
      <div class="panel-head"><button class="round-btn" data-act="close" aria-label="Fermer">${ICON.back}</button>
        <h2>${esc(r.name)}</h2></div>
      <div class="panel-body">
        <div class="proj-sum"><div class="proj-line"><b id="round-count">${p.ok} / ${p.total}</b><span>${esc(r.target === 'all' ? 'Tout le réseau' : trailName(r.target) || r.targetName)}${r.doneAt ? ` · terminée le ${fmtDate(r.doneAt)}` : ''}</span></div>
          <div id="round-bar">${progressBar(p.ok, p.total)}</div></div>
        <div class="check-list">${r.items.map((it, i) => `<div class="check-line"><label class="check"><input type="checkbox" data-round-item="${i}" ${it.ok ? 'checked' : ''} ${ro}><span>${esc(it.text)}</span></label>
          ${r.doneAt ? '' : `<button type="button" class="btn" data-act="round-report" data-i="${i}" aria-label="Signaler un problème : ${esc(it.text)}">${ICON.alert}</button>`}</div>`).join('')}</div>
        ${r.doneAt ? '' : `<span class="hint">Chaque case cochée est enregistrée. Le triangle signale un problème sur la carte, puis revient ici.</span>`}
        <div class="field"><label for="f-rwho">Fait par</label><input type="text" id="f-rwho" data-field="who" value="${esc(r.who)}" placeholder="Nom" ${ro}></div>
        <div class="field"><label for="f-rnotes">Observations</label><textarea id="f-rnotes" data-field="notes" rows="3" ${ro}>${esc(r.notes)}</textarea></div>
      </div>
      <div class="panel-foot">
        ${f.id ? '<button class="btn ghost danger-text" data-act="delete">Supprimer</button>' : ''}
        <span class="spacer"></span>
        ${r.doneAt ? '<button class="btn" data-act="round-reopen">Rouvrir</button>' : `<button class="btn" data-act="save">Enregistrer</button>
        <button class="btn primary" data-act="round-finish">Terminer</button>`}
      </div>`;
  }

  async function saveRound() {
    const f = state.form;
    if (f.data.who) localStorage.setItem('jalon.inspector', f.data.who.trim());
    return saveRecord('rounds', f, f.data);
  }
  async function toggleRoundItem(i, ok) {
    const f = state.form;
    f.data.items[i].ok = ok;
    const p = roundProgress(f.data);
    $('#round-count').textContent = `${p.ok} / ${p.total}`;
    $('#round-bar').innerHTML = progressBar(p.ok, p.total);
    // Les écritures se suivent, pour ne pas créer deux tournées en cochant vite.
    f.queue = (f.queue || Promise.resolve()).then(() => state.form === f ? saveRound() : null);
    await f.queue;
  }
  async function finishRound() {
    const f = state.form;
    await f.queue;
    const p = roundProgress(f.data);
    if (p.ok < p.total && !(await confirmBox('Terminer la tournée ?', `${plural(p.total - p.ok, 'point')} non coché${p.total - p.ok > 1 ? 's' : ''}. La tournée sera notée « ${p.ok} / ${p.total} ».`, 'Terminer'))) return;
    f.data.doneAt = Date.now();
    if (!(await saveRound())) { delete f.data.doneAt; return; }
    closePanel();
    toast('Tournée terminée');
  }
  async function reopenRound() {
    const f = state.form;
    delete f.data.doneAt;
    if (await saveRound()) { renderForm(); renderAll(); }
  }
  async function deleteRound() {
    const f = state.form;
    if (!(await confirmBox('Supprimer cette tournée ?', 'Les cases cochées et les observations seront perdues.', 'Supprimer', true))) return;
    await f.queue;
    await DB.del('rounds', f.id);
    state.rounds.delete(f.id);
    f.dirty = false;
    closePanel();
    toast('Tournée supprimée');
  }
  async function reportFromRound(i) {
    const f = state.form;
    await f.queue;
    const id = await saveRound();
    if (!id) return;
    const r = f.data;
    closePanel();
    await startPlace('point', {
      type: 'probleme', title: r.items[i].text, description: `Signalé pendant « ${r.name} ».`,
      ...(r.target !== 'all' && state.trails.has(r.target) ? { trailId: r.target } : {}),
    });
    state.returnRound = id;
  }

  /* ---------- Formulaire fermeture ---------- */
  const closureCoords = c => [...closureTrails(c).flatMap(t => t.coords), ...(closureZone(c)?.coords || [])];
  async function openClosure(id, init = {}) {
    if (!(await guard())) return;
    const c = id ? structuredClone(state.closures.get(id)) : { id: null, reason: 'chasse', from: today(), to: today(), trailIds: [], ...init };
    showClosureForm(id || null, c, !id);
    const coords = closureCoords(c);
    if (coords.length) fitCoords(coords);
  }
  function showClosureForm(id, data, dirty) {
    state.form = { kind: 'closure', id, data, dirty };
    renderForm();
    openPanel();
    renderAll();
    renderClosurePreview();
  }
  // Sentiers et zone choisis, mis en évidence sur la carte pendant la saisie.
  function renderClosurePreview() {
    const f = state.form;
    if (f?.kind !== 'closure') return;
    tempGroup.clearLayers();
    closureTrails(f.data).forEach(t => {
      L.polyline(t.coords, { color: '#fff', weight: 11, opacity: .9, interactive: false }).addTo(tempGroup);
      L.polyline(t.coords, { color: '#dc2626', weight: 5, dashArray: '3 9', lineCap: 'round', interactive: false }).addTo(tempGroup);
    });
    const z = closureZone(f.data);
    if (z) L.polygon(z.coords, { className: 'closure-zone', color: '#dc2626', weight: 2.5, dashArray: '6 6', fillColor: '#dc2626', fillOpacity: 1, interactive: false }).addTo(tempGroup);
  }

  function closureFormHTML(f) {
    const c = f.data, st = f.id ? closureState(state.closures.get(f.id) || c) : null;
    const chosen = new Set(c.trailIds || []), regs = closureRegions(c);
    const byReg = t => regs.some(rid => regionHas(rid, trailRegion(t)));
    const trails = [...state.trails.values()].filter(t => chosen.has(t.id) || (inRegion.trail(t) && ownTrail(t))).sort(byName);
    const nShut = trails.filter(t => chosen.has(t.id) || byReg(t)).length;
    const regBox = (r, sub) => {
      const n = plural([...state.trails.values()].filter(t => regionHas(r.id, trailRegion(t))).length, 'sentier');
      if (sub && regs.includes(r.parentId)) return `<label class="check sub" aria-disabled="true"><input type="checkbox" checked disabled><span>${esc(r.name)}<small>Fermé avec la région · ${n}</small></span></label>`;
      return `<label class="check${sub ? ' sub' : ''}"><input type="checkbox" data-closure-region="${esc(r.id)}" ${regs.includes(r.id) ? 'checked' : ''}>
        <span>${esc(r.name)}<small>${sub ? 'Secteur' : 'Toute la région'} · ${n}${hasOutline(r) ? ' · contour' : ''}</small></span></label>`;
    };
    const regList = topRegions().filter(r => !awayRegion(r.id) || regs.some(rid => regionHas(r.id, rid))).flatMap(r => [regBox(r, false), ...sectorsOf(r.id).map(s => regBox(s, true))]);
    const zones = [...state.shapes.values()].filter(s => s.kind === 'zone' && s.coords?.length >= 3 && (s.id === c.zoneId || !awayRegion(topRegion(placeRegion(s))))).sort((a, b) => shapeTitle(a).localeCompare(shapeTitle(b), 'fr'));
    return `
      <div class="panel-head"><button class="round-btn" data-act="close" aria-label="Fermer">${ICON.back}</button>
        ${formTitle(f.id ? `${esc(closureTitle(c))}${st ? ` <span class="badge ${{ active: 'late', future: 'soon', past: 'termine' }[st]}">${{ active: 'En cours', future: 'À venir', past: 'Passée' }[st]}</span>` : ''}` : 'Nouvelle fermeture', c)}</div>
      <div class="panel-body">
        <div class="field"><span class="label">Motif</span>${seg('reason', Object.fromEntries(Object.entries(CLOSURE_REASONS).map(([k, v]) => [k, { label: v }])), c.reason)}</div>
        <div class="field"><span class="label">Alerte à l'approche</span>${seg('alertRadius', CLOSURE_ALERTS.map(m => [String(m), { label: fmtDist(m) }]), String(closureAlert(c)))}
          <span class="hint">Distance à laquelle l'alerte de proximité prévient, depuis n'importe quel sentier fermé${closureZone(c) ? ', le bord de la zone' : ''}${closureOutlines(c).length ? ' ou le contour du secteur' : ''}. Par défaut : 500 m pour une battue, 100 m sinon.</span></div>
        <div class="field"><span class="label">Période</span>
          <div class="two-cols"><div><label for="f-cfrom">Du</label><input type="date" id="f-cfrom" data-field="from" value="${esc(c.from || '')}"></div>
            <div><label for="f-cfromt">à partir de</label><input type="time" id="f-cfromt" data-field="fromTime" value="${esc(c.fromTime || '')}"></div></div>
          <div class="two-cols"><div><label for="f-cto">Au</label><input type="date" id="f-cto" data-field="to" value="${esc(c.to || '')}"></div>
            <div><label for="f-ctot">jusqu'à</label><input type="time" id="f-ctot" data-field="toTime" value="${esc(c.toTime || '')}"></div></div>
          <span class="hint">Sans heure : du début du premier jour à la fin du dernier.</span></div>
        ${regList.length ? `<div class="field"><span class="label">Secteurs ou régions fermés${regs.length ? ` (${regs.length})` : ''}</span>
          <div class="check-list scroll">${regList.join('')}</div>
          <span class="hint">Tous les sentiers rangés dedans sont fermés, y compris ceux ajoutés plus tard.${regs.length && !closureOutlines(c).length ? ' Sans contour dessiné, l\'alerte ne prévient qu\'à l\'approche des sentiers : dessinez-le dans ⋯ › Régions et secteurs › Contour….' : ''}</span></div>` : ''}
        <div class="field"><span class="label">Sentiers fermés${nShut ? ` (${nShut})` : ''}</span>
          ${trails.length ? `<div class="check-list scroll">${trails.map(t => byReg(t)
            ? `<label class="check" aria-disabled="true"><input type="checkbox" checked disabled><span>${lock(t)}${esc(t.name || 'Sentier sans nom')}<small>Fermé avec ${esc(regionLabel(regs.find(rid => regionHas(rid, trailRegion(t)))))}</small></span></label>`
            : `<label class="check"><input type="checkbox" data-closure-trail="${esc(t.id)}" ${chosen.has(t.id) ? 'checked' : ''}><span>${lock(t)}${esc(t.name || 'Sentier sans nom')}</span></label>`).join('')}</div>`
            : '<span class="hint">Aucun sentier dans cette région.</span>'}</div>
        <div class="field"><label for="f-czone">Zone fermée</label>
          <select id="f-czone" data-field="zoneId"><option value="">Aucune</option>${zones.map(s => `<option value="${esc(s.id)}" ${c.zoneId === s.id ? 'selected' : ''}>${esc(shapeTitle(s))}</option>`).join('')}</select>
          <div class="actions-row"><button type="button" class="btn" data-act="closure-zone">✏️ Dessiner une zone</button></div></div>
        <div class="field"><label for="f-ccontact">Contact ou source</label>
          <input type="text" id="f-ccontact" data-field="contact" value="${esc(c.contact || '')}" placeholder="Ex. : société de chasse, téléphone, arrêté communal"></div>
        <div class="field"><label for="f-cnotes">Notes</label>
          <textarea id="f-cnotes" data-field="notes" rows="3" placeholder="Déviation conseillée, consignes…">${esc(c.notes || '')}</textarea></div>
        ${f.id ? `<div class="meta">Créée le ${fmtDateTime(c.created)} · modifiée le ${fmtDateTime(c.updated)}${byWho(c)}</div>` : ''}
      </div>
      ${footHTML(f)}`;
  }

  async function saveClosure() {
    const f = state.form, c = f.data;
    if (!c.from) { toast('Indiquez le premier jour de la fermeture.', 'error'); return null; }
    if (!c.to || c.to < c.from) c.to = c.from;
    if (c.to === c.from && c.fromTime && c.toTime && c.toTime <= c.fromTime) { toast('L\'heure de fin doit suivre l\'heure de début.', 'error'); return null; }
    c.trailIds = (c.trailIds || []).filter(id => state.trails.has(id));
    c.regionIds = closureRegions(c);
    if (!c.regionIds.length) delete c.regionIds;
    if (!Number(c.alertRadius) || Number(c.alertRadius) === closureAlertDefault(c)) delete c.alertRadius; // suit le motif
    else c.alertRadius = Number(c.alertRadius);
    if (!c.trailIds.length && !c.regionIds && !closureZone(c)) { toast('Choisissez au moins un secteur, un sentier ou une zone.', 'error'); return null; }
    ['fromTime', 'toTime', 'zoneId', 'contact', 'notes'].forEach(k => { if (typeof c[k] === 'string') c[k] = c[k].trim(); if (!c[k]) delete c[k]; });
    return saveRecord('closures', f, c);
  }
  async function deleteClosure() {
    const c = state.form.data;
    if (!(await confirmBox('Supprimer cette fermeture ?', `« ${esc(closureTitle(c))} », ${esc(periodText(c).toLowerCase())}, sera supprimée.`, 'Supprimer', true))) return;
    await DB.del('closures', c.id);
    state.closures.delete(c.id);
    state.form.dirty = false;
    closePanel();
    toast('Fermeture supprimée');
  }
  // Dessin d'une zone depuis la fiche : la fiche est rouverte ensuite, la zone choisie.
  function drawClosureZone() {
    const f = state.form, back = { id: f.id, data: structuredClone(f.data) };
    f.dirty = false;
    closePanel();
    closeSidebar();
    state.shape = { kind: 'zone', color: CLOSED_COLOR, coords: [], forClosure: back };
    setMode('shape');
    renderShapeDraw();
  }
  async function closureZoneDrawn(d) {
    const now = Date.now();
    const s = { id: uid(), kind: 'zone', color: CLOSED_COLOR, coords: d.coords, label: CLOSURE_REASONS[d.forClosure.data.reason] || '', category: 'fermeture', notes: '', created: now, updated: now };
    try { await DB.put('shapes', s); } catch (err) { toast('Échec de l\'enregistrement : ' + err.message, 'error'); }
    state.shapes.set(s.id, s);
    showClosureForm(d.forClosure.id, { ...d.forClosure.data, zoneId: s.id }, true);
  }

  // Ouvre une fiche depuis n'importe quelle liste.
  const openItem = (kind, id) => ({
    point: openPoint, shape: openShape, structure: openStructure, trail: openTrail,
    project: openProject, checklist: openChecklist, round: openRound, closure: openClosure,
  })[kind]?.(id);

  /* ---------- Formulaire sentier ---------- */
  // keepView : ouvert en touchant la carte, l'élément est déjà à l'écran, on ne la déplace pas.
  async function openTrail(id, keepView = false) {
    if (!(await guard())) return;
    openTrailForm(id);
    const t = state.trails.get(id);
    if (t) showOnMap(t.coords, keepView);
  }

  // Région proposée pour un nouveau sentier : celle affichée, sinon la seule où l'on travaille.
  function newRegion() {
    if (regionById(state.region) && !awayRegion(topRegion(state.region))) return state.region;
    return !Team.free() && Team.regions().length === 1 && regionById(Team.regions()[0]) ? Team.regions()[0] : '';
  }
  function openTrailForm(id, coords) {
    const t = id
      ? { ...state.trails.get(id) }
      : { id: null, name: '', type: 'sentier', difficulty: 'moyen', status: 'ouvert', activity: 'rando', practices: ['rando'], notes: '', coords, ...(newRegion() ? { regionId: newRegion() } : {}) };
    state.form = { kind: 'trail', id: id || null, data: t, dirty: !id };
    tempGroup.clearLayers();
    if (!id) {
      L.polyline(coords, { color: '#fff', weight: 10, interactive: false }).addTo(tempGroup);
      state.form.tempLine = L.polyline(coords, { ...trailLook(t), weight: 5, interactive: false }).addTo(tempGroup);
    }
    renderForm();
    openPanel();
    renderAll();
    if (!id) { if (isMobile()) keepInView(); else fitCoords(coords); }
    loadProfile(state.form);
  }

  /* ---------- Profil d'altitude ---------- */
  // Le profil se déduit du tracé : chaque appareil le calcule lui-même, sans que la fiche compte comme modifiée.
  async function ensureProfile(t) {
    if (Relief.fresh(t)) return;
    const profile = await Relief.compute(t.coords);
    // Le tracé a pu changer ou être inversé pendant le calcul.
    const fits = r => Relief.fresh({ coords: r.coords, profile });
    if (fits(t)) t.profile = profile;
    const cur = t.id && state.trails.get(t.id);
    if (!cur || !fits(cur)) return;
    cur.profile = profile;
    await DB.patch('trails', t.id, { profile });
  }

  async function loadProfile(f) {
    const show = () => { if (state.form === f) renderProfile(); };
    f.profileError = '';
    show();
    if (Relief.fresh(f.data)) return;
    try {
      await ensureProfile(f.data);
    } catch (err) {
      console.warn('Profil :', err.message);
      f.profileError = !Relief.supported ? 'Profil indisponible : mettez à jour votre téléphone ou votre navigateur.'
        : err instanceof TypeError || err.name === 'AbortError' ? 'Le profil demande du réseau, une seule fois.'
          : 'Profil indisponible pour ce tracé.';
    }
    show();
  }

  // Prépare en arrière-plan les profils manquants, pour les avoir ensuite sans réseau.
  let profileTimer = null, profileBusy = false;
  function planProfiles() {
    clearTimeout(profileTimer);
    profileTimer = setTimeout(fillProfiles, 3000);
  }
  async function fillProfiles() {
    if (profileBusy || !Relief.supported || !navigator.onLine) return;
    profileBusy = true;
    try {
      for (const t of [...state.trails.values()]) {
        if (state.trails.get(t.id) !== t) continue;
        try { await ensureProfile(t); } catch (err) {
          if (err instanceof TypeError || err.name === 'AbortError') break; // réseau coupé : au prochain retour
        }
      }
    } finally { profileBusy = false; }
  }

  // Le départ devient l'arrivée. Enregistré avec la fiche.
  function reverseTrail(f) {
    const t = f.data, known = Relief.fresh(t);
    t.coords = [...t.coords].reverse();
    if (known) t.profile = Relief.reversed(t.profile, t.coords);
    f.dirty = true;
    renderForm();
    renderArrows();
    if (!known) loadProfile(f);
    toast('Sens inversé : touchez « Enregistrer » pour le garder.');
  }

  const fmtAlt = m => `${Math.round(m).toLocaleString('fr-FR')} m`;
  const niceStep = (span, steps, max) => steps.find(s => span / s <= max) || steps[steps.length - 1];
  const profileSums = p => `<div class="profile-sums">${[['↗', 'Montée', p.up], ['↘', 'Descente', p.down], ['▲', 'Point haut', p.hi], ['▼', 'Point bas', p.lo]]
    .map(([s, label, v]) => `<div><small><i aria-hidden="true">${s}</i> ${label}</small><b>${fmtAlt(v)}</b></div>`).join('')}</div>`;

  function profileSVG(p, len, W, H) {
    const x0 = 46, x1 = W - 14, y0 = H - 22, y1 = 10;
    const step = niceStep(Math.max(40, p.hi - p.lo), [10, 20, 50, 100, 200, 500, 1000], 4);
    const lo = Math.floor(p.lo / step) * step;
    const hi = Math.max(lo + 40, Math.ceil(p.hi / step) * step);
    const X = d => x0 + (x1 - x0) * d / len, Y = e => y0 - (y0 - y1) * (e - lo) / (hi - lo);
    const km = niceStep(len / 1000, [.1, .2, .5, 1, 2, 5, 10, 20, 50], W > 500 ? 8 : 5);
    let grid = '';
    for (let e = lo; e <= hi; e += step) grid += `<line x1="${x0}" x2="${x1}" y1="${Y(e)}" y2="${Y(e)}"/><text x="${x0 - 6}" y="${Y(e) + 4}" text-anchor="end">${e.toLocaleString('fr-FR')}</text>`;
    for (let i = 0; i * km * 1000 <= len; i++) {
      const last = (i + 1) * km * 1000 > len, x = X(i * km * 1000);
      grid += `<text x="${last && i ? Math.min(x, x1 - 12) : x}" y="${H - 5}" text-anchor="middle">${(i * km).toLocaleString('fr-FR', { maximumFractionDigits: 1 })}${last ? ' km' : ''}</text>`;
    }
    const pts = p.e.map((e, i) => `${X(len * i / (p.e.length - 1)).toFixed(1)} ${Y(e).toFixed(1)}`).join('L');
    return `<svg viewBox="0 0 ${W} ${H}" data-x0="${x0}" data-x1="${x1}" data-y0="${y0}" data-y1="${y1}" data-lo="${lo}" data-hi="${hi}" aria-hidden="true">
      ${grid}<path class="area" d="M${pts}L${x1} ${y0}L${x0} ${y0}Z"/><path class="line" d="M${pts}"/>
      <g class="cursor" hidden><line y1="${y1}" y2="${y0}"/><circle r="5"/></g></svg>`;
  }

  const PROFILE_HINT = 'Du départ (D) à l\'arrivée (A). Glissez sur la courbe pour situer un endroit.';
  function renderProfile() {
    const f = state.form, box = $('#trail-profile');
    if (!box || f?.kind !== 'trail') return;
    renderPeek();
    const p = f.data.profile;
    box.innerHTML = `<span class="label">Profil</span>` + (Relief.fresh(f.data)
      ? `<div class="profile-plot" tabindex="0" role="slider" aria-label="Altitude le long du sentier" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-valuetext="${fmtAlt(p.e[0])} au départ">${profileSVG(p, Geo.length(f.data.coords), 340, 150)}</div>
        <p class="hint profile-read">${PROFILE_HINT}</p>${profileSums(p)}<p class="hint">Estimation d'après un relief mondial (Mapzen, Copernicus, SRTM).</p>`
      : f.profileError ? `<p class="hint">${f.profileError}</p>${Relief.supported ? '<button class="btn" type="button" data-act="profile">Réessayer</button>' : ''}`
        : '<p class="hint">Calcul du profil…</p>');
  }

  // Montre un endroit du profil (r : 0 au départ, 1 à l'arrivée) sur la courbe et sur la carte.
  function pointProfile(plot, r) {
    const f = state.form;
    if (f?.kind !== 'trail' || !Relief.fresh(f.data)) return;
    r = Math.min(1, Math.max(0, r));
    const { e } = f.data.profile, at = r * (e.length - 1), i = Math.min(e.length - 2, Math.floor(at));
    const alt = e[i] + (e[i + 1] - e[i]) * (at - i);
    const w = Relief.walker(f.data.coords), d = w.len * r, ll = w.point(d);
    const svgEl = $('svg', plot), n = k => Number(svgEl.dataset[k]);
    const x = n('x0') + (n('x1') - n('x0')) * r, y = n('y0') - (n('y0') - n('y1')) * (alt - n('lo')) / (n('hi') - n('lo'));
    const cur = $('.cursor', svgEl);
    cur.removeAttribute('hidden');
    $('line', cur).setAttribute('x1', x); $('line', cur).setAttribute('x2', x);
    $('circle', cur).setAttribute('cx', x); $('circle', cur).setAttribute('cy', y);
    const text = `${fmtAlt(alt)} à ${d < 1000 ? `${Math.round(d)} m` : `${(d / 1000).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`} du départ`;
    $('#trail-profile .profile-read').innerHTML = `<b>${text}</b>`;
    plot.setAttribute('aria-valuenow', Math.round(r * 100));
    plot.setAttribute('aria-valuetext', text);
    plot.dataset.r = r;
    profileGroup.clearLayers();
    L.circleMarker(ll, { radius: 9, color: '#fff', weight: 3, fillColor: '#15241b', fillOpacity: 1, interactive: false }).addTo(profileGroup);
    const v = visibleBox(), q = map.latLngToContainerPoint(ll);
    if (q.x < v.l + 16 || q.x > v.r - 16 || q.y < v.t + 16 || q.y > v.b - 16) {
      map.panBy([q.x - (v.l + v.r) / 2, q.y - (v.t + v.b) / 2], { animate: false });
    }
  }
  function profilePointer(ev) {
    const plot = ev.target.closest?.('.profile-plot');
    if (!plot) return;
    // Fiche haute : on l'abaisse pour voir la carte, sauf si le doigt fait seulement défiler.
    if (ev.type === 'pointerdown') plot.dataset.x = ev.clientX;
    else if (sheetForm()?.snap === 'high' && Math.abs(ev.clientX - Number(plot.dataset.x)) > 8) showProfile();
    const svgEl = $('svg', plot), b = svgEl.getBoundingClientRect(), k = svgEl.viewBox.baseVal.width / b.width;
    const x0 = Number(svgEl.dataset.x0), x1 = Number(svgEl.dataset.x1);
    pointProfile(plot, ((ev.clientX - b.left) * k - x0) / (x1 - x0));
  }
  function profileKey(ev) {
    const plot = ev.target.closest?.('.profile-plot');
    const r = Number(plot?.dataset.r || 0);
    const to = { ArrowRight: r + .02, ArrowUp: r + .02, ArrowLeft: r - .02, ArrowDown: r - .02, Home: 0, End: 1 }[ev.key];
    if (!plot || to == null) return;
    ev.preventDefault();
    pointProfile(plot, to);
  }

  function trailFormHTML(f) {
    const t = f.data;
    const linked = f.id ? [...state.points.values()].filter(p => p.trailId === f.id) : [];
    const open = linked.filter(p => isWork(p.type) && p.status !== 'termine').length;
    const checks = f.id ? [...state.checklists.values()].filter(c => c.targets.includes(f.id)).sort((a, b) => a.name.localeCompare(b.name, 'fr')) : [];
    return `
      <div class="panel-head"><button class="round-btn" data-act="close" aria-label="Fermer">${ICON.back}</button>
        ${formTitle(f.id ? esc(t.name || 'Sentier sans nom') : 'Nouveau sentier', t)}</div>
      <div class="panel-body">
        <div class="field"><label for="f-name">Nom</label>
          <input type="text" id="f-name" data-field="name" value="${esc(t.name)}" placeholder="Ex. : Boucle du lac"></div>
        ${visibilityHTML(f)}
        ${publicHTML(f)}
        <div class="field"><span class="label">Type</span>${seg('type', TRAIL_TYPES, t.type || 'sentier')}
          ${isLiaison(t) ? '<span class="hint">Tracé en orange et en pointillés sur la carte, quelle que soit la difficulté.</span>' : ''}</div>
        <div class="field"><span class="label">Difficulté (couleur sur la carte)</span>${seg('difficulty', DIFFICULTIES, t.difficulty)}</div>
        <div class="field"><span class="label">État</span>${seg('status', TRAIL_STATUSES, t.status)}</div>
        <div class="field"><span class="label">Sens</span>${seg('direction', TRAIL_WAYS, t.direction || 'double')}
          <button class="btn" type="button" data-act="reverse">⇄ Inverser le sens</button></div>
        <div class="field"><span class="label">Pratiques autorisées</span>
          <div class="check-grid">${Object.entries(PRACTICES).map(([k, v]) =>
            `<label class="check"><input type="checkbox" data-practice="${k}" ${practicesOf(t).includes(k) ? 'checked' : ''}><span>${v}</span></label>`).join('')}</div></div>
        <div class="field"><span class="label">Niveau technique</span>${seg('tech', [['', { label: '—' }], ...Object.entries(TECH_LEVELS)], t.tech || '')}
          <span class="hint">${TECH_LEVELS[t.tech] ? esc(TECH_LEVELS[t.tech].hint) : 'Échelle VTT : de S0 (roulant) à S5 (extrême).'}</span></div>
        <div class="field"><span class="label">Niveau physique</span>${seg('phys', [['', { label: '—' }], ...Object.entries(PHYS_LEVELS)], t.phys || '')}
          <span class="hint">${PHYS_LEVELS[t.phys] ? esc(PHYS_LEVELS[t.phys].hint) : 'Effort demandé : longueur, dénivelé, pentes.'}</span></div>
        ${regionFieldHTML(t.regionId)}
        <div class="field"><label for="f-notes">Notes</label>
          <textarea id="f-notes" data-field="notes" rows="3" placeholder="Balisage, accès, période d'ouverture…">${esc(t.notes)}</textarea></div>
        <div class="stats-grid">
          ${statCard(ICON.ruler, 'Longueur', shortKm(Geo.length(t.coords)))}
          ${statCard(ICON.hours, 'Heures', fmtHours(linked.reduce((s, p) => s + hoursOf(p), 0)))}
          ${statCard(ICON.pin, 'Points', linked.length)}
          ${statCard(ICON.tasks, 'À faire', open, open ? 'alert' : '')}
        </div>
        ${f.id ? trailClosuresHTML(f.id) : ''}
        <div class="field" id="trail-profile"></div>
        ${f.id ? `<div class="actions-row">
          <button class="btn" data-act="edit-geom">✏️ Modifier le tracé</button>
          <button class="btn" data-act="extend">⇢ Prolonger</button>
          <button class="btn" data-act="trail-gpx">⤓ GPX</button>
          <button class="btn" data-act="report">Rapport</button>
          <button class="btn" data-act="close-trail">${ICON.closed} Fermer ce sentier…</button>
          ${linked.length ? '<button class="btn" data-act="show-points">Voir les points</button>' : ''}
        </div>
        ${checks.length ? `<div class="field"><span class="label">Checklists</span>${checks.map(c => checkRowHTML(c, f.id, c.name)).join('')}</div>` : ''}` : ''}
        ${f.id ? `<div class="meta">Créé le ${fmtDateTime(t.created)} · modifié le ${fmtDateTime(t.updated)}${byWho(t)}</div>` : ''}
      </div>
      <div class="panel-foot">
        ${f.id ? '<button class="btn ghost danger-text" data-act="delete">Supprimer</button>' : ''}
        <span class="spacer"></span>
        <button class="btn ghost" data-act="close">Annuler</button>
        <button class="btn primary" data-act="save">Enregistrer</button>
      </div>`;
  }

  // Interrupteur « Visible sur la carte publique ». Éteint au départ ; la base décide de ce qui est montré (build_public_map).
  function publicHTML(f) {
    const t = f.data, can = Team.canPublish();
    if (!state.linked || !(can || t.public)) return '';
    const seen = f.id && state.trails.get(f.id)?.public && !t.private;
    return `<div class="field"><label class="switch-row${t.private ? ' off' : ''}"><span><b>Visible sur la carte publique</b>
        <small>Nom, tracé, difficulté, distance, dénivelé, pratiques, état, fermetures, et problèmes en cours (catégorie seulement)</small></span>
        <input type="checkbox" class="switch" role="switch" data-public ${t.public && !t.private ? 'checked' : ''} ${can && !t.private ? '' : 'disabled'}></label>
      <span class="hint">${t.private ? 'Un sentier privé ne peut pas être montré au public.'
        : !can ? 'Seul un gestionnaire ou un administrateur peut changer ce réglage.'
          : 'À activer quand le passage est autorisé par le propriétaire. Les notes, les photos et les noms de l\'équipe restent cachés.'}</span>
      ${seen ? `<a class="text-btn pub-link" href="carte/#s=${encodeURIComponent(f.id)}" target="_blank" rel="noopener">Voir la carte publique ↗</a>` : ''}</div>`;
  }

  // Choix de la région ou du secteur d'un sentier.
  function regionFieldHTML(current) {
    const tops = topRegions().filter(r => !awayRegion(r.id) || r.id === topRegion(current));
    if (!tops.length) return `<div class="field"><span class="label">Région</span><span class="hint">Aucune région pour l'instant. <button type="button" class="text-btn" data-act="manage-regions">Créer des régions…</button></span></div>`;
    return `<div class="field"><label for="f-region">Région ou secteur</label>
      <select id="f-region" data-field="regionId"><option value="">${Team.free() ? 'Sans région' : '— Choisir —'}</option>${tops.map(r => `<optgroup label="${esc(r.name)}">
        <option value="${esc(r.id)}" ${current === r.id ? 'selected' : ''}>${esc(r.name)} (toute la région)</option>
        ${sectorsOf(r.id).map(s => `<option value="${esc(s.id)}" ${current === s.id ? 'selected' : ''}>${esc(r.name)} › ${esc(s.name)}</option>`).join('')}</optgroup>`).join('')}</select></div>`;
  }
  // Fermetures en cours ou à venir d'un sentier, dans sa fiche.
  function trailClosuresHTML(id) {
    const t = state.trails.get(id);
    const list = [...state.closures.values()].filter(c => t && closureHasTrail(c, t) && closureState(c) !== 'past').sort((a, b) => a.from.localeCompare(b.from));
    if (!list.length) return '';
    return `<div class="field"><span class="label">Fermetures</span><div class="list">${list.map(c => {
      const st = closureState(c);
      return `<button type="button" class="item" data-act="open-item" data-kind="closure" data-id="${esc(c.id)}"><span class="ico sq" style="--c:${CLOSED_COLOR}">${ICON.closed}</span>
        <span class="txt"><b>${esc(closureTitle(c))}</b><small>${esc(periodText(c))}</small></span><span class="badge ${st === 'active' ? 'late' : 'soon'}">${st === 'active' ? 'En cours' : 'À venir'}</span></button>`;
    }).join('')}</div></div>`;
  }

  async function saveTrail() {
    const f = state.form;
    const t = f.data;
    if (!t.id && !t.regionId && !Team.free() && Team.regions().length) { toast('Choisissez la région de ce sentier.', 'error'); return null; }
    if (t.private && t.public) t.public = false;
    if (t.public && !regionById(t.regionId)) { toast('Choisissez la région de ce sentier pour le montrer au public.', 'error'); return null; }
    if (refused('trails', t)) return null;
    const now = Date.now();
    t.practices = practicesOf(t);
    // Pour les versions précédentes de l'app, qui ne lisent qu'une activité.
    t.activity = t.practices.length === 1 ? ({ vae: 'vtt', enduro: 'vtt' }[t.practices[0]] || t.practices[0]) : t.practices.length ? 'multi' : 'rando';
    ['tech', 'phys', 'regionId'].forEach(k => { if (!t[k]) delete t[k]; });
    t.name = (t.name || '').trim() || `${isLiaison(t) ? 'Liaison' : 'Sentier'} ${state.trails.size + (t.id ? 0 : 1)}`;
    if (!t.id) { t.id = uid(); t.created = now; }
    t.updated = now;
    try {
      await DB.put('trails', t);
    } catch (err) {
      toast('Échec de l\'enregistrement : ' + err.message, 'error');
      return null;
    }
    state.trails.set(t.id, t);
    f.id = t.id;
    f.dirty = false;
    requestPersist();
    return t.id;
  }

  async function deleteTrail() {
    const t = state.form.data;
    const may = store => x => levelOf(store, x).all; // la fiche d'un autre reste liée : l'app ignore un sentier disparu
    const linked = [...state.points.values()].filter(p => p.trailId === t.id && may('points')(p));
    const extra = linked.length ? `<br>${plural(linked.length, 'point lié')} sera conservé${linked.length > 1 ? 's' : ''}, sans sentier.` : '';
    if (!(await confirmBox('Supprimer ce sentier ?', `« ${esc(t.name)} » sera supprimé définitivement.${extra}`, 'Supprimer', true))) return;
    const now = Date.now();
    linked.forEach(p => { p.trailId = null; p.updated = now; });
    await DB.bulkPut('points', linked);
    const linkedS = [...state.structures.values()].filter(x => x.trailId === t.id && may('structures')(x));
    linkedS.forEach(x => { x.trailId = null; x.updated = now; });
    await DB.bulkPut('structures', linkedS);
    const linkedC = [...state.checklists.values()].filter(c => c.targets.includes(t.id) && may('checklists')(c));
    linkedC.forEach(c => { c.targets = c.targets.filter(x => x !== t.id); c.updated = now; });
    await DB.bulkPut('checklists', linkedC);
    await DB.del('trails', t.id);
    state.trails.delete(t.id);
    state.form.dirty = false;
    closePanel();
    toast('Sentier supprimé');
  }

  /* ---------- Formulaire dessin ---------- */
  async function openShape(id, keepView = false) {
    if (!(await guard())) return;
    openShapeForm(id);
    const s = state.shapes.get(id);
    if (s && s.coords.length > 1) showOnMap(s.coords, keepView);
    else if (s && keepView) keepInView();
    else if (s) focusOn(s.coords[0], Math.max(map.getZoom(), 15));
  }

  function openShapeForm(id, init) {
    const s = id
      ? { ...state.shapes.get(id), coords: state.shapes.get(id).coords.map(c => [...c]) }
      : { id: null, kind: init.kind, color: init.color, coords: init.coords, label: '', category: init.kind === 'zone' ? 'chantier' : '', notes: '' };
    state.form = { kind: 'shape', id: id || null, data: s, dirty: !id };
    renderForm();
    openPanel();
    renderAll();
    if (!id) keepInView();
  }

  function shapeFormHTML(f) {
    const s = f.data;
    const k = SHAPE_KINDS[s.kind] || SHAPE_KINDS.ligne;
    const stats = s.kind === 'zone'
      ? statCard(ICON.zone, 'Surface', Geo.fmtArea(Geo.area(s.coords))) + statCard(ICON.ruler, 'Périmètre', shortKm(Geo.length([...s.coords, s.coords[0]])))
      : s.kind === 'texte' ? '' : statCard(ICON.ruler, 'Longueur', shortKm(Geo.length(s.coords))) + statCard(ICON.route, 'Sommets', s.coords.length);
    return `
      <div class="panel-head"><button class="round-btn" data-act="close" aria-label="Fermer">${ICON.back}</button>
        ${formTitle(f.id ? esc(shapeTitle(s)) : `Nouveau dessin : ${k.label.toLowerCase()}`, s)}</div>
      <div class="panel-body">
        <div class="field"><label for="f-label">${s.kind === 'texte' ? 'Texte affiché' : 'Nom (affiché sur la carte)'}</label>
          <input type="text" id="f-label" data-field="label" value="${esc(s.label)}" maxlength="80"
            placeholder="${s.kind === 'texte' ? 'Ex. : Parking conseillé' : s.kind === 'zone' ? 'Ex. : Coupe ONF jusqu\'au 30 mars' : 'Ex. : Déviation'}"></div>
        ${visibilityHTML(f)}
        ${s.kind === 'zone' ? `<div class="field"><span class="label">Catégorie</span>${seg('category', ZONE_CATS, s.category)}</div>` : ''}
        <div class="field"><span class="label">Couleur</span><div class="color-row big">${SHAPE_COLORS.map(c =>
          `<button type="button" data-color="${c}" class="${c === s.color ? 'on' : ''}" style="--c:${c}" aria-label="Couleur ${c}"></button>`).join('')}</div></div>
        <div class="field"><label for="f-snotes">Notes</label>
          <textarea id="f-snotes" data-field="notes" rows="3" placeholder="Dates, consignes, contact…">${esc(s.notes)}</textarea></div>
        ${stats ? `<div class="stats-grid">${stats}</div>` : ''}
        ${s.kind === 'texte'
          ? '<p class="hint" data-full>Faites glisser le texte sur la carte pour le déplacer.</p>'
          : `<div class="actions-row"><button class="btn" data-act="edit-geom">✏️ Modifier la forme</button></div>`}
        ${f.id ? `<div class="meta">Créé le ${fmtDateTime(s.created)} · modifié le ${fmtDateTime(s.updated)}${byWho(s)}</div>` : ''}
      </div>
      <div class="panel-foot">
        ${f.id ? '<button class="btn ghost danger-text" data-act="delete">Supprimer</button>' : ''}
        <span class="spacer"></span>
        <button class="btn ghost" data-act="close">Annuler</button>
        <button class="btn primary" data-act="save">Enregistrer</button>
      </div>`;
  }

  async function saveShape() {
    const f = state.form;
    const s = f.data;
    if (refused('shapes', s)) return null;
    const now = Date.now();
    s.label = (s.label || '').trim();
    if (s.kind === 'texte' && !s.label) { toast('Saisissez le texte à afficher.', 'error'); return null; }
    if (!s.id) { s.id = uid(); s.created = now; }
    s.updated = now;
    try {
      await DB.put('shapes', s);
    } catch (err) {
      toast('Échec de l\'enregistrement : ' + err.message, 'error');
      return null;
    }
    state.shapes.set(s.id, s);
    f.id = s.id;
    f.dirty = false;
    requestPersist();
    return s.id;
  }

  async function deleteShape() {
    const s = state.form.data;
    if (!(await confirmBox('Supprimer ce dessin ?', `« ${esc(shapeTitle(s))} » sera supprimé définitivement.`, 'Supprimer', true))) return;
    await DB.del('shapes', s.id);
    state.shapes.delete(s.id);
    state.form.dirty = false;
    closePanel();
    toast('Dessin supprimé');
  }

  async function updateShapeGeometry(id, coords) {
    const s = state.shapes.get(id);
    if (!s) return;
    s.coords = coords;
    s.updated = Date.now();
    try {
      await DB.put('shapes', s);
      toast('Forme enregistrée');
    } catch (err) {
      toast('Échec de l\'enregistrement : ' + err.message, 'error');
    }
    renderAll();
  }

  /* ---------- Formulaire ouvrage ---------- */
  async function openStructure(id) {
    if (!(await guard())) return;
    await openStructureForm(id);
    const s = state.structures.get(id);
    if (s) focusOn([s.lat, s.lng], Math.max(map.getZoom(), 16));
  }

  async function openStructureForm(id, latlng) {
    let s;
    if (id) {
      const cur = state.structures.get(id);
      s = { ...cur, photoIds: [...(cur.photoIds || [])], inspections: (cur.inspections || []).map(i => ({ ...i })) };
    } else {
      const lat = Geo.round6(latlng.lat), lng = Geo.round6(latlng.lng);
      s = {
        id: null, kind: 'passerelle', name: '', condition: 'bon', interval: 12, material: '', installed: '',
        trailId: nearestTrailId(lat, lng), notes: '', lat, lng, photoIds: [], inspections: [],
      };
    }
    const photos = [];
    for (const pid of s.photoIds) {
      try {
        const ph = await loadPhoto(pid);
        if (ph) photos.push(ph);
      } catch (_) { /* photo manquante */ }
    }
    const voices = await loadVoices(s.voiceIds);
    state.form = { kind: 'structure', id: id || null, data: s, photos, voices, removed: [], dirty: !id };
    const marker = L.marker([s.lat, s.lng], { icon: structIcon(s, true), draggable: levelOf('structures', id ? state.structures.get(id) : null).all, zIndexOffset: 1000, keyboard: false }).addTo(tempGroup);
    marker.on('dragend', () => {
      const ll = marker.getLatLng();
      s.lat = Geo.round6(ll.lat); s.lng = Geo.round6(ll.lng);
      state.form.dirty = true;
      const el = $('#pos-text');
      if (el) el.textContent = fmtPos(s.lat, s.lng);
      refreshGuide(s);
    });
    state.form.marker = marker;
    renderForm();
    openPanel();
    renderStructures();
    renderList();
    if (!id) focusOn([s.lat, s.lng]);
  }

  // « Me guider » : itinéraire en voiture vers un parking. La position n'est transmise qu'au moment de l'appui.
  const guideHTML = s => s.kind !== 'parking' ? '' : `
        <div class="guide-box"><b>Me guider</b>
          <div class="guide-links">${guideLinks(s)}</div>
          <span class="hint">Itinéraire en voiture, avec du réseau.</span></div>`;
  // Après un déplacement du marqueur, les liens suivent la nouvelle position.
  const refreshGuide = s => { const el = $('#panel .guide-links'); if (el) el.innerHTML = guideLinks(s); };

  function structureFormHTML(f) {
    const s = f.data;
    if (s.interval === 'custom') { s.everyN ??= 2; s.everyUnit ||= 's'; } // valeurs proposées au choix de « Personnalisé »
    const due = inspectionDue(s);
    const trails = [...state.trails.values()].filter(x => ownTrail(x) || x.id === s.trailId).sort(byName);
    const insp = [...(s.inspections || [])].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    return `
      <div class="panel-head"><button class="round-btn" data-act="close" aria-label="Fermer">${ICON.back}</button>
        ${formTitle(f.id ? esc(structTitle(s)) : 'Nouvel ouvrage', s)}</div>
      <div class="panel-body">
        ${f.photos.length ? `<div class="hero">${photoImg(f.photos[0])}</div>` : ''}
        <div class="field"><label for="f-skind">Type d'ouvrage</label>
          <select id="f-skind" data-field="kind">${Object.entries(STRUCT_TYPES).map(([k, v]) => `<option value="${k}" ${s.kind === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select></div>
        <div class="field"><label for="f-sname">Nom ou repère</label>
          <input type="text" id="f-sname" data-field="name" value="${esc(s.name)}" placeholder="Ex. : passerelle du moulin, panneau P12"></div>${guideHTML(s)}
        ${visibilityHTML(f)}
        <div class="field"><span class="label">État</span>${seg('condition', CONDITIONS, s.condition)}</div>
        <div class="field"><label for="f-strail">Sentier</label>
          <select id="f-strail" data-field="trailId"><option value="">— Aucun —</option>
          ${trails.map(tr => `<option value="${esc(tr.id)}" ${s.trailId === tr.id ? 'selected' : ''}>${esc(tr.name || 'Sentier sans nom')}</option>`).join('')}</select></div>

        <div class="insp-box ${due.state}">
          <div class="insp-head"><b>Inspections</b><span class="due">${esc(dueLabel(due))}</span></div>
          <div class="field"><label for="f-sint">Fréquence</label>
            <select id="f-sint" data-field="interval">${Object.entries(INTERVALS).map(([k, v]) => `<option value="${k}" ${String(s.interval) === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
          ${s.interval === 'custom' ? `<div class="field every-row"><label for="f-severy">Tous les</label>
            <input type="number" id="f-severy" data-field="everyN" value="${esc(s.everyN ?? 2)}" min="1" max="999" step="1" inputmode="numeric">
            <select data-field="everyUnit" aria-label="Unité">${Object.entries(EVERY_UNITS).map(([k, [v]]) => `<option value="${k}" ${(s.everyUnit || 's') === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>` : ''}
          <div class="actions-row">
            <button class="btn primary" data-act="add-insp">＋ Nouvelle inspection</button>
            <button class="btn" data-act="make-task">${ICON.wrench} Créer une tâche</button>
          </div>
          ${insp.length ? `<ul class="insp-list">${insp.map(i => {
            const c = CONDITIONS[i.condition] || CONDITIONS.bon;
            return `<li><div class="insp-line"><b>${fmtDate(Date.parse(i.date + 'T12:00:00'))}</b>
                <span class="badge" style="background:${c.color}1f;color:${c.color}">${c.label}</span>
                ${i.inspector ? `<small>${esc(i.inspector)}</small>` : ''}
                <button type="button" class="link-btn" data-act="rm-insp" data-iid="${esc(i.id)}" aria-label="Supprimer l'inspection">✕</button></div>
              ${i.notes ? `<p>${esc(i.notes)}</p>` : ''}</li>`;
          }).join('')}</ul>` : '<p class="hint">Aucune inspection enregistrée.</p>'}
        </div>

        <div class="field two-cols">
          <div><label for="f-smat">Matériau</label>
            <input type="text" id="f-smat" data-field="material" value="${esc(s.material)}" placeholder="Bois, métal…"></div>
          <div><label for="f-syear">Année de pose</label>
            <input type="text" id="f-syear" data-field="installed" value="${esc(s.installed)}" inputmode="numeric" maxlength="4" placeholder="2015"></div>
        </div>
        <div class="field"><label for="f-snotes2">Notes</label>
          <textarea id="f-snotes2" data-field="notes" rows="3" placeholder="Dimensions, accès, gestionnaire…">${esc(s.notes)}</textarea></div>
        <div class="field"><span class="label">Photos</span>
          <div class="photos">
            ${f.photos.map(ph => thumbHTML(ph)).join('')}
            <label class="add-photo">＋ Ajouter<br>une photo<input type="file" accept="image/*" multiple hidden data-act-file="photos"></label>
          </div></div>
        ${voicesHTML(f)}
        <div class="field"><span class="label">Position</span>
          <div class="pos"><span id="pos-text">${fmtPos(s.lat, s.lng)}</span>
            <button type="button" class="btn" data-act="pos-gps">Ma position</button></div>
          <span class="hint" data-full>Faites glisser le marqueur sur la carte pour ajuster.</span></div>
        ${f.id ? `<div class="meta">Créé le ${fmtDateTime(s.created)} · modifié le ${fmtDateTime(s.updated)}${byWho(s)}</div>` : ''}
      </div>
      <div class="panel-foot">
        ${f.id ? '<button class="btn ghost danger-text" data-act="delete">Supprimer</button>' : ''}
        <span class="spacer"></span>
        <button class="btn ghost" data-act="close">Annuler</button>
        <button class="btn primary" data-act="save">Enregistrer</button>
      </div>`;
  }

  // Enregistre l'ouvrage (photos comprises) sans fermer la fiche. Renvoie l'id ou null.
  async function saveStructure() {
    const f = state.form;
    const s = f.data;
    if (refused('structures', s)) return null;
    const now = Date.now();
    s.name = (s.name || '').trim();
    if (s.interval === 'custom') {
      s.everyN = Math.min(999, Math.max(1, Math.round(Number(s.everyN ?? 2)) || 1));
      s.everyUnit = EVERY_UNITS[s.everyUnit] ? s.everyUnit : 's';
    } else {
      s.interval = Number(s.interval) || 0;
      delete s.everyN; delete s.everyUnit;
    }
    s.trailId = s.trailId || null;
    if (!s.id) { s.id = uid(); s.created = now; }
    s.updated = now;
    try {
      await DB.bulkPut('photos', newFiles(f, s.id, now));
      await saveMarks(f, now);
      await DB.del('photos', f.removed);
      [...f.photos, ...f.voices].forEach(x => { x.isNew = false; });
      f.removed = [];
      s.photoIds = f.photos.map(ph => ph.id);
      keepVoiceIds(s, f);
      await DB.put('structures', s);
    } catch (err) {
      toast('Échec de l\'enregistrement : ' + (err.name === 'QuotaExceededError' ? 'stockage plein' : err.message), 'error');
      return null;
    }
    state.structures.set(s.id, { ...s, photoIds: [...s.photoIds], inspections: s.inspections.map(i => ({ ...i })) });
    f.id = s.id;
    f.dirty = false;
    requestPersist();
    return s.id;
  }

  async function deleteStructure() {
    const s = state.form.data;
    if (!(await confirmBox('Supprimer cet ouvrage ?', `« ${esc(structTitle(s))} », ses inspections, ses photos et ses notes vocales seront supprimés définitivement.`, 'Supprimer', true))) return;
    await DB.del('photos', [...(s.photoIds || []), ...(s.voiceIds || [])]);
    await DB.del('structures', s.id);
    state.structures.delete(s.id);
    state.form.dirty = false;
    closePanel();
    toast('Ouvrage supprimé');
  }

  async function addInspection() {
    const f = state.form;
    const s = f.data;
    const last = localStorage.getItem('jalon.inspector') || '';
    const html = `
      <div class="field"><label for="i-date">Date</label><input type="date" id="i-date" value="${today()}" max="${today()}"></div>
      <div class="field"><label for="i-who">Inspecteur</label><input type="text" id="i-who" value="${esc(last)}" placeholder="Nom"></div>
      <div class="field"><span class="label">État constaté</span>${seg('i-cond', CONDITIONS, s.condition)}</div>
      <div class="field"><label for="i-notes">Observations</label><textarea id="i-notes" rows="3" placeholder="Planches à changer, fixation desserrée…"></textarea></div>`;
    // Lecture des champs avant fermeture : on capture au clic sur « Enregistrer ».
    let captured = null;
    const m = $('#modal');
    const onClick = e => {
      const b = e.target.closest('.seg button[data-v]');
      if (b) { b.parentElement.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); return; }
      if (e.target.closest('.modal-actions .primary')) {
        captured = {
          date: $('#i-date', m).value || today(),
          inspector: $('#i-who', m).value.trim(),
          condition: $('.seg button.on', m)?.dataset.v || s.condition,
          notes: $('#i-notes', m).value.trim(),
        };
      }
    };
    m.addEventListener('click', onClick, true);
    const ok = await modal({
      title: `Inspection — ${structTitle(s)}`, html,
      buttons: [{ label: 'Annuler', cls: 'ghost', value: false }, { label: 'Enregistrer l\'inspection', cls: 'primary', value: true }],
    });
    m.removeEventListener('click', onClick, true);
    if (!ok || !captured || state.form !== f) return;
    if (captured.inspector) localStorage.setItem('jalon.inspector', captured.inspector);
    s.inspections = [...(s.inspections || []), { id: uid(), ...captured, created: Date.now() }];
    // L'état de l'ouvrage suit l'inspection la plus récente.
    const latest = [...s.inspections].sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.created || 0) - (a.created || 0))[0];
    s.condition = latest.condition;
    f.marker?.setIcon(structIcon(s, true));
    if (await saveStructure()) {
      toast('Inspection enregistrée');
      renderForm();
      renderStats(); renderList();
      if (['degrade', 'dangereux'].includes(captured.condition) &&
        await confirmBox('Créer une tâche de réparation ?', `L'ouvrage est noté « ${CONDITIONS[captured.condition].label} ».`, 'Créer la tâche')) {
        makeTaskFromStructure();
      }
    }
  }

  async function makeTaskFromStructure() {
    const f = state.form;
    if ((f.dirty || !f.id) && !(await saveStructure())) return;
    const s = f.data;
    const lastI = [...(s.inspections || [])].sort((a, b) => (b.date || '').localeCompare(a.date || ''))[0];
    const priority = { dangereux: 'critique', degrade: 'haute', surveiller: 'moyenne' }[s.condition] || 'basse';
    closePanel();
    await openPointForm(null, { lat: s.lat, lng: s.lng }, {
      type: 'tache', title: `${STRUCT_TYPES[s.kind]?.label || 'Ouvrage'} : ${structTitle(s)}`,
      category: 'Passerelle / structure', priority, trailId: s.trailId || null,
      description: lastI?.notes || '', structureId: s.id, ...(s.private ? { private: true } : {}),
    });
  }

  /* ---------- Événements du panneau ---------- */
  const panel = $('#panel');
  ['pointerdown', 'pointermove'].forEach(n => panel.addEventListener(n, profilePointer));
  panel.addEventListener('keydown', profileKey);
  bindSheet(panel);
  panel.addEventListener('click', async e => {
    const f = state.form;
    if (!f) return;
    const segBtn = e.target.closest('.seg button[data-v]');
    if (segBtn) {
      const field = segBtn.closest('.seg').dataset.field;
      if (field === 'visibility') {
        if (segBtn.dataset.v === 'prive') f.data.private = true; else delete f.data.private;
        if (f.kind === 'point') f.marker?.setIcon(pointIcon(f.data, true));
      } else f.data[field] = segBtn.dataset.v;
      f.dirty = true;
      if (f.kind === 'point' && field === 'type') f.marker?.setIcon(pointIcon(f.data, true));
      if (f.kind === 'point' && field === 'priority') f.marker?.setIcon(pointIcon(f.data, true));
      if (f.kind === 'structure') f.marker?.setIcon(structIcon(f.data, true));
      if (f.kind === 'trail') { f.tempLine?.setStyle(trailLook(f.data)); renderArrows(); }
      renderForm();
      if (f.kind === 'shape') renderShapes();
      return;
    }
    const colorBtn = e.target.closest('[data-color]');
    if (colorBtn && f.kind === 'shape') {
      f.data.color = colorBtn.dataset.color;
      f.dirty = true;
      renderForm();
      renderShapes();
      return;
    }
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'close') return requestClosePanel();
    if (!mayAct(f, act, b)) { toast('Vos droits ne permettent pas ce changement.', 'error'); return; }
    if (act === 'view') return viewPhoto(f.photos.find(ph => ph.id === b.dataset.pid));
    if (act === 'rm-photo') {
      const i = f.photos.findIndex(ph => ph.id === b.dataset.pid);
      if (i >= 0) {
        const [ph] = f.photos.splice(i, 1);
        URL.revokeObjectURL(ph.url);
        if (!ph.isNew) f.removed.push(ph.id);
        f.dirty = true;
        renderForm();
      }
      return;
    }
    if (act === 'rec-voice') return recordVoice(f);
    if (act === 'stop-voice') return Voice.finish();
    if (act === 'play-voice') return playVoice(f.voices.find(v => v.id === b.dataset.vid));
    if (act === 'rm-voice') {
      const i = f.voices.findIndex(v => v.id === b.dataset.vid);
      if (i < 0) return;
      if (Voice.playing() === b.dataset.vid) Voice.stop();
      const [v] = f.voices.splice(i, 1);
      URL.revokeObjectURL(v.url);
      if (!v.isNew) f.removed.push(v.id);
      f.dirty = true;
      renderForm();
      return;
    }
    if (act === 'pos-gps') {
      return withGPS(ll => {
        f.data.lat = Geo.round6(ll.lat); f.data.lng = Geo.round6(ll.lng);
        f.marker.setLatLng(ll);
        f.dirty = true;
        $('#pos-text').textContent = fmtPos(f.data.lat, f.data.lng);
        refreshGuide(f.data);
        focusOn(ll, Math.max(map.getZoom(), 16));
      });
    }
    if (act === 'save') {
      if (f.saving) return;
      f.saving = true;
      panel.querySelectorAll('.panel-foot button').forEach(btn => { btn.disabled = true; });
      try {
        if (f.recording) Voice.finish();
        await f.pending; // photo en cours de compression, ou note vocale qui se termine
        if (f.kind === 'point') await savePoint();
        else if (f.kind === 'shape') { const id = await saveShape(); if (id) { closePanel(); savedToast('Dessin enregistré', 'shapes', id); } }
        else if (f.kind === 'project') { if (await saveProject()) { closePanel(); toast('Projet enregistré'); } }
        else if (f.kind === 'checklist') { const isNew = !f.id; if (await saveChecklist()) { toast('Checklist enregistrée'); if (isNew) renderForm(); else closePanel(); renderList(); renderStats(); } }
        else if (f.kind === 'round') { await f.queue; if (await saveRound()) { closePanel(); toast('Tournée enregistrée'); } }
        else if (f.kind === 'structure') { const id = await saveStructure(); if (id) { closePanel(); savedToast('Ouvrage enregistré', 'structures', id); } }
        else if (f.kind === 'closure') { const id = await saveClosure(); if (id) { closePanel(); savedToast('Fermeture enregistrée', 'closures', id); } }
        else { const id = await saveTrail(); if (id) { closePanel(); savedToast('Sentier enregistré', 'trails', id); } }
      } finally {
        f.saving = false;
        if (state.form === f) panel.querySelectorAll('.panel-foot button').forEach(btn => { btn.disabled = false; });
      }
      return;
    }
    if (act === 'delete') {
      return ({
        point: deletePoint, shape: deleteShape, structure: deleteStructure, trail: deleteTrail,
        project: deleteProject, checklist: deleteChecklist, round: deleteRound, closure: deleteClosure,
      })[f.kind]();
    }
    if (act === 'open-item') return openItem(b.dataset.kind, b.dataset.id);
    if (act === 'add-time') return addTime();
    if (act === 'chrono-start') return Chrono.start(f.id);
    if (act === 'chrono-stop') return Chrono.stop();
    if (act === 'rm-time') {
      f.data.times = f.data.times.filter(t => t.id !== b.dataset.tid);
      f.dirty = true;
      return renderForm();
    }
    if (act === 'stage-photo') {
      const ph = f.photos.find(x => x.id === b.dataset.pid);
      if (ph) { ph.stage = ph.stage === 'apres' ? 'avant' : 'apres'; f.dirty = true; renderForm(); }
      return;
    }
    if (act === 'proj-add-tasks') return projectAddTasks();
    if (act === 'proj-new-task') {
      const id = f.dirty || !f.id ? await saveProject() : f.id;
      if (!id) return;
      closePanel();
      return startPlace('point', { type: 'tache', projectId: id });
    }
    if (act === 'check-model') {
      const m = CHECK_MODELS[b.dataset.model];
      Object.assign(f.data, { name: m.name, interval: m.interval });
      f.itemsText = m.items.join('\n');
      return renderForm();
    }
    if (act === 'start-round') {
      if (!(await requestClosePanel())) return;
      return startRound(b.dataset.cid, b.dataset.target);
    }
    if (act === 'round-finish') return finishRound();
    if (act === 'round-reopen') return reopenRound();
    if (act === 'round-report') return reportFromRound(Number(b.dataset.i));
    if (act === 'report') return askReport(f.id);
    if (act === 'closure-zone') return drawClosureZone();
    if (act === 'manage-regions') return manageRegions();
    if (act === 'close-trail') {
      if (f.dirty && !(await saveTrail())) return;
      return openClosure(null, { trailIds: [f.id] });
    }
    if (act === 'profile') return loadProfile(f);
    if (act === 'reverse') return reverseTrail(f);
    if (act === 'snap-profile') return showProfile();
    if (act === 'snap-full') return setSnap('high');
    if (act === 'add-insp') return addInspection();
    if (act === 'make-task') return makeTaskFromStructure();
    if (act === 'rm-insp') {
      if (!(await confirmBox('Supprimer cette inspection ?', 'Elle sera retirée de l\'historique de l\'ouvrage.', 'Supprimer', true))) return;
      f.data.inspections = f.data.inspections.filter(i => i.id !== b.dataset.iid);
      f.dirty = true;
      renderForm();
      return;
    }
    if (act === 'edit-geom' && f.kind === 'shape') {
      const id = await saveShape();
      if (!id) return;
      closePanel();
      return startShapeEdit(id);
    }
    if (act === 'edit-geom' || act === 'extend') {
      const id = await saveTrail();
      if (!id) return;
      closePanel();
      return act === 'edit-geom' ? startEdit(id) : startDraw(id);
    }
    if (act === 'trail-gpx') {
      const t = f.data;
      download(`${slug(t.name)}.gpx`, Geo.buildGPX([t], [], t.name), 'application/gpx+xml');
      return;
    }
    if (act === 'show-points') {
      const name = f.data.name;
      if (!(await requestClosePanel())) return;
      setTab('points');
      $('#q-points').value = name;
      state.filters.q = name.toLowerCase();
      renderAll();
      openSidebar();
    }
  });

  panel.addEventListener('input', e => {
    const f = state.form;
    const field = e.target.dataset.field;
    if (f && 'items' in e.target.dataset) { f.itemsText = e.target.value; f.dirty = true; return; }
    if (!f || !field) return;
    f.data[field] = e.target.value;
    f.dirty = true;
    if (f.kind === 'shape' && field === 'label') renderShapes();
  });
  panel.addEventListener('change', e => {
    if (state.form?.kind === 'structure' && ['kind', 'interval', 'everyN', 'everyUnit'].includes(e.target.dataset.field)) {
      if (e.target.dataset.field === 'kind') state.form.marker?.setIcon(structIcon(state.form.data, true));
      renderForm();
    }
    if (e.target.dataset.actFile === 'photos' && e.target.files?.length) {
      const form = state.form;
      const job = addPhotos([...e.target.files], e.target.dataset.stage);
      form.pending = Promise.all([form.pending, job]);
    }
    const f = state.form;
    if (f?.kind === 'point' && e.target.dataset.field === 'status') renderForm();
    const target = e.target.dataset.targetCheck;
    if (target && f?.kind === 'checklist') {
      f.data.targets = f.data.targets.filter(t => t !== target);
      if (e.target.checked) f.data.targets.push(target);
      f.dirty = true;
    }
    if (e.target.dataset.roundItem && f?.kind === 'round') toggleRoundItem(Number(e.target.dataset.roundItem), e.target.checked);
    if ('public' in e.target.dataset && f?.kind === 'trail') { f.data.public = e.target.checked; f.dirty = true; }
    const pr = e.target.dataset.practice;
    if (pr && f?.kind === 'trail') {
      const set = new Set(practicesOf(f.data));
      if (e.target.checked) set.add(pr); else set.delete(pr);
      f.data.practices = Object.keys(PRACTICES).filter(k => set.has(k));
      f.dirty = true;
    }
    const ct = e.target.dataset.closureTrail;
    if (ct && f?.kind === 'closure') {
      f.data.trailIds = (f.data.trailIds || []).filter(id => id !== ct);
      if (e.target.checked) f.data.trailIds.push(ct);
      f.dirty = true;
      renderClosurePreview();
    }
    const cr = e.target.dataset.closureRegion;
    if (cr && f?.kind === 'closure') {
      f.data.regionIds = (f.data.regionIds || []).filter(id => id !== cr);
      if (e.target.checked) f.data.regionIds.push(cr);
      f.dirty = true;
      renderForm(); // les sentiers couverts par le secteur se cochent d'eux-mêmes
      renderClosurePreview();
    }
    if (f?.kind === 'closure' && e.target.dataset.field === 'zoneId') renderClosurePreview();
  });

  const slug = s => (s || 'sentier').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'sentier';

  /* ================= GPS ================= */
  function gpsAvailable() {
    if (!('geolocation' in navigator)) { toast('Ce navigateur ne fournit pas la géolocalisation.', 'error'); return false; }
    if (!window.isSecureContext) {
      toast('GPS indisponible : ouvrez l\'app via http://localhost ou une adresse https.', 'error');
      return false;
    }
    return true;
  }
  const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  function gpsError(err) {
    if (err.code === 1) { showLocationHelp(); return; }
    toast(err.code === 3 ? 'Position introuvable (délai dépassé). Réessayez à découvert.' : 'Position indisponible.', 'error');
  }

  function showLocationHelp() {
    const html = isIOS()
      ? `<p>L'iPhone bloque la localisation pour ce site. Pour l'autoriser :</p>
        <ol>
          <li><b>Réglages</b> › <b>Confidentialité et sécurité</b> › <b>Service de localisation</b> : activé.</li>
          <li>Dans la même liste, tout en bas : <b>Sites web Safari</b> › <b>Lorsque l'app est active</b>, et activez <b>Position exacte</b>.</li>
          <li><b>Réglages</b> › <b>Apps</b> › <b>Safari</b> › <b>Localisation</b> › <b>Demander</b> ou <b>Autoriser</b>.</li>
          <li>Dans Safari, sur cette page : bouton <b>aA</b> (ou ☰) à gauche de l'adresse › <b>Réglages du site web</b> › <b>Localisation</b> › <b>Autoriser</b>.</li>
          <li>Rechargez la page, puis touchez à nouveau ◎.</li>
        </ol>
        <p class="hint">Si « Service de localisation » est grisé, il est verrouillé par <b>Temps d'écran</b> › Contenu et confidentialité.</p>`
      : `<p>Le navigateur bloque la localisation pour ce site. Autorisez-la dans les réglages du site (icône à gauche de l'adresse), et vérifiez que la localisation de l'appareil est activée, puis rechargez la page.</p>`;
    modal({ title: 'Localisation refusée', html, buttons: [{ label: 'Compris', cls: 'primary', value: true }] });
  }
  // Sens de la marche, en degrés depuis le nord. Donné par le GPS en mouvement ;
  // sinon calculé entre deux positions assez éloignées pour que l'imprécision ne compte pas.
  function updateHeading({ latitude, longitude, accuracy, heading, speed }) {
    const g = state.gps;
    if (accuracy > 50) return;
    const here = [latitude, longitude];
    let h = null;
    if (Number.isFinite(heading) && heading >= 0 && speed > .5) h = heading;
    else if (g.from && Geo.dist(g.from, here) >= Math.max(10, accuracy)) {
      const rad = Math.PI / 180;
      const [a, b] = [g.from[0] * rad, latitude * rad], d = (longitude - g.from[1]) * rad;
      h = (Math.atan2(Math.sin(d) * Math.cos(b), Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(d)) / rad + 360) % 360;
    }
    if (h != null || !g.from) g.from = here;
    if (h == null) return;
    g.heading = h;
    g.headingTs = Date.now();
  }
  const HEADING_IDLE = 10000; // à l'arrêt, la flèche pâlit : elle montre la dernière direction connue
  let headingTimer = null;
  function drawHeading(ll) {
    clearTimeout(headingTimer);
    const { heading, headingTs } = state.gps;
    if (heading == null) return;
    const left = HEADING_IDLE - (Date.now() - headingTs);
    const arrow = L.marker(ll, {
      interactive: false, keyboard: false, zIndexOffset: -2000,
      icon: L.divIcon({
        className: 'gps-arrow' + (left > 0 ? '' : ' idle'), iconSize: [56, 56],
        html: `<svg viewBox="0 0 56 56" style="transform: rotate(${Math.round(heading)}deg)" aria-hidden="true"><path d="M28 3 40 20Q28 13 16 20Z"/></svg>`,
      }),
    }).addTo(gpsGroup);
    if (left > 0) headingTimer = setTimeout(() => arrow.getElement()?.classList.add('idle'), left);
  }
  function updateGpsDot(pos) {
    const ll = L.latLng(pos.coords.latitude, pos.coords.longitude);
    state.gps.latlng = ll;
    state.gps.acc = pos.coords.accuracy;
    state.gps.ts = Date.now();
    updateHeading(pos.coords);
    gpsGroup.clearLayers();
    drawHeading(ll);
    L.circle(ll, { pane: 'me', radius: pos.coords.accuracy, color: '#2563eb', weight: 1, fillOpacity: .1, interactive: false }).addTo(gpsGroup);
    L.circleMarker(ll, { pane: 'me', radius: 7, color: '#fff', weight: 3, fillColor: '#2563eb', fillOpacity: 1, interactive: false }).addTo(gpsGroup);
    Car.moved();
    return ll;
  }
  function withGPS(cb) {
    if (state.gps.latlng && Date.now() - state.gps.ts < 20000) { cb(state.gps.latlng); return; }
    if (!gpsAvailable()) return;
    toast('Recherche de la position…');
    navigator.geolocation.getCurrentPosition(pos => cb(updateGpsDot(pos)), gpsError,
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 });
  }
  function locate() {
    if (isMobile()) closeSidebar();
    if (state.gps.watchId != null || state.track?.watchId != null) { resumeFollow(); return; }
    if (!gpsAvailable()) return;
    toast('Recherche de la position…');
    let found = false, lost = false;
    state.gps.follow = state.gps.zoomIn = true;
    state.gps.watchId = navigator.geolocation.watchPosition(pos => {
      found = true;
      lost = false;
      updateGpsDot(pos);
      followMe();
      checkNearby();
    }, err => {
      // Signal perdu en route (forêt, ravin) : le suivi reprend seul au prochain signal.
      if (found && err.code !== 1) {
        if (!lost) toast('Signal GPS perdu, recherche en cours…', 'error');
        lost = true;
        return;
      }
      gpsError(err);
      navigator.geolocation.clearWatch(state.gps.watchId);
      state.gps.watchId = null;
      state.gps.follow = false;
      renderFollow();
    }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
    renderFollow();
  }

  /* ================= Alertes de proximité ================= */
  const near = { alerted: new Set(), hits: [], dismissed: false };
  const nearGroup = L.layerGroup().addTo(map);
  const RECENT = 15 * 60000; // un point qu'on vient de créer n'alerte pas tout de suite

  // Problèmes et tâches non terminés, ouvrages à inspecter, selon les réglages.
  function nearItems(o) {
    const items = [], now = Date.now();
    if (o.work) state.points.forEach(p => {
      if (!isWork(p.type) || p.status === 'termine' || now - (p.created || 0) < RECENT) return;
      if (o.onlyHigh && !['critique', 'haute'].includes(p.priority)) return;
      items.push({ id: p.id, lat: p.lat, lng: p.lng, kind: 'point' });
    });
    if (o.structs) state.structures.forEach(s => {
      if (needsInspection(s)) items.push({ id: s.id, lat: s.lat, lng: s.lng, kind: 'structure' });
    });
    // Fermetures en cours : le point le plus proche du sentier ou de la zone, prévenu de plus loin (100 m au moins).
    const g = state.gps.latlng;
    if (o.closures && g) activeClosures().forEach(c => {
      const here = [g.lat, g.lng];
      let best = { d: Infinity, at: null }, inside = false;
      closureTrails(c).forEach(t => { const r = Geo.nearestOnLine(here, t.coords); if (r.d < best.d) best = r; });
      const z = closureZone(c);
      [...(z ? [z.coords] : []), ...closureOutlines(c).map(r => r.outline)].forEach(poly => {
        if (inside) return;
        if (Geo.inPolygon(here, poly)) { best = { d: 0, at: here }; inside = true; }
        else { const r = Geo.nearestOnLine(here, [...poly, poly[0]]); if (r.d < best.d) best = r; }
      });
      if (best.at) items.push({ id: 'closure:' + c.id, cid: c.id, lat: best.at[0], lng: best.at[1], kind: 'closure', inside, radius: Math.max(closureAlert(c), o.radius) });
    });
    return items.filter(it => it.id !== state.form?.id && Number.isFinite(it.lat) && Number.isFinite(it.lng));
  }
  function checkNearby() {
    const o = Near.settings(), { latlng, acc } = state.gps;
    if (!o.on || !latlng) { hideNear(); return; }
    const r = Near.scan(near.alerted, [latlng.lat, latlng.lng], acc, nearItems(o), o.radius);
    if (!r) return; // position trop imprécise : on garde l'affichage actuel
    near.hits = r.hits;
    if (!r.hits.length) { hideNear(); return; }
    if (r.fresh) {
      near.dismissed = false;
      navigator.vibrate?.([200, 100, 200]);
      if (o.sound) Near.beep();
    }
    if (!near.dismissed) renderNear(o);
  }
  function nearInfo(it) {
    if (it.kind === 'closure') {
      const c = state.closures.get(it.cid);
      return c && { title: `Fermé ${untilText(c)} · ${closureTitle(c).toLowerCase()}`, sub: closureWhere(c), color: '#dc2626', inside: it.inside };
    }
    if (it.kind === 'structure') {
      const s = state.structures.get(it.id);
      return s && { title: structTitle(s), sub: inspectionDue(s).state === 'jamais' ? 'Ouvrage jamais inspecté' : 'Inspection en retard', color: '#b45309' };
    }
    const p = state.points.get(it.id);
    return p && { title: p.title || TYPES[p.type].label, sub: [TYPES[p.type].label, PRIORITIES[p.priority]?.label].filter(Boolean).join(' · '), color: (PRIORITIES[p.priority] || PRIORITIES.moyenne).color };
  }
  function renderNear(o) {
    const bar = $('#nearbar'), [first] = near.hits, info = first && nearInfo(first.item);
    if (!info) { hideNear(); return; }
    const g = state.gps, here = [g.latlng.lat, g.latlng.lng];
    const walking = g.heading != null && Date.now() - g.headingTs < 30000;
    const where = walking ? ', ' + Near.side(g.heading, Near.bearing(here, [first.item.lat, first.item.lng])) : '';
    const dist = info.inside ? 'Vous êtes dans la zone fermée' : `${g.acc > 15 ? 'à environ' : 'à'} ${Math.max(1, Math.round(first.d))} m${where}`;
    const more = near.hits.length - 1;
    bar.style.setProperty('--c', info.color);
    bar.innerHTML = `<span class="nb-ic" aria-hidden="true">⚠</span>
      <div class="nb-txt"><b>${esc(info.title)}</b><small>${esc(dist)} · ${esc(info.sub)}${more ? ` · ${more === 1 ? 'un autre' : `${more} autres`} à moins de ${Math.max(...near.hits.slice(1).map(h => h.item.radius || o.radius))} m` : ''}</small></div>
      <button type="button" class="btn primary" data-near="open">Voir</button>
      <button type="button" class="btn ghost nb-x" data-near="hide" aria-label="Ignorer l'alerte">✕</button>`;
    bar.hidden = false;
    placeSolved();
    nearGroup.clearLayers();
    near.hits.forEach((h, i) => L.marker([h.item.lat, h.item.lng], {
      interactive: false, keyboard: false, zIndexOffset: -1000,
      icon: L.divIcon({ className: 'near-pulse' + (i ? ' far' : ''), iconSize: [64, 64] }),
    }).addTo(nearGroup));
  }
  function hideNear() {
    $('#nearbar').hidden = true;
    placeSolved();
    nearGroup.clearLayers();
  }
  function bindNear() {
    $('#nearbar').addEventListener('click', e => {
      const act = e.target.closest('[data-near]')?.dataset.near;
      if (!act) return;
      const it = near.hits[0]?.item;
      near.dismissed = true;
      hideNear();
      if (act === 'open' && it) it.kind === 'closure' ? openClosure(it.cid) : (it.kind === 'structure' ? openStructure : openPoint)(it.id);
    });
    // Le son n'est permis qu'après un geste dans la page.
    document.addEventListener('pointerdown', () => { if (Near.settings().sound) Near.unlockSound(); }, { passive: true });
  }
  async function showNearSettings() {
    const o = Near.settings();
    const box = (id, on, label) => `<label class="check"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><span>${label}</span></label>`;
    const out = await formModal({
      title: 'Alertes de proximité',
      html: `<div class="modal-body">
        <p class="hint">Quand votre position est suivie (bouton ◎ ou « Mon parcours »), un bandeau vous prévient à l'approche d'un problème. L'app doit être ouverte et l'écran allumé.</p>
        ${box('n-on', o.on, '<b>Activer les alertes</b>')}
        <div class="field" style="margin-top:12px"><label for="n-radius">Distance</label>
          <select id="n-radius">${Near.RADII.map(r => `<option value="${r}" ${o.radius === r ? 'selected' : ''}>${r} m</option>`).join('')}</select></div>
        <div class="field"><span class="label">Prévenir pour</span><div class="check-list">
          ${box('n-work', o.work, 'Les problèmes et tâches non terminés')}
          ${box('n-high', o.onlyHigh, 'Seulement les priorités haute et critique')}
          ${box('n-structs', o.structs, 'Les ouvrages à inspecter (en retard ou jamais inspectés)')}
          ${box('n-closures', o.closures, 'Les sentiers et zones fermés en ce moment (dès 100 m)')}</div></div>
        <div style="margin-top:12px">${box('n-sound', o.sound, 'Jouer un son')}</div>
        <p class="hint">Le téléphone vibre aussi sur Android. Sur iPhone, l'alerte est seulement visuelle (et sonore si activé). Pas d'alerte si le GPS est imprécis (plus de ${Near.MAX_ACC} m).</p>
      </div>`,
      okLabel: 'Enregistrer',
      read: m => ({
        on: m.querySelector('#n-on').checked, radius: Number(m.querySelector('#n-radius').value),
        work: m.querySelector('#n-work').checked, onlyHigh: m.querySelector('#n-high').checked,
        structs: m.querySelector('#n-structs').checked, closures: m.querySelector('#n-closures').checked, sound: m.querySelector('#n-sound').checked,
      }),
    });
    if (!out) return;
    Near.save(out);
    if (out.sound) { Near.unlockSound(); Near.beep(); }
    near.alerted.clear();
    near.dismissed = false;
    checkNearby();
    toast(out.on ? `Alertes de proximité activées (${out.radius} m).` : 'Alertes de proximité désactivées.');
  }

  /* ---------- Notifications push ---------- */
  // Déconnexion : l'appareil cesse d'abord de recevoir les notifications du compte.
  async function signOut() {
    await Push.disable().catch(() => {});
    await Crew.leave(); // sa position est effacée de la base
    await Sync.logout();
  }
  async function showPushSettings() {
    const why = Push.blocker();
    const info = (title, text) => modal({ title, html: `<p>${text}</p>`, buttons: [{ label: 'Fermer', cls: 'primary', value: null }] });
    if (why === 'install') return info('Notifications', 'Sur iPhone et iPad, les notifications ne marchent qu\'avec l\'app installée : dans Safari, touchez <b>Partager</b> › <b>Sur l\'écran d\'accueil</b>, puis ouvrez VigiTrail depuis son icône et revenez ici. (iOS 16.4 ou plus récent.)');
    if (why === 'unsupported') return info('Notifications', 'Ce navigateur ne reçoit pas les notifications push.');
    if (!Sync.session()) {
      if (await confirmBox('Notifications', 'Les notifications viennent du réseau partagé : connectez-vous d\'abord.', 'Se connecter')) showLogin();
      return;
    }
    const o = Push.settings();
    const box = (id, on, label) => `<label class="check"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><span>${label}</span></label>`;
    const out = await formModal({
      title: 'Notifications',
      html: `<div class="modal-body">
        <p class="hint">Reçues même app fermée et écran verrouillé, quand <b>quelqu'un d'autre</b> fait le changement. Toucher la notification ouvre la fiche.</p>
        ${why === 'denied' ? `<p class="hint" style="color:var(--danger)">Les notifications sont refusées pour VigiTrail. Autorisez-les dans les réglages ${Push.isIOS() ? 'de l\'iPhone (Réglages › Notifications › VigiTrail)' : 'du navigateur'}, puis revenez ici.</p>` : ''}
        ${box('p-on', o.on, '<b>Recevoir les notifications sur cet appareil</b>')}
        <div class="field" style="margin-top:12px"><span class="label">Me prévenir pour</span><div class="check-list">
          ${box('p-critical', o.critical, 'Les nouveaux problèmes et tâches <b>critiques</b>')}
          ${box('p-all', o.allNew, 'Tous les nouveaux problèmes et tâches')}
          ${box('p-done', o.done, 'Les problèmes et tâches terminés')}
          ${box('p-closure', o.closure, 'Les nouvelles fermetures (sentiers, zones, secteurs)')}</div></div>
        <p class="hint">Réglage propre à cet appareil. Sur iPhone, l'app doit rester installée sur l'écran d'accueil.</p>
      </div>`,
      okLabel: 'Enregistrer',
      read: m => ({
        on: m.querySelector('#p-on').checked, critical: m.querySelector('#p-critical').checked, allNew: m.querySelector('#p-all').checked,
        done: m.querySelector('#p-done').checked, closure: m.querySelector('#p-closure').checked,
      }),
    });
    if (!out) return;
    if (!out.on) {
      await Push.disable();
      toast('Notifications désactivées sur cet appareil.');
      return;
    }
    try {
      await Push.enable(out);
      toast('Notifications activées sur cet appareil.');
    } catch (err) {
      const msg = err.code === 'denied' ? `Notifications refusées. Autorisez-les dans ${Push.isIOS() ? 'Réglages › Notifications › VigiTrail' : 'les réglages du navigateur'}.`
        : /push_subscribe|PGRST202|404/.test(err.message) ? 'Le serveur n\'est pas encore prêt pour les notifications (voir supabase/PUSH.md).'
        : 'Activation impossible : ' + err.message;
      toast(msg, 'error');
    }
  }
  // Ouvre la fiche citée par une notification (« points:id », « closures:id »), au besoin après une synchro.
  async function openRef(ref) {
    const [store, id] = String(ref || '').split(':');
    const go = () => {
      if (store === 'points' && state.points.has(id)) { openPoint(id); return true; }
      if (store === 'closures' && state.closures.has(id)) { openClosure(id); return true; }
      return false;
    };
    if (!id || go()) return;
    if (Sync.session()) {
      await Sync.now().catch(() => {});
      for (let i = 0; i < 10 && !go(); i++) await new Promise(r => setTimeout(r, 300));
      if (state.points.has(id) || state.closures.has(id)) return;
    }
    toast('Cette fiche n\'est plus disponible.', 'error');
  }

  // Suivi : la carte avance avec la position, jusqu'à ce qu'on la déplace soi-même.
  function renderFollow() {
    const on = state.gps.follow && (state.gps.watchId != null || state.track?.watchId != null);
    const b = $('#btn-locate');
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on);
    b.title = on ? 'La carte suit votre position' : 'Ma position';
  }
  function stopFollow() {
    if (!state.gps.follow) return;
    state.gps.follow = false;
    renderFollow();
  }
  function resumeFollow() {
    state.gps.follow = true;
    if (map.getZoom() < 13) state.gps.zoomIn = true;
    renderFollow();
    followMe(true);
  }
  function followMe(force = false) {
    const { latlng, follow } = state.gps;
    if (!follow || !latlng) return;
    // En pause pendant une saisie, un dessin ou un geste de zoom.
    if (!$('#panel').hidden || state.mode) return;
    if (isMobile() && $('#sidebar').classList.contains('open')) return;
    if (map._animatingZoom || map.touchZoom?._zooming) return;
    const v = visibleBox();
    const off = map.latLngToContainerPoint(latlng).distanceTo([(v.l + v.r) / 2, (v.t + v.b) / 2]);
    if (!force && !state.gps.zoomIn && off < 20) return; // ignore les petites variations du GPS
    const z = state.gps.zoomIn ? Math.max(map.getZoom(), 16) : map.getZoom();
    state.gps.zoomIn = false;
    focusOn(latlng, z);
  }
  map.on('dragstart', stopFollow);
  map.on('keydown', e => { if (e.originalEvent.key.startsWith('Arrow')) stopFollow(); });

  /* ================= Liste latérale ================= */
  function openSidebar() { $('#sidebar').classList.add('open'); }
  function closeSidebar() { $('#sidebar').classList.remove('open'); }

  /* ---------- Choix et gestion des régions ---------- */
  function setRegion(id) {
    state.region = regionById(id) ? id : '';
    if (state.region) localStorage.setItem('jalon.region', state.region); else localStorage.removeItem('jalon.region');
    renderRegionPick();
    renderAll();
    if (state.form?.kind === 'closure') renderForm();
    if (!state.form && !state.mode) fitAll();
  }
  function renderRegionPick() {
    if (state.region && !regionById(state.region)) { state.region = ''; localStorage.removeItem('jalon.region'); }
    const label = state.region ? regionLabel(state.region) : 'Tout le réseau';
    $('#btn-region b').textContent = label;
    $('#btn-region').classList.toggle('on', !!state.region);
    // Sous « VigiTrail » : le nom seul du secteur choisi, en vert s'il est ouvert, en rouge s'il est fermé
    // (coupé avec « … » s'il ne tient pas ; le nom entier et l'état sont dans l'infobulle).
    const sub = $('.brand-txt small'), shut = state.region ? regionClosure(state.region) : null;
    if (!state.region) sub.textContent = 'Gestion des sentiers';
    else {
      const name = regionById(state.region).name;
      const tip = shut ? `${name} : fermé ${untilText(shut)} · ${closureTitle(shut).toLowerCase()}` : `${name} : ouvert`;
      sub.innerHTML = `<span class="rg-name ${shut ? 'closed' : 'open'}" title="${esc(tip)}">${esc(name)}<span class="sr-only"> (${shut ? 'fermé' : 'ouvert'})</span></span>`;
    }
    $('.brandbar').classList.toggle('region-on', !!state.region);
  }
  // Fermeture en cours de toute la région ou du secteur (ou de la région qui le contient).
  function regionClosure(id) {
    let best = null;
    activeClosures().forEach(c => { if (closureRegions(c).some(rid => regionHas(rid, id)) && (!best || closureEnd(c) > closureEnd(best))) best = c; });
    return best;
  }
  async function pickRegion() {
    let pick;
    const count = id => plural([...state.trails.values()].filter(t => id ? regionHas(id, trailRegion(t)) : true).length, 'sentier');
    const row = (id, name, cls = '') => `<li><button type="button" data-region="${id}" class="${cls}${state.region === id ? ' on' : ''}"><b>${esc(name)}</b><small>${count(id)}</small></button></li>`;
    const shown = modal({
      title: 'Région affichée',
      html: `<ul class="done-list region-list">${row('', 'Tout le réseau')}${regionGroups((r, sub) => row(r.id, r.name, sub ? 'sub' : 'top'))}</ul>
        ${state.regions.size ? '<p class="hint">Carte, vue d\'ensemble, calendrier, listes et rapport n\'affichent que la région choisie.</p>' : '<p class="hint">Créez des régions (et leurs secteurs) pour ranger les sentiers et n\'afficher qu\'une partie du réseau.</p>'}`,
      buttons: [...(canRegions() ? [{ label: 'Gérer les régions…', cls: 'ghost', value: 'manage' }] : []), { label: 'Fermer', cls: 'primary', value: null }],
    });
    $('#modal .region-list .on')?.scrollIntoView({ block: 'nearest' });
    $('#modal .region-list').addEventListener('click', ev => {
      const b = ev.target.closest('[data-region]');
      if (!b) return;
      pick = b.dataset.region;
      $('#modal .modal-actions .primary').click();
    });
    const v = await shown;
    if (v === 'manage') return manageRegions();
    if (pick !== undefined) setRegion(pick);
  }
  async function askRegionName(title, value = '') {
    const name = await formModal({
      title, okLabel: 'Enregistrer',
      html: `<div class="field"><label for="r-name">Nom</label><input type="text" id="r-name" maxlength="60" value="${esc(value)}" placeholder="Ex. : Vallée de la Lesse" autocomplete="off"></div>`,
      read: m => m.querySelector('#r-name').value.trim(),
    });
    return name || null;
  }
  async function saveRegionRec(r) {
    const now = Date.now();
    if (!r.created) r.created = now;
    r.updated = now;
    await DB.put('regions', r);
    state.regions.set(r.id, r);
  }
  async function manageRegions() {
    if (state.form?.kind !== 'trail' && !(await guard())) return;
    let scroll = 0; // la liste s'ouvre en haut, et garde sa place après un changement
    for (;;) {
      let act = null;
      const n = id => [...state.trails.values()].filter(t => regionHas(id, trailRegion(t))).length;
      const line = (r, sub) => {
        // Fermé en ce moment : par sa propre fermeture (on peut le rouvrir ici) ou avec sa région.
        const mine = !awayRegion(topRegion(r.id)), sectors = mine && Team.can('secteurs'), shutting = mine && Team.can('fermetures');
        const shut = regionClosure(r.id), own = shutting ? ownRegionClosures(r.id).filter(c => levelOf('closures', c).all) : [];
        const state_ = shut ? ` · <span class="ra-closed">fermé ${esc(untilText(shut))}</span>` : '';
        const toggle = own.length ? `<button type="button" class="btn small reopen" data-ract="reopen" data-id="${esc(r.id)}">Rouvrir</button>`
          : shut ? `<span class="ra-note">${ownRegionClosures(r.id).length ? 'Fermé' : 'Fermé avec la région'}</span>`
          : !shutting ? '' : `<button type="button" class="btn small ghost" data-ract="close" data-id="${esc(r.id)}">Fermer…</button>`;
        return `<li class="ra-line ${sub ? 'sub' : 'top'}"><span class="ra-name"><b>${esc(r.name)}</b><small>${plural(n(r.id), 'sentier')}${hasOutline(r) ? ' · contour dessiné' : ''}${state_}</small></span>
        ${sub || !sectors ? '' : `<button type="button" class="btn small ra-sector" data-ract="sector" data-id="${esc(r.id)}">＋ Secteur</button>`}
        <span class="ra-acts">${toggle}${!sectors ? '' : `
        <button type="button" class="btn small ghost" data-ract="outline" data-id="${esc(r.id)}">Contour…</button>
        <button type="button" class="btn small ghost ra-icon" data-ract="rename" data-id="${esc(r.id)}" aria-label="Renommer ${esc(r.name)}" data-tip="Renommer">${ICON.pencil}</button>`}
        ${!sectors || (!sub && !Team.free()) ? '' : `<button type="button" class="btn small ghost danger-text ra-icon ra-del" data-ract="delete" data-id="${esc(r.id)}" aria-label="Supprimer ${esc(r.name)}">✕</button>`}</span></li>`;
      };
      const tops = topRegions();
      const shown = modal({
        title: 'Régions et secteurs',
        html: `<p class="hint">Deux niveaux : la région, puis ses secteurs. Chaque sentier se range dans une région ou un secteur, depuis sa fiche.</p>
          ${tops.length ? `<ul class="region-admin">${regionGroups(line)}</ul>` : '<p><b>Aucune région pour l\'instant.</b></p>'}`,
        buttons: [...(Team.free() ? [{ label: '＋ Région', value: 'add' }] : []), { label: 'Fermer', cls: 'primary', value: null }],
      });
      $('#modal .modal-card').scrollTop = scroll;
      $('#modal .region-admin')?.addEventListener('click', ev => {
        const b = ev.target.closest('[data-ract]');
        if (!b) return;
        act = { kind: b.dataset.ract, id: b.dataset.id };
        scroll = $('#modal .modal-card').scrollTop;
        $('#modal .modal-actions .primary').click();
      });
      const v = await shown;
      if (v === 'add') act = { kind: 'add' };
      if (!act) break;
      if (act.kind === 'outline') { // dessiner (ou redessiner, ou retirer) le contour
        const r = regionById(act.id);
        if (state.form) { toast('Fermez d\'abord la fiche ouverte, puis revenez dessiner le contour.', 'error'); continue; }
        if (hasOutline(r)) {
          const v = await modal({
            title: `Contour de « ${esc(r.name)} »`,
            html: '<p>Le contour sert aux fermetures (zone hachurée, alerte même hors des sentiers) et range dans ce secteur les points posés à l\'intérieur.</p>',
            buttons: [{ label: 'Retirer', cls: 'ghost danger-text', value: 'del' }, { label: 'Annuler', cls: 'ghost', value: null }, { label: 'Redessiner', cls: 'primary', value: 'draw' }],
          });
          if (v === 'del') { const x = { ...r }; delete x.outline; await saveRegionRec(x); toast('Contour retiré.'); continue; }
          if (v !== 'draw') continue;
        }
        return drawRegionOutline(r);
      }
      if (act.kind === 'close') { // fermeture datée de toute la région ou du secteur
        renderRegionPick();
        renderAll();
        return openClosure(null, { regionIds: [act.id] });
      }
      try { await regionAction(act); } catch (err) { toast('Échec : ' + err.message, 'error'); }
    }
    renderRegionPick();
    renderAll();
    if (state.form) renderForm();
  }
  // Contour d'une région ou d'un secteur : on le dessine comme une zone, sur la carte entière.
  function drawRegionOutline(r) {
    closePanel();
    closeSidebar();
    renderRegionPick();
    renderAll();
    const show = [r, ...sectorsOf(r.id)].flatMap(x => (hasOutline(x) ? x.outline : []))
      .concat([...state.trails.values()].filter(t => regionHas(r.id, trailRegion(t))).flatMap(t => t.coords));
    if (show.length) map.fitBounds(L.latLngBounds(show), { padding: [40, 40], maxZoom: 15 });
    state.shape = { kind: 'zone', color: '#1f4d36', coords: [], forRegion: r.id };
    setMode('shape');
    renderShapeDraw();
    toast('Ses sentiers sont à l\'écran : posez les coins du contour autour d\'eux.');
  }
  async function regionOutlineDrawn(d) {
    const r = regionById(d.forRegion);
    if (r) {
      await saveRegionRec({ ...r, outline: d.coords.map(c => [Geo.round6(c[0]), Geo.round6(c[1])]) });
      requestPersist();
      toast(`Contour de « ${r.name} » enregistré.`);
    }
    renderAll();
    manageRegions();
  }
  // Fermetures en cours qui visent ce secteur (ou cette région) lui-même.
  const ownRegionClosures = id => activeClosures().filter(c => (c.regionIds || []).includes(id));
  // Rouvrir maintenant : la fermeture se termine à la minute écoulée (elle reste dans l'historique).
  // Si elle vise aussi d'autres lieux, on retire seulement ce secteur et elle continue pour les autres.
  async function reopenRegion(r) {
    const list = ownRegionClosures(r.id).filter(c => levelOf('closures', c).all);
    if (!list.length) return;
    const ok = await confirmBox(`Rouvrir « ${esc(r.name)} » maintenant ?`,
      list.map(c => `<b>${esc(closureTitle(c))}</b> (${esc(periodText(c).toLowerCase())})`).join('<br>') +
      `<br>${list.length > 1 ? 'Ces fermetures se terminent' : 'Cette fermeture se termine'} maintenant pour ce lieu. Ses sentiers redeviennent ouverts, sauf s'ils sont fermés autrement.`, 'Rouvrir');
    if (!ok) return;
    const end = new Date(Date.now() - 60000), pad = x => String(x).padStart(2, '0');
    const endDay = `${end.getFullYear()}-${pad(end.getMonth() + 1)}-${pad(end.getDate())}`, endTime = `${pad(end.getHours())}:${pad(end.getMinutes())}`;
    for (const c of list) {
      const rest = c.regionIds.filter(x => x !== r.id);
      if (rest.length || (c.trailIds || []).length || closureZone(c)) {
        c.regionIds = rest;
        if (!rest.length) delete c.regionIds;
      } else {
        c.to = endDay < c.from ? c.from : endDay;
        c.toTime = endTime;
      }
      c.updated = Date.now();
      await DB.put('closures', c);
      state.closures.set(c.id, c);
    }
    toast(`« ${r.name} » est rouvert.`);
  }
  async function regionAction({ kind, id }) {
    const r = regionById(id);
    if (kind === 'reopen' && r) return reopenRegion(r);
    if (kind === 'add' || kind === 'sector') {
      const name = await askRegionName(kind === 'add' ? 'Nouvelle région' : `Nouveau secteur de ${r.name}`);
      if (name) await saveRegionRec({ id: uid(), name, parentId: kind === 'sector' ? r.id : null });
      requestPersist();
    } else if (kind === 'rename' && r) {
      const name = await askRegionName('Renommer', r.name);
      if (name && name !== r.name) await saveRegionRec({ ...r, name });
    } else if (kind === 'delete' && r) {
      const gone = [r, ...sectorsOf(r.id)], up = regionById(r.parentId); // les sentiers d'un secteur remontent dans sa région
      const ids = new Set(gone.map(x => x.id));
      const trails = [...state.trails.values()].filter(t => ids.has(t.regionId));
      const ok = await confirmBox(`Supprimer « ${esc(r.name)} » ?`,
        `${gone.length === 2 ? 'Son secteur sera supprimé aussi. ' : gone.length > 2 ? `Ses ${gone.length - 1} secteurs seront supprimés aussi. ` : ''}` +
        `${trails.length ? `${plural(trails.length, 'sentier')} rangé${trails.length > 1 ? 's' : ''} dedans ${up ? `${trails.length > 1 ? 'passent' : 'passe'} dans « ${esc(up.name)} »` : `${trails.length > 1 ? 'restent' : 'reste'}, sans région`}.` : 'Aucun sentier n\'y est rangé.'}`, 'Supprimer', true);
      if (!ok) return;
      const now = Date.now();
      trails.forEach(t => { if (up) t.regionId = up.id; else delete t.regionId; t.updated = now; });
      await DB.bulkPut('trails', trails);
      for (const x of gone) { await DB.del('regions', x.id); state.regions.delete(x.id); }
      if (ids.has(state.region)) state.region = '';
    }
  }

  function setTab(tab) {
    state.tab = tab;
    document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    $('#filters-closures').hidden = tab !== 'closures';
    $('#filters-points').hidden = tab !== 'points';
    $('#filters-trails').hidden = tab !== 'trails';
    $('#filters-shapes').hidden = tab !== 'shapes';
    $('#filters-structures').hidden = tab !== 'structures';
    $('#filters-projects').hidden = tab !== 'projects';
    $('#filters-checklists').hidden = tab !== 'checklists';
    renderList();
  }

  function renderChips() {
    $('#type-chips').innerHTML = Object.entries(TYPES).map(([k, v]) =>
      `<button class="chip ${state.filters.types.has(k) ? 'on' : ''}" data-type="${k}" style="--c:${v.color}">${v.icon}${v.label}</button>`).join('');
  }

  function bindUI() {
    // Filtres
    $('#f-status').innerHTML = '<option value="all">Tous les statuts</option><option value="open">À faire (non terminés)</option><option value="late">En retard</option>' +
      Object.entries(STATUSES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
    $('#f-trail-status').innerHTML = '<option value="all">Tous les états</option>' +
      Object.entries(TRAIL_STATUSES).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
    $('#f-practice').innerHTML = '<option value="all">Toutes les pratiques</option>' +
      Object.entries(PRACTICES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
    renderChips();

    $('#type-chips').addEventListener('click', e => {
      const c = e.target.closest('.chip');
      if (!c) return;
      const t = c.dataset.type;
      const types = state.filters.types;
      if (types.has(t)) types.delete(t); else types.add(t);
      renderChips();
      renderPoints(); renderList();
    });
    $('#q-points').addEventListener('input', e => { state.filters.q = e.target.value.trim().toLowerCase(); renderPoints(); renderList(); });
    $('#q-trails').addEventListener('input', e => { state.filters.qt = e.target.value.trim().toLowerCase(); renderTrails(); renderList(); });
    $('#q-structures').addEventListener('input', e => { state.filters.qo = e.target.value.trim().toLowerCase(); renderStructures(); renderList(); });
    $('#f-struct-state').addEventListener('change', e => { state.filters.structState = e.target.value; renderStructures(); renderList(); });
    $('#btn-add-structure').addEventListener('click', () => startPlace('structure'));
    $('#q-projects').addEventListener('input', e => { state.filters.qp = e.target.value.trim().toLowerCase(); renderList(); });
    $('#q-checklists').addEventListener('input', e => { state.filters.qc = e.target.value.trim().toLowerCase(); renderList(); });
    $('#btn-add-project').addEventListener('click', () => { if (!state.mode) openProject(null); });
    $('#btn-add-checklist').addEventListener('click', () => { if (!state.mode) openChecklist(null); });
    $('#hours').addEventListener('click', e => {
      const b = e.target.closest('[data-hours]');
      if (b) { state.hoursView = b.dataset.hours; renderHours(); }
    });
    $('#report').addEventListener('click', e => {
      const b = e.target.closest('[data-report]');
      if (b?.dataset.report === 'print') window.print();
      else if (b) closeReport();
    });
    bindCalendar();
    $('#q-shapes').addEventListener('input', e => { state.filters.qs = e.target.value.trim().toLowerCase(); renderShapes(); renderList(); });
    $('#f-status').addEventListener('change', e => { state.filters.status = e.target.value; renderPoints(); renderList(); });
    $('#f-sort').addEventListener('change', e => { state.filters.sort = e.target.value; renderList(); });
    $('#f-trail-status').addEventListener('change', e => { state.filters.trailStatus = e.target.value; renderTrails(); renderList(); });
    $('#f-practice').addEventListener('change', e => { state.filters.practice = e.target.value; renderTrails(); renderList(); });
    $('#q-closures').addEventListener('input', e => { state.filters.qf = e.target.value.trim().toLowerCase(); renderList(); });
    $('#f-closure-state').addEventListener('change', e => { state.filters.closureState = e.target.value; renderList(); });
    $('#btn-add-closure').addEventListener('click', () => { if (!state.mode) openClosure(null); });
    $('#btn-region').addEventListener('click', pickRegion);
    $('#region-stats').addEventListener('click', e => { const r = e.target.closest('[data-region]'); if (r) setRegion(r.dataset.region); });

    document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));
    $('#chart').addEventListener('click', e => {
      const b = e.target.closest('[data-period]');
      if (!b) return;
      state.chartPeriod = b.dataset.period;
      renderChart();
    });

    $('#list').addEventListener('click', e => {
      if (e.target.closest('[data-old-done]')) {
        state.showOldDone = !state.showOldDone;
        renderPoints(); renderList();
        $('#list [data-old-done]')?.focus({ preventScroll: true });
        return;
      }
      const it = e.target.closest('.item');
      if (!it || state.mode) return;
      closeSidebar();
      openItem(it.dataset.kind, it.dataset.id);
    });

    // Outils carte
    // Smartphone : le bouton ＋ déplie Point, Sentier et Dessin.
    const toggleAdd = open => {
      $('#dock-add').classList.toggle('open', open);
      $('#btn-add').setAttribute('aria-expanded', String(open));
      $('#btn-add').setAttribute('aria-label', open ? 'Fermer' : 'Ajouter');
    };
    $('#btn-add').addEventListener('click', () => toggleAdd(!$('#dock-add').classList.contains('open')));
    $('#dock-add').addEventListener('click', () => toggleAdd(false));
    document.addEventListener('pointerdown', e => {
      if (!e.target.closest('#dock-add, #btn-add')) toggleAdd(false);
    }, true);
    document.addEventListener('keydown', e => { if (e.key === 'Escape') toggleAdd(false); });
    $('#btn-add-point').addEventListener('click', () => startPlace());
    $('#btn-draw').addEventListener('click', () => startDraw());
    $('#btn-record').addEventListener('click', async () => { if (!state.mode && await guard()) startTrack(); });
    bindTrack();
    $('#btn-shape').addEventListener('click', startShape);
    $('#btn-car').addEventListener('click', () => { if (!state.mode) Car.place(); });
    $('#modebar').addEventListener('click', e => {
      const pk = e.target.closest('[data-place-kind]');
      if (pk && state.mode === 'place') { state.placeKind = pk.dataset.placeKind; renderPlaceBar(); return; }
      if (state.mode !== 'shape') return;
      const k = e.target.closest('[data-shape-kind]');
      const c = e.target.closest('[data-shape-color]');
      if (k && !k.disabled) setShapeTool(k.dataset.shapeKind, null);
      else if (c) setShapeTool(null, c.dataset.shapeColor);
    });
    $('#btn-locate').addEventListener('click', locate);
    $('#btn-about').addEventListener('click', showAbout);
    bindNear();
    bindSolved();
    $('#btn-list').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
    $('#btn-list-close').addEventListener('click', closeSidebar);

    // Menu
    const menu = $('#menu');
    $('#btn-menu').addEventListener('click', e => { e.stopPropagation(); menu.hidden = !menu.hidden; });
    document.addEventListener('click', e => { if (!menu.hidden && !menu.contains(e.target)) menu.hidden = true; });
    menu.addEventListener('click', e => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      menu.hidden = true;
      ({
        'reports': Reports.show,
        'account': showAccount,
        'report': () => askReport(state.form?.kind === 'trail' ? state.form.id || '' : ''),
        'regions': manageRegions,
        'hunt': Hunt.show,
        'crew': Crew.show,
        'files': showFiles,
        'settings': showSettings,
        'share': Share.open,
        'public': () => { if (!Sync.session()) localStorage.setItem('vigitrail.mode', 'public'); }, // sans repasser par l'accueil
        'manual': () => {}, // lien ordinaire : le guide s'ouvre dans un nouvel onglet
      })[b.dataset.act]?.();
    });
    $('#file-import').addEventListener('change', async e => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (file) {
        try { await importFile(file); } catch (err) { toast(err.message, 'error'); }
      }
    });

    // Clavier
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      if (!$('#report').hidden) { closeReport(); return; }
      if (!$('#modal').hidden) return;
      if (Annot.isOpen()) { Annot.leave(); return; }
      if (state.mode === 'draw') cancelDraw();
      else if (state.mode === 'edit') cancelEdit();
      else if (state.mode === 'shape') cancelShape();
      else if (state.mode === 'place') cancelPlace();
      else if (state.mode === 'spot') endSpot(null);
      else if (state.mode) exitMode();
      else if (state.form) requestClosePanel();
    });

    window.addEventListener('beforeunload', e => {
      if (state.form?.dirty || state.mode === 'draw' || state.mode === 'edit' || (state.mode === 'shape' && state.shape?.coords.length)) { e.preventDefault(); e.returnValue = ''; }
    });
  }

  /* ================= Réglages, import et export ================= */
  // Fenêtre faite de lignes à toucher. L'action part dans le geste même : le choix d'un fichier et le partage l'exigent.
  const goRow = (go, title, sub = '', cls = '') => `<button type="button" class="go-row ${cls}" data-go="${go}"><span><b>${title}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span><i aria-hidden="true">›</i></button>`;
  const goGroup = (label, rows) => `<h4 class="go-label">${label}</h4><div class="go-group">${rows}</div>`;
  function goModal(title, html, acts) {
    modal({ title, html, buttons: [{ label: 'Fermer', cls: 'primary', value: null }] });
    const m = $('#modal');
    m.querySelector('.modal-card').scrollTop = 0; // le bouton « Fermer », en bas, vient de prendre le focus
    m.querySelector('.modal-body').addEventListener('click', e => {
      const go = e.target.closest('[data-go]')?.dataset.go;
      if (!go) return;
      m.querySelector('.modal-actions .primary').click();
      acts[go]();
    });
  }

  function showFiles() {
    const last = Number(localStorage.getItem('jalon.lastBackup'));
    goModal('Importer / exporter',
      (Team.can('import') ? goGroup('Importer', goRow('import', 'Ouvrir un fichier', 'GPX, KML ou sauvegarde VigiTrail (.json)')) : '') +
      (!Team.can('export') ? '' : goGroup('Exporter',
        goRow('json', 'Sauvegarde complète (.json)', `Toutes les fiches et les photos. Dernière : ${last ? fmtDate(last) : 'jamais'}`) +
        goRow('gpx', 'Sentiers et points (.gpx)', 'Pour un GPS ou une autre app de carte') +
        goRow('ics', 'Calendrier des travaux (.ics)', 'Pour l\'agenda du téléphone'))),
      { import: () => $('#file-import').click(), json: exportJSON, gpx: exportGPX, ics: exportICS });
  }

  // État de chaque réglage, montré sous son nom.
  function pushState() {
    const why = Push.blocker();
    if (why === 'install') return 'App à installer sur l\'écran d\'accueil';
    if (why === 'unsupported') return 'Non disponibles dans ce navigateur';
    if (!Sync.session()) return 'Connexion nécessaire';
    if (why === 'denied') return 'Refusées dans les réglages de l\'appareil';
    return Push.settings().on ? 'Activées sur cet appareil' : 'Désactivées';
  }
  const accountRow = st => st.state === 'off'
    ? goRow('account', 'Se connecter', 'Sans compte, les données restent sur cet appareil')
    : goRow('account', 'Compte et synchronisation', syncText(st));
  function showSettings() {
    const near = Near.settings(), last = Number(localStorage.getItem('jalon.lastBackup'));
    const cur = Object.keys(THEMES).find(k => document.body.classList.contains('theme-' + k)) || 'foret';
    // Une fois le réglage refermé, retour ici, sauf si une autre fenêtre a pris le relais (connexion).
    const back = fn => async () => { await fn(); if ($('#modal').hidden) showSettings(); };
    goModal('Réglages',
      (state.moved ? goGroup('Nouvelle adresse', goRow('moved', 'VigiTrail change d\'adresse', 'À faire sur cet appareil')) : '') +
      goGroup('Compte', accountRow(Sync.status())) +
      Team.settingsRows() +
      `<h4 class="go-label">Thème</h4><div class="theme-row" id="theme-row">${Object.entries(THEMES).map(([k, t]) =>
        `<button type="button" data-theme="${k}" class="${k === cur ? 'on' : ''}" aria-pressed="${k === cur}"><span class="sw"><i style="background:${t.color}"></i><i style="background:${t.color2}"></i></span>${t.label}</button>`).join('')}</div>` +
      goGroup('Alertes',
        goRow('near', 'Alertes de proximité', near.on ? `Activées, à ${near.radius} m` : 'Désactivées') +
        goRow('push', 'Notifications', pushState())) +
      goGroup('Données et app',
        goRow('storage', 'Stockage et sauvegarde', `Dernière sauvegarde : ${last ? fmtDate(last) : 'jamais'}`) +
        (state.linked && Team.canPublish() ? goRow('public', 'Carte publique', publicSummary()) : '') +
        (Team.isLead() ? goRow('pause', 'Maintenance', pauseRow()) : '') +
        goRow('about', 'À propos', `Version ${About.VERSION}`)) +
      `<div class="go-group go-danger">${state.linked ? goRow('wipe', 'Vider cet appareil…', 'Vous déconnecte. Le réseau partagé n\'est pas touché', 'danger') : goRow('wipe', 'Tout effacer…', '', 'danger')}</div>`,
      { moved: back(showMoved), account: showAccount, users: back(Team.showUsers), invite: back(Team.showInvite), roles: back(Team.showRoles), near: back(showNearSettings), push: back(showPushSettings), storage: back(showStorage), public: back(showPublic), pause: back(showPause), about: back(showAbout), wipe: wipeAll });
    $('#theme-row').addEventListener('click', e => {
      const th = e.target.closest('[data-theme]');
      if (th) applyTheme(th.dataset.theme);
    });
  }

  /* ---------- Carte publique : tous les sentiers d'un coup ---------- */
  // Sentiers que ce membre peut montrer ou cacher. Un sentier privé ou sans région n'est jamais public.
  const publishable = () => [...state.trails.values()].filter(t => !t.private && trailRegion(t) && ownTrail(t) && !refusal('trails', t));
  function publicSummary() {
    const list = publishable(), n = list.filter(t => t.public).length;
    return !list.length ? 'Aucun sentier à montrer' : n ? `${plural(n, 'sentier visible', 'sentiers visibles')} sur ${list.length}` : 'Aucun sentier visible';
  }
  async function showPublic() {
    const list = publishable().sort(byName);
    const lost = [...state.trails.values()].filter(t => !t.private && !trailRegion(t) && !refusal('trails', t)).sort(byName);
    const on = new Set(list.filter(t => t.public).map(t => t.id)); // choix en cours : rien ne change avant « Enregistrer »
    const groups = topRegions().map(r => ({ r, list: list.filter(t => topRegion(t.regionId) === r.id) })).filter(g => g.list.length);
    const sector = t => (t.regionId === topRegion(t.regionId) ? '' : regionById(t.regionId).name);
    const m = $('#modal');
    const paint = () => {
      const count = l => l.filter(t => on.has(t.id)).length;
      m.querySelector('#pub-count').textContent = `${plural(count(list), 'sentier visible', 'sentiers visibles')} sur ${list.length}`;
      groups.forEach(({ r, list: l }) => {
        const box = m.querySelector(`[data-region="${CSS.escape(r.id)}"]`), n = count(l);
        box.querySelector('summary small').textContent = n === l.length ? `${plural(n, 'sentier')}, ${n > 1 ? 'tous visibles' : 'visible'}` : n ? `${n} sur ${l.length} visible${n > 1 ? 's' : ''}` : `${plural(l.length, 'sentier')}, ${l.length > 1 ? 'tous masqués' : 'masqué'}`;
        box.querySelector('[data-all]').checked = n === l.length;
        box.querySelectorAll('[data-trail]').forEach(i => { i.checked = on.has(i.dataset.trail); });
      });
    };
    const onClick = e => {
      const all = e.target.closest('[data-every]');
      if (!all) return;
      list.forEach(t => on[all.dataset.every === 'on' ? 'add' : 'delete'](t.id));
      paint();
    };
    const onChange = e => {
      const i = e.target;
      if ('trail' in i.dataset) on[i.checked ? 'add' : 'delete'](i.dataset.trail);
      else if ('all' in i.dataset) groups.find(g => g.r.id === i.dataset.all).list.forEach(t => on[i.checked ? 'add' : 'delete'](t.id));
      paint();
    };
    const row = (attr, id, name, sub, cls = '') => `<label class="switch-row ${cls}"><span><b>${esc(name)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span><input type="checkbox" class="switch" role="switch" ${attr}="${esc(id)}"></label>`;
    const shown = modal({
      title: 'Carte publique',
      html: `<p>Les sentiers activés sont visibles par tout le monde, sans compte. À activer quand le passage est autorisé par le propriétaire.</p>
        <div class="pub-every"><b id="pub-count" aria-live="polite"></b><button type="button" class="btn small" data-every="on">Tout activer</button><button type="button" class="btn small" data-every="off">Tout masquer</button></div>
        ${groups.map(({ r, list: l }) => `<details class="pub-region" data-region="${esc(r.id)}"><summary><span><b>${esc(r.name)}</b><small></small></span></summary>
          ${row('data-all', r.id, 'Toute la région', '', 'all')}${l.map(t => row('data-trail', t.id, t.name, sector(t))).join('')}</details>`).join('') || '<p class="hint">Aucun sentier partagé à montrer.</p>'}
        ${lost.length ? `<p class="hint">Sans région, donc jamais visible${lost.length > 1 ? 's' : ''} : ${lost.map(t => `« ${esc(t.name)} »`).join(', ')}. Choisissez d'abord une région dans la fiche.</p>` : ''}
        <p class="hint">Un nouveau sentier reste masqué tant qu'il n'est pas activé, ici ou dans sa fiche.</p>`,
      buttons: [{ label: 'Annuler', cls: 'ghost', value: false }, { label: 'Enregistrer', cls: 'primary', value: true }],
    });
    const body = m.querySelector('.modal-body');
    m.querySelector('.modal-card').scrollTop = 0;
    body.addEventListener('click', onClick);
    body.addEventListener('change', onChange);
    paint();
    if (!(await shown)) return;
    // Les fiches ont pu changer pendant le choix (synchronisation) : on repart de leur version actuelle.
    const now = Date.now();
    const changed = list.map(t => state.trails.get(t.id)).filter(t => t && !t.private && trailRegion(t) && !!t.public !== on.has(t.id) && !refusal('trails', t))
      .map(t => ({ ...t, public: on.has(t.id), updated: now }));
    if (!changed.length) return;
    try {
      await DB.bulkPut('trails', changed);
    } catch (err) {
      toast('Échec de l\'enregistrement : ' + err.message, 'error');
      return;
    }
    changed.forEach(t => state.trails.set(t.id, t));
    const f = state.form; // fiche ouverte derrière la fenêtre : elle suit, sans perdre ce qui y est écrit
    if (f?.kind === 'trail' && changed.some(t => t.id === f.id)) {
      f.data.public = on.has(f.id);
      const box = $('#panel [data-public]');
      if (box) box.checked = f.data.public;
    }
    renderAll();
    const shownNow = changed.filter(t => t.public).length, hidden = changed.length - shownNow;
    toast([shownNow && plural(shownNow, 'sentier rendu visible', 'sentiers rendus visibles'), hidden && plural(hidden, 'sentier masqué', 'sentiers masqués')].filter(Boolean).join(', ')
      + (navigator.onLine ? '.' : '. Envoi au retour du réseau.'));
  }

  /* ---------- Maintenance ---------- */
  // Pause des envois pour tout le réseau, tout de suite ou à une date prévue. La base refuse les envois ; tout repart seul à la fin.
  const pauseSpan = p => News.span(Date.parse(p.start), Date.parse(p.until));
  const pauseRow = () => {
    const p = Sync.pause(), next = Sync.planned();
    return p ? `Envois en pause ${News.until(Date.parse(p.until))}` : next ? `Prévue ${pauseSpan(next)}` : 'Mettre les envois en pause, maintenant ou plus tard';
  };
  async function setPause(args, done) {
    try {
      await Sync.rpc('set_pause', args);
      await Sync.now();
      toast(done);
    } catch (err) {
      toast(/Réseau indisponible/.test(err.message) ? 'Pas de réseau : la maintenance demande Internet.'
        : err.code === 404 ? 'La base partagée doit être mise à jour (script Supabase).' : err.message, 'error');
    }
  }
  const endPause = done => setPause({ until_: null, message_: null }, done);
  // Dates et heures du formulaire : { args } pour la base, ou { error } à corriger.
  function readPause(v, now = Date.now()) {
    if (!v.from !== !v.fromTime) return { error: 'Début : indiquez la date et l\'heure, ou laissez les deux vides.' };
    if (!v.to || !v.toTime) return { error: 'Choisissez la date et l\'heure de fin.' };
    const start = v.from ? new Date(`${v.from}T${v.fromTime}`).getTime() : 0, end = new Date(`${v.to}T${v.toTime}`).getTime();
    const begins = Math.max(start, now);
    if (end <= begins) return { error: start > now ? 'La fin doit suivre le début.' : 'Cette heure de fin est déjà passée.' };
    if (begins > now + 60 * 864e5) return { error: 'Le début doit être dans les 60 jours.' };
    if (end > begins + 7 * 864e5) return { error: 'Une maintenance dure 7 jours au plus.' };
    const until = new Date(end).toISOString(), later = start > now;
    return { args: { until_: until, message_: v.message, ...(later && { start_: new Date(start).toISOString() }) }, done: later ? `Maintenance prévue ${News.span(start, end)}.` : `Envois en pause ${News.until(end)}.` };
  }
  async function editPause(p) {
    const day = ts => new Date(ts).toLocaleDateString('sv-SE'), time = ts => new Date(ts).toTimeString().slice(0, 5); // AAAA-MM-JJ et HH:MM, heure locale
    const end = p ? Date.parse(p.until) : Date.now() + 2 * 3600e3;
    let v = { from: p ? day(Date.parse(p.start)) : '', fromTime: p ? time(Date.parse(p.start)) : '', to: day(end), toTime: time(end), message: p?.message || '' };
    for (let wrong = ''; ;) {
      const shown = formModal({
        title: 'Maintenance', okLabel: 'Valider',
        html: `<p>Pendant la maintenance, personne ne peut envoyer de changement, sauf vous. Chacun garde son travail sur son appareil : il part tout seul ensuite. La carte publique reste visible.</p>
          <div class="modal-fields">
            <div class="field"><div class="two-cols"><div><label for="p-from">Début, le</label><input type="date" id="p-from" value="${esc(v.from)}" min="${day(Date.now())}"></div>
              <div><label for="p-fromt">à</label><input type="time" id="p-fromt" value="${esc(v.fromTime)}"></div></div>
              <span class="hint">Laissez vide pour commencer tout de suite. Sinon, un bandeau prévient l'équipe dès maintenant.</span></div>
            <div class="field"><div class="two-cols"><div><label for="p-to">Fin, le</label><input type="date" id="p-to" value="${esc(v.to)}" min="${day(Date.now())}"></div>
              <div><label for="p-tot">à</label><input type="time" id="p-tot" value="${esc(v.toTime)}"></div></div></div>
            <div class="field"><label for="p-msg">Message (facultatif)</label><input type="text" id="p-msg" maxlength="200" value="${esc(v.message)}" placeholder="Ex. : mise à jour de VigiTrail"></div>
          </div>${wrong && `<p class="late-txt" role="alert">${esc(wrong)}</p>`}`,
        read: m => { const get = id => m.querySelector(id).value; return { from: get('#p-from'), fromTime: get('#p-fromt'), to: get('#p-to'), toTime: get('#p-tot'), message: get('#p-msg').trim() }; },
      });
      const from = $('#p-from'), to = $('#p-to');
      from.addEventListener('change', () => { if (to.value < from.value) to.value = from.value; });
      const out = await shown;
      if (!out) return;
      v = out;
      const r = readPause(v);
      if (!r.error) { await setPause(r.args, r.done); return; }
      wrong = r.error; // la fenêtre se rouvre avec ce qui a été saisi
    }
  }
  async function showPause() {
    const p = Sync.pause(), next = Sync.planned();
    const by = x => x.by ? `, par ${x.mine ? 'vous' : esc(x.by)}` : '', says = x => x.message ? `<p>« ${esc(x.message)} »</p>` : '';
    if (p) {
      const stop = await modal({
        title: 'Maintenance en cours',
        html: `<p>Les envois sont en pause <b>${esc(News.until(Date.parse(p.until)))}</b>${by(p)}.</p>${says(p)}
          <p class="hint">Tout reprend tout seul à ce moment-là. Vous pouvez aussi terminer maintenant.</p>`,
        buttons: [{ label: 'Fermer', cls: 'ghost', value: false }, { label: 'Terminer maintenant', cls: 'primary', value: true }],
      });
      if (stop) await endPause('Maintenance terminée : les envois reprennent.');
    } else if (next) {
      const what = await modal({
        title: 'Maintenance prévue',
        html: `<p>Prévue <b>${esc(pauseSpan(next))}</b>${by(next)}.</p>${says(next)}
          <p class="hint">Elle commence et se termine toute seule. Un bandeau prévient déjà l'équipe.</p>`,
        buttons: [{ label: 'Fermer', cls: 'ghost', value: '' }, { label: 'Supprimer', cls: 'danger', value: 'drop' }, { label: 'Modifier', cls: 'primary', value: 'edit' }],
      });
      if (what === 'drop') await endPause('Maintenance supprimée.');
      if (what === 'edit') await editPause(next);
    } else await editPause();
  }

  /* ================= Thème ================= */
  const THEMES = {
    foret: { label: 'Forêt', color: '#1f4d36', color2: '#d6eed2' },
    citron: { label: 'Citron', color: '#03160a', color2: '#b9cc2f' },
    blason: { label: 'Blason', color: '#163a22', color2: '#f2a71b' },
  };
  function applyTheme(name) {
    if (name === 'sauge') name = 'citron'; // Citron remplace Sauge depuis la 0.53
    const t = THEMES[name] ? name : 'foret';
    Object.keys(THEMES).forEach(k => document.body.classList.toggle('theme-' + k, k === t && k !== 'foret'));
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEMES[t].color);
    document.querySelectorAll('#theme-row [data-theme]').forEach(b => { b.classList.toggle('on', b.dataset.theme === t); b.setAttribute('aria-pressed', b.dataset.theme === t); });
    localStorage.setItem('jalon.theme', t);
    renderChart();
  }

  /* ================= Import / export ================= */
  async function importFile(file) {
    const text = await file.text();
    const name = file.name.toLowerCase();
    if (name.endsWith('.gpx')) return importGeo(Geo.parseGPX(text), file.name);
    if (name.endsWith('.kml')) return importGeo(Geo.parseKML(text), file.name);
    if (name.endsWith('.json')) return importJSON(text);
    const head = text.trimStart().slice(0, 300);
    if (head.startsWith('{')) return importJSON(text);
    if (head.includes('<gpx')) return importGeo(Geo.parseGPX(text), file.name);
    if (head.includes('<kml')) return importGeo(Geo.parseKML(text), file.name);
    throw new Error('Format non reconnu (attendu : .gpx, .kml ou sauvegarde .json).');
  }

  async function importGeo(res, fileName) {
    if (!res.trails.length && !res.points.length) throw new Error('Aucun tracé ni point trouvé dans ce fichier.');
    const now = Date.now();
    const base = fileName.replace(/\.[^.]+$/, '');
    let simplified = 0;
    const trails = res.trails.map((t, i) => {
      let coords = t.coords;
      if (coords.length > 1500) { coords = Geo.simplify(coords, 2); simplified++; }
      return {
        id: uid(), name: t.name || (res.trails.length > 1 ? `${base} ${i + 1}` : base),
        difficulty: 'moyen', status: 'ouvert', activity: 'rando', practices: ['rando'], notes: t.notes || '', coords, created: now, updated: now,
        ...(newRegion() ? { regionId: newRegion() } : {}),
      };
    });
    const points = res.points.map(w => {
      const type = TYPES[w.type] ? w.type : 'poi';
      return {
        id: uid(), type, title: w.name || TYPES[type].label, category: '', priority: 'moyenne', status: 'nouveau',
        trailId: null, description: w.desc || '', lat: w.lat, lng: w.lng, photoIds: [], created: now, updated: now,
      };
    });
    trails.forEach(t => state.trails.set(t.id, t));
    planProfiles();
    points.forEach(p => { p.trailId = nearestTrailId(p.lat, p.lng); state.points.set(p.id, p); });
    await DB.bulkPut('trails', trails);
    await DB.bulkPut('points', points);
    renderAll();
    fitCoords([...trails.flatMap(t => t.coords), ...points.map(p => [p.lat, p.lng])]);
    toast(`Importé : ${plural(trails.length, 'sentier')}, ${plural(points.length, 'point')}` +
      (simplified ? ` (${simplified} tracé${simplified > 1 ? 's' : ''} allégé${simplified > 1 ? 's' : ''})` : ''));
    requestPersist();
  }

  async function importJSON(text) {
    let data;
    try { data = JSON.parse(text); } catch (_) { throw new Error('Fichier JSON illisible.'); }
    if (!['jalon', 'trc-sentinel', 'vigitrail'].includes(data?.app) || !Array.isArray(data.trails) || !Array.isArray(data.points)) {
      throw new Error('Ce fichier n\'est pas une sauvegarde VigiTrail.');
    }
    // Le fichier peut venir de n'importe où : chaque fiche est contrôlée avant d'entrer (js/clean.js).
    let bad = 0;
    const take = store => (Array.isArray(data[store]) ? data[store] : []).map(x => Clean.record(store, x)).filter(x => x || (bad++, false));
    const trails = take('trails'), points = take('points'), structures = take('structures'), projects = take('projects'), regions = take('regions'),
      closures = take('closures'), checklists = take('checklists'), rounds = take('rounds'),
      shapes = take('shapes').filter(s => SHAPE_KINDS[s.kind]);
    data.photos = (Array.isArray(data.photos) ? data.photos : []).filter(ph => ph && Clean.id(ph.id) && /^data:(image|audio)\/[\w.+-]+[;,]/.test(ph.dataUrl))
      .map(ph => ({ ...Clean.record('photos', ph), dataUrl: ph.dataUrl }));
    const nVoices = data.photos.filter(ph => ph.kind === 'audio').length;
    const nPhotos = data.photos.length - nVoices;
    const choice = await modal({
      title: 'Importer la sauvegarde',
      html: `<p>${plural(trails.length, 'sentier')}, ${plural(points.length, 'point')}, ${plural(nPhotos, 'photo')}, ${nVoices ? `${nVoices} note${nVoices > 1 ? 's' : ''} vocale${nVoices > 1 ? 's' : ''}, ` : ''}${plural(structures.length, 'ouvrage')}, ${plural(shapes.length, 'dessin')}, ${plural(projects.length, 'projet')}, ${plural(checklists.length, 'checklist')}` +
        (regions.length ? `, ${plural(regions.length, 'région')}` : '') + (closures.length ? `, ${plural(closures.length, 'fermeture')}` : '') +
        ` — exportée le ${fmtDateTime(Date.parse(data.exportedAt))}.</p>` +
        (bad ? `<p><b>${plural(bad, 'fiche')} illisible${bad > 1 ? 's' : ''}</b> dans ce fichier : ignorée${bad > 1 ? 's' : ''}.</p>` : '') +
        (state.linked ? '<p>Elles seront ajoutées au réseau partagé, sans remplacer les fiches plus récentes.</p>' : '<p>Que faire des données actuelles ?</p>'),
      buttons: [
        { label: 'Annuler', cls: 'ghost', value: null },
        { label: 'Fusionner', value: 'merge', cls: state.linked ? 'primary' : '' },
        ...(state.linked ? [] : [{ label: 'Tout remplacer', cls: 'danger', value: 'replace' }]),
      ],
    });
    if (!choice) return;
    const photos = data.photos.map(ph => ({ id: ph.id, pointId: ph.pointId, created: ph.created, updated: ph.updated || ph.created, ...(ph.kind === 'audio' ? { kind: 'audio', dur: Number(ph.dur) || 0 } : {}), ...(Annot.has(ph.marks) ? { marks: ph.marks } : {}), blob: dataURLToBlob(ph.dataUrl) }));
    const incoming = { trails, points, shapes, structures, projects, checklists, rounds, regions, closures };
    Object.values(incoming).flat().forEach(o => Object.keys(o).forEach(k => { if (k[0] === '_') delete o[k]; })); // champs internes
    let kept = 0;
    const keptParents = new Set();
    if (choice === 'merge') {
      // Une fiche modifiée ici depuis la sauvegarde est plus récente : on la garde.
      for (const store of Object.keys(incoming)) {
        incoming[store] = incoming[store].filter(o => {
          const local = state[store].get(o.id);
          if (!local || (local.updated || 0) < (o.updated || 0)) return true;
          if ((local.updated || 0) === (o.updated || 0)) return false; // déjà là, identique
          kept++;
          keptParents.add(o.id);
          return false;
        });
      }
    }
    const here = new Map(choice === 'merge' ? (await DB.getAll('photos')).filter(ph => ph.blob).map(ph => [ph.id, ph.updated || 0]) : []);
    incoming.photos = photos.filter(ph => !keptParents.has(ph.pointId) && !(here.get(ph.id) >= (ph.updated || 0)));
    // Une fiche supprimée puis restaurée est datée de maintenant, pour l'emporter sur sa suppression.
    const now = Date.now();
    const deleted = new Set((await DB.getAll('deletions')).map(d => d.key));
    for (const [store, list] of Object.entries(incoming)) {
      list.forEach(o => { if (deleted.has(`${store}:${o.id}`)) o.updated = now; });
    }
    if (choice === 'replace') { await DB.clearAll(); await Car.keep(); await Chrono.keep(); await Crew.keep(); }
    for (const [store, list] of Object.entries(incoming)) await DB.bulkPut(store, list);
    await loadData();
    renderRegionPick();
    renderAll();
    fitAll();
    toast('Sauvegarde importée' + (kept ? ` (${plural(kept, 'fiche')} plus récente${kept > 1 ? 's' : ''} ici : conservée${kept > 1 ? 's' : ''})` : ''));
    requestPersist();
  }

  async function exportJSON() {
    try {
      const all = await DB.getAll('photos');
      const photos = all.filter(ph => ph.blob);
      const out = {
        app: 'vigitrail', version: 1, exportedAt: new Date().toISOString(),
        trails: [...state.trails.values()],
        points: [...state.points.values()],
        shapes: [...state.shapes.values()],
        structures: [...state.structures.values()],
        projects: [...state.projects.values()],
        checklists: [...state.checklists.values()],
        rounds: [...state.rounds.values()],
        regions: [...state.regions.values()],
        closures: [...state.closures.values()],
        photos: await Promise.all(photos.map(async ph => ({
          id: ph.id, pointId: ph.pointId, created: ph.created, updated: ph.updated || ph.created, kind: ph.kind, dur: ph.dur, marks: ph.marks, dataUrl: await blobToDataURL(ph.blob),
        }))),
      };
      download(`vigitrail-sauvegarde-${today()}.json`, JSON.stringify(out, (k, v) => k[0] === '_' ? undefined : v), 'application/json');
      localStorage.setItem('jalon.lastBackup', String(Date.now()));
      const left = all.length - photos.length;
      toast(left ? `Sauvegarde exportée, sans ${plural(left, 'fichier')} (photo ou note vocale) pas encore téléchargé${left > 1 ? 's' : ''}` : 'Sauvegarde exportée');
    } catch (err) {
      toast('Échec de l\'export : ' + err.message, 'error');
    }
  }

  /* ---------- Export iCalendar (.ics) ---------- */
  // Échappement et pliage des lignes selon RFC 5545 (75 octets max par ligne).
  const icsText = s => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  function icsFold(line) {
    const enc = new TextEncoder();
    if (enc.encode(line).length <= 75) return line;
    const out = [];
    let cur = '', size = 0, limit = 75;
    for (const ch of line) {
      const n = enc.encode(ch).length;
      if (size + n > limit) { out.push(cur); cur = ' '; size = 1; limit = 75; }
      cur += ch; size += n;
    }
    out.push(cur);
    return out.join('\r\n');
  }
  const icsDate = day => day.replace(/-/g, '');
  const icsNextDay = day => { const d = new Date(day + 'T12:00:00'); d.setDate(d.getDate() + 1); return ymd(d.getFullYear(), d.getMonth(), d.getDate()).replace(/-/g, ''); };
  const icsStamp = ts => new Date(ts).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

  function buildICS() {
    const stamp = icsStamp(Date.now());
    const events = [];
    const ev = ({ uid, day, summary, desc, ll, cats, prio, done, updated }) => {
      const lines = [
        'BEGIN:VEVENT',
        `UID:${uid}@trc-sentinel`, // ancien nom conservé : sinon un nouvel import créerait des doublons
        `DTSTAMP:${stamp}`,
        `LAST-MODIFIED:${icsStamp(updated || Date.now())}`,
        `DTSTART;VALUE=DATE:${icsDate(day)}`,
        `DTEND;VALUE=DATE:${icsNextDay(day)}`,
        `SUMMARY:${icsText(summary)}`,
        'TRANSP:TRANSPARENT',
      ];
      if (desc) lines.push(`DESCRIPTION:${icsText(desc)}`);
      if (ll) {
        lines.push(`GEO:${ll[0].toFixed(6)};${ll[1].toFixed(6)}`);
        lines.push(`LOCATION:${icsText(`${ll[0].toFixed(5)}, ${ll[1].toFixed(5)}`)}`);
      }
      if (cats?.length) lines.push(`CATEGORIES:${cats.map(icsText).join(',')}`);
      if (prio) lines.push(`PRIORITY:${prio}`);
      if (done) lines.push('STATUS:CANCELLED');
      lines.push('END:VEVENT');
      events.push(lines.map(icsFold).join('\r\n'));
    };
    const ICS_PRIO = { critique: 1, haute: 3, moyenne: 5, basse: 9 };
    state.points.forEach(p => {
      if (!isWork(p.type) || !p.due || p.status === 'termine') return;
      ev({
        uid: 'tache-' + p.id, day: p.due, updated: p.updated,
        summary: (t => t ? `${TYPES[p.type].label} : ${t}` : TYPES[p.type].label)(p.title && p.title !== TYPES[p.type].label ? p.title : p.category),
        desc: [
          `Priorité : ${PRIORITIES[p.priority]?.label || '—'}`,
          `Statut : ${STATUSES[p.status] || '—'}`,
          p.category && `Catégorie : ${p.category}`,
          trailName(p.trailId) && `Sentier : ${trailName(p.trailId)}`,
          p.description,
        ].filter(Boolean).join('\n'),
        ll: [p.lat, p.lng], cats: ['VigiTrail', p.category].filter(Boolean), prio: ICS_PRIO[p.priority],
      });
    });
    state.structures.forEach(s => {
      const due = inspectionDue(s);
      if (!due.next) return;
      ev({
        uid: `inspection-${s.id}-${due.next}`, day: due.next, updated: s.updated,
        summary: `Inspection : ${structTitle(s)}`,
        desc: [
          `Ouvrage : ${STRUCT_TYPES[s.kind]?.label || '—'}`,
          `État actuel : ${CONDITIONS[s.condition]?.label || '—'}`,
          due.last ? `Dernière inspection : ${fmtDate(Date.parse(due.last + 'T12:00:00'))}` : 'Jamais inspecté',
          due.state === 'retard' && 'Inspection en retard',
          trailName(s.trailId) && `Sentier : ${trailName(s.trailId)}`,
        ].filter(Boolean).join('\n'),
        ll: [s.lat, s.lng], cats: ['VigiTrail', 'Inspection'],
      });
    });
    state.checklists.forEach(c => checkTargets(c).forEach(t => {
      const st = checkStatus(c, t);
      if (!st.next) return;
      ev({
        uid: `checklist-${c.id}-${t}-${st.next}`, day: st.next, updated: c.updated,
        summary: `${c.name} : ${targetName(t)}`, desc: c.items.map(i => '- ' + i).join('\n'), cats: ['VigiTrail', 'Checklist'],
      });
    }));
    const ics = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//VigiTrail//Calendrier des travaux//FR',
      'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:VigiTrail — travaux',
      ...events, 'END:VCALENDAR',
    ].join('\r\n') + '\r\n';
    return { ics, count: events.length };
  }

  async function exportICS() {
    const { ics, count } = buildICS();
    if (!count) {
      toast('Rien à exporter : ajoutez une « date prévue » à une tâche, ou une fréquence d\'inspection à un ouvrage.');
      return;
    }
    const name = `vigitrail-travaux-${today()}.ics`;
    const file = new File([ics], name, { type: 'text/calendar' });
    // Dans l'app installée sur iPhone, le téléchargement direct est peu fiable : on passe par le partage.
    const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
    if (standalone && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'Calendrier des travaux' }); return; }
      catch (err) { if (err.name === 'AbortError') return; }
    }
    download(name, file);
    toast(`${plural(count, 'échéance')} exportée${count > 1 ? 's' : ''} (.ics)`);
  }

  /* ================= Rapport imprimable (PDF) ================= */
  const REPORT_PERIODS = { month: 'Ce mois-ci', prev: 'Mois dernier', year: 'Cette année', y12: '12 derniers mois', all: 'Depuis le début', custom: 'Dates au choix' };
  function reportRange(key, from, to) {
    const n = new Date(), y = n.getFullYear(), m = n.getMonth();
    const iso = d => ymd(d.getFullYear(), d.getMonth(), d.getDate());
    if (key === 'month') return [iso(new Date(y, m, 1)), iso(n)];
    if (key === 'prev') return [iso(new Date(y, m - 1, 1)), iso(new Date(y, m, 0))];
    if (key === 'year') return [iso(new Date(y, 0, 1)), iso(n)];
    if (key === 'y12') return [addMonths(iso(n), -12), iso(n)];
    if (key === 'custom') return from && to && from > to ? [to, from] : [from || '', to || iso(n)];
    return ['', iso(n)];
  }

  async function askReport(trailId = '') {
    const trails = [...state.trails.values()].filter(t => t.id === trailId || inRegion.trail(t)).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'fr'));
    const regionOpts = topRegions().flatMap(r => [r, ...sectorsOf(r.id)])
      .map(r => `<option value="r:${esc(r.id)}" ${!trailId && r.id === state.region ? 'selected' : ''}>Région : ${esc(regionLabel(r.id))}</option>`).join('');
    const m = $('#modal');
    const onChange = e => { if (e.target.id === 'r-period') $('#r-dates').hidden = e.target.value !== 'custom'; };
    m.addEventListener('change', onChange);
    const opt = await formModal({
      title: 'Rapport', okLabel: 'Créer le rapport',
      html: `<div class="modal-fields">
        <div class="field"><label for="r-trail">Contenu</label><select id="r-trail"><option value="">Tout le réseau</option>${regionOpts}
          ${trails.map(t => `<option value="${esc(t.id)}" ${t.id === trailId ? 'selected' : ''}>Sentier : ${esc(t.name || 'sans nom')}</option>`).join('')}</select></div>
        <div class="field"><label for="r-period">Période</label><select id="r-period">
          ${Object.entries(REPORT_PERIODS).map(([k, v]) => `<option value="${k}" ${k === 'year' ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div class="two-cols" id="r-dates" hidden><div><label for="r-from">Du</label><input type="date" id="r-from"></div>
          <div><label for="r-to">Au</label><input type="date" id="r-to" value="${today()}"></div></div>
        <div class="field"><label for="r-org">Organisme (en-tête)</label><input type="text" id="r-org" value="${esc(localStorage.getItem('jalon.org') || '')}" placeholder="Club, commune…"></div>
        <label class="check"><input type="checkbox" id="r-photos" checked><span>Inclure les photos</span></label>
        ${['trails', 'points', 'structures'].some(k => [...state[k].values()].some(r => r.private)) ? '<label class="check"><input type="checkbox" id="r-private"><span>Inclure mes fiches privées</span></label>' : ''}</div>`,
      read: () => ({
        trailId: $('#r-trail').value.startsWith('r:') ? null : $('#r-trail').value || null,
        regionId: $('#r-trail').value.startsWith('r:') ? $('#r-trail').value.slice(2) : null, org: $('#r-org').value.trim(), photos: $('#r-photos').checked, priv: !!$('#r-private')?.checked,
        range: reportRange($('#r-period').value, $('#r-from').value, $('#r-to').value),
      }),
    });
    m.removeEventListener('change', onChange);
    if (!opt) return;
    localStorage.setItem('jalon.org', opt.org);
    toast('Préparation du rapport…');
    try { await showReport(opt); } catch (err) { toast('Échec du rapport : ' + err.message, 'error'); }
  }

  // Carte du rapport : tuiles et tracés dessinés dans une seule image, pour une impression fiable.
  async function reportMap(trails, points, structures) {
    const coords = [...trails.flatMap(t => t.coords), ...points.map(p => [p.lat, p.lng]), ...structures.map(s => [s.lat, s.lng])];
    if (!coords.length) return null;
    const W = 1200, H = 700, PAD = 70;
    const bounds = L.latLngBounds(coords);
    const size = z => { const a = map.project(bounds.getNorthWest(), z), b = map.project(bounds.getSouthEast(), z); return [b.x - a.x, b.y - a.y]; };
    let z = 16;
    while (z > 3 && (size(z)[0] > W - 2 * PAD || size(z)[1] > H - 2 * PAD)) z--;
    const nw = map.project(bounds.getNorthWest(), z), se = map.project(bounds.getSouthEast(), z);
    const ox = Math.round((nw.x + se.x) / 2 - W / 2), oy = Math.round((nw.y + se.y) / 2 - H / 2);
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const g = canvas.getContext('2d');
    g.fillStyle = '#eef3ea'; g.fillRect(0, 0, W, H);
    const osm = localStorage.getItem('jalon.base') === 'OpenStreetMap';
    const n = 2 ** z;
    const jobs = [];
    for (let x = Math.floor(ox / 256); x <= Math.floor((ox + W) / 256); x++) {
      for (let y = Math.max(0, Math.floor(oy / 256)); y <= Math.min(n - 1, Math.floor((oy + H) / 256)); y++) {
        const tx = ((x % n) + n) % n;
        const url = osm ? `https://tile.openstreetmap.org/${z}/${tx}/${y}.png` : `https://${'abc'[Math.abs(tx + y) % 3]}.tile.opentopomap.org/${z}/${tx}/${y}.png`;
        jobs.push(new Promise(res => {
          const img = new Image();
          const timer = setTimeout(() => res(false), 8000);
          img.crossOrigin = 'anonymous';
          img.onload = () => { clearTimeout(timer); res({ img, x: x * 256 - ox, y: y * 256 - oy }); };
          img.onerror = () => { clearTimeout(timer); res(false); };
          img.src = url;
        }));
      }
    }
    const tiles = (await Promise.all(jobs)).filter(Boolean);
    tiles.forEach(t => g.drawImage(t.img, t.x, t.y, 256, 256));
    g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(0, 0, W, H);
    const at = c => { const p = map.project(c, z); return [p.x - ox, p.y - oy]; };
    g.lineJoin = g.lineCap = 'round';
    const line = (t, color, width, dash) => {
      g.setLineDash(dash ? [12, 9] : []);
      g.lineCap = dash ? 'butt' : 'round';
      g.beginPath();
      t.coords.forEach((c, i) => { const [x, y] = at(c); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
      g.strokeStyle = color; g.lineWidth = width; g.stroke();
    };
    trails.forEach(t => { line(t, '#fff', 10); line(t, trailLook(t).color, 5, isLiaison(t)); });
    g.setLineDash([]);
    trails.filter(t => t.direction === 'unique').forEach(t => Geo.arrowSpots(t.coords.map(at), 90).forEach(s => {
      g.save(); g.translate(s.x, s.y); g.rotate(s.a);
      g.beginPath(); g.moveTo(11, 0); g.lineTo(-8, 10); g.lineTo(-3, 0); g.lineTo(-8, -10); g.closePath();
      g.fillStyle = trailLook(t).color; g.strokeStyle = '#fff'; g.lineWidth = 4; g.stroke(); g.fill();
      g.restore();
    }));
    structures.forEach(s => {
      const [x, y] = at([s.lat, s.lng]);
      g.fillStyle = (CONDITIONS[s.condition] || CONDITIONS.bon).color; g.strokeStyle = '#fff'; g.lineWidth = 3;
      g.beginPath(); g.rect(x - 8, y - 8, 16, 16); g.fill(); g.stroke();
    });
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 17px system-ui, sans-serif';
    points.forEach((p, i) => {
      const [x, y] = at([p.lat, p.lng]);
      g.beginPath(); g.arc(x, y, 15, 0, 2 * Math.PI);
      g.fillStyle = (PRIORITIES[p.priority] || PRIORITIES.moyenne).color; g.fill();
      g.strokeStyle = '#fff'; g.lineWidth = 3; g.stroke();
      g.fillStyle = '#fff'; g.fillText(String(i + 1), x, y + 1);
    });
    return { src: canvas.toDataURL('image/jpeg', .88), credit: !tiles.length ? 'Fond de carte indisponible (hors ligne).' : osm ? '© OpenStreetMap' : '© OpenStreetMap, SRTM | Style © OpenTopoMap (CC-BY-SA)' };
  }

  const report = { urls: [], title: '', after: null };
  async function showReport({ trailId, regionId, org, photos, priv, range: [from, to] }) {
    const seen = r => priv || !r?.private; // sans l'option, les fiches privées restent hors du rapport
    const trailName = id => { const t = state.trails.get(id); return t && (seen(t) || id === trailId) ? t.name || '' : ''; };
    const inRange = day => !!day && (!from || day >= from) && day <= to;
    const trail = trailId ? state.trails.get(trailId) : null;
    const region = !trail && regionById(regionId) ? regionId : null;
    const inReg = x => !region || regionHas(region, placeRegion(x));
    const scope = x => trail ? x.trailId === trail.id : inReg(x);
    const trails = trail ? [trail] : [...state.trails.values()].filter(t => seen(t) && (!region || regionHas(region, trailRegion(t)))).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'fr'));
    const work = [...state.points.values()].filter(p => isWork(p.type) && scope(p) && seen(p));
    const open = work.filter(p => p.status !== 'termine')
      .sort((a, b) => (PRIORITIES[a.priority]?.rank ?? 4) - (PRIORITIES[b.priority]?.rank ?? 4) || (a.due || '9').localeCompare(b.due || '9'));
    const done = work.filter(p => p.status === 'termine' && p.doneAt && inRange(dayOf(p.doneAt))).sort((a, b) => a.doneAt - b.doneAt);
    const created = work.filter(p => p.created && inRange(dayOf(p.created))).length;
    const structures = [...state.structures.values()].filter(s => scope(s) && seen(s)).sort((a, b) => structTitle(a).localeCompare(structTitle(b), 'fr'));
    const insp = structures.flatMap(s => (s.inspections || []).filter(i => inRange(i.date)));
    const rounds = [...state.rounds.values()].filter(r => r.doneAt && inRange(dayOf(r.doneAt)) && (trail ? r.target === trail.id
      : region ? state.trails.has(r.target) && regionHas(region, trailRegion(state.trails.get(r.target))) && seen(state.trails.get(r.target)) : seen(state.trails.get(r.target)))).sort((a, b) => a.doneAt - b.doneAt);
    const times = timeEntries().filter(e => (trail ? e.trailId === trail.id : inReg(state.points.get(e.pointId))) && inRange(e.date) && seen(state.points.get(e.pointId)));
    // Fermetures de la période, et celles encore en cours ou à venir.
    const closures = [...state.closures.values()].filter(c => c.from && (trail ? closureHasTrail(c, trail)
      : !region || closureTrails(c).some(t => regionHas(region, trailRegion(t))) || (closureZone(c) && regionHas(region, placeRegion(closureZone(c))))
        || closureRegions(c).some(rid => regionHas(region, rid) || regionHas(rid, region)))
      && ((c.to || c.from) >= (from || '') && c.from <= to || closureState(c) !== 'past')).sort((a, b) => a.from.localeCompare(b.from));
    const hours = times.reduce((s, e) => s + e.total, 0);
    const hoursFor = id => times.filter(e => e.pointId === id).reduce((s, e) => s + e.total, 0);
    const title = trail ? `Sentier : ${trail.name || 'sans nom'}` : region ? `Bilan : ${regionLabel(region)}` : 'Bilan du réseau de sentiers';
    const period = from ? `Du ${fmtDay(from)} au ${fmtDay(to)}` : `Depuis le début, au ${fmtDay(to)}`;
    const ptTitle = p => esc(p.title || TYPES[p.type].label);

    const table = (heads, rows) => `<table><thead><tr>${heads.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c ?? ''}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    const section = (h, body) => `<section><h2>${h}</h2>${body}</section>`;
    const none = t => `<p class="none">${t}</p>`;
    const kpi = (label, v) => `<div><b>${v}</b><span>${label}</span></div>`;
    const tcol = trail ? [] : ['Sentier'];
    const tval = p => trail ? [] : [esc(trailName(p.trailId)) || '—'];

    const [mapImg] = await Promise.all([reportMap(trails, open, structures), trail && ensureProfile(trail).catch(() => {})]);
    const urls = [];
    const pics = [];
    if (photos) {
      for (const p of [...done, ...open]) {
        const after = new Set(p.afterIds || []);
        const list = [];
        for (const pid of p.photoIds || []) {
          const ph = await DB.get('photos', pid).catch(() => null);
          if (!ph?.blob) continue;
          const url = URL.createObjectURL(ph.blob);
          urls.push(url);
          list.push({ url, after: after.has(pid), marks: ph.marks });
        }
        if (list.length) {
          list.sort((a, b) => a.after - b.after);
          pics.push(`<div class="pic-set"><h3>${ptTitle(p)} <small>${p.status === 'termine' ? `terminé le ${fmtDate(p.doneAt)}` : STATUSES[p.status]}</small></h3>
            <div class="pics">${list.map(x => `<figure><div class="pic${Annot.has(x.marks) ? ' whole' : ''}"><img src="${x.url}" alt="">${Annot.layer(x.marks, true)}</div><figcaption>${x.after ? 'Après' : 'Avant'}</figcaption></figure>`).join('')}</div></div>`);
        }
      }
    }

    const projects = trail ? [] : [...state.projects.values()].filter(pr => !region || projectTasks(pr.id).some(inReg)).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
    const byTrail = new Map();
    times.forEach(e => { const k = trailName(e.trailId) || 'Sans sentier'; byTrail.set(k, (byTrail.get(k) || 0) + e.total); });

    const html = `<header><img src="icons/logo.png" alt=""><div><h1>${esc(title)}</h1><p>${org ? `<b>${esc(org)}</b> · ` : ''}${period}</p></div></header>
      <div class="kpis">${kpi('Signalés', created)}${kpi('Terminés', done.length)}${kpi('À faire', open.length)}${kpi('Heures', fmtHours(hours))}${kpi('Inspections', insp.length)}${kpi(trail ? 'Longueur' : 'Réseau', shortKm(trails.reduce((s, t) => s + trailLen(t), 0)))}</div>
      ${trail ? `<p>${[...(isLiaison(trail) ? ['Type : <b>Liaison</b>'] : []), `État : <b>${TRAIL_STATUSES[trail.status]?.label || '—'}</b>`, `Difficulté : ${DIFFICULTIES[trail.difficulty]?.label || '—'}`, `Sens : ${(TRAIL_WAYS[trail.direction] || TRAIL_WAYS.double).label.toLowerCase()}`, ...(levelText(trail) ? [levelText(trail)] : []), `Pratiques : ${practicesOf(trail).map(k => PRACTICES[k]).join(', ') || '—'}`, ...(regionLabel(trail.regionId) ? [`Région : ${esc(regionLabel(trail.regionId))}`] : [])].join(' · ')}</p>${trail.notes ? `<p class="pre">${esc(trail.notes)}</p>` : ''}` : ''}
      ${mapImg ? `<figure class="r-map"><img src="${mapImg.src}" alt="Carte"><figcaption>${open.length ? 'Les numéros renvoient au tableau « Travaux à faire ». ' : ''}${structures.length ? 'Carrés : ouvrages. ' : ''}${mapImg.credit}</figcaption></figure>` : ''}
      ${trail && Relief.fresh(trail) ? section('Profil', `<div class="r-profile">${profileSVG(trail.profile, trailLen(trail), 760, 170)}</div>${profileSums(trail.profile)}`) : ''}
      ${section('Travaux à faire', open.length ? table(['N°', 'Travaux', 'Priorité', 'Statut', 'Prévu le', ...tcol], open.map((p, i) => [
        i + 1, `<b>${ptTitle(p)}</b>${p.category ? `<br><small>${esc(p.category)}</small>` : ''}`, PRIORITIES[p.priority]?.label || '—', STATUSES[p.status],
        p.due ? fmtDay(p.due) + (isLateTask(p) ? ' <b>(en retard)</b>' : '') : '—', ...tval(p)])) : none('Aucun travail en attente.'))}
      ${section('Travaux terminés sur la période', done.length ? table(['Terminé le', 'Travaux', 'Heures', ...tcol], done.map(p => [
        fmtDate(p.doneAt), `<b>${ptTitle(p)}</b>${p.category ? `<br><small>${esc(p.category)}</small>` : ''}`, hoursFor(p.id) ? fmtHours(hoursFor(p.id)) : '—', ...tval(p)])) : none('Aucun travail terminé sur la période.'))}
      ${projects.length ? section('Projets', table(['Projet', 'Avancement', 'Tâches', 'Échéance'], projects.map(pr => {
        const i = projectInfo(pr);
        return [`<b>${esc(pr.name)}</b>`, `${i.pct} %`, `${i.done} / ${i.total}`, pr.due ? fmtDay(pr.due) : '—'];
      }))) : ''}
      ${structures.length ? section('Ouvrages', table(['Ouvrage', 'Type', 'État', 'Dernière inspection', 'Prochaine', ...tcol], structures.map(s => {
        const d = inspectionDue(s);
        return [`<b>${esc(structTitle(s))}</b>`, STRUCT_TYPES[s.kind]?.label || '—', CONDITIONS[s.condition]?.label || '—', d.last ? fmtDay(d.last) : 'Jamais',
          d.next ? fmtDay(d.next) + (d.state === 'retard' ? ' <b>(en retard)</b>' : '') : '—', ...tval(s)];
      }))) : ''}
      ${closures.length ? section('Fermetures', table(['Période', 'Motif', 'Lieux', 'Contact ou source'], closures.map(c => [
        esc(periodText(c)) + ({ active: ' <b>(en cours)</b>', future: ' (à venir)' }[closureState(c)] || ''), `<b>${esc(closureTitle(c))}</b>${c.notes ? `<br><small>${esc(c.notes)}</small>` : ''}`,
        esc(closurePlaces(c, seen).join(', ')) || '—', esc(c.contact) || '—']))) : ''}
      ${rounds.length ? section('Checklists réalisées', table(['Date', 'Checklist', 'Résultat', 'Observations', ...tcol], rounds.map(r => {
        const p = roundProgress(r);
        const miss = r.items.filter(i => !i.ok).map(i => esc(i.text)).join(', ');
        return [fmtDate(r.doneAt), `<b>${esc(r.name)}</b>`, `${p.ok} / ${p.total}${miss ? `<br><small>Non coché : ${miss}</small>` : ''}`, esc(r.notes) || '—',
          ...(trail ? [] : [esc(r.target === 'all' ? 'Tout le réseau' : trailName(r.target) || r.targetName)])];
      }))) : ''}
      ${!trail && byTrail.size ? section('Heures par sentier', table(['Sentier', 'Heures'], [...byTrail].sort((a, b) => b[1] - a[1]).map(([k, v]) => [esc(k), fmtHours(v)]))) : ''}
      ${pics.length ? section('Photos', pics.join('')) : ''}
      <footer>Rapport VigiTrail créé le ${fmtDateTime(Date.now())}</footer>`;

    // Le titre de la page sert de nom au fichier PDF.
    await showPage(`Rapport ${trail ? trail.name || 'sentier' : region ? regionLabel(region).replace(' › ', ' ') : 'sentiers'} ${today()}`, html, null, urls);
  }
  // Page à imprimer ou à enregistrer en PDF : rapport, étiquettes de la chasse. after : ce qui s'ouvre quand on la ferme.
  async function showPage(title, html, after = null, urls = []) {
    closeReport();
    const el = $('#report');
    el.innerHTML = `<div class="report-bar"><button class="btn" data-report="close">Fermer</button><span class="spacer"></span><button class="btn primary" data-report="print">Imprimer ou enregistrer en PDF</button></div><article class="report-page">${html}</article>`;
    report.urls = urls;
    report.title = document.title;
    report.after = after;
    document.title = title;
    el.hidden = false;
    el.scrollTop = 0;
    document.body.classList.add('reporting');
    await Promise.all([...el.querySelectorAll('img')].map(i => i.decode().catch(() => {})));
  }
  function closeReport() {
    const el = $('#report');
    if (el.hidden) return;
    el.hidden = true;
    el.innerHTML = '';
    document.body.classList.remove('reporting');
    document.title = report.title;
    report.urls.forEach(u => URL.revokeObjectURL(u));
    report.urls = [];
    report.after?.();
  }

  function exportGPX() {
    if (!state.trails.size && !state.points.size) { toast('Rien à exporter.'); return; }
    download(`vigitrail-${today()}.gpx`, Geo.buildGPX([...state.trails.values()], [...state.points.values()], 'VigiTrail'), 'application/gpx+xml');
  }

  function showAbout() {
    const mail = `mailto:support@vigitrail.app?subject=${encodeURIComponent(`VigiTrail, version ${About.VERSION}`)}`;
    const ext = (href, text) => `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;
    const closed = modal({
      title: 'À propos', hideTitle: true,
      html: `<div class="about">
        <img src="icons/logo.png" alt="" width="84" height="84">
        <b class="about-name"><img class="wordmark" src="icons/wordmark.png" alt="VigiTrail" width="607" height="72"></b>
        <p lang="en">Trail management &amp; alerts<br><small lang="fr">Version ${About.VERSION}</small></p>
        <button type="button" class="about-npx" aria-label="NPIXELS : rejouer l'animation">${About.logo}</button>
        <p>© 2026 Benoit Jacoby · NPIXELS<br>Tous droits réservés.</p>
        <p>${ext('https://www.npixels.be', 'www.npixels.be')}<br><a href="${mail}">support@vigitrail.app</a><br>${UI.privacyLink()}</p>
        <p class="about-credits">Cartes : © ${ext('https://www.openstreetmap.org/copyright', 'OpenStreetMap')}, SRTM, ${ext('https://opentopomap.org', 'OpenTopoMap')} (CC-BY-SA).
          Altitudes : ${ext('https://github.com/tilezen/joerd/blob/master/docs/attribution.md', 'Terrain Tiles')}. Affichage de la carte : ${ext('https://leafletjs.com', 'Leaflet')}.</p>
      </div>`,
      buttons: [{ label: 'Fermer', cls: 'primary', value: true }],
    });
    const b = $('#modal .about-npx');
    b.addEventListener('click', () => About.play(b.firstChild));
    About.play(b.firstChild);
    return closed;
  }

  async function showStorage() {
    let usage = '—', persisted = 'inconnu';
    try {
      const est = await navigator.storage?.estimate?.();
      if (est) usage = `${(est.usage / 1048576).toFixed(1)} Mo utilisés sur ~${Math.round(est.quota / 1048576).toLocaleString('fr-FR')} Mo disponibles`;
      const p = await navigator.storage?.persisted?.();
      if (p !== undefined) persisted = p ? 'oui (le navigateur ne l\'effacera pas de lui-même)' : 'non (le navigateur peut l\'effacer s\'il manque de place)';
    } catch (_) { /* non pris en charge */ }
    const last = Number(localStorage.getItem('jalon.lastBackup'));
    await modal({
      title: 'Stockage et sauvegarde',
      html: `<p>${state.linked ? 'Les données sont enregistrées sur cet appareil et dans le <b>réseau partagé</b>.' : 'Les données sont enregistrées <b>uniquement dans ce navigateur, sur cet appareil</b>.'}</p>
        <p>${esc(usage)}<br>Stockage protégé : ${esc(persisted)}<br>
        Dernière sauvegarde exportée : <b>${last ? fmtDateTime(last) : 'jamais'}</b></p>
        <p class="hint">Exportez régulièrement une sauvegarde (.json). ${state.linked ? 'Elle reste utile si le réseau partagé devient inaccessible.' : 'Vider les données du navigateur efface tout.'}</p>`,
      buttons: [{ label: 'Fermer', cls: 'primary', value: true }],
    });
  }

  // Fiches refusées par les droits du compte : elles n'existent que sur cet appareil.
  const keptHere = () => ['trails', 'points', 'shapes', 'structures', 'projects', 'checklists', 'rounds', 'regions', 'closures']
    .reduce((t, k) => t + [...state[k].values()].filter(r => r._denied).length, 0);
  // Ce qui serait perdu en vidant cet appareil, en une phrase.
  const carText = () => Car.has() ? ' La position de votre véhicule sera effacée aussi.' : '';
  async function lossText() {
    const wait = (await DB.getAll('outbox')).length, kept = keptHere();
    return (wait ? ` <b>${plural(wait, 'changement')} pas encore envoyé${wait > 1 ? 's' : ''} ${wait > 1 ? 'seront perdus' : 'sera perdu'}.</b>` : '') +
      (kept ? ` <b>${plural(kept, 'fiche')} non partagée${kept > 1 ? 's' : ''} ${kept > 1 ? 'seront perdues' : 'sera perdue'}.</b>` : '') + carText();
  }
  async function wipeAll() {
    const linked = state.linked;
    const what = `${plural(state.trails.size, 'sentier')}, ${plural(state.points.size, 'point')} (avec leurs photos et notes vocales), ${plural(state.structures.size, 'ouvrage')}, ${plural(state.shapes.size, 'dessin')}, ${plural(state.projects.size, 'projet')}, ${plural(state.checklists.size, 'checklist')}, les régions et les fermetures`;
    const ok = linked
      ? await confirmBox('Vider cet appareil ?', `${what} seront retirés de cet appareil, et vous serez déconnecté. Le réseau partagé n'est pas touché : ` +
        (Sync.status().state === 'blocked' ? 'vous le retrouverez si votre accès est rétabli.' : 'vous le retrouverez en vous reconnectant.') + await lossText(), 'Vider l\'appareil', true)
      : await confirmBox('Tout effacer ?', `${what} seront supprimés définitivement de ce navigateur. Exportez une sauvegarde avant si besoin.${carText()}`, 'Tout effacer', true);
    if (!ok) return;
    if (state.mode) exitMode();
    if (state.form) { state.form.dirty = false; closePanel(); }
    await signOut();
    await Sync.idle(); // un échange en cours pourrait réécrire des fiches
    await DB.clearAll();
    state.linked = false;
    applyAccess(null);
    await loadData();
    await Car.load();
    await Chrono.load();
    await Crew.load();
    renderRegionPick();
    renderAll();
    toast(linked ? 'Appareil vidé, compte déconnecté' : 'Toutes les données ont été effacées');
    toPublic();
  }

  /* ================= Compte et synchronisation ================= */
  function syncText(st) {
    const wait = st.pending ? `${plural(st.pending, 'changement')} en attente` : '';
    const when = st.last ? `dernier échange le ${fmtDateTime(st.last)}` : '';
    return ({
      off: 'Non connecté',
      busy: st.photos ? `Téléchargement de ${plural(st.photos, 'fichier')}…` : 'Synchronisation en cours…',
      ok: ['À jour', wait, when].filter(Boolean).join(' · '),
      offline: ['Hors ligne', wait || 'rien à envoyer', when].filter(Boolean).join(' · '),
      auth: st.message,
      blocked: st.message,
      paused: ['Maintenance : envois en pause', wait, when].filter(Boolean).join(' · '),
      error: ['Échec de la synchronisation', st.message, wait].filter(Boolean).join(' · '),
    })[st.state];
  }

  let wasBlocked = false;
  function renderSync(st) {
    if (st.state === 'blocked' && !wasBlocked) toast(st.message, 'error'); // accès suspendu ou retiré : dit une fois
    if (st.state !== 'busy') wasBlocked = st.state === 'blocked';
    const b = $('#btn-sync'), n = $('#sync-count');
    b.hidden = $('#btn-sync-now').hidden = st.state === 'off';
    b.className = 'sync-btn ' + st.state;
    b.title = syncText(st);
    b.setAttribute('aria-label', 'Synchronisation : ' + syncText(st));
    n.hidden = !st.pending || st.state === 'busy';
    n.textContent = st.pending > 99 ? '99+' : st.pending;
    $('#menu-account').hidden = st.state !== 'off'; // connecté : le compte se trouve dans Réglages
    const row = $('#modal [data-go="account"]');
    if (row) row.outerHTML = accountRow(st);
    paintMoved(st);
    if (st.state === 'off' || st.state === 'blocked') { Reports.clear(); Hunt.clear(); Crew.clear(); }
    else if (st.state === 'ok') { Reports.check(); Hunt.check(); Crew.check(); }
  }

  async function syncNow() {
    const b = $('#btn-sync-now');
    if (b.classList.contains('spin')) return;
    if (Sync.status().state === 'auth') return showLogin(Sync.session()?.email);
    b.classList.add('spin');
    try {
      await Promise.all([Sync.now(), new Promise(r => setTimeout(r, 600))]); // assez long pour voir que ça tourne
    } finally {
      b.classList.remove('spin');
    }
    const st = Sync.status();
    if (st.state === 'ok' || st.state === 'busy') toast('Tout est synchronisé');
    else if (st.state === 'blocked') toast(st.message, 'error');
    else if (st.state === 'paused') toast(`Maintenance en cours${st.pending ? ` : ${plural(st.pending, 'changement')} en attente, envoi à la fin.` : ' : vos changements partiront à la fin.'}`);
    else if (st.state === 'offline') toast(st.pending ? `Pas de réseau : ${plural(st.pending, 'changement')} en attente, envoi au retour du réseau.` : 'Pas de réseau. Réessayez plus tard.', 'error');
    else if (st.state !== 'off') toast('Synchronisation incomplète : ' + (st.message || 'réessayez plus tard.'), 'error');
  }
  async function showAccount() {
    const s = Sync.session();
    const st = Sync.status();
    if (!s || st.state === 'auth') return showLogin(s?.email);
    const choice = await modal({
      title: 'Compte et synchronisation',
      html: `<p>Connecté : <b>${esc(s.email)}</b>${Team.describe() ? `<br>${esc(Team.describe())}` : ''}</p><p>${esc(syncText(st))}</p>
        <p class="hint">Hors ligne, tout continue de fonctionner. Les changements partent au retour du réseau, quand l'app est ouverte.</p>`,
      buttons: [
        { label: 'Se déconnecter', cls: 'ghost', value: 'out' },
        { label: 'Fermer', value: null },
        { label: 'Synchroniser', cls: 'primary', value: 'run' },
      ],
    });
    if (choice === 'run') syncNow();
    if (choice === 'out' && await confirmBox('Se déconnecter ?', `Les données restent sur cet appareil${st.pending ? `, avec ${plural(st.pending, 'changement')} pas encore envoyé${st.pending > 1 ? 's' : ''}` : ''}. Elles ne seront plus synchronisées. La carte publique s'ouvre ensuite.`, 'Se déconnecter')) {
      await signOut();
      toast('Déconnecté');
      toPublic();
    }
  }

  // Sans compte connecté, on est sur la carte publique, sauf si un travail est en cours ici.
  function toPublic() {
    if (Sync.session() || inUse()) return;
    // Hors ligne, seulement si le service worker peut donner la page : sinon le navigateur montrerait une erreur.
    if (navigator.onLine || navigator.serviceWorker?.controller) location.replace('carte/');
  }

  async function showLogin(email = '', later = false) {
    let error = '';
    for (;;) {
      const onKey = e => { if (e.key === 'Enter' && e.target.matches('#l-mail, #l-pass')) { e.preventDefault(); $('#modal .modal-actions .primary').click(); } };
      $('#modal').addEventListener('keydown', onKey);
      const ask = formModal({
        title: 'Connexion', cancel: later ? 'Plus tard' : 'Annuler', okLabel: 'Se connecter',
        html: `${error ? `<p class="form-error" role="alert">${esc(error)}</p>` : `<p>Connectez-vous pour partager le réseau de sentiers entre vos appareils.${later ? ' Sans compte, les données restent sur cet appareil.' : ''}</p>`}
          <div class="field"><label for="l-mail">E-mail</label><input type="email" id="l-mail" autocomplete="username" autocapitalize="off" spellcheck="false" value="${esc(email)}"></div>
          <div class="field"><label for="l-pass">Mot de passe</label><input type="password" id="l-pass" autocomplete="current-password"></div>`,
        read: m => ({ email: $('#l-mail', m).value.trim(), password: $('#l-pass', m).value }),
      });
      if (!later || error) $(email ? '#l-pass' : '#l-mail').focus();
      const r = await ask;
      $('#modal').removeEventListener('keydown', onKey);
      if (!r) return;
      email = r.email;
      if (!r.email || !r.password) { error = 'Saisissez l\'e-mail et le mot de passe.'; continue; }
      toast('Connexion…');
      try {
        await Sync.login(r.email, r.password);
        break;
      } catch (err) {
        error = err.message;
      }
    }
    await joinNetwork();
  }
  // Suite d'une connexion réussie : données d'un autre compte, premier partage, premier échange.
  async function joinNetwork() {
    if (await Sync.otherAccount()) {
      const lost = await lossText();
      const ok = await confirmBox('Changer de compte ?',
        `Cet appareil contient les données d'un autre compte. Elles seront retirées d'ici, puis remplacées par celles de votre compte.${lost}`, 'Changer de compte', !!lost);
      if (!ok) { await signOut(); toast('Connexion annulée'); return; }
      if (state.mode) exitMode();
      if (state.form) { state.form.dirty = false; closePanel(); }
      await Sync.idle();
      await DB.clearAll();
      await loadData();
      await Car.load();
      await Chrono.load();
      await Crew.load();
      renderAll();
    }
    let empty = false;
    if (!(await Sync.linked())) {
      const n = ['trails', 'points', 'shapes', 'structures', 'projects', 'checklists', 'rounds', 'regions', 'closures'].reduce((t, k) => t + state[k].size, 0);
      empty = !n;
      if (n) {
        const nPhotos = (await DB.getAll('photos')).length;
        const ok = await confirmBox('Partager les données de cet appareil ?',
          `Cet appareil contient ${plural(n, 'fiche')} et ${plural(nPhotos, 'fichier')} (photos et notes vocales). Elles seront ajoutées au réseau partagé, visibles et modifiables par tous ses membres. Si une fiche existe déjà, la version la plus récente est gardée.`, 'Partager');
        if (!ok) { await signOut(); toast('Connexion annulée : rien n\'a été envoyé.'); return; }
      }
      await Sync.link();
    }
    state.linked = true;
    toast('Connecté');
    await Sync.run();
    if (empty && !state.mode && !state.form) fitAll(); // premier chargement : montrer les sentiers reçus
  }

  // Lien d'invitation ou de mot de passe : une fois le mot de passe choisi, l'appareil se connecte.
  const onInvite = () => Team.openInvitation(async (email, password, reset) => {
    localStorage.setItem('jalon.loginAsked', '1');
    const s = Sync.session();
    if (s && s.email?.toLowerCase() !== email.toLowerCase()) {
      return modal({ title: 'C\'est prêt', html: `<p>Le compte <b>${esc(email)}</b> est prêt. Cet appareil reste connecté avec un autre compte (${esc(s.email)}).</p>`, buttons: [{ label: 'Fermer', cls: 'primary', value: null }] });
    }
    try { await Sync.login(email, password); } catch (err) { toast(err.message, 'error'); return showLogin(email); }
    await joinNetwork();
    const web = !matchMedia('(display-mode: standalone)').matches && !navigator.standalone;
    if (!reset && web && matchMedia('(pointer: coarse)').matches) {
      await modal({
        title: 'Dernière étape',
        html: Push.isIOS() ? '<p>Pour avoir VigiTrail comme une app : dans Safari, touchez <b>Partager</b> › <b>Sur l\'écran d\'accueil</b>. Ouvrez-la ensuite depuis son icône et connectez-vous avec la même adresse et le même mot de passe.</p>'
          : '<p>Pour avoir VigiTrail comme une app : menu <b>⋮</b> du navigateur › <b>Ajouter à l\'écran d\'accueil</b>, puis ouvrez-la depuis son icône.</p>',
        buttons: [{ label: 'Compris', cls: 'primary', value: null }],
      });
    }
  });

  // Changements refusés par les droits. kept : fiches nouvelles, gardées ici.
  function showDenied(n, kept) {
    const back = n - kept;
    toast([
      kept ? `${plural(kept, 'fiche')} non partagée${kept > 1 ? 's' : ''}, gardée${kept > 1 ? 's' : ''} sur cet appareil : vos droits ne le permettent pas.` : '',
      back > 0 ? `${plural(back, 'changement')} refusé${back > 1 ? 's' : ''} par vos droits : la version partagée revient.` : '',
    ].filter(Boolean).join(' '), 'error');
  }

  // Changements venus d'un autre appareil : mise à jour de l'écran, sans toucher à une saisie en cours.
  async function remoteChange(list) {
    for (const a of list) {
      if (a.store === 'photos') { await photoArrived(a.id); continue; }
      const rec = await DB.get(a.store, a.id);
      if (rec) state[a.store].set(a.id, rec); else state[a.store].delete(a.id);
    }
    const news = list.filter(a => a.store !== 'photos' && !a.same);
    if (list.some(a => a.store === 'trails')) planProfiles();
    if (!news.length) return;

    const edited = state.edit && (state.edit.shapeId ? !state.shapes.has(state.edit.shapeId) : !state.trails.has(state.edit.trailId));
    const gone = state.draw?.trailId && news.some(a => a.hidden && a.id === state.draw.trailId);
    if (edited || gone) { exitMode(); toast('Cet élément vient d\'être supprimé ou rendu privé sur un autre appareil.', 'error'); }
    if (state.draw?.trailId && !state.trails.has(state.draw.trailId)) state.draw.trailId = null; // le tracé devient un nouveau sentier

    const f = state.form;
    const hit = f?.id && news.find(a => a.store === f.kind + 's' && a.id === f.id);
    if (hit) {
      const who = Sync.name(hit.by) || 'Un autre appareil';
      const typing = document.activeElement?.closest('#panel')?.contains(document.activeElement) && document.activeElement.matches('input, textarea, select');
      if (hit.hidden) {
        f.dirty = false;
        closePanel();
        toast(`${who} a rendu cette fiche privée : elle n'est plus disponible ici.`, 'error');
      } else if (f.dirty || typing) {
        toast(hit.deleted ? `${who} vient de supprimer cette fiche. L'enregistrer la recréera.` : `${who} vient de modifier cette fiche. L'enregistrer remplacera sa version.`, 'error');
      } else if (hit.deleted) {
        closePanel();
        toast(`Fiche supprimée par ${who}`);
      } else await refreshForm(f);
    }
    renderAll();
    noteSolved(news);
    const lost = list.filter(a => a.lost && !a.hidden).length;
    if (list.some(a => a.lost && a.hidden)) toast('Une fiche que vous aviez modifiée est devenue privée : votre changement n\'a pas été gardé.', 'error');
    if (lost) toast(`${plural(lost, 'fiche')} modifiée${lost > 1 ? 's' : ''} aussi ailleurs, plus récemment : cette version a été gardée.`, 'error');
  }

  /* ---------- Avis : problèmes résolus sur un autre compte ---------- */
  // Un problème ou une tâche que cet appareil connaissait ouvert, passé à « Terminé » par quelqu'un d'autre.
  // Les avis s'accumulent dans un seul bandeau jusqu'à ce qu'on le ferme.
  const solved = new Map();
  function noteSolved(news) {
    const me = Sync.session()?.uid;
    news.forEach(a => {
      if (a.store !== 'points' || a.deleted || !a.prev || a.prev === 'termine' || !a.by || a.by === me) return;
      const p = state.points.get(a.id);
      if (p && isWork(p.type) && p.status === 'termine') solved.set(p.id, a.by);
    });
    // Rouvert depuis : l'avis n'a plus lieu d'être.
    solved.forEach((by, id) => { if (state.points.get(id)?.status !== 'termine') solved.delete(id); });
    renderSolved();
  }
  function renderSolved() {
    const bar = $('#donebar');
    if (!solved.size) { bar.hidden = true; return; }
    const ids = [...solved.keys()], p = state.points.get(ids[0]);
    const names = [...new Set(solved.values())].map(by => Sync.name(by) || 'un autre compte');
    const who = names.length > 2 ? `${names.slice(0, -1).join(', ')} et ${names.at(-1)}` : names.join(' et ');
    const kinds = new Set(ids.map(id => state.points.get(id)?.type));
    let title, sub;
    if (ids.length === 1) {
      const t = state.trails.get(p.trailId);
      title = p.title || TYPES[p.type].label;
      sub = `${p.type === 'tache' ? 'Tâche terminée' : 'Problème résolu'} par ${who}${t ? ` · ${t.name || 'Sentier'}` : ''}`;
    } else {
      title = kinds.size > 1 ? `${ids.length} travaux terminés` : kinds.has('tache') ? `${ids.length} tâches terminées` : `${ids.length} problèmes résolus`;
      sub = `par ${who}`;
    }
    bar.innerHTML = `<span class="nb-ic" aria-hidden="true">✓</span>
      <div class="nb-txt"><b>${esc(title)}</b><small>${esc(sub)}</small></div>
      <button type="button" class="btn primary" data-done="open">Voir</button>
      <button type="button" class="btn ghost nb-x" data-done="hide" aria-label="Fermer l'avis">✕</button>`;
    bar.hidden = false;
    placeSolved();
  }
  // Sous la barre du haut, le parcours et l'alerte de proximité quand ils sont affichés.
  // L'annonce de maintenance d'abord, puis les travaux terminés.
  function placeSolved() {
    const bottom = sel => { const el = $(sel); return el && !el.hidden ? el.getBoundingClientRect().bottom : 0; };
    $('#chronobar').style.top = bottom('#trackbar') > 0 ? `${Math.round(bottom('#trackbar') + 8)}px` : ''; // sous le parcours en cours
    const above = Math.max(bottom('#trackbar'), bottom('#chronobar'));
    $('#sharebar').style.top = above > 0 ? `${Math.round(above + 8)}px` : ''; // puis le partage de sa position
    let box = Math.max(isMobile() ? bottom('.brandbar') : 0, bottom('#trackbar'), bottom('#chronobar'), bottom('#sharebar'));
    for (const sel of ['#nearbar', '#newsbar', '#donebar']) {
      const bar = $(sel);
      if (bar.hidden) continue;
      bar.style.top = box > 0 ? `${Math.round(box + 8)}px` : '';
      box = Math.max(box, bottom(sel));
    }
  }
  function bindSolved() {
    $('#donebar').addEventListener('click', async e => {
      const act = e.target.closest('[data-done]')?.dataset.done;
      if (!act) return;
      const ids = [...solved.keys()].filter(id => state.points.has(id));
      solved.clear();
      renderSolved();
      if (act !== 'open' || !ids.length) return;
      if (ids.length === 1) { openPoint(ids[0]); return; }
      let pick = null;
      const shown = modal({
        title: 'Travaux terminés',
        html: `<ul class="done-list">${ids.map(id => {
          const p = state.points.get(id), t = state.trails.get(p.trailId);
          return `<li><button type="button" data-id="${esc(id)}"><b>${esc(p.title || TYPES[p.type].label)}</b>
            <small>${esc([p.type === 'tache' ? 'Tâche' : 'Problème', t?.name].filter(Boolean).join(' · '))}</small></button></li>`;
        }).join('')}</ul>`,
        buttons: [{ label: 'Fermer', cls: 'primary', value: null }],
      });
      $('#modal .done-list').addEventListener('click', ev => {
        const b = ev.target.closest('[data-id]');
        if (!b) return;
        pick = b.dataset.id;
        $('#modal .modal-actions .btn').click();
      });
      await shown;
      if (pick) openPoint(pick);
    });
    window.addEventListener('resize', placeSolved);
  }

  async function refreshForm(f) {
    const { snap } = f;
    const scroll = $('#panel .panel-body')?.scrollTop || 0;
    if (f.kind === 'point' || f.kind === 'structure') {
      const round = state.returnRound;
      closePanel();
      await (f.kind === 'point' ? openPointForm : openStructureForm)(f.id);
      state.returnRound = round;
    } else if (f.kind === 'trail') openTrailForm(f.id);
    else if (f.kind === 'shape') openShapeForm(f.id);
    else {
      f.data = structuredClone(state[f.kind + 's'].get(f.id));
      if (f.kind === 'checklist') f.itemsText = f.data.items.join('\n');
      renderForm();
    }
    if (snap && state.form) { state.form.snap = snap; applySnap(); }
    const body = $('#panel .panel-body');
    if (body) body.scrollTop = scroll;
  }

  async function photoArrived(id) {
    const v = state.form?.voices?.find(x => x.id === id && x.missing);
    if (v) {
      const rec = await DB.get('photos', id);
      if (!rec?.blob) return;
      Object.assign(v, { blob: rec.blob, dur: rec.dur || 0, created: rec.created, _cby: rec._cby, url: URL.createObjectURL(rec.blob), missing: false });
      const row = document.querySelector(`#panel [data-voice="${esc(v.id)}"]`);
      if (row) row.outerHTML = voiceRow(v);
      return;
    }
    const ph = state.form?.photos?.find(x => x.id === id);
    if (!ph || ph.marked) return; // annotations en cours ici : elles seront enregistrées avec la fiche
    const rec = await DB.get('photos', id);
    if (!rec?.blob) return;
    if (ph.missing) Object.assign(ph, { blob: rec.blob, url: URL.createObjectURL(rec.blob), missing: false });
    ph.marks = rec.marks;
    showPhoto(ph);
  }

  async function startSync() {
    state.linked = await Sync.linked();
    $('#btn-sync').addEventListener('click', showAccount);
    $('#btn-sync-now').addEventListener('click', syncNow);
    await Sync.start({ onChange: remoteChange, onStatus: renderSync, onHeld: n => toast(`Trop de suppressions en une heure : ${plural(n, 'fiche')} ${n > 1 ? 'gardées et remises' : 'gardée et remise'} en place. Réessayez plus tard.`, 'error'), onDenied: showDenied, onAccess: applyAccess, onPause: News.pause });
    window.addEventListener('hashchange', onInvite);
    if (await onInvite()) return;
    // « Connexion équipe » : si la personne renonce et que rien n'est enregistré ici, retour à la carte publique.
    const asked = new URLSearchParams(location.search).has('equipe');
    if (!Sync.session() && (asked || !localStorage.getItem('jalon.loginAsked'))) {
      showLogin('', true).then(() => {
        localStorage.setItem('jalon.loginAsked', '1');
        if (asked && !['trails', 'points', 'shapes', 'structures', 'projects', 'checklists', 'rounds', 'regions', 'closures'].some(k => state[k].size)) toPublic();
      });
    }
  }

  /* ================= Démarrage ================= */
  async function loadData() {
    const [trails, points, shapes, structures, projects, checklists, rounds, regions, closures] = await Promise.all(
      ['trails', 'points', 'shapes', 'structures', 'projects', 'checklists', 'rounds', 'regions', 'closures'].map(n => DB.getAll(n)));
    // Même contrôle qu'à la réception : une fiche abîmée ne doit ni bloquer l'app ni y faire entrer du code.
    const load = (store, recs) => { state[store] = new Map(recs.map(x => Clean.record(store, x)).filter(Boolean).map(x => [x.id, x])); };
    Object.entries({ regions, closures, trails, points, shapes, structures, projects, checklists, rounds }).forEach(([k, v]) => load(k, v));
    planProfiles();
    if (Team.free()) cleanStyleNotes().catch(err => console.warn('Notes non nettoyées', err));
  }

  // Anciens imports GPX/KML : une note faite seulement d'attributs d'affichage (« stroke=#249CF2 »…) est vidée.
  // Une note avec un vrai texte n'est pas touchée. Le changement se synchronise comme une modification.
  async function cleanStyleNotes() {
    const now = Date.now();
    for (const [store, map, field] of [['trails', state.trails, 'notes'], ['points', state.points, 'description']]) {
      for (const r of [...map.values()]) {
        if (!Geo.styleOnly(r[field])) continue;
        const clean = { ...r, [field]: '', updated: now };
        await DB.put(store, clean);
        map.set(clean.id, clean);
      }
    }
  }

  /* ---------- Changement d'adresse ---------- */
  // Une app installée à l'ancienne adresse continue de s'ouvrir, mais ne reçoit plus de mise à jour :
  // elle l'annonce dès que la nouvelle adresse sert vraiment l'app.
  const OLD_HOST = 'npixels75.github.io', NEW_URL = 'https://app.vigitrail.app/';
  const inUse = () => !!(state.form || state.mode || Car.isOpen() || state.track || !$('#modal').hidden || !$('#report').hidden || Annot.isOpen());
  const allSent = st => ['ok', 'offline'].includes(st.state) && !st.pending;
  function movedState(st) {
    if (st.state === 'off') return 'Vous n\'êtes pas connecté : vos fiches sont seulement sur cet appareil. Connectez-vous ici d\'abord, ou faites une sauvegarde complète (⋯ › Importer / exporter).';
    if (allSent(st)) return 'Tout est envoyé : vous pouvez changer.';
    if (st.state === 'busy') return 'Synchronisation en cours…';
    return `Pas encore synchronisé${st.pending ? ` : ${plural(st.pending, 'changement')} à envoyer` : ''}. Attendez avant de supprimer cette app (⋯ › Réglages › Compte).`;
  }
  function paintMoved(st) {
    const el = $('#moved-state');
    if (!el) return;
    el.textContent = movedState(st);
    el.classList.toggle('ok', allSent(st));
  }
  function showMoved() {
    localStorage.setItem('jalon.moved', String(Date.now()));
    const done = modal({
      title: 'VigiTrail change d\'adresse',
      html: `<p>Cette app s'ouvre encore, mais elle ne recevra plus de mises à jour.</p>
        <p id="moved-state" class="moved-state" role="status"></p>
        <ol>
          <li>Ouvrez <b>app.vigitrail.app</b> dans <b>Safari</b> (iPhone) ou <b>Chrome</b> (Android).</li>
          <li>Ajoutez-la à l'écran d'accueil, puis ouvrez-la depuis là.</li>
          <li>Connectez-vous et vérifiez que vos fiches sont là. Réactivez les notifications.</li>
          <li>Supprimez cette ancienne app en dernier.</li>
        </ol>
        <a class="btn primary moved-go" href="${NEW_URL}" target="_blank" rel="noopener">Ouvrir app.vigitrail.app</a>`,
      buttons: [{ label: 'Plus tard', value: null }],
    });
    $('#modal .modal-card').scrollTop = 0; // le bouton du bas vient de prendre le focus
    paintMoved(Sync.status());
    return done;
  }
  async function checkMoved() {
    if (location.hostname !== OLD_HOST || document.hidden) return;
    if (!state.moved) {
      try {
        const res = await fetch(NEW_URL + 'sw.js', { cache: 'no-store' });
        state.moved = res.ok && /'jalon-v\d+'/.test(await res.text());
      } catch (_) { /* pas encore en service, ou pas de réseau */ }
    }
    // Pas pendant un travail en cours, et deux fois par jour au plus.
    if (state.moved && !inUse() && Date.now() - Number(localStorage.getItem('jalon.moved')) > 12 * 3600e3) showMoved();
  }

  async function init() {
    // Sur un réseau lent, l'ancienne page peut être servie avec le nouveau script : on recharge une seule fois.
    // À chaque version, tester ici l'élément le plus récent d'index.html.
    if (!$('#btn-sync-now') || typeof Sync === 'undefined' || !Sync.mine || !DB.dropLocal || typeof Voice === 'undefined' || typeof Relief === 'undefined' || typeof Car === 'undefined' || typeof Chrono === 'undefined' || !$('#chronobar') || typeof Crew === 'undefined' || !$('#sharebar') || typeof Annot === 'undefined' || !DB.patch || typeof Track === 'undefined' || !$('#btn-record') || typeof About === 'undefined' || typeof UI === 'undefined' || !Geo.arrowSpots || typeof News === 'undefined' || !News.pause || !Sync.pause || !$('#newsbar') || !$('#btn-about') || typeof Near === 'undefined' || !$('#nearbar') || !$('#donebar') || !$('#btn-region') || !Geo.inPolygon || !Geo.styleOnly || typeof Push === 'undefined' || !Sync.rpc || typeof Team === 'undefined' || !Sync.account || !DB.retryDenied) {
      if (!sessionStorage.getItem('jalon.reload')) { sessionStorage.setItem('jalon.reload', '1'); location.reload(); return; }
      toast('Mise à jour incomplète : rechargez la page avec un meilleur réseau.', 'error');
      return;
    }
    sessionStorage.removeItem('jalon.reload');
    window.addEventListener('db-blocked', () =>
      toast('VigiTrail est ouvert ailleurs (Safari ou app) avec une ancienne version : fermez-le pour finir la mise à jour.', 'error'));
    window.addEventListener('db-outdated', () =>
      toast('Une version plus récente est ouverte ailleurs : rechargez cette page.', 'error'));
    Team.init({ modal, formModal, confirmBox, goRow, goGroup, esc, toast, regions: topRegions, regionName: id => regionById(id)?.name || '' });
    Car.init({
      map, modal, formModal, confirmBox, esc, toast, guard, closeSidebar, visibleBox, stopFollow, compressImage, requestPersist, gpsError, modeClick,
      gpsReady: gpsAvailable, gpsDot: updateGpsDot, inMode: () => !!state.mode,
      gps: () => ({ latlng: state.gps.latlng, ts: state.gps.ts, watching: state.gps.watchId != null || state.track?.watchId != null }),
      busy: () => !!(state.form || state.mode || !$('#modal').hidden || !$('#report').hidden || Annot.isOpen()),
    });
    Reports.init({
      modal, formModal, confirmBox, goRow, esc, toast, compressImage, uid, trailName: id => trailName(id) || 'Sentier supprimé', when: fmtDateTime,
      problems: () => [...state.points.values()].filter(p => p.type === 'probleme' && p.status !== 'termine' && !p.private && !p._denied).map(p => ({ id: p.id, title: p.title || 'Problème', lat: p.lat, lng: p.lng })),
      create: createReported, showOnMap: showReported,
    });
    Hunt.init({
      modal, formModal, confirmBox, goRow, esc, toast, uid, modeClick, regionLabel, when: fmtDateTime, metres: m => `${Math.max(1, Math.round(m))}\u00a0m`,
      layer: () => { const g = L.layerGroup().addTo(map); layersControl.addOverlay(g, 'Trésors'); return g; },
      regions: () => topRegions().filter(r => !awayRegion(r.id)).flatMap(r => [r, ...sectorsOf(r.id)]).map(r => ({ id: r.id, label: regionLabel(r.id) })),
      pick: pickSpot, spot: aroundSpot, showRegion, aimAt, showOnMap: showReported, print: showPage,
    });
    Crew.init({
      map, modal, formModal, esc, toast, guard, closeSidebar, focusOn, modeClick, gpsError, gpsReady: gpsAvailable, gpsDot: updateGpsDot, onPlace: placeSolved,
      gps: () => ({ latlng: state.gps.latlng, ts: state.gps.ts, watching: state.gps.watchId != null || state.track?.watchId != null }),
      layer: () => { const g = L.layerGroup().addTo(map); layersControl.addOverlay(g, 'Équipiers'); return g; },
      padding: bubblePadding, occupied: () => !!(state.form || state.mode || !$('#modal').hidden || !$('#report').hidden || Annot.isOpen()),
    });
    Chrono.init({
      modal, confirmBox, esc, toast, offer: Crew.offer, ask: askTime, add: addTimeTo, open: openPoint, onPlace: placeSolved,
      title: id => { const p = state.points.get(id); return p ? p.title || TYPES[p.type].label : ''; },
      changed: () => { if (state.form?.kind === 'point') renderForm(); },
      occupied: () => !!(state.form || state.mode || !$('#modal').hidden || !$('#report').hidden || Annot.isOpen()),
    });
    bindUI();
    News.init({ onPlace: placeSolved });
    window.addEventListener('online', () => {
      planProfiles();
      if (state.form?.kind === 'trail' && state.form.profileError) loadProfile(state.form);
    });
    try {
      Team.set((await DB.meta('access')).value);
      paintRights();
      await loadData();
      await Car.load();
      await Chrono.load();
      await Crew.load();
    } catch (err) {
      toast('Stockage local indisponible : ' + err.message, 'error');
    }
    let view = null;
    try { view = JSON.parse(localStorage.getItem('jalon.view') || 'null'); } catch (_) { /* ignoré */ }
    if (view && Number.isFinite(view.lat)) map.setView([view.lat, view.lng], view.z);
    else fitAll();
    renderAll();
    // Une fermeture commence ou se termine, un point terminé passe les 15 jours : carte et listes suivent, sans attendre une autre action.
    const timeKey = () => activeClosures().map(c => c.id).join() + '|' + [...state.points.values()].filter(isOldDone).length;
    let activeKey = timeKey();
    setInterval(() => {
      const k = timeKey();
      if (k !== activeKey && !state.mode) { activeKey = k; renderAll(); }
    }, 60000);
    applyTheme(localStorage.getItem('jalon.theme'));
    await offerTrack(true).catch(err => console.error(err));
    await startSync().catch(err => console.error(err));
    // Notification touchée : l'app s'ouvre sur sa fiche (lien « ?open= », ou message du service worker).
    navigator.serviceWorker?.addEventListener('message', e => { if (e.data?.type === 'open') openRef(e.data.open); });
    const ref = new URLSearchParams(location.search).get('open');
    if (ref) { history.replaceState(null, '', location.pathname); openRef(ref); }
    Chrono.check();
    Push.refresh().catch(err => console.warn('Notifications : inscription non renouvelée', err));
    checkMoved();
    setInterval(checkMoved, 5 * 60000);
    document.addEventListener('visibilitychange', checkMoved);
  }

  init();

  // Mode hors ligne / installation (uniquement en https ou sur localhost).
  if ('serviceWorker' in navigator && window.isSecureContext) {
    // Une autre version vient de s'installer : recharger, si l'app vient de s'ouvrir et que rien n'est en cours.
    // Sinon elle servira à la prochaine ouverture. Une seule fois par version.
    navigator.serviceWorker.addEventListener('message', e => {
      const v = e.data?.type === 'version' && e.data.version;
      if (!v || v === 'jalon-v' + About.VERSION.split('.')[1] || sessionStorage.getItem('jalon.reloaded') === v) return;
      if (inUse() || performance.now() > 20000) { toast('Nouvelle version prête : elle s\'ouvrira au prochain lancement.'); return; }
      sessionStorage.setItem('jalon.reloaded', v);
      location.reload();
    });
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(err => console.warn('Service worker non enregistré :', err));
    });
  }
})();

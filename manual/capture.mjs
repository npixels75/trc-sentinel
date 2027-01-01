// Captures d'écran du manuel, prises automatiquement dans Chrome (puppeteer-core).
// Usage : cd manual && npm install && node capture.mjs [--only=nom1,nom2]
// Produit manuel/img/*.jpg et manual/shots.json (repères numérotés, en % de chaque image).
import puppeteer from 'puppeteer-core';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as demo from './demo.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const out = path.join(root, 'manuel/img');
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const ONLY = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',');
const PART = process.argv.find((a) => a.startsWith('--part='))?.slice(7); // sortie partielle d'un groupe
const shotsFile = path.join(here, 'shots.json');

// Sans --only : tout le manuel, en quatre groupes lancés en même temps, puis réunis.
const GROUPS = [
  'pc-accueil,pc-calendrier,pc-rapport,tel-accueil,tel-ajouter,tel-menu,tel-liste,tel-reglages,tel-reglages-2,tel-fichiers,tel-placer,tel-chrono,tel-temps,tel-vehicule-pose,tel-vehicule,tel-equipiers,tel-equipiers-duree,tel-equipiers-carte,tel-maintenance,tel-partager',
  'tel-point-reduit,tel-point-fiche,tel-point-fiche-2,tel-point-fiche-3,tel-photo,tel-annoter,tel-sentier-reduit,tel-sentier-profil,tel-sentier-trace,pc-sentier,tel-ouvrage,tel-ouvrage-2,tel-parking,tel-sentier-public,tel-reglage-public,tel-a-valider,tel-a-valider-fiche',
  'tel-projet,tel-checklist,tel-tournee,tel-dessin-outils,tel-dessin,tel-region,tel-regions-gerer,tel-sentier-pratiques,tel-contour,pc-par-region,tel-fermeture-carte,tel-fermetures-liste,tel-fermeture,tel-secteur-ferme,tel-chasse-equipe,tel-chasse-form,tel-chasse-cadeaux,pc-chasse-etiquettes',
  'tel-fermeture-alerte,tel-alerte,tel-alertes-reglages,tel-notifications,tel-resolu,tel-connexion,tel-apropos,theme-foret,theme-citron,theme-blason,tel-parcours,tel-parcours-fin,tel-equipe,tel-utilisateurs,tel-inviter,tel-invitation,tel-bienvenue,tel-utilisateur,tel-droits,tel-lecture-seule,tel-public-bienvenue,tel-public,tel-public-sentier,tel-public-liste,tel-public-marquer,tel-public-completer,tel-public-suivi,tel-chasse-public,tel-chasse-tresor,tel-chasse-bravo',
];
if (!ONLY) {
  await fs.mkdir(path.join(here, '.tmp'), { recursive: true });
  const parts = GROUPS.map((_, i) => path.join(here, '.tmp', `shots-${i}.json`));
  const codes = await Promise.all(GROUPS.map((g, i) => new Promise((r) =>
    spawn(process.execPath, [fileURLToPath(import.meta.url), `--only=${g}`, `--part=${parts[i]}`], { stdio: 'inherit' }).on('exit', r))));
  if (codes.some(Boolean)) { console.error('Un groupe a échoué : relancer ses captures avec --only.'); process.exit(1); }
  const all = {};
  for (const p of parts) Object.assign(all, JSON.parse(await fs.readFile(p, 'utf8')));
  await fs.writeFile(shotsFile, JSON.stringify(all, null, 1));
  process.exit(0);
}

// Petit serveur local sur l'app. Il joue aussi la base partagée, avec des réponses inventées : rien ne part vers la vraie.
const ALL = ['signaler', 'siens', 'tache', 'controle', 'etat', 'sentiers', 'ouvrages', 'fermetures', 'projets', 'dessins', 'suppr', 'secteurs', 'valider', 'chasse', 'rapport', 'export', 'import', 'inviter', 'retirer'];
const FIELD = ['signaler', 'siens', 'tache', 'controle', 'etat', 'rapport'];
const ADMIN = { role: 'admin', name: 'Claire', regions: [], rights: ALL, suspended: false, lead: true, named: true };
const base = { // nom de la fonction : réponse, ou fonction qui la donne
  my_access: ADMIN, pull_records: [], push_records: [], team_positions: { people: [], mine: null }, share_position: true, stop_position: null,
  reports_waiting: { open: true, list: [] }, report_photo: '', hunts_list: { list: [] }, public_hunts: { v: '0', list: [] }, report_status: [{ id: 'b', state: 'wait' }, { id: 'c', state: 'ok' }, { id: 'd', state: 'fixed' }], public_map: () => ({ v: '1', map: demo.publicMap(profiles) }),
  find_treasure: { ok: true },
};
let profiles = {};
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const server = http.createServer(async (req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const json = (x, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(x)); };
  const fn = p.match(/^\/rest\/v1\/rpc\/(\w+)$/)?.[1];
  if (fn) { const a = base[fn]; if (!(fn in base)) json({ message: 'inconnu' }, 404); else json(typeof a === 'function' ? a() : a); return; }
  if (p === '/rest/v1/members') { json(demo.members); return; }
  if (/^\/(rest|auth|storage|functions)\/v1\//.test(p)) { json({}); return; }
  if (p === '/sw.js') { res.writeHead(404); res.end(); return; } // pas de cache entre deux captures
  if (p === '/annonce.json') { json({}); return; }
  try {
    const file = path.join(root, p.endsWith('/') ? p + 'index.html' : p);
    let data = await fs.readFile(file);
    if (/\.(js|html)$/.test(file)) data = Buffer.from(String(data).replace(/https:\/\/[a-z0-9]+\.supabase\.co/g, APP.slice(0, -1)));
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(data);
  } catch { res.writeHead(404); res.end(); }
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const APP = `http://127.0.0.1:${server.address().port}/`;

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--lang=fr-FR', '--hide-scrollbars'] });
const page = await browser.newPage();
await page.emulateTimezone('Europe/Brussels');
await page.setBypassCSP(true); // les attentes de puppeteer évaluent du code dans la page
page.on('dialog', (d) => d.accept().catch(() => {})); // « Quitter la page ? » pendant une saisie
page.on('pageerror', (e) => console.warn('  [page]', e.message));
if (process.env.DEBUG) page.on('console', (m) => console.log('  [console]', m.text()));
const w = (ms) => new Promise((r) => setTimeout(r, ms));
await fs.mkdir(out, { recursive: true });
const shots = !PART ? JSON.parse(await fs.readFile(shotsFile, 'utf8').catch(() => '{}')) : {};

// Compte fictif connecté (personne sur la carte publique), heure fixe, GPS simulé, vue de la carte.
await page.evaluateOnNewDocument((view, skew) => {
  if (!location.protocol.startsWith('http')) return;
  const Real = Date;
  window.Date = class extends Real {
    constructor(...a) { if (a.length) super(...a); else super(Real.now() + skew); }
    static now() { return Real.now() + skew; }
  };
  localStorage.setItem('jalon.loginAsked', '1');
  if (location.pathname.startsWith('/carte/')) localStorage.removeItem('jalon.session');
  else localStorage.setItem('jalon.session', JSON.stringify({ uid: 'u-moi', email: 'claire@exemple.be', access: 'a', refresh: 'r', expires: Date.now() + 9e9 }));
  navigator.share = async () => {}; // présent sur un téléphone, absent de ce Chrome
  navigator.canShare = () => true;
  if (!sessionStorage.getItem('manual.view')) { localStorage.setItem('jalon.view', JSON.stringify(view)); }
  window.__geo = {
    cbs: [], last: null,
    go(lat, lng, acc = 6, heading = null, speed = 0) {
      const p = { coords: { latitude: lat, longitude: lng, accuracy: acc, heading, speed, altitude: null }, timestamp: Date.now() };
      this.last = p; this.cbs.forEach((f) => f && f(p));
    },
  };
  Object.defineProperty(navigator, 'geolocation', { value: {
    watchPosition(ok) { __geo.cbs.push(ok); if (__geo.last) setTimeout(() => ok(__geo.last), 30); return __geo.cbs.length - 1; },
    clearWatch(i) { __geo.cbs[i] = null; },
    getCurrentPosition(ok) { setTimeout(() => ok(__geo.last || { coords: { latitude: 50.1838, longitude: 5.5745, accuracy: 8 } }), 30); },
  } });
  navigator.vibrate = () => true;
  try { navigator.wakeLock = { request: async () => ({ release: async () => {}, addEventListener() {} }) }; } catch {}
}, demo.CENTER, demo.SKEW);

/* ---------- Aides ---------- */
const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const DESK = { width: 1440, height: 900, deviceScaleFactor: 1.5 };
const idle = () => page.waitForNetworkIdle({ idleTime: 700, timeout: 25000 }).catch(() => {});
// Un rechargement de la page (mise à jour du service worker) peut couper un appel : on réessaie.
const limit = (p, ms) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error('sans réponse')), ms); })]).finally(() => clearTimeout(t)); };
const ev = async (fn, ...a) => {
  for (let i = 0; ; i++) {
    try { return await limit(page.evaluate(fn, ...a), 20000); } catch (e) {
      if (i >= 3 || !/detached Frame|context was destroyed|Cannot find context/.test(e.message)) throw e;
      await w(1200);
      await page.waitForFunction(() => typeof DB !== 'undefined', { timeout: 30000 }).catch(() => {});
    }
  }
};
// Un changement de format (téléphone / ordinateur) recharge la page : on réessaie la navigation.
const go = async () => {
  for (let i = 0; i < 3; i++) {
    try { await page.goto(APP, { waitUntil: 'domcontentloaded' }); return; } catch { await w(800); }
  }
  throw new Error('App injoignable');
};
const click = async (sel) => { await ev((s) => { const e = document.querySelector(s); if (!e) throw new Error('absent : ' + s); e.click(); }, sel); await w(350); };
const clickText = async (sel, text) => { await ev((s, t) => { const e = [...document.querySelectorAll(s)].find((x) => x.textContent.includes(t)); if (!e) throw new Error(`absent : ${s} « ${t} »`); e.click(); }, sel, text); await w(400); };

// Réglages, puis l'une de ses lignes.
const settings = async (row) => {
  await click('#btn-menu');
  await click('#menu [data-act="settings"]');
  if (row) await click(`#modal [data-go="${row}"]`);
};

async function open(vp, { view = demo.CENTER, theme = 'foret' } = {}) {
  // Quitter d'abord la page en cours (une saisie ouverte demande confirmation).
  await page.goto('about:blank').catch(() => {});
  await w(600);
  await page.setViewport(vp);
  await go();
  await page.waitForFunction(() => typeof DB !== 'undefined');
  await ev((v, t) => { sessionStorage.setItem('manual.view', '1'); localStorage.setItem('jalon.view', JSON.stringify(v)); localStorage.setItem('jalon.theme', t); }, view, theme);
  await go();
  await page.waitForFunction(() => document.querySelector('.leaflet-tile-loaded') && typeof DB !== 'undefined', { timeout: 30000 });
  await idle();
  await page.waitForFunction(() => Sync.status().state === 'ok' && !Sync.status().pending, { timeout: 20000 });
  await quiet();
  await w(500);
}
// Attend que les messages de passage aient disparu.
const quiet = () => page.waitForFunction(() => !document.querySelector('#toasts').textContent.trim(), { timeout: 12000 }).catch(() => {});

// La carte publique, sans compte. hash : lien vers un sentier.
let visits = 0; // change l'adresse : la page se recharge même quand seul le # diffère
async function openPublic({ hash = '', first = false, region = '', clear = true } = {}) {
  await page.setViewport(PHONE);
  await page.goto(`${APP}carte/`, { waitUntil: 'domcontentloaded' });
  await ev(async (first, region, clear) => {
    localStorage.setItem('vigitrail.mode', first ? '' : 'public');
    localStorage.setItem('vigitrail.region', region);
    for (const k of ['publicMap', 'publicHunts', 'myFinds', ...(clear ? ['myReports'] : [])]) await DB.setMeta(k, { value: null });
  }, first, region, clear);
  await page.goto(`${APP}carte/?n=${++visits}${hash}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('.leaflet-tile-loaded') && document.querySelector('#sidebar .pub-item'), { timeout: 30000 });
  await Promise.race([idle(), w(6000)]);
  await quiet();
  await w(600);
}

// Repères : sélecteur CSS (premier élément visible), ou [sélecteur, texte contenu].
async function rects(marks) {
  return ev((marks) => marks.map((m) => {
    const [sel, text] = Array.isArray(m) ? m : [m];
    const el = [...document.querySelectorAll(sel)].find((e) => {
      const r = e.getBoundingClientRect();
      return r.width && r.height && (!text || e.textContent.includes(text));
    });
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  }), marks);
}
async function shot(name, marks = [], clip = null) {
  if (ONLY && !ONLY.includes(name)) return;
  await w(300);
  const vp = page.viewport();
  const box = clip || { x: 0, y: 0, width: vp.width, height: vp.height };
  const rs = await rects(marks);
  rs.forEach((r, i) => { if (!r) console.warn(`  ! ${name} : repère ${i + 1} introuvable (${marks[i]})`); });
  await page.screenshot({ path: path.join(out, `${name}.jpg`), type: 'jpeg', quality: 84, clip: box });
  shots[name] = {
    ratio: box.width / box.height,
    marks: rs.map((r) => r && {
      x: ((r.x - box.x) / box.width) * 100, y: ((r.y - box.y) / box.height) * 100,
      w: (r.w / box.width) * 100, h: (r.h / box.height) * 100,
    }),
  };
  console.log('✓', name);
}
const want = (...names) => !ONLY || names.some((n) => ONLY.includes(n));

/* ---------- Données d'exemple ---------- */
await page.setViewport(PHONE);
await go();
await page.waitForFunction(() => typeof DB !== 'undefined', { timeout: 30000 });
await w(1500);
await ev(async (d) => {
  // Photo d'exemple dessinée : sous-bois et tronc couché.
  const draw = (kind) => {
    const c = document.createElement('canvas'); c.width = 1200; c.height = 900;
    const g = c.getContext('2d');
    let s = kind === 'gue' ? 11 : 5; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const sky = g.createLinearGradient(0, 0, 0, 900); sky.addColorStop(0, '#cfe3d6'); sky.addColorStop(.55, '#6f8f62'); sky.addColorStop(1, '#3d4f2c');
    g.fillStyle = sky; g.fillRect(0, 0, 1200, 900);
    for (let i = 0; i < 26; i++) { const x = r() * 1200, wd = 18 + r() * 40; g.fillStyle = `rgba(${40 + r() * 30},${45 + r() * 30},${30 + r() * 20},${.5 + r() * .4})`; g.fillRect(x, 0, wd, 620 + r() * 120); }
    for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(${60 + r() * 80},${90 + r() * 70},${40 + r() * 40},.55)`; g.beginPath(); g.arc(r() * 1200, r() * 520, 8 + r() * 26, 0, 7); g.fill(); }
    const ground = g.createLinearGradient(0, 600, 0, 900); ground.addColorStop(0, '#6b5a3c'); ground.addColorStop(1, '#3f3322');
    g.fillStyle = ground; g.beginPath(); g.moveTo(0, 640); g.quadraticCurveTo(600, 560, 1200, 650); g.lineTo(1200, 900); g.lineTo(0, 900); g.fill();
    g.fillStyle = '#a58c62'; g.beginPath(); g.moveTo(420, 900); g.quadraticCurveTo(600, 700, 640, 600); g.lineTo(700, 600); g.quadraticCurveTo(720, 720, 860, 900); g.fill();
    if (kind === 'gue') { g.fillStyle = 'rgba(120,160,190,.75)'; g.beginPath(); g.ellipse(640, 760, 330, 70, 0, 0, 7); g.fill(); }
    else {
      g.save(); g.translate(600, 700); g.rotate(-0.16);
      const bark = g.createLinearGradient(0, -50, 0, 50); bark.addColorStop(0, '#8d8a80'); bark.addColorStop(.5, '#6e6a60'); bark.addColorStop(1, '#4a463e');
      g.fillStyle = bark; g.fillRect(-620, -48, 1240, 96); g.fillStyle = '#c9b48a'; g.beginPath(); g.ellipse(620, 0, 22, 48, 0, 0, 7); g.fill(); g.restore();
    }
    return new Promise((res) => c.toBlob(res, 'image/jpeg', .86));
  };
  const now = Date.now();
  const arbre = await draw('arbre'), gue = await draw('gue');
  await DB.bulkPut('trails', d.trails);
  await DB.bulkPut('points', d.points.map((p) => p.id === 'p-photo' ? { ...p, photoIds: ['ph-gue'] } : p));
  await DB.bulkPut('structures', d.structures);
  await DB.bulkPut('shapes', d.shapes);
  await DB.bulkPut('projects', d.projects);
  await DB.bulkPut('checklists', d.checklists);
  await DB.bulkPut('rounds', d.rounds);
  await DB.bulkPut('regions', d.regions);
  await DB.bulkPut('closures', d.closures);
  await DB.setMeta('sync', { linked: true, rev: 1, v: 3, uid: 'u-moi' }); // appareil relié au compte fictif
  await DB.bulkPut('photos', [
    { id: 'ph-arbre', pointId: 'p-arbre', blob: arbre, created: now, updated: now,
      marks: { w: 1200, h: 900, items: [{ t: 'arrow', c: '#ffd60a', p: [250, 330, 470, 610] }, { t: 'circle', c: '#e11d2e', p: [760, 560, 1160, 820] }, { t: 'text', c: '#ffffff', p: [220, 270], s: 'Hêtre à tronçonner' }] } },
    { id: 'ph-gue', pointId: 'p-photo', blob: gue, created: now, updated: now },
  ]);
}, { trails: demo.trails, points: demo.points, structures: demo.structures, shapes: demo.shapes, projects: demo.projects, checklists: demo.checklists, rounds: demo.rounds, regions: demo.regions, closures: demo.closures });

base.report_photo = await ev(async () => { const b = (await DB.get('photos', 'ph-arbre')).blob, u = new Uint8Array(await b.arrayBuffer()); let t = ''; u.forEach((x) => { t += String.fromCharCode(x); }); return btoa(t); });

/* =================== Ordinateur =================== */
if (want('pc-accueil', 'pc-calendrier', 'pc-rapport')) {
  await open(DESK);
  await shot('pc-accueil', ['.brandbar', '.sidebar', '#btn-menu', '.leaflet-control-layers', '.dock']);
  // Calendrier : faire défiler la colonne de gauche
  await ev(() => document.querySelector('.cal, .calendar, [class*="cal"]')?.scrollIntoView({ block: 'center' }));
  await w(400);
  await shot('pc-calendrier', [], { x: 0, y: 0, width: 420, height: 900 });
}

/* =================== Téléphone =================== */
if (want('tel-accueil', 'tel-ajouter', 'tel-menu', 'tel-liste')) {
  await open(PHONE);
  await shot('tel-accueil', ['#btn-about', '#btn-sync-now', '#btn-sync', '#btn-menu', '.leaflet-control-layers', '.leaflet-control-zoom', '#btn-list', '#btn-add', '#btn-locate']);
  await click('#btn-add');
  await shot('tel-ajouter', ['#btn-add-point', '#btn-draw', '#btn-record', '#btn-shape', '#btn-car']);
  if (want('tel-menu')) {
    base.reports_waiting = { open: true, list: demo.reports };
    await open(PHONE);
    await click('#btn-menu');
    await shot('tel-menu', ['reports', 'crew', 'report', 'regions', 'hunt', 'files', 'settings', 'public', 'share', 'manual'].map((a) => `#menu [data-act="${a}"]`));
    base.reports_waiting = { open: true, list: [] };
  }
  await open(PHONE);
  await click('#btn-list');
  await shot('tel-liste', ['.stat', '#chart', '#calendar']);
}

if (want('tel-reglages', 'tel-reglages-2', 'tel-fichiers')) {
  await open(PHONE);
  await settings();
  await shot('tel-reglages', ['#modal [data-go="account"]', '#modal [data-go="users"]', '#modal #theme-row', '#modal [data-go="near"]', '#modal [data-go="push"]']);
  await ev(() => document.querySelector('#modal [data-go="wipe"]').scrollIntoView({ block: 'end' }));
  await shot('tel-reglages-2', ['storage', 'public', 'pause', 'about', 'wipe'].map((a) => `#modal [data-go="${a}"]`));
  await open(PHONE);
  await click('#btn-menu');
  await click('#menu [data-act="files"]');
  await shot('tel-fichiers', ['#modal [data-go="import"]', '#modal [data-go="json"]', '#modal [data-go="gpx"]', '#modal [data-go="ics"]']);
}

/* ---------- Ouvrir un élément depuis la liste ---------- */
async function openItem(tab, id, phone = true) {
  if (phone && await ev(() => !document.querySelector('#sidebar').classList.contains('open'))) await click('#btn-list');
  await click(`.tab[data-tab="${tab}"]`);
  await click(`#list .item[data-id="${id}"]`);
  await page.waitForFunction(() => !document.querySelector('#panel').hidden);
  await idle();
  await w(600);
}
const snap = async (act) => { await click(`#panel [data-act="${act}"]`); await w(500); await idle(); };
const grab = async () => { await click('#panel .panel-grab'); await w(500); };
const modalOk = async () => { if (await ev(() => !document.querySelector('#modal').hidden)) { await click('#modal .modal-actions .primary'); await w(400); } };

/* ---------- Points ---------- */
if (want('tel-placer')) {
  await open(PHONE);
  await click('#btn-add');
  await click('#btn-add-point');
  await shot('tel-placer', ['#modebar']);
}
if (want('tel-point-reduit', 'tel-point-fiche', 'tel-point-fiche-2', 'tel-point-fiche-3', 'tel-photo', 'tel-annoter')) {
  await open(PHONE);
  await openItem('points', 'p-arbre');
  await shot('tel-point-reduit', ['#panel .panel-grab', '#panel .panel-head', '#panel .panel-peek', '[data-act="snap-full"]']);
  await snap('snap-full');
  await shot('tel-point-fiche', [['#panel .field', 'Type'], ['#panel .field', 'Titre'], ['#panel .field', 'Catégorie'], ['#panel .field', 'Priorité']]);
  await ev(() => [...document.querySelectorAll('#panel .field')].find((f) => f.textContent.includes('Date prévue'))?.scrollIntoView({ block: 'start' }));
  await w(400);
  await shot('tel-point-fiche-2', [['#panel .field', 'Date prévue'], ['#panel .field', 'Statut'], ['#panel .insp-head', 'Heures'], '#panel [data-act="save"]']);
  await ev(() => [...document.querySelectorAll('#panel .field')].find((f) => f.textContent.includes('Photos avant'))?.scrollIntoView({ block: 'start' }));
  await w(400);
  await shot('tel-point-fiche-3', [['#panel .field', 'Photos avant'], ['#panel .field', 'Photos après'], '#panel [data-act="rec-voice"]']);
  await click('#panel img[data-act="view"]');
  await w(800);
  await shot('tel-photo', ['[data-an="leave"]', '[data-an="show"]', '[data-an="edit"]']);
  await click('[data-an="edit"]');
  await w(600);
  await shot('tel-annoter', ['.an-tools [data-tool="arrow"]', '.an-tools .dot', '[data-an="undo"]', '[data-an="done"]']);
}

/* ---------- Sentiers ---------- */
if (want('tel-sentier-reduit', 'tel-sentier-profil', 'tel-sentier-trace')) {
  await open(PHONE, { view: { lat: 50.1855, lng: 5.5776, z: 15 } });
  await openItem('trails', 't-cretes');
  await page.waitForFunction(() => !document.querySelector('#panel')?.textContent.includes('Calcul du profil'), { timeout: 30000 }).catch(() => {});
  await shot('tel-sentier-reduit', ['.way-end.start', '[data-act="edit-geom"]', '[data-act="reverse"]', '[data-act="snap-profile"]', '[data-act="snap-full"]']);
  await snap('snap-profile');
  await w(800);
  await shot('tel-sentier-profil', ['#panel .profile-plot', '#panel .profile-read, #panel .chart-head']);
  await grab(); await grab(); // haute, puis réduite
  await snap('edit-geom');
  await w(700);
  await shot('tel-sentier-trace', ['#modebar', ['#modebar button', 'Prolonger'], ['#modebar button', 'Simplifier'], ['#modebar button', 'Valider']]);
}
if (want('pc-sentier')) {
  await open(DESK, { view: { lat: 50.1852, lng: 5.5745, z: 15 } });
  await openItem('trails', 't-cretes', false);
  await page.waitForFunction(() => !document.querySelector('#panel')?.textContent.includes('Calcul du profil'), { timeout: 30000 }).catch(() => {});
  await w(800);
  await shot('pc-sentier', ['#panel .panel-head', ['#panel .field', 'Type'], ['#panel .field', 'Difficulté'], ['#panel .field', 'Sens']]);
}

/* ---------- Ouvrages ---------- */
if (want('tel-ouvrage', 'tel-ouvrage-2')) {
  await open(PHONE);
  await openItem('structures', 's-passerelle');
  await snap('snap-full');
  await shot('tel-ouvrage', [['#panel .field', "Type d'ouvrage"], ['#panel .field', 'État'], '#panel .insp-box']);
  await ev(() => document.querySelector('#panel .insp-box')?.scrollIntoView({ block: 'start' }));
  await w(400);
  await shot('tel-ouvrage-2', ['#panel .insp-head .due', '#panel #f-sint', '#panel [data-act="add-insp"]', '#panel [data-act="make-task"]', '#panel .insp-list']);
}

if (want('tel-parking')) {
  await open(PHONE, { view: { lat: 50.1824, lng: 5.5648, z: 16 } });
  const [x, y] = await ev(() => { const r = [...document.querySelectorAll('.pin.square')].find((e) => e.getAttribute('style').includes('#1d5fbf')).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
  await page.touchscreen.tap(x, y);
  await w(900); await idle();
  await shot('tel-parking', ['.park-bubble .guide-links', '.park-bubble [data-act="bubble-details"]', '.park-bubble .leaflet-popup-close-button']);
}

/* ---------- Projets et checklists ---------- */
if (want('tel-projet')) {
  await open(PHONE);
  await openItem('projects', 'pr-printemps');
  await snap('snap-full').catch(() => {});
  await shot('tel-projet', []);
}
if (want('tel-checklist', 'tel-tournee')) {
  await open(PHONE);
  await openItem('checklists', 'c-mensuelle');
  await snap('snap-full').catch(() => {});
  await shot('tel-checklist', ['#panel [data-act="start-round"]']);
  await click('#panel [data-act="start-round"]');
  await w(600);
  await shot('tel-tournee', ['#panel .check', '#panel [data-act="round-report"]', '#panel [data-act="round-finish"]']);
}

/* ---------- Dessins ---------- */
if (want('tel-dessin-outils', 'tel-dessin')) {
  await open(PHONE);
  await click('#btn-add');
  await click('#btn-shape');
  await shot('tel-dessin-outils', ['#modebar']);
  await open(PHONE);
  await openItem('shapes', 'sh-coupe');
  await snap('snap-full').catch(() => {});
  await shot('tel-dessin', []);
}

/* ---------- Régions ---------- */
if (want('tel-region', 'tel-regions-gerer', 'tel-sentier-pratiques')) {
  await open(PHONE);
  await click('#btn-list');
  await click('#btn-region');
  await shot('tel-region', ['#modal .region-list [data-region=""]', '#modal .region-list [data-region="rg-ourthe"]', '#modal .region-list [data-region="sc-nord"]', ['#modal .modal-actions button', 'Gérer']]);
  await clickText('#modal .modal-actions button', 'Gérer');
  await w(400);
  await shot('tel-regions-gerer', ['#modal .region-admin [data-ract="sector"]', '#modal .region-admin [data-ract="reopen"]', '#modal .region-admin [data-ract="outline"]', '#modal .region-admin [data-ract="delete"]', ['#modal .modal-actions button', 'Région']]);
  await click('#modal .modal-actions .primary');
  await openItem('trails', 't-cretes');
  await snap('snap-full');
  await ev(() => [...document.querySelectorAll('#panel .field')].find((f) => f.textContent.includes('Pratiques'))?.scrollIntoView({ block: 'start' }));
  await w(400);
  await shot('tel-sentier-pratiques', [['#panel .field', 'Pratiques'], ['#panel .field', 'Niveau technique'], ['#panel .field', 'Niveau physique'], ['#panel .field', 'Région ou secteur']]);
}
if (want('tel-contour')) {
  await open(PHONE);
  await click('#btn-menu');
  await click('#menu [data-act="regions"]');
  await click('#modal .region-admin [data-ract="outline"][data-id="sc-nord"]');
  await w(900); await idle();
  for (const [x, y] of [[95, 250], [300, 225], [330, 470], [120, 520]]) { await page.mouse.click(x, y); await w(250); }
  await shot('tel-contour', ['#modebar b', ['#modebar button', 'Retirer'], ['#modebar button', 'Terminer']]);
}
if (want('pc-par-region')) {
  await open(DESK);
  await ev(() => { document.querySelector('#more-stats').open = true; document.querySelector('#region-stats').scrollIntoView({ block: 'center' }); });
  await w(500);
  await shot('pc-par-region', ['#region-stats .rs-row[data-region="rg-ourthe"]', '#region-stats .rs-row[data-region="sc-nord"]', '#region-stats .rs-figs .alert'], { x: 0, y: 0, width: 420, height: 900 });
}

/* ---------- Fermetures ---------- */
if (want('tel-fermeture-carte', 'tel-fermetures-liste', 'tel-fermeture')) {
  await open(PHONE, { view: { lat: 50.1893, lng: 5.5718, z: 15 } });
  await shot('tel-fermeture-carte', ['path[stroke-dasharray="3 9"]', '.closure-label']);
  await click('#btn-list');
  await click('.tab[data-tab="closures"]');
  await ev(() => document.querySelector('.tabs').scrollIntoView({ block: 'start' }));
  await w(400);
  await shot('tel-fermetures-liste', ['#btn-add-closure', '#f-closure-state', '#list .item[data-id="f-battue"] .badge', '#list .item[data-id="f-trail"] .badge']);
  await click('#list .item[data-id="f-battue"]');
  await page.waitForFunction(() => !document.querySelector('#panel').hidden);
  await w(700);
  await shot('tel-fermeture', [['#panel .field', 'Motif'], ['#panel .field', 'Alerte à l'], ['#panel .field', 'Période'], ['#panel .field', 'Secteurs ou régions'], ['#panel .field', 'Sentiers fermés']]);
}
if (want('tel-secteur-ferme')) {
  await open(PHONE, { view: { lat: 50.1905, lng: 5.5730, z: 15 } });
  await ev(() => localStorage.setItem('jalon.region', 'rg-plateau'));
  await go();
  await page.waitForFunction(() => document.querySelector('.leaflet-tile-loaded') && document.querySelector('.rg-name'), { timeout: 30000 });
  await idle(); await w(600);
  await shot('tel-secteur-ferme', ['.rg-name', ['.closure-label', 'Hauts plateaux'], 'path[stroke-dasharray="3 9"]'], { x: 0, y: 0, width: 390, height: 560 });
  await ev(() => localStorage.removeItem('jalon.region'));
}
if (want('tel-fermeture-alerte')) {
  const c = demo.trails.find((x) => x.id === 't-fagnes').coords, m = c[Math.round(c.length * 0.45)];
  await open(PHONE, { view: { lat: m[0] - 0.0006, lng: m[1], z: 16 } });
  await ev(() => localStorage.removeItem('jalon.near'));
  await ev(([la, ln]) => __geo.go(la - 0.0007, ln, 6, 0, 1.2), m);
  await click('#btn-locate');
  await w(1200); await idle();
  await shot('tel-fermeture-alerte', ['#nearbar .nb-txt', '#nearbar [data-near="open"]', 'path[stroke-dasharray="3 9"]'], { x: 0, y: 0, width: 390, height: 520 });
}

/* ---------- Alertes de proximité ---------- */
if (want('tel-alerte', 'tel-alertes-reglages')) {
  const p = demo.points.find((x) => x.id === 'p-arbre');
  await open(PHONE, { view: { lat: p.lat - 0.0004, lng: p.lng, z: 17 } });
  await ev(() => localStorage.removeItem('jalon.near'));
  await ev(([la, ln]) => __geo.go(la - 0.0004, ln, 6, 15, 1.2), [p.lat, p.lng]);
  await click('#btn-locate');
  await w(500);
  await ev(([la, ln]) => __geo.go(la - 0.00016, ln - 0.00002, 6, 10, 1.2), [p.lat, p.lng]);
  await w(800); await idle();
  await page.waitForFunction(() => !document.querySelector('#toasts').textContent.trim(), { timeout: 8000 }).catch(() => {});
  await shot('tel-alerte', ['#nearbar .nb-txt', '#nearbar [data-near="open"]', '#nearbar [data-near="hide"]', '.near-pulse']);
  await settings('near');
  await shot('tel-alertes-reglages', ['#modal #n-on', '#modal #n-radius', ['#modal .field', 'Prévenir pour'], '#modal #n-sound']);
}

/* ---------- Notifications push (session simulée) ---------- */
if (want('tel-notifications')) {
  await open(PHONE);
  await ev(() => { Push.blocker = () => ''; });
  await settings('push');
  await w(300);
  await shot('tel-notifications', ['#modal label.check:has(#p-on)', ['#modal .field', 'Me prévenir'], ['#modal .modal-actions button', 'Enregistrer']]);
}

/* ---------- Avis : problème résolu sur un autre compte ---------- */
if (want('tel-resolu')) {
  await open(PHONE);
  // Simule ce que la synchronisation transmet quand Marc passe le problème à « Terminé ».
  await ev(async () => {
    const o = await DB.get('points', 'p-erosion');
    await DB.put('points', { ...o, status: 'termine' });
    new BroadcastChannel('vigitrail').postMessage([{ store: 'points', id: 'p-erosion', by: 'u-marc', prev: o.status, same: false, deleted: false }]);
  });
  await w(800);
  await shot('tel-resolu', ['#donebar .nb-txt', '#donebar [data-done="open"]', '#donebar [data-done="hide"]'], { x: 0, y: 0, width: 390, height: 420 });
  await ev(async () => { const o = await DB.get('points', 'p-erosion'); await DB.put('points', { ...o, status: 'en_cours' }); });
}

/* ---------- Équipe : compte et réponses du serveur simulés, personnes fictives ---------- */
const TEAM = ['tel-equipe', 'tel-utilisateurs', 'tel-inviter', 'tel-invitation', 'tel-bienvenue', 'tel-utilisateur', 'tel-droits', 'tel-lecture-seule'];
if (want(...TEAM)) {
  const now = Date.now() + demo.SKEW, day = 86400000;
  const u = (id, name, role, regions, by, ago, more = {}) => ({ id, name, email: `${name.toLowerCase()}@exemple.be`, role, regions, by, created: now - ago * day, suspended: false, suspendable: role !== 'admin', ...more });
  const users = [u('u-moi', 'Claire', 'admin', [], '', 90, { lead: true }), u('u-marc', 'Marc', 'gestionnaire', ['rg-ourthe'], 'Claire', 40),
    u('u-nadia', 'Nadia', 'equipier', ['rg-ourthe'], 'Marc', 21), u('u-tom', 'Tom', 'equipier', ['rg-plateau'], 'Claire', 12, { suspended: true })];
  const invites = [{ id: 'i-sofia', name: 'Sofia', email: 'sofia@exemple.be', role: 'equipier', regions: ['rg-ourthe', 'rg-plateau'], by: 'Marc', created: now, expires: now + 20 * 3600000 }];
  Object.assign(base, { team_list: { users, invites }, team_invite: { token: '3f9c'.repeat(16) }, team_rights: { gestionnaire: ALL, equipier: FIELD } });
  const top = () => ev(() => { document.activeElement?.blur(); const c = document.querySelector('#modal .modal-card'); if (c) c.scrollTop = 0; });
  const start = async (row) => { await open(PHONE); await settings(row); await w(500); await top(); };

  if (want('tel-equipe')) {
    await start();
    await ev(() => document.querySelector('#modal [data-go="users"]').scrollIntoView({ block: 'center' }));
    await shot('tel-equipe', ['#modal [data-go="users"]', '#modal [data-go="invite"]', '#modal [data-go="roles"]']);
  }
  if (want('tel-utilisateurs', 'tel-utilisateur')) {
    await start('users');
    await shot('tel-utilisateurs', ['#u-chips', '#u-region', ['#u-list .user-row', 'Marc'], ['#u-list .user-row', 'Sofia'], '#modal .user-add']);
    await clickText('#u-list .user-row', 'Nadia');
    await top();
    await shot('tel-utilisateur', ['#modal #i-name', '#modal #g-role', '#modal #g-regions', '#modal [data-pick="reset"]', '#modal [data-pick="suspend"]', '#modal [data-pick="delete"]']);
  }
  if (want('tel-inviter', 'tel-invitation')) {
    await start('invite');
    await ev(() => { document.querySelector('#i-name').value = 'Sofia'; document.querySelector('#i-mail').value = 'sofia@exemple.be'; document.querySelector('#g-regions input').checked = true; });
    await shot('tel-inviter', ['#modal #i-name', '#modal #i-mail', '#modal #g-role', '#modal #g-regions', '#modal .modal-actions .primary']);
    await click('#modal .modal-actions .primary');
    await w(400);
    await ev(() => { const k = document.querySelector('#k-url'); k.value = k.value.replace(location.origin, 'https://app.vigitrail.app'); });
    await top();
    await shot('tel-invitation', ['#k-url', '#k-copy', '#k-share']);
  }
  if (want('tel-droits')) {
    await start('roles');
    await clickText('#r-tabs button', 'Équipier');
    await top();
    await shot('tel-droits', ['#r-tabs', '#r-body .check-list', '#modal .modal-actions .primary']);
  }
  if (want('tel-bienvenue')) {
    await open(PHONE);
    await ev(() => { Sync.account = async () => ({ kind: 'invite', name: 'Sofia', by: 'Marc', email: 'sofia@exemple.be' }); history.replaceState(null, '', `#invitation=${'3f9c'.repeat(16)}`); Team.openInvitation(async () => {}); });
    await w(700);
    await top();
    await shot('tel-bienvenue', ['#modal #n-mail', '#modal #n-pass', '#modal #n-pass2', '#modal .modal-actions .primary']);
  }
  if (want('tel-lecture-seule')) {
    base.my_access = { role: 'equipier', name: 'Claire', regions: ['rg-ourthe'], rights: FIELD, suspended: false };
    await open(PHONE);
    await ev(() => { Sync.author = () => false; });
    await openItem('points', 'p-arbre');
    await snap('snap-full');
    await shot('tel-lecture-seule', ['#panel .lock-note', ['#panel .field', 'Type']]);
    base.my_access = ADMIN;
  }
}

/* ---------- Compte, À propos, thèmes ---------- */
if (want('tel-connexion', 'tel-apropos')) {
  await open(PHONE);
  await page.goto('about:blank');
  await page.goto(`${APP}carte/`);
  await w(800);
  await click('#btn-menu');
  await shot('tel-connexion', ['#menu [data-act="team"]'], { x: 0, y: 0, width: 390, height: 560 });
  await open(PHONE);
  await ev(() => { window.matchMedia = ((m) => (q) => q.includes('reduced-motion') ? { matches: true, addEventListener() {}, removeEventListener() {} } : m(q))(window.matchMedia.bind(window)); });
  await click('#btn-about');
  await shot('tel-apropos', []);
}
for (const theme of ['foret', 'citron', 'blason']) {
  if (!want(`theme-${theme}`)) continue;
  await open(PHONE, { theme });
  await openItem('points', 'p-erosion');
  await snap('snap-full');
  await shot(`theme-${theme}`, [], { x: 0, y: 0, width: 390, height: 640 });
}

/* ---------- Rapport (ordinateur) ---------- */
if (want('pc-rapport')) {
  await open(DESK);
  await click('#btn-menu');
  await click('#menu [data-act="report"]');
  await modalOk();
  await page.waitForFunction(() => !document.querySelector('#report').hidden, { timeout: 30000 }); // un rapport en échec arrête tout, au lieu de photographier la carte
  await w(1500); await idle();
  await shot('pc-rapport', []);
}

/* ---------- Chrono et heures ---------- */
if (want('tel-chrono', 'tel-temps')) {
  await open(PHONE);
  await openItem('points', 'p-balisage');
  await snap('snap-full');
  await ev(async () => {
    await Chrono.start('p-balisage');
    await DB.setMeta('chrono', { value: { ...(await DB.meta('chrono')).value, started: Date.now() - 83 * 60000, since: Date.now() - 83 * 60000 } });
    await Chrono.load();
    document.querySelector('#panel .insp-box').scrollIntoView({ block: 'center' });
  });
  await w(600);
  await quiet();
  await snap('close').catch(() => {});
  await openItem('points', 'p-balisage');
  await shot('tel-chrono', ['#chronobar .tb-info', '#chronobar [data-chrono="pause"]', '#chronobar [data-chrono="stop"]']);
  await click('#chronobar [data-chrono="stop"]');
  await ev(() => { document.querySelector('#modal [data-crew="2"]').click(); document.activeElement?.blur(); document.querySelector('#modal .modal-card').scrollTop = 0; });
  await shot('tel-temps', ['#t-hours', '#modal .check-list', '#t-who', '#modal .ch-sum', '#modal .modal-actions .primary']);
  await ev(() => DB.setMeta('chrono', { value: null }));
}

/* ---------- Mon véhicule ---------- */
if (want('tel-vehicule-pose', 'tel-vehicule')) {
  const s = demo.structures.find((x) => x.kind === 'parking');
  await open(PHONE, { view: { lat: s.lat, lng: s.lng, z: 16 } });
  await ev(([la, ln]) => __geo.go(la + 0.0003, ln + 0.0004, 5), [s.lat, s.lng]);
  await click('#btn-add');
  await click('#btn-car');
  await w(1500); await idle(); await quiet();
  await shot('tel-vehicule-pose', ['.car-pin', '#carcard .car-row', '#carcard .car-life', '#carcard .car-priv']);
  await click('#carcard [data-car="close"]');
  const t = demo.trails.find((x) => x.id === 't-ourthe').coords, me = t[Math.round(t.length * 0.5)];
  await ev(([la, ln]) => __geo.go(la, ln, 6), me);
  await ev(async () => { const c = (await DB.meta('car')).value; await DB.setMeta('car', { value: { ...c, at: Date.now() - 3.2 * 3600e3, until: Date.now() + 20.8 * 3600e3, note: 'Au fond du parking, près du panneau' } }); await Car.load(); });
  await click('.car-btn');
  await w(1200); await idle(); await quiet();
  await shot('tel-vehicule', ['.car-btn', '#carcard .car-dist', '#carcard .guide-links', '#carcard .car-row', '#carcard .car-done']);
  await ev(async () => { await DB.setMeta('car', { value: null }); });
}

/* ---------- Équipiers ---------- */
if (want('tel-equipiers', 'tel-equipiers-duree', 'tel-equipiers-carte')) {
  base.team_positions = { people: demo.crew, mine: null };
  await open(PHONE, { view: { lat: 50.1815, lng: 5.5755, z: 15 } });
  await ev(() => __geo.go(50.1822, 5.5741, 7));
  await click('#btn-locate');
  await w(1200); await idle(); await quiet();
  await click('#btn-menu');
  await click('#menu [data-act="crew"]');
  await w(600);
  await shot('tel-equipiers', ['#eq-box .eq-go', '#eq-box .eq-row', '#eq-box .eq-row.old']);
  await click('#eq-box [data-eq="share"]');
  await ev(() => document.activeElement?.blur());
  await shot('tel-equipiers-duree', ['#modal .check-list', '#modal .eq-who', '#modal .modal-actions .primary']);
  await click('#modal .modal-actions .primary');
  await w(1500);
  await ev(() => __geo.go(50.1822, 5.5741, 6));
  await page.waitForFunction(() => /Partagée/.test(document.querySelector('#sharebar').textContent), { timeout: 40000 });
  await quiet();
  await ev(() => [...document.querySelectorAll('.eq-pin')].find((x) => /NA/.test(x.textContent)).click());
  await w(900);
  await shot('tel-equipiers-carte', ['#sharebar', '.eq-pin:not(.old)', '.eq-pin.old', '.eq-bubble']);
  await ev(() => DB.setMeta('partage', { value: null }));
  base.team_positions = { people: [], mine: null };
}

/* ---------- Carte publique : réglages de l'équipe, signalements ---------- */
if (want('tel-sentier-public', 'tel-reglage-public')) {
  await open(PHONE);
  await openItem('trails', 't-cretes');
  await snap('snap-full');
  await ev(() => document.querySelector('#panel [data-public]').closest('.field').scrollIntoView({ block: 'center' }));
  await shot('tel-sentier-public', ['#panel .switch-row', '#panel .pub-link']);
  await open(PHONE);
  await settings('public');
  await ev(() => { document.querySelector('#modal [data-region="rg-ourthe"]').open = true; document.querySelector('#modal .modal-card').scrollTop = 0; });
  await shot('tel-reglage-public', ['#pub-count', '#modal [data-every="on"]', '#modal [data-region="rg-ourthe"] .switch-row.all', ['#modal .pub-region .switch-row', 'Crêtes'], '#modal .modal-actions .primary']);
}
if (want('tel-a-valider', 'tel-a-valider-fiche')) {
  base.reports_waiting = { open: true, list: demo.reports };
  await open(PHONE);
  await click('#btn-menu');
  await click('#menu [data-act="reports"]');
  await w(500);
  await shot('tel-a-valider', [['#modal .go-row', 'Arbre'], ['#modal .go-row', 'Balisage'], '#modal .switch-row']);
  await clickText('#modal .go-row', 'Arbre');
  await page.waitForFunction(() => document.querySelector('#rep-photos img')?.complete, { timeout: 15000 });
  await w(400);
  await ev(() => { document.activeElement?.blur(); document.querySelector('#modal .modal-card').scrollTop = 0; });
  await w(900);
  await shot('tel-a-valider-fiche', ['#rep-photos', '#modal [data-go="ok"]', '#modal [data-go="map"]', '#modal [data-go="no"]']);
  base.reports_waiting = { open: true, list: [] };
}

/* ---------- Chasse aux trésors, côté équipe ---------- */
if (want('tel-chasse-equipe', 'tel-chasse-form', 'tel-chasse-cadeaux', 'pc-chasse-etiquettes')) {
  const team = async (vp, hunt) => {
    base.hunts_list = { list: [hunt] };
    await open(vp);
    await click('#btn-menu');
    await click('#menu [data-act="hunt"]');
    await w(700);
    await ev(() => document.activeElement?.blur());
  };
  if (want('tel-chasse-equipe', 'tel-chasse-form')) {
    await team(PHONE, demo.hunt);
    await shot('tel-chasse-equipe', ['#modal .switch-row', '#modal [data-go="form"]', '#modal [data-go="list"]', '#modal [data-go="track"]', '#modal [data-go="print"]']);
    await click('#modal [data-go="form"]');
    await w(400);
    await ev(() => { document.activeElement?.blur(); document.querySelector('#modal .modal-card').scrollTop = 0; });
    await shot('tel-chasse-form', ['#h-name', '#modal .check-list', '#h-region', '#h-start', '#h-stop']);
  }
  if (want('tel-chasse-cadeaux', 'pc-chasse-etiquettes')) {
    await team(PHONE, demo.huntQR);
    await click('#modal [data-go="list"]');
    await w(400);
    await ev(() => { document.activeElement?.blur(); document.querySelector('#modal .modal-card').scrollTop = 0; });
    await shot('tel-chasse-cadeaux', ['#modal [data-go="scan"]', '#modal [data-go="gifts"]', '#modal .go-group .go-row']);
    await team(DESK, demo.huntQR);
    await click('#modal [data-go="print"]');
    await w(1200);
    await shot('pc-chasse-etiquettes', []);
  }
  base.hunts_list = { list: [] };
}

/* ---------- Maintenance, partage de l'app ---------- */
if (want('tel-maintenance', 'tel-partager')) {
  await open(PHONE);
  await settings('pause');
  await ev(() => {
    const set = (id, v) => { document.querySelector(id).value = v; }, d = new Date(Date.now() + 864e5).toLocaleDateString('sv-SE');
    set('#p-from', d); set('#p-fromt', '19:00'); set('#p-to', d); set('#p-tot', '20:00'); set('#p-msg', 'mise à jour de VigiTrail');
    document.activeElement?.blur();
  });
  await shot('tel-maintenance', ['#p-from', '#p-to', '#p-msg', '#modal .modal-actions .primary']);
  await open(PHONE);
  await click('#btn-menu');
  await click('#menu [data-act="share"]');
  await ev(() => document.activeElement?.blur());
  await shot('tel-partager', ['#modal .share-qr', '#modal [data-share="send"]', '#modal [data-share="copy"]', '#modal [data-share="image"]']);
}

/* ---------- Carte publique, sans compte ---------- */
if (want('tel-public-bienvenue', 'tel-public', 'tel-public-sentier', 'tel-public-liste', 'tel-public-marquer', 'tel-public-completer', 'tel-public-suivi', 'tel-chasse-public', 'tel-chasse-tresor', 'tel-chasse-bravo')) {
  // Les profils d'altitude viennent de l'app, comme en vrai.
  await open(PHONE);
  profiles = await ev(async (list) => Object.fromEntries(await Promise.all(list.map(async (t) => [t.id, await Relief.compute(t.coords).catch(() => null)]))), demo.trails.map(({ id, coords }) => ({ id, coords })));
  const spotOn = (id, f) => { const c = demo.trails.find((t) => t.id === id).coords; return c[Math.round((c.length - 1) * f)]; };

  if (want('tel-public-bienvenue')) {
    await openPublic({ first: true });
    await shot('tel-public-bienvenue', ['#sheet [data-do="visit"]', '#sheet [data-do="team"]']);
  }
  if (want('tel-public')) {
    await openPublic();
    await shot('tel-public', ['#btn-menu', '#btn-region', '.pub-no', '.pub-warn', '#btn-report', '#btn-list', '#btn-car', '#btn-locate']);
  }
  if (want('tel-public-sentier')) {
    await openPublic({ hash: '#s=t-cretes' });
    await shot('tel-public-sentier', ['#sheet .pub-tags', '#sheet .pub-nums', '#sheet .pub-al', '#sheet [data-do="share"]', '#sheet [data-do="go"]']);
  }
  if (want('tel-public-liste')) {
    await openPublic();
    await click('#btn-list');
    await shot('tel-public-liste', ['#sidebar .pub-seg', ['#sidebar .pub-item', 'Crêtes'], '#sidebar .pub-item .pub-b.closed']);
  }
  if (want('tel-public-marquer', 'tel-public-completer', 'tel-public-suivi')) {
    await openPublic();
    await ev(([la, ln]) => __geo.go(la, ln, 7), spotOn('t-belvedere', 0.45));
    await click('#btn-report');
    await w(3500); // le repère du problème s'efface après 12 secondes
    await shot('tel-public-marquer', ['.sig-spot', '#sheet [data-sig="fill"]', '#sheet [data-sig="close"]', '#sheet .pub-al.red']);
    await click('#sheet [data-sig="fill"]');
    await click('#sheet [data-kind="Arbre tombé"]');
    await ev(() => { document.querySelector('#sig-note').value = 'Passage à pied possible'; document.activeElement?.blur(); document.querySelector('#sheet').scrollTop = 0; });
    await shot('tel-public-completer', ['#sheet .sig-kinds', '#sheet .sig-add', '#sig-note', '#sheet [data-sig="send"]']);
    await ev(async ([a, b, c]) => {
      const r = (id, at, trailName, category, st, h, more = {}) => ({ id, made: Date.now() - h * 3600e3, lat: at[0], lng: at[1], acc: 8, trail: 't-ourthe', trailName, category, note: '', photo: null, st, sentAt: Date.now() - h * 3600e3, ...more });
      await DB.setMeta('myReports', { value: { phone: 'demo', list: [r('a', a, 'Promenade du Belvédère', '', 'draft', 0.1), r('b', b, 'Sentier de l\'Ourthe', 'Balisage / panneau', 'wait', 3), r('c', c, 'Boucle des Crêtes', 'Érosion', 'ok', 26), r('d', c, 'Boucle des Crêtes', 'Arbre tombé', 'fixed', 120)] } });
    }, [spotOn('t-belvedere', 0.45), spotOn('t-ourthe', 0.62), spotOn('t-cretes', 0.62)]);
    await openPublic({ clear: false });
    await click('#btn-menu');
    await click('#menu [data-act="mine"]');
    await w(500);
    await shot('tel-public-suivi', [['#sheet .pub-item', 'Compléter'], ['#sheet .pub-item', 'À valider'], ['#sheet .pub-item', 'Accepté'], ['#sheet .pub-item', 'Réparé']]);
  }
  if (want('tel-chasse-public', 'tel-chasse-tresor', 'tel-chasse-bravo')) {
    base.public_map = () => ({ v: '2', map: demo.publicMap(profiles, true) });
    base.public_hunts = { v: '1', list: [demo.publicHunt] };
    await openPublic();
    await w(1500);
    await shot('tel-chasse-public', ['#btn-hunt', '.tr:not(.ok)', '.tr.ok']);
    const at = spotOn('t-ourthe', 0.3);
    await ev(([la, ln]) => __geo.go(la + 0.0001, ln, 6), at);
    await click('#btn-locate');
    await w(900);
    await ev(() => document.querySelector('.tr[title^="Trésor 1"]').click());
    await w(900); await idle(); await quiet();
    await shot('tel-chasse-tresor', ['.tr.sel', '#sheet [data-ch="go"]', '#sheet [data-ch="found"]']);
    base.public_hunts = { v: '2', list: [{ ...demo.publicHunt, found: 3, treasures: demo.publicHunt.treasures.map((t) => (t.n === 1 ? { ...t, found: true } : t)) }] };
    await click('#sheet [data-ch="found"]');
    await page.waitForFunction(() => /Bravo/.test(document.querySelector('#sheet').textContent), { timeout: 15000 });
    await w(500); await quiet();
    await shot('tel-chasse-bravo', ['#sheet [data-ch="putback"]', '#sheet [data-ch="close"]']);
  }
}

/* ---------- Mon parcours ---------- */
if (want('tel-parcours', 'tel-parcours-fin')) {
  await open(PHONE, { view: { lat: 50.1812, lng: 5.5700, z: 16 } });
  await ev(() => { const real = Date.now.bind(Date); window.__skew = 0; Date.now = () => real() + window.__skew; });
  const t = demo.trails.find((x) => x.id === 't-ourthe').coords;
  await ev(([la, ln]) => __geo.go(la, ln, 5, 90, 1.2), t[0]);
  await click('#btn-add');
  await click('#btn-record');
  await modalOk();
  await w(600);
  // Marche simulée : un point tous les 10 m environ, 8 s d'écart.
  const pts = [];
  for (let i = 0; i < Math.round(t.length * 0.55); i++) {
    const [a, b] = [t[i], t[i + 1]];
    for (let k = 0; k < 2; k++) pts.push([a[0] + (b[0] - a[0]) * k / 2, a[1] + (b[1] - a[1]) * k / 2]);
  }
  for (const [la, ln] of pts) { await ev((la, ln) => { window.__skew += 8000; __geo.go(la, ln, 5, 90, 1.2); }, la, ln); await w(25); }
  await w(800); await idle();
  await shot('tel-parcours', ['#trackbar .tb-info', '#trackbar [data-track="pause"]', '#trackbar [data-track="stop"]']);
  if (want('tel-parcours-fin')) {
    await click('#trackbar [data-track="stop"]');
    await w(700);
    await shot('tel-parcours-fin', [['#modal .modal-actions button', 'Créer']]);
  }
}


await fs.writeFile(PART || shotsFile, JSON.stringify(shots, null, 1));
await browser.close();
server.close();
process.exit(0); // une connexion gardée ouverte par le navigateur retiendrait le script

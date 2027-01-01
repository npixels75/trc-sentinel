// Données d'exemple du manuel : un petit réseau de sentiers fictif autour de La Roche-en-Ardenne.
// Les tracés sont inventés (ils ne suivent pas les chemins réels de la carte).

const DAY = 864e5;
// Les captures se passent toujours aujourd'hui à 15 h 10, quelle que soit l'heure où on les prend.
export const SKEW = new Date().setHours(15, 10, 0, 0) - Date.now();
const now = Date.now() + SKEW;
const iso = (days) => new Date(now + days * DAY).toISOString().slice(0, 10);
const ts = (days) => now + days * DAY;

// Générateur pseudo-aléatoire stable : les captures restent identiques d'une fois à l'autre.
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

// Tracé lissé passant par des points d'appui [lat, lng], un point environ tous les 20 m.
function path(anchors, amp = 22) {
  const out = [];
  for (let i = 0; i < anchors.length - 1; i++) {
    const [a, b] = [anchors[i], anchors[i + 1]];
    const dy = (b[0] - a[0]) * 111e3, dx = (b[1] - a[1]) * 71e3, len = Math.hypot(dx, dy) || 1;
    const n = Math.max(2, Math.round(len / 20));
    const phase = rnd() * 6, freq = 1 + rnd() * 2, k0 = amp * (0.4 + rnd() * 0.6);
    for (let k = 0; k < n; k++) {
      const t = k / n, off = k0 * Math.sin(t * Math.PI * freq + phase) * Math.sin(t * Math.PI); // 0 aux deux bouts
      out.push([+(a[0] + dy * t / 111e3 + (dx / len) * off / 111e3).toFixed(6),
        +(a[1] + dx * t / 71e3 - (dy / len) * off / 71e3).toFixed(6)]);
    }
  }
  out.push(anchors[anchors.length - 1]);
  return out;
}

const base = { created: ts(-40), updated: ts(-3) };

export const CENTER = { lat: 50.1838, lng: 5.5745, z: 15 };

export const trails = [
  { id: 't-cretes', name: 'Boucle des Crêtes', type: 'sentier', difficulty: 'difficile', status: 'ouvert', activity: 'multi', direction: 'double',
    public: true, practices: ['vtt', 'vae', 'rando', 'trail'], tech: 'S2', phys: '4', regionId: 'sc-nord',
    notes: 'Belle vue sur la vallée. Passage raide au-dessus du moulin.',
    coords: path([[50.1846, 5.5713], [50.1872, 5.5741], [50.1889, 5.5789], [50.1871, 5.5836], [50.1838, 5.5829], [50.1819, 5.5788], [50.1826, 5.5742], [50.1846, 5.5713]]) },
  { id: 't-ourthe', name: 'Sentier de l\'Ourthe', type: 'sentier', difficulty: 'facile', status: 'ouvert', activity: 'multi', direction: 'double',
    public: true, practices: ['rando', 'trail'], tech: 'S0', phys: '1', regionId: 'rg-ourthe',
    notes: 'Le long de la rivière, accessible aux poussettes.',
    coords: path([[50.1812, 5.5655], [50.1806, 5.5700], [50.1801, 5.5752], [50.1797, 5.5808], [50.1789, 5.5862]]) },
  { id: 't-belvedere', name: 'Promenade du Belvédère', type: 'sentier', difficulty: 'moyen', status: 'travaux', activity: 'rando', direction: 'unique',
    public: true, practices: ['rando'], phys: '3', regionId: 'sc-sud',
    notes: 'À parcourir dans le sens de la montée.',
    coords: path([[50.1801, 5.5752], [50.1772, 5.5741], [50.1751, 5.5763], [50.1748, 5.5808], [50.1768, 5.5822]]) },
  { id: 't-liaison', name: 'Liaison du Moulin', type: 'liaison', difficulty: 'facile', status: 'ouvert', activity: 'multi', direction: 'double', notes: '',
    practices: ['vtt', 'rando'], regionId: 'sc-sud',
    coords: path([[50.1819, 5.5788], [50.1808, 5.5781], [50.1801, 5.5752]]) },
  { id: 't-fagnes', name: 'Chemin des Fagnes', type: 'sentier', difficulty: 'expert', status: 'ouvert', activity: 'vtt', direction: 'double',
    public: true, practices: ['enduro', 'vtt'], tech: 'S4', phys: '5', regionId: 'rg-plateau',
    notes: 'Traverse la forêt domaniale : fermé les jours de battue.',
    coords: path([[50.1889, 5.5789], [50.1912, 5.5768], [50.1931, 5.5722], [50.1929, 5.5671]]) },
].map((t) => ({ ...t, ...base }));

const at = (trail, f) => { const c = trails.find((t) => t.id === trail).coords; return c[Math.round((c.length - 1) * f)]; };
const P = (o) => ({ category: '', description: '', photoIds: [], afterIds: [], ...base, ...o });

export const projects = [
  { id: 'pr-printemps', name: 'Réouverture de printemps', due: iso(95), notes: 'Tout doit être prêt pour la saison.', ...base },
];

export const points = [
  P({ id: 'p-arbre', type: 'probleme', title: 'Arbre en travers', category: 'Arbre tombé', priority: 'critique', status: 'nouveau', lat: at('t-cretes', 0.18)[0], lng: at('t-cretes', 0.18)[1], trailId: 't-cretes',
    description: 'Hêtre tombé en travers du sentier, passage impossible.', photoIds: ['ph-arbre'], created: ts(-1), updated: ts(-1) }),
  P({ id: 'p-erosion', type: 'probleme', title: 'Ravinement dans la descente', category: 'Érosion', priority: 'haute', status: 'en_cours', lat: at('t-cretes', 0.62)[0], lng: at('t-cretes', 0.62)[1], trailId: 't-cretes',
    due: iso(6), projectId: 'pr-printemps', times: [{ id: 'h1', date: iso(-5), hours: 3, people: 2, who: 'Équipe nature' }] }),
  P({ id: 'p-balisage', type: 'tache', title: 'Repeindre le balisage', category: 'Balisage / panneau', priority: 'moyenne', status: 'nouveau', lat: at('t-ourthe', 0.4)[0], lng: at('t-ourthe', 0.4)[1], trailId: 't-ourthe',
    due: iso(2), projectId: 'pr-printemps' }),
  P({ id: 'p-boue', type: 'probleme', title: 'Zone boueuse', category: 'Boue', priority: 'basse', status: 'en_attente', lat: at('t-ourthe', 0.78)[0], lng: at('t-ourthe', 0.78)[1], trailId: 't-ourthe', created: ts(-3), updated: ts(-3) }),
  P({ id: 'p-debroussailler', type: 'tache', title: 'Débroussailler le belvédère', category: 'Végétation', priority: 'moyenne', status: 'termine', lat: at('t-belvedere', 0.55)[0], lng: at('t-belvedere', 0.55)[1], trailId: 't-belvedere',
    due: iso(-8), doneAt: ts(-8), projectId: 'pr-printemps', times: [{ id: 'h2', date: iso(-8), hours: 4, people: 3, who: 'Bénévoles' }] }),
  P({ id: 'p-dechets', type: 'tache', title: 'Ramassage des déchets', category: 'Déchets', priority: 'basse', status: 'nouveau', lat: at('t-belvedere', 0.9)[0], lng: at('t-belvedere', 0.9)[1], trailId: 't-belvedere', due: iso(-2), created: ts(-9) }),
  P({ id: 'p-vue', type: 'poi', title: 'Point de vue sur la vallée', priority: 'moyenne', status: 'nouveau', lat: at('t-cretes', 0.4)[0], lng: at('t-cretes', 0.4)[1], trailId: 't-cretes', description: 'Table d\'orientation.' }),
  P({ id: 'p-photo', type: 'photo', title: 'Gué après les pluies', priority: 'moyenne', status: 'nouveau', lat: at('t-ourthe', 0.15)[0], lng: at('t-ourthe', 0.15)[1], trailId: 't-ourthe' }),
];

const S = (o) => ({ material: '', installed: '', notes: '', photoIds: [], trailId: null, ...base, ...o });
export const structures = [
  S({ id: 's-passerelle', kind: 'passerelle', name: 'Passerelle du moulin', condition: 'degrade', interval: 12, material: 'Bois (chêne)', installed: '2009', trailId: 't-liaison',
    lat: at('t-liaison', 0.5)[0], lng: at('t-liaison', 0.5)[1],
    inspections: [{ id: 'i1', date: iso(-400), condition: 'surveiller', inspector: 'M. Lambert', notes: 'Planches glissantes.' }, { id: 'i2', date: iso(-380), condition: 'degrade', inspector: 'M. Lambert', notes: 'Deux planches fendues, garde-corps qui bouge.' }] }),
  S({ id: 's-panneau', kind: 'panneau', name: 'Panneau de départ', condition: 'bon', interval: 6, material: 'Métal', installed: '2021', trailId: 't-ourthe',
    lat: trails[1].coords[0][0], lng: trails[1].coords[0][1], inspections: [{ id: 'i3', date: iso(-60), condition: 'bon', inspector: 'A. Dupont' }] }),
  S({ id: 's-escalier', kind: 'escalier', name: 'Escalier du belvédère', condition: 'surveiller', interval: 'custom', everyN: 2, everyUnit: 's', trailId: 't-belvedere',
    lat: at('t-belvedere', 0.3)[0], lng: at('t-belvedere', 0.3)[1], inspections: [{ id: 'i4', date: iso(-9), condition: 'surveiller', inspector: 'A. Dupont', notes: 'Une marche descellée.' }] }),
  S({ id: 's-banc', kind: 'mobilier', name: 'Banc du point de vue', condition: 'bon', interval: 0, trailId: 't-cretes',
    lat: at('t-cretes', 0.42)[0], lng: at('t-cretes', 0.42)[1], inspections: [] }),
  S({ id: 's-parking', kind: 'parking', name: 'Parking du Moulin', condition: 'bon', interval: 0, trailId: 't-ourthe', lat: 50.1817, lng: 5.5640, inspections: [] }),
];

export const shapes = [
  { id: 'sh-coupe', kind: 'zone', label: 'Coupe de bois', category: 'coupe', color: '#f97316', notes: 'Abattage prévu en février.',
    coords: [[50.1882, 5.5655], [50.1896, 5.5702], [50.1874, 5.5724], [50.1860, 5.5679]], ...base },
  { id: 'sh-deviation', kind: 'fleche', label: 'Déviation', color: '#dc2626', notes: '',
    coords: [[50.1886, 5.5795], [50.1900, 5.5822], [50.1888, 5.5858]], ...base },
  { id: 'sh-gue', kind: 'texte', label: 'Gué', color: '#2563eb', notes: '', coords: [[50.1795, 5.5690]], ...base },
];

// Deux régions ; la première a deux secteurs.
export const regions = [
  { id: 'rg-ourthe', name: 'Vallée de l\'Ourthe', parentId: null },
  { id: 'sc-nord', name: 'Rive nord', parentId: 'rg-ourthe' },
  { id: 'sc-sud', name: 'Rive sud', parentId: 'rg-ourthe' },
  { id: 'rg-plateau', name: 'Hauts plateaux', parentId: null,
    outline: [[50.1868, 5.5812], [50.1902, 5.5822], [50.1948, 5.5752], [50.1951, 5.5655], [50.1918, 5.5638], [50.1905, 5.5718]] },
].map((r) => ({ ...r, ...base }));

// Fermetures : une battue aujourd'hui et demain, une coupe de bois en cours sur une zone, un événement à venir.
export const closures = [
  { id: 'f-battue', reason: 'chasse', from: iso(0), to: iso(1), toTime: '17:00', trailIds: [], regionIds: ['rg-plateau'],
    contact: 'Société de chasse des Fagnes, 0470 00 00 00', notes: 'Prendre le Sentier de l\'Ourthe.', ...base },
  { id: 'f-coupe', reason: 'coupe', from: iso(-4), to: iso(24), trailIds: [], zoneId: 'sh-coupe', contact: 'DNF, cantonnement de La Roche', notes: '', ...base },
  { id: 'f-trail', reason: 'evenement', from: iso(9), to: iso(9), fromTime: '08:00', toTime: '14:00', trailIds: ['t-ourthe', 't-liaison'],
    contact: 'Trail de l\'Ourthe (organisateur)', notes: 'Passage des coureurs : sentier réservé à la course.', ...base },
];

export const checklists = [
  { id: 'c-mensuelle', name: 'Tournée mensuelle', interval: 1, targets: ['all'], notes: '', ...base,
    items: ['Balisage visible et en place', 'Aucun arbre en travers', 'Végétation ne gêne pas le passage', 'Pas d\'érosion ni de ravinement', 'Drainage et buses dégagés', 'Passerelles et barrières en bon état', 'Pas de déchets'] },
  { id: 'c-saison', name: 'Ouverture de saison', interval: 12, targets: ['t-cretes', 't-ourthe'], notes: '', ...base,
    items: ['Sentier dégagé sur toute sa longueur', 'Panneaux de départ lisibles', 'Balisage refait si besoin', 'Ouvrages inspectés'] },
];

export const rounds = [
  { id: 'r-1', checklistId: 'c-mensuelle', target: 'all', name: 'Tournée mensuelle', targetName: 'Tout le réseau', who: 'A. Dupont', notes: '', created: ts(-1),
    updated: ts(-1), items: checklists[0].items.map((text, i) => ({ text, ok: i < 3, ...(i === 1 ? { ok: false, pointId: 'p-arbre' } : {}) })) },
  { id: 'r-0', checklistId: 'c-saison', target: 't-ourthe', name: 'Ouverture de saison', targetName: 'Sentier de l\'Ourthe', who: 'A. Dupont', notes: '', created: ts(-200), updated: ts(-200), doneAt: ts(-200),
    items: checklists[1].items.map((text) => ({ text, ok: true })) },
];

/* ---------- Ce que répond le faux serveur des captures : personnes, carte publique, signalements, chasse aux trésors ---------- */
export const members = [['u-moi', 'Claire'], ['u-julie', 'Julie'], ['u-marc', 'Marc'], ['u-nadia', 'Nadia']].map(([user_id, name]) => ({ user_id, name }));

const spot = (trail, f) => ({ lat: at(trail, f)[0], lng: at(trail, f)[1] });
// Même contenu que public_map (supabase/schema.sql). profiles : { id du sentier : profil calculé par l'app }.
export const publicMap = (profiles = {}, hunt = false) => ({
  reports: true, hunt,
  trails: trails.filter((t) => t.public).map(({ id, name, type, difficulty, status, direction, practices, tech, phys, regionId, coords }) => ({ id, name, type, difficulty, status, direction, practices, tech, phys, regionId, coords, profile: profiles[id] })),
  regions: regions.map(({ id, name, parentId, outline }) => ({ id, name, parentId, outline })),
  closures: closures.map((c) => ({ reason: c.reason, from: c.from, to: c.to, fromTime: c.fromTime, toTime: c.toTime, trails: c.trailIds, regions: c.regionIds || [], zone: shapes.find((z) => z.id === c.zoneId)?.coords || [] })),
  problems: points.filter((p) => p.type === 'probleme' && p.status !== 'termine' && trails.find((t) => t.id === p.trailId)?.public).map((p) => ({ category: p.category, trailId: p.trailId, lat: p.lat, lng: p.lng })),
  parkings: structures.filter((s) => s.kind === 'parking').map((s) => ({ name: s.name, lat: s.lat, lng: s.lng })),
});

// Signalements du public : deux téléphones pour le même arbre, un troisième pour un panneau.
const R = (id, trail, f, category, mins, more = {}) => ({ id, trail, ...spot(trail, f), category, made: now - mins * 60000, acc: 8, note: '', photo: false, same: id, ok: 0, no: 0, ...more });
export const reports = [
  R('sg-1', 't-belvedere', 0.45, 'Arbre tombé', 35, { photo: true, note: 'Passage à pied possible par la droite', ok: 2 }),
  R('sg-2', 't-belvedere', 0.46, 'Arbre tombé', 12),
  R('sg-3', 't-ourthe', 0.62, 'Balisage / panneau', 190, { note: 'La flèche est retournée' }),
];

const hour = (h) => new Date(now).setHours(h, 0, 0, 0);
const T = (n, trail, f, hint, more = {}) => ({ id: `tr-${n}`, n, ...spot(trail, f), hint, note: '', code: ['K7PWR', 'M4XHT', 'B9NQE', 'T2VJA', 'H6CRD', 'W3KFM'][n - 1], lot: `L-${[418, 733, 205, 961, 540, 387][n - 1]}`, found: null, same: '', given: false, ...more });
const treasures = [
  T(1, 't-ourthe', 0.3, 'Là où la rivière fait un coude'), T(2, 't-ourthe', 0.75, 'Sous le banc'),
  T(3, 't-belvedere', 0.35, 'Cherchez la grande souche'), T(4, 't-belvedere', 0.8, 'Entre deux pierres plates', { found: now - 25 * 60000, same: 'a1b2c3' }),
  T(5, 't-cretes', 0.75, 'Derrière le vieux chêne', { found: now - 48 * 60000, same: 'd4e5f6' }), T(6, 't-cretes', 0.9, 'Au pied du poteau'),
];
export const hunt = { id: 'ch-1', name: 'Chasse de printemps', region: 'rg-ourthe', mode: 'objet', start: hour(14), stop: hour(18), tell: now - 3 * DAY, perPhone: null, place: '', shown: true, treasures };
export const huntQR = { ...hunt, id: 'ch-2', name: 'Chasse aux cadeaux', mode: 'code', start: hour(14) + 8 * DAY, stop: hour(18) + 8 * DAY, place: 'au parking du Moulin', perPhone: 1, shown: false,
  treasures: treasures.map((t, i) => ({ ...t, found: null, same: '', ...(i > 3 ? { lat: null, lng: null, hint: '' } : {}) })) };
export const publicHunt = { ...hunt, where: "Vallée de l'Ourthe", state: 'on', total: treasures.length, found: 2, treasures: treasures.map(({ id, n, lat, lng, hint, found }) => ({ id, n, lat, lng, hint, found: !!found })) };

// Équipiers qui partagent leur position ; age et left en secondes.
export const crew = [
  { id: 'u-marc', name: 'Marc', lat: 50.1843, lng: 5.5754, acc: 8, age: 20, left: 2900 },
  { id: 'u-nadia', name: 'Nadia', lat: 50.1805, lng: 5.5729, acc: 12, age: 200, left: 17400 },
  { id: 'u-julie', name: 'Julie', lat: 50.1791, lng: 5.5756, acc: 15, age: 2280, left: null },
];

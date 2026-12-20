// VigiTrail : envoi des notifications push (fonction Supabase « notify »).
// La base la réveille (pg_net) quand une fiche importante change ; elle lit elle-même la file d'événements
// avec la clé secrète du projet, puis envoie une notification aux appareils des AUTRES comptes.
// Être appelée par n'importe qui est sans danger : sans événement en attente, elle ne fait rien.
// Mise en service : voir supabase/PUSH.md. Seul secret à ajouter : VAPID_PRIVATE_KEY.
import webpush from 'npm:web-push@3.6.7';

const URL_BASE = Deno.env.get('SUPABASE_URL') ?? '';
const APP = 'https://npixels75.github.io/trc-sentinel/';
// Clé publique VAPID : la même que dans js/push.js.
const PUBLIC_KEY = 'BNQLSAKjYykpzau2HjNZD5VuPUNhSAED_3HXBZCun4YP26or0bojisDQBidBe-t6gL9H4wZXM9KnRXooSvWn3aw';

const REASONS: Record<string, string> = {
  chasse: 'Battue de chasse', travaux: 'Travaux', coupe: 'Coupe de bois', evenement: 'Événement', danger: 'Danger', autre: 'Autre',
};

type Event = { id: number; kind: 'new' | 'done' | 'closure'; store: string; rec_id: string; actor: string | null; data: Record<string, any> };
type Sub = { endpoint: string; user_id: string; p256dh: string; auth: string; prefs: Record<string, boolean> };

// Clé secrète fournie automatiquement à la fonction (nouvelle clé « sb_secret_… », sinon l'ancienne « service_role »).
function secretKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}');
    const k = keys.default ?? Object.values(keys)[0];
    if (typeof k === 'string' && k) return k;
  } catch (_) { /* format inattendu : on essaie l'ancienne clé */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
}

async function api(path: string, init: RequestInit = {}) {
  const key = secretKey();
  const headers: Record<string, string> = { apikey: key, 'Content-Type': 'application/json', ...(init.headers as Record<string, string>) };
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`; // ancienne clé (JWT)
  const res = await fetch(`${URL_BASE}/rest/v1/${path}`, { ...init, headers });
  if (!res.ok) throw new Error(`${path.split('?')[0]} : ${res.status} ${await res.text()}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}
const list = (ids: string[]) => `(${ids.map(id => `"${String(id).replace(/["\\]/g, '')}"`).join(',')})`;

// Noms des sentiers, régions et zones cités par les événements, et noms des membres.
// Un nom introuvable ne bloque pas l'envoi : le message reste utile sans lui.
async function lookups(events: Event[]) {
  const want: Record<string, Set<string>> = { trails: new Set(), regions: new Set(), shapes: new Set() };
  for (const e of events) {
    if (e.data?.trailId) want.trails.add(e.data.trailId);
    (e.data?.trailIds ?? []).forEach((id: string) => want.trails.add(id));
    (e.data?.regionIds ?? []).forEach((id: string) => want.regions.add(id));
    if (e.data?.zoneId) want.shapes.add(e.data.zoneId);
  }
  const names: Record<string, Record<string, any>> = { trails: {}, regions: {}, shapes: {} };
  for (const [store, ids] of Object.entries(want)) {
    if (!ids.size) continue;
    try {
      const rows = await api(`records?select=id,data&store=eq.${store}&deleted=eq.false&id=in.${list([...ids])}`);
      rows.forEach((r: { id: string; data: Record<string, any> }) => { names[store][r.id] = r.data; });
    } catch (err) { console.error('Noms non lus', store, (err as Error).message); }
  }
  let members: Record<string, string> = {};
  try {
    members = Object.fromEntries((await api('members?select=user_id,name')).map((m: { user_id: string; name: string }) => [m.user_id, m.name]));
  } catch (err) { console.error('Membres non lus', (err as Error).message); }
  return { ...names, members };
}

const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const hour = (t?: string) => (t ? t.replace(':', ' h ').replace(' h 00', ' h') : '');
function period(c: Record<string, any>) {
  const to = c.to || c.from;
  const end = c.toTime ? `, jusqu'à ${hour(c.toTime)}` : '';
  return to === c.from ? `Le ${day(c.from)}${c.fromTime ? ` dès ${hour(c.fromTime)}` : ''}${end}` : `Du ${day(c.from)} au ${day(to)}${end}`;
}

function describe(e: Event, L: Awaited<ReturnType<typeof lookups>>) {
  const d = e.data ?? {}, who = (e.actor && L.members[e.actor]) || 'un autre compte';
  if (e.kind === 'closure') {
    const places = [
      ...(d.regionIds ?? []).map((id: string) => L.regions[id]?.name).filter(Boolean),
      ...(d.trailIds ?? []).map((id: string) => L.trails[id]?.name || 'Sentier sans nom'),
      ...(d.zoneId ? [L.shapes[d.zoneId]?.label || 'zone dessinée'] : []),
    ];
    return {
      title: `Fermeture : ${REASONS[d.reason] ?? 'Fermeture'}`,
      body: [period(d), places.slice(0, 3).join(', ') + (places.length > 3 ? '…' : '')].filter(Boolean).join(' · '),
    };
  }
  const task = d.type === 'tache', trail = d.trailId && L.trails[d.trailId]?.name;
  const what = d.title || (task ? 'Tâche' : 'Problème');
  const title = e.kind === 'done' ? (task ? 'Tâche terminée' : 'Problème résolu')
    : d.priority === 'critique' ? (task ? 'Tâche critique' : 'Problème critique')
    : task ? 'Nouvelle tâche' : 'Nouveau problème';
  return { title, body: `${what}${trail ? ` · ${trail}` : ''} — ${e.kind === 'done' ? 'par ' : ''}${who}` };
}

// Ce que chaque appareil a choisi de recevoir (réglages de l'app, ⋯ › Notifications).
function wants(p: Record<string, boolean> = {}, e: Event) {
  if (e.kind === 'done') return p.done !== false;
  if (e.kind === 'closure') return p.closure !== false;
  return e.data?.priority === 'critique' ? p.critical !== false || p.allNew === true : p.allNew === true;
}

Deno.serve(async () => {
  const priv = Deno.env.get('VAPID_PRIVATE_KEY');
  if (!priv) return Response.json({ error: 'Secret VAPID_PRIVATE_KEY manquant' }, { status: 500 });
  if (!secretKey()) return Response.json({ error: 'Clé secrète du projet introuvable' }, { status: 500 });
  webpush.setVapidDetails(APP, PUBLIC_KEY, priv);
  let sent = 0, gone = 0, failed = 0;
  try {
    const events: Event[] = await api('rpc/push_claim', { method: 'POST', body: JSON.stringify({ max: 50 }) });
    if (!events.length) return Response.json({ events: 0 });
    const subs: Sub[] = await api('push_subs?select=endpoint,user_id,p256dh,auth,prefs');
    const L = await lookups(events);
    const dead = new Set<string>();
    for (const e of events) {
      const msg = describe(e, L);
      const payload = JSON.stringify({ ...msg, tag: `${e.store}:${e.rec_id}`, open: `${e.store}:${e.rec_id}` });
      const targets = subs.filter(s => s.user_id !== e.actor && !dead.has(s.endpoint) && wants(s.prefs, e));
      await Promise.all(targets.map(async s => {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload,
            { TTL: 24 * 3600, urgency: e.kind === 'done' ? 'normal' : 'high' });
          sent++;
        } catch (err) {
          const code = (err as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) dead.add(s.endpoint); // appareil désinscrit ou app supprimée
          else { failed++; console.error('Envoi impossible', code, (err as Error).message); }
        }
      }));
    }
    if (dead.size) { await api(`push_subs?endpoint=in.${list([...dead])}`, { method: 'DELETE' }); gone = dead.size; }
    return Response.json({ events: events.length, sent, gone, failed });
  } catch (err) {
    console.error(err);
    return Response.json({ error: (err as Error).message, sent }, { status: 500 });
  }
});

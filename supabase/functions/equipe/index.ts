// VigiTrail : comptes de l'équipe (fonction Supabase « equipe »).
// Elle ne fait que ce que l'app et la base ne peuvent pas faire seules : créer un compte, changer un mot de passe,
// supprimer un compte. Chaque droit est vérifié par la base (supabase/schema.sql, partie « Équipe ») :
//   apercu     { token }           nom et adresse d'une invitation ;
//   mot-de-passe { token, password } la personne ouvre son lien et choisit son mot de passe ;
//   supprimer  { user }            avec la session d'un administrateur.
// Mise en service : voir supabase/EQUIPE.md. Aucun secret à ajouter.
import { createClient } from 'npm:@supabase/supabase-js@2.121.0';

const URL_BASE = Deno.env.get('SUPABASE_URL') ?? '';
const ORIGINS = ['https://app.vigitrail.app'];
const MIN = 10; // longueur minimale du mot de passe : la même que dans js/team.js

// Clé secrète fournie automatiquement à la fonction (nouvelle clé « sb_secret_… », sinon l'ancienne « service_role »).
function secretKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}');
    const k = keys.default ?? Object.values(keys)[0];
    if (typeof k === 'string' && k) return k;
  } catch (_) { /* format inattendu : on essaie l'ancienne clé */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
}

// Message montré tel quel à la personne.
class Refus extends Error {
  constructor(message: string, public code = 400) { super(message); }
}

async function rpc(name: string, args: Record<string, unknown>, headers: Record<string, string>) {
  const res = await fetch(`${URL_BASE}/rest/v1/rpc/${name}`, {
    method: 'POST', body: JSON.stringify(args), headers: { 'Content-Type': 'application/json', ...headers },
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Refus(data?.message || `Erreur ${res.status}`, res.status);
  return data;
}
function asServer(): Record<string, string> {
  const key = secretKey();
  return key.startsWith('eyJ') ? { apikey: key, Authorization: `Bearer ${key}` } : { apikey: key };
}

async function sha256(text: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

const EXPIRED = 'Ce lien n\'est plus valable : il a déjà servi, ou ses 24 heures sont passées. Demandez-en un nouveau.';
async function hashOf(token: unknown) {
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) throw new Refus(EXPIRED);
  return await sha256(token);
}

async function preview(b: Record<string, unknown>) {
  const info = await rpc('invite_peek', { hash_: await hashOf(b.token) }, asServer());
  if (!info) throw new Refus(EXPIRED);
  return info;
}

async function choosePassword(b: Record<string, unknown>) {
  const password = b.password;
  if (typeof password !== 'string' || password.length < MIN) throw new Refus(`Le mot de passe doit avoir au moins ${MIN} caractères.`);
  if (new TextEncoder().encode(password).length > 72) throw new Refus('Mot de passe trop long (72 caractères au plus).');
  const hash_ = await hashOf(b.token);
  const invite = await rpc('invite_claim', { hash_ }, asServer());
  if (!invite) throw new Refus(EXPIRED);
  try {
    const { auth } = createClient(URL_BASE, secretKey(), { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = invite.user_id
      ? await auth.admin.updateUserById(invite.user_id, { password, email_confirm: true })
      : await auth.admin.createUser({ email: invite.email, password, email_confirm: true });
    if (error) {
      if (error.code === 'weak_password') throw new Refus('Mot de passe trop facile à deviner : choisissez-en un autre.');
      console.error('Compte non créé', error.code, error.message);
      throw new Refus('Le compte n\'a pas pu être créé. Réessayez dans un instant.', 502);
    }
    // Si cette étape échoue, le lien reste valable : le compte existe déjà et sera repris au prochain essai.
    await rpc('invite_done', { id_: invite.id, user_: data.user!.id }, asServer());
  } catch (err) {
    await rpc('invite_release', { id_: invite.id }, asServer()).catch(() => {});
    throw err;
  }
  return { email: invite.email };
}

async function removeAccount(b: Record<string, unknown>, req: Request) {
  const authorization = req.headers.get('authorization') ?? '', apikey = req.headers.get('apikey') ?? '';
  if (!/^Bearer eyJ/.test(authorization) || !apikey) throw new Refus('Connectez-vous d\'abord.', 401);
  // Avec la session de la personne : c'est la base qui dit si elle est administratrice.
  await rpc('team_delete_check', { user_: b.user }, { apikey, Authorization: authorization });
  const { auth } = createClient(URL_BASE, secretKey(), { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await auth.admin.deleteUser(String(b.user));
  if (error) {
    console.error('Compte non supprimé', error.code, error.message);
    throw new Refus('Le compte n\'a pas pu être supprimé. Suspendez-le en attendant.', 502);
  }
  return {};
}

Deno.serve(async req => {
  const origin = req.headers.get('origin') ?? '';
  const headers: Record<string, string> = { Vary: 'Origin' };
  if (ORIGINS.includes(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Headers'] = 'authorization, apikey, content-type';
    headers['Access-Control-Allow-Methods'] = 'POST';
    headers['Access-Control-Max-Age'] = '86400';
  }
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST') return Response.json({ message: 'POST attendu' }, { status: 405, headers });
  try {
    if (!secretKey()) throw new Refus('Clé secrète du projet introuvable', 500);
    const text = await req.text();
    if (text.length > 4000) throw new Refus('Demande trop longue', 413);
    let b: Record<string, unknown>;
    try { b = JSON.parse(text); } catch (_) { throw new Refus('Demande illisible'); }
    if (!b || typeof b !== 'object') throw new Refus('Demande illisible');
    const run = { apercu: preview, 'mot-de-passe': choosePassword, supprimer: removeAccount }[String(b.action)];
    if (!run) throw new Refus('Action inconnue');
    return Response.json(await run(b, req), { headers });
  } catch (err) {
    if (err instanceof Refus) return Response.json({ message: err.message }, { status: err.code, headers });
    console.error((err as Error).message); // jamais le contenu de la demande : elle contient un mot de passe
    return Response.json({ message: 'Erreur du serveur. Réessayez dans un instant.' }, { status: 500, headers });
  }
});

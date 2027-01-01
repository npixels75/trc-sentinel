/* Synchronisation avec la base partagée (Supabase), sans bibliothèque.
   L'app lit et écrit toujours en local ; ce module échange les changements quand le réseau est là.
   Ordre : recevoir, envoyer les fiches, envoyer les photos, recevoir à nouveau, télécharger les photos. */
const Sync = (() => {
  'use strict';
  const URL_BASE = 'https://iubswyobqmoacmessbzd.supabase.co';
  // Clé publique, visible par conception : l'accès est protégé par les règles de supabase/schema.sql.
  const KEY = 'sb_publishable_xXK4pvCtjsner7aVVn4bDQ_TSBd35LF';
  const SESSION = 'jalon.session';
  const PAGE = 200;          // fiches reçues par requête
  const BATCH = 100;         // fiches envoyées par requête
  const BATCH_CHARS = 1e6;
  const EVERY = 60000;       // vérification régulière, app ouverte
  const LOCK = 'vigitrail-sync';
  const LOCK_WAIT = 60000;   // au-delà, l'onglet qui tient le verrou est considéré comme figé

  let members = {};
  let owner = null; // compte auquel les données de cet appareil sont rattachées
  let timer = null;
  let running = null;
  let again = false;
  let photosToCheck = true;
  let oldBase = false;
  let onChange = () => {};
  let onStatus = () => {};
  let onHeld = () => {};
  let onDenied = () => {};
  let onAccess = () => {};
  let onPause = () => {};
  let access = null;    // rôle, régions et droits du compte (voir js/team.js)
  let pause = null;     // maintenance en cours ou prévue : { start, until, message, by, mine }
  const pauseNow = () => (pause && !(Date.parse(pause.start) > Date.now()) && Date.parse(pause.until) > Date.now() ? pause : null);
  let membersAt = 0;    // dernière lecture des noms
  const NAMES_EVERY = 10 * 60000;
  const channel = 'BroadcastChannel' in window ? new BroadcastChannel('vigitrail') : null;
  const status = { state: 'off', pending: 0, photos: 0, refused: 0, last: 0, message: '' };

  class AuthError extends Error {}
  class NetError extends Error {}
  class HttpError extends Error {
    constructor(code, message) { super(message || `Erreur ${code}`); this.code = code; }
  }

  function setStatus(values) {
    Object.assign(status, values);
    onStatus({ ...status });
  }

  /* ---------- Session ---------- */
  function session() {
    try { return JSON.parse(localStorage.getItem(SESSION) || 'null'); } catch (_) { return null; }
  }
  function keepSession(r) {
    const s = {
      access: r.access_token, refresh: r.refresh_token, expires: Date.now() + (r.expires_in || 3600) * 1000,
      uid: r.user?.id, email: r.user?.email,
    };
    localStorage.setItem(SESSION, JSON.stringify(s));
    return s;
  }

  async function http(path, { method = 'GET', headers = {}, body, timeout = 20000, as = 'json' } = {}) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeout);
    try {
      const res = await fetch(URL_BASE + path, { method, headers: { apikey: KEY, ...headers }, body, signal: ctl.signal, cache: 'no-store' });
      if (res.ok) return as === 'blob' ? await res.blob() : await res.text().then(x => x ? JSON.parse(x) : null);
      const info = await res.json().catch(() => ({}));
      const message = info.message || info.msg || info.error_description || '';
      // Le stockage répond parfois 400 pour une session expirée : le vrai code est dans la réponse.
      const code = /jwt|token.*expired/i.test(message) ? 401 : Number(info.statusCode) || res.status;
      throw new HttpError(code, message);
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new NetError('Réseau indisponible');
    } finally {
      clearTimeout(t);
    }
  }
  const asJSON = body => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

  async function refresh() {
    const s = session();
    if (!s) throw new AuthError('Non connecté');
    try {
      const r = await http('/auth/v1/token?grant_type=refresh_token', asJSON({ refresh_token: s.refresh }));
      if (!session()) throw new AuthError('Non connecté'); // déconnexion pendant l'appel
      return keepSession(r);
    } catch (err) {
      if (err instanceof HttpError && err.code >= 400 && err.code < 500 && err.code !== 429) throw new AuthError('Session expirée');
      throw err;
    }
  }

  // Appel authentifié : renouvelle la session si elle expire.
  async function api(path, opt = {}) {
    let s = session();
    if (!s) throw new AuthError('Non connecté');
    if (s.expires - Date.now() < 60000) s = await refresh();
    const call = cur => http(path, { ...opt, headers: { ...opt.headers, authorization: `Bearer ${cur.access}` } });
    try {
      return await call(s);
    } catch (err) {
      if (!(err instanceof HttpError) || err.code !== 401) throw err;
      return call(await refresh());
    }
  }

  async function loadMembers() {
    const list = await api('/rest/v1/members?select=user_id,name');
    members = Object.fromEntries(list.map(m => [m.user_id, m.name]));
    membersAt = Date.now();
    await DB.setMeta('members', { list: members });
    return members;
  }

  // Droits du compte. null : base pas encore mise à jour, aucune limite. Gardés sur l'appareil, pour servir sans réseau.
  const BLOCKED = {
    suspended: 'Votre accès est suspendu. Contactez un administrateur.',
    none: 'Ce compte ne fait pas partie du réseau partagé.',
  };
  const blocked = a => (a?.suspended ? BLOCKED.suspended : a?.none ? BLOCKED.none : '');
  async function fetchAccess() {
    try { return (await api('/rest/v1/rpc/my_access', asJSON({}))) || { none: true }; } catch (err) {
      if (!(err instanceof HttpError) || err.code !== 404) throw err;
      return null;
    }
  }
  async function loadAccess() {
    let next = await fetchAccess();
    // La pause est mise à part : elle ne change pas les droits.
    pause = next?.pause || next?.planned || null;
    if (next) { next = { ...next }; delete next.pause; delete next.planned; }
    onPause(pause);
    const changed = JSON.stringify(next) !== JSON.stringify(access);
    access = next;
    await DB.setMeta('access', { value: access });
    if (changed) {
      membersAt = 0;
      if (!blocked(access)) await DB.retryDenied(); // de nouveaux droits : ce qui avait été refusé est représenté
    }
    onAccess(access);
    return blocked(access);
  }

  async function login(email, password) {
    let r;
    try {
      r = await http('/auth/v1/token?grant_type=password', asJSON({ email, password }));
    } catch (err) {
      if (err instanceof NetError) throw new Error('Pas de réseau : la connexion demande Internet.');
      if (err.code === 429) throw new Error('Trop d\'essais. Attendez quelques minutes.');
      if (/confirm/i.test(err.message)) throw new Error('Ce compte n\'est pas encore confirmé dans Supabase.');
      if (err.code === 400) throw new Error('E-mail ou mot de passe incorrect.');
      throw new Error('Connexion impossible : ' + err.message);
    }
    const s = keepSession(r);
    try {
      const no = blocked(await fetchAccess()); // gardé sur l'appareil seulement une fois celui-ci relié à ce compte
      if (no) throw new Error(no);
      if (!(await loadMembers())[s.uid]) throw new Error(BLOCKED.none);
    } catch (err) {
      localStorage.removeItem(SESSION);
      throw err instanceof NetError ? new Error('Réseau coupé pendant la connexion. Réessayez.') : err;
    }
    return s;
  }

  // Les données et les changements en attente restent sur l'appareil.
  async function logout() {
    const s = session();
    localStorage.removeItem(SESSION);
    clearTimeout(timer);
    setStatus({ state: 'off', message: '' });
    if (s) await http('/auth/v1/logout?scope=local', { method: 'POST', headers: { authorization: `Bearer ${s.access}` } }).catch(() => {});
  }

  /* ---------- Réception ---------- */
  async function pull(quiet) {
    let { rev = 0, v } = await DB.meta('sync');
    // Ancienne version : tout relire une fois (propriétaire de chaque fiche, puis régions et fermetures,
    // que les versions précédentes ignoraient).
    if (v !== 3) {
      rev = 0;
      await DB.setMeta('sync', { v: 3, rev });
    }
    for (;;) {
      const rows = await api('/rest/v1/rpc/pull_records', asJSON({ after: rev, max: PAGE }));
      if (!rows.length) return;
      rev = rows[rows.length - 1].rev;
      const applied = await DB.applyRemote(rows, rev);
      if (applied.some(a => a.store === 'photos')) photosToCheck = true;
      if (applied.length) {
        await onChange(quiet ? applied.map(a => ({ ...a, lost: false })) : applied);
        channel?.postMessage(applied);
      }
      if (rows.length < PAGE) return;
    }
  }

  /* ---------- Envoi ---------- */
  async function toItem(entry) {
    const { store, id } = entry;
    const o = await DB.get(store, id);
    if (o) {
      const { blob, ...data } = o;
      Object.keys(data).forEach(k => { if (k[0] === '_') delete data[k]; }); // champs internes
      return { store, id, data, updated: o.updated || o.created || 1, deleted: false };
    }
    const d = await DB.get('deletions', entry.key);
    return d ? { store, id, updated: d.deleted, deleted: true } : null;
  }

  // Envoie un lot. Une fiche refusée par le serveur est isolée, pour ne pas bloquer les autres.
  async function pushBatch(batch) {
    if (!batch.length) return;
    try {
      const res = await api('/rest/v1/rpc/push_records', { ...asJSON({ items: batch.map(b => b.item) }), timeout: 60000 });
      // Le fichier d'une photo supprimée reste sur le serveur : il permet de la rétablir après une erreur.
      await DB.clearOutbox(batch.map(b => b.entry));
      // Trop de suppressions en une heure : le serveur a gardé ces fiches, elles reviennent à la réception suivante.
      const held = res.filter(x => x.held).length;
      if (held) onHeld(held);
      // Refusé par les droits : la version partagée revient à la réception suivante. Une fiche que la base ne connaît pas
      // reste sur cet appareil, marquée comme non partagée : rien de ce qui a été saisi n'est perdu.
      const denied = res.filter(x => x.denied);
      if (denied.length) {
        const kept = denied.filter(x => x.unknown).map(x => ({ store: x.r_store, id: x.r_id, same: true }));
        for (const k of kept) await DB.patch(k.store, k.id, { _denied: true });
        if (kept.length) await onChange(kept);
        onDenied(denied.filter(x => x.r_store !== 'photos').length || denied.length, kept.filter(x => x.store !== 'photos').length);
      }
      // Fiche privée d'un autre membre : elle n'a rien à faire ici.
      const refused = res.filter(x => x.refused).map(x => ({ store: x.r_store, id: x.r_id, deleted: true, hidden: true, lost: true }));
      if (refused.length) {
        await DB.dropLocal(refused);
        await onChange(refused);
        channel?.postMessage(refused);
      }
    } catch (err) {
      const data = err instanceof HttpError && [400, 409, 413, 422].includes(err.code);
      if (!data) throw err;
      if (batch.length === 1) { status.refused++; console.warn('Fiche refusée :', batch[0].entry.key, err.message); return; }
      const half = batch.length >> 1;
      await pushBatch(batch.slice(0, half));
      await pushBatch(batch.slice(half));
    }
  }

  async function pushRecords() {
    const entries = await DB.getAll('outbox');
    const isUpload = e => e.store === 'photos';
    // Même ordre que dans push_records : régions et sentiers d'abord, sentiers et régions supprimés en dernier.
    // La base retrouve ainsi la région de chaque fiche, donc les droits qui s'y appliquent.
    const rank = ({ store }, item) => (item.deleted ? { trails: 11, regions: 12 }[store] || 10 : { regions: 0, trails: 1, shapes: 2, rounds: 5 }[store] ?? 3);
    let batch = [], size = 0, sent = 0;
    const flush = async () => { await pushBatch(batch); sent += batch.length; batch = []; size = 0; await count(); };
    const add = async (entry, item) => {
      const len = JSON.stringify(item).length;
      if (batch.length && (batch.length >= BATCH || size + len > BATCH_CHARS)) await flush();
      batch.push({ entry, item });
      size += len;
    };
    const ready = [];
    for (const entry of entries.filter(e => !isUpload(e))) {
      const item = await toItem(entry);
      if (item) ready.push([entry, item]); else await DB.clearOutbox([entry]);
    }
    ready.sort((a, b) => rank(...a) - rank(...b));
    for (const [entry, item] of ready) await add(entry, item);
    if (batch.length) await flush();
    // Une photo n'est annoncée aux autres qu'une fois son fichier arrivé.
    for (const entry of entries.filter(isUpload)) {
      const ph = await DB.get('photos', entry.id);
      // Photo d'une fiche refusée par les droits : elle reste sur l'appareil, avec elle.
      if (ph && ((await DB.get('points', ph.pointId)) || (await DB.get('structures', ph.pointId)))?._denied) {
        await DB.patchPhoto(ph.id, { _denied: true });
        await DB.clearOutbox([entry]);
        continue;
      }
      if (ph?.blob && !ph._up) {
        try {
          await api(`/storage/v1/object/photos/${encodeURIComponent(ph.id)}`, {
            method: 'POST', body: ph.blob, timeout: 120000,
            headers: { 'content-type': ph.blob.type || 'image/jpeg', 'x-upsert': 'false' },
          });
        } catch (err) {
          const there = err instanceof HttpError && (err.code === 409 || /already exists|duplicate/i.test(err.message));
          if (!there) { // déjà sur le serveur (envoi interrompu juste après le dépôt) : rien à refaire
            if (!(err instanceof HttpError) || ![400, 403, 413, 415, 422].includes(err.code)) throw err;
            status.refused++;
            if (ph.kind === 'audio') oldBase = true; // la base n'accepte pas encore les notes vocales
            console.warn('Fichier refusé :', ph.id, err.message);
            continue;
          }
        }
        await DB.patchPhoto(ph.id, { _up: true });
      }
      const item = await toItem(entry);
      if (item) { await add(entry, item); await flush(); } else await DB.clearOutbox([entry]);
    }
    return sent;
  }

  /* ---------- Photos des autres appareils ---------- */
  async function fetchPhotos() {
    if (!photosToCheck) return;
    const missing = (await DB.getAll('photos')).filter(ph => !ph.blob);
    let left = missing.length, failed = 0;
    setStatus({ photos: left });
    for (const ph of missing) {
      try {
        const blob = await api(`/storage/v1/object/authenticated/photos/${encodeURIComponent(ph.id)}`, { as: 'blob', timeout: 120000 });
        await DB.patchPhoto(ph.id, { blob });
        onChange([{ store: 'photos', id: ph.id }]);
      } catch (err) {
        if (!(err instanceof HttpError) || ![400, 404].includes(err.code)) throw err;
        failed++; // fichier absent du serveur : on réessaiera au prochain démarrage
      }
      setStatus({ photos: --left });
    }
    photosToCheck = false;
    if (failed) console.warn(`${failed} photo(s) introuvable(s) sur le serveur`);
  }

  /* ---------- Cycle ---------- */
  async function count() {
    setStatus({ pending: (await DB.getAll('outbox')).length });
  }

  async function cycle() {
    const { linked, quiet, uid } = await DB.meta('sync');
    if (!session()) { setStatus({ state: 'off' }); return; }
    // Connexion interrompue avant la fin (page fermée pendant les questions) : la reprendre.
    if (!linked) { setStatus({ state: 'auth', message: 'Connexion à terminer : reconnectez-vous.' }); return; }
    if (!uid) await DB.setMeta('sync', { uid: session().uid });
    else if (uid !== session().uid) { // données d'un autre compte : l'app demande d'abord quoi en faire
      setStatus({ state: 'auth', message: 'Connexion à terminer : reconnectez-vous.' });
      return;
    }
    owner = session().uid;
    setStatus({ state: 'busy', message: '', refused: 0 });
    oldBase = false;
    try {
      const no = await loadAccess();
      if (no) { await count(); setStatus({ state: 'blocked', message: no }); return; }
      if (Date.now() - membersAt > NAMES_EVERY) await loadMembers(); // nouveaux inscrits, prénoms changés
      await pull(quiet);
      const hold = !!pauseNow() && !pause.mine; // maintenance : on reçoit, on n'envoie pas
      if (!hold && await pushRecords()) await pull(quiet);
      if (quiet) await DB.setMeta('sync', { quiet: false });
      await fetchPhotos();
      const last = Date.now();
      await DB.setMeta('sync', { last });
      await count();
      if (hold) { setStatus({ state: 'paused', last, message: '' }); return; }
      setStatus({ state: status.refused ? 'error' : 'ok', last, message: oldBase ? 'note vocale refusée : la base partagée doit être mise à jour (script Supabase)' : status.refused ? `${status.refused > 1 ? `${status.refused} fiches refusées` : '1 fiche refusée'} par le serveur` : '' });
    } catch (err) {
      await count().catch(() => {});
      if (!session()) setStatus({ state: 'off' });
      else if (err instanceof AuthError) setStatus({ state: 'auth', message: 'Session expirée : reconnectez-vous.' });
      else if (err instanceof NetError) setStatus({ state: 'offline', message: '' });
      else if (err.code === 503 && /^Maintenance/.test(err.message)) setStatus({ state: 'paused', message: '' }); // commencée pendant l'échange
      else {
        console.error(err);
        const old = err instanceof HttpError && err.code === 404;
        setStatus({ state: 'error', message: old ? 'la base partagée doit être mise à jour (script Supabase)' : err.message });
      }
    }
  }

  // Un seul échange à la fois, tous onglets confondus. Un onglet figé en arrière-plan peut garder le verrou
  // sans jamais le rendre : après un délai, on le lui reprend (un échange en double est sans effet).
  async function exclusive() {
    if (!navigator.locks) return cycle();
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), LOCK_WAIT);
    try {
      return await navigator.locks.request(LOCK, { signal: ctl.signal }, () => { clearTimeout(t); return cycle(); });
    } catch (err) {
      if (!ctl.signal.aborted) throw err;
      return navigator.locks.request(LOCK, { steal: true }, cycle);
    } finally { clearTimeout(t); }
  }
  function run() {
    if (!session()) return Promise.resolve();
    if (running) { again = true; return running; }
    clearTimeout(timer);
    running = exclusive()
      .catch(err => console.error(err))
      .finally(() => {
        running = null;
        if (again) { again = false; plan(500); } else plan(EVERY);
      });
    return running;
  }
  function plan(ms) {
    clearTimeout(timer);
    if (session() && status.state !== 'auth' && document.visibilityState === 'visible') timer = setTimeout(run, ms);
  }

  return {
    login, logout, run, session,
    // Appel d'une fonction de la base avec la session (inscription aux notifications push, par exemple).
    rpc: (name, args) => api(`/rest/v1/rpc/${name}`, asJSON(args)),
    offline: err => err instanceof NetError,
    // La base a compris la demande et l'a refusée : inutile de la renvoyer telle quelle.
    refused: err => err instanceof HttpError && err.code >= 400 && err.code < 500 && ![401, 408, 429].includes(err.code),
    // Fonction « equipe » : invitation, mot de passe, suppression d'un compte. signed : avec la session en cours.
    account: (body, signed = false) => (signed ? api : http)('/functions/v1/equipe', { ...asJSON(body), timeout: 30000 }),
    // Prénoms, rôles ou régions changés à l'instant : relus tout de suite.
    refreshTeam: () => { membersAt = 0; return run(); },
    // Échange demandé à la main : retente aussi les photos et notes vocales qui manquent.
    now: () => { photosToCheck = true; return run(); },
    idle: () => Promise.resolve(running),
    name: id => members[id] || '',
    team: () => Object.entries(members).map(([id, name]) => ({ id, name: String(name || '').trim() })),
    // Vrai si la fiche appartient au compte de cet appareil (ou n'a pas encore été envoyée).
    mine: r => !r._cby || r._cby === owner,
    // Auteur au sens des droits. Une fiche reçue sans auteur (compte supprimé) n'est à personne.
    author: r => r._cby === undefined || r._cby === owner,
    // Vrai si les données de l'appareil viennent d'un autre compte que celui connecté.
    otherAccount: async () => { const { uid } = await DB.meta('sync'); return !!uid && uid !== session()?.uid; },
    status: () => ({ ...status }),
    pause: pauseNow,
    planned: () => (pause && Date.parse(pause.start) > Date.now() ? pause : null),
    linked: async () => !!(await DB.meta('sync')).linked,
    // Rattache l'appareil au réseau partagé : toutes ses fiches seront envoyées.
    async link() {
      await DB.enqueueAll();
      await DB.setMeta('sync', { linked: true, quiet: true, rev: 0, v: 3, uid: session().uid });
    },
    async start(handlers) {
      onChange = handlers.onChange;
      onStatus = handlers.onStatus;
      onHeld = handlers.onHeld || onHeld;
      onDenied = handlers.onDenied || onDenied;
      onAccess = handlers.onAccess || onAccess;
      onPause = handlers.onPause || onPause;
      access = (await DB.meta('access')).value || null;
      members = (await DB.meta('members')).list || {};
      const { last = 0, uid = null } = await DB.meta('sync');
      owner = uid || session()?.uid || null;
      setStatus({ last, state: session() ? 'busy' : 'off' });
      window.addEventListener('db-changed', () => {
        if (!session()) return;
        count();
        if (running) again = true; else plan(1500);
      });
      window.addEventListener('online', run);
      window.addEventListener('offline', () => { if (session()) setStatus({ state: 'offline' }); });
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') run(); else clearTimeout(timer);
      });
      // Un autre onglet a reçu des changements : celui-ci les affiche aussi.
      if (channel) channel.onmessage = e => onChange(e.data.map(a => ({ ...a, lost: false })));
      run();
    },
  };
})();

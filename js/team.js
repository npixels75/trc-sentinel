/* Équipe : ce que la personne connectée peut faire, et les écrans Utilisateurs, Invitation et Droits des rôles.
   Les règles sont celles de la base (check_change, supabase/schema.sql), qui a toujours le dernier mot : ici, elles
   servent à ne proposer que ce qui sera accepté, même sans réseau. Changer l'une demande de changer l'autre. */
const Team = (() => {
  'use strict';
  const ROLES = { admin: 'Administrateur', gestionnaire: 'Gestionnaire', equipier: 'Équipier', visiteur: 'Visiteur' };
  const PLURALS = { admin: 'Administrateurs', gestionnaire: 'Gestionnaires', equipier: 'Équipiers' };
  const BADGE = { admin: 'ouvert', gestionnaire: 'nouveau', equipier: '' };
  const PASS_MIN = 10; // la même longueur que dans supabase/functions/equipe
  // [droit, libellé, précision, gestionnaires seulement]
  const RIGHTS = [
    ['Sur le terrain', [
      ['signaler', 'Signaler un problème, avec photo'],
      ['siens', 'Modifier et supprimer ses propres signalements'],
      ['tache', 'Faire avancer une tâche', 'État, heures, photos après travaux'],
      ['controle', 'Faire une tournée ou contrôler un ouvrage'],
      ['etat', 'Changer l\'état d\'un sentier', 'Ouvert, en travaux, fermé'],
    ]],
    ['Gérer le réseau', [
      ['sentiers', 'Créer et modifier les sentiers', 'Tracé, nom, difficulté'],
      ['ouvrages', 'Créer et modifier ouvrages et parkings'],
      ['fermetures', 'Créer et lever une fermeture'],
      ['projets', 'Gérer projets et checklists'],
      ['dessins', 'Dessiner sur la carte'],
      ['suppr', 'Modifier et supprimer les fiches des autres', 'Récupérable pendant 180 jours'],
      ['secteurs', 'Modifier sa région et ses secteurs'],
      ['valider', 'Valider les signalements du public', 'Envoyés sans compte depuis la carte publique'],
      ['chasse', 'Organiser une chasse aux trésors', 'Trésors, dates et trouvailles'],
    ]],
    ['Données', [
      ['rapport', 'Créer un rapport'],
      ['export', 'Exporter (GPX, sauvegarde)'],
      ['import', 'Importer des fichiers'],
    ]],
    ['Équipe', [
      ['inviter', 'Inviter des équipiers dans sa région', '', true],
      ['retirer', 'Suspendre un équipier de sa région', 'Seulement s\'il n\'a pas d\'autre région', true],
    ]],
  ];

  /* ---------- Mes droits ---------- */
  // null : aucune limite (app sans compte, ou base partagée pas encore mise à jour).
  let access = null;
  const free = () => !access || access.role === 'admin';
  const can = right => free() || (access.rights || []).includes(right);
  const regions = () => (access && access.regions) || [];
  // Même règle que private.in_scope : une fiche sans région n'est modifiable que par son auteur.
  const inScope = (places, author) => places.every(p => (p ? regions().includes(p) : author));

  const LIMITED = {
    points: (cur) => [...(can('tache') && ['probleme', 'tache'].includes(cur.type) ? ['tache'] : []), ...(can('projets') ? ['projets'] : [])],
    trails: () => (can('etat') ? ['etat'] : []),
    structures: () => (can('controle') ? ['controle'] : []),
  };
  const MANAGE = { trails: 'sentiers', structures: 'ouvrages', projects: 'projets', checklists: 'projets', rounds: 'controle', closures: 'fermetures', regions: 'secteurs' };
  // Peut-on enregistrer cette fiche ? all : tout ; limited : seulement ce que couvrent ces droits.
  // o : { fresh (nouvelle), author (c'est la mienne), places (ses régions) }
  function edit(store, rec, o) {
    if (free()) return { all: true, limited: [] };
    if (!inScope(o.places, o.author || o.fresh)) return { all: false, limited: [], away: o.places.some(p => p && !regions().includes(p)) };
    let all;
    if (store === 'points') all = o.fresh ? can('signaler') : (o.author && can('siens')) || can('suppr');
    else if (store === 'shapes') all = can('dessins') || (can('fermetures') && rec.category === 'fermeture');
    else all = can(MANAGE[store]);
    return { all, limited: all || o.fresh ? [] : (LIMITED[store]?.(rec) || []) };
  }
  function remove(store, rec, o) {
    if (free()) return true;
    if (!inScope(o.places, o.author)) return false;
    if (store === 'closures') return can('fermetures');
    if (store === 'regions') return can('secteurs') && !!rec.parentId;
    return can('suppr') || (o.author && edit(store, rec, o).all);
  }

  /* ---------- Écrans ---------- */
  let ui = null; // outils de js/app.js : modal, formModal, goRow, goGroup, esc, toast, confirmBox, regions, regionName…
  let last = null; // dernière liste reçue, pour le résumé des réglages
  const manages = () => !!access && !access.suspended && (access.role === 'admin' || (access.role === 'gestionnaire' && (can('inviter') || can('retirer'))));
  const isAdmin = () => access?.role === 'admin';
  // Le super-admin : un seul administrateur, qui gère aussi la maintenance et les comptes administrateurs (private.is_lead).
  // Vrai pour tous les administrateurs tant que personne n'est choisi, ou si la base n'est pas encore à jour.
  const isLead = () => isAdmin() && access.lead !== false;

  const day = ts => new Date(ts).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', ...(new Date(ts).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
  function until(ts) {
    const d = new Date(ts), t = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    return `${d.toDateString() === new Date().toDateString() ? 'aujourd\'hui' : 'demain'} ${t}`;
  }
  const where = u => (u.role === 'admin' ? 'Tout le réseau' : u.regions.map(ui.regionName).filter(Boolean).join(', ') || 'Aucune région');
  const origin = u => (u.by ? `Compte créé par ${u.by}, le ${day(u.created)}` : 'Compte d\'origine');
  const NOT_READY = 'La base partagée doit être mise à jour (voir supabase/EQUIPE.md).';
  function explain(err) {
    if (/Réseau indisponible/.test(err.message)) return 'Pas de réseau : la gestion de l\'équipe demande Internet.';
    if (/PGRST202|Could not find the function|Requested function was not found/i.test(err.message)) return NOT_READY;
    return err.message;
  }
  // Fenêtre d'attente pendant un appel au serveur. Sans elle, sur un réseau lent, on pouvait ouvrir une autre
  // fenêtre, que la réponse remplaçait ensuite. stop : simple lecture, que l'on peut abandonner (renvoie alors LEFT).
  const LEFT = Symbol('abandonné');
  async function busy(fn, stop = false) {
    const shown = ui.modal({ title: 'Un instant…', html: '<p>Échange avec le réseau partagé.</p>', buttons: stop ? [{ label: 'Fermer', value: null }] : [] });
    const m = document.getElementById('modal'), card = m.querySelector('.modal-card');
    card.classList.add('wait-card');
    if (!stop) { m.onclick = null; card.tabIndex = -1; card.focus(); }
    try {
      return await (stop ? Promise.race([fn(), shown.then(() => LEFT)]) : fn());
    } finally {
      if (card.isConnected) { m.hidden = true; m.innerHTML = ''; }
    }
  }
  // Appel au serveur, avec un message clair en cas d'échec. Renvoie undefined si l'appel a échoué ou a été abandonné.
  async function ask(fn, stop) {
    try { const out = await busy(fn, stop); return out === LEFT ? undefined : out ?? null; } catch (err) { ui.toast(explain(err), 'error'); return undefined; }
  }
  const load = async () => { const l = await ask(() => Sync.rpc('team_list', {}), true); if (l) last = l; return l; };
  function summary() {
    if (!last) return isAdmin() ? 'Qui a accès, et à quelles régions' : 'Les équipiers de vos régions';
    const n = last.users.length, w = last.invites.length;
    return `${n} inscrit${n > 1 ? 's' : ''}${w ? `, ${w} invitation${w > 1 ? 's' : ''} en attente` : ''}`;
  }
  const settingsRows = () => (!manages() ? '' : ui.goGroup('Équipe',
    ui.goRow('users', 'Utilisateurs', summary()) +
    (can('inviter') ? ui.goRow('invite', 'Inviter une personne', 'Crée un lien à lui envoyer') : '') +
    (isAdmin() ? ui.goRow('roles', 'Droits des rôles', 'Ce que peuvent faire gestionnaires et équipiers') : '')));

  // Fenêtre à lignes : renvoie la ligne touchée, ou null.
  async function choose(title, html, button = { label: 'Fermer', cls: 'primary', value: null }) {
    let pick = null;
    const shown = ui.modal({ title, html, buttons: [button] });
    const card = document.querySelector('#modal .modal-card');
    card.scrollTop = 0; // le bouton du bas vient de prendre le focus
    card.querySelector('.modal-body').addEventListener('click', e => {
      const b = e.target.closest('[data-pick]');
      if (!b) return;
      pick = b.dataset.pick;
      card.querySelector('.modal-actions .btn').click();
    });
    await shown;
    return pick;
  }

  /* ---------- Utilisateurs ---------- */
  const filter = { role: '', region: '' };
  async function showUsers() {
    for (;;) {
      const l = await load();
      if (!l) return;
      const people = [...l.users.map(u => ({ ...u, kind: 'u' })), ...l.invites.map(i => ({ ...i, kind: 'i' }))].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
      const row = u => {
        const wait = u.kind === 'i';
        const badge = u.suspended ? ['ferme', 'Suspendu'] : wait ? (u.expires > Date.now() ? ['en_cours', 'En attente'] : ['late', 'Lien expiré']) : [BADGE[u.role], u.lead ? 'Super-admin' : ROLES[u.role]];
        const info = wait ? `Invitation de ${u.by || '—'}${u.expires > Date.now() ? `, lien valable jusqu'à ${until(u.expires)}` : ''}` : origin(u);
        return `<button type="button" class="go-row user-row" data-pick="${u.kind}:${ui.esc(u.id)}"><span class="av${wait ? ' wait' : u.suspended ? ' off' : ''}" aria-hidden="true">${ui.esc(u.name[0].toUpperCase())}</span>
          <span><b>${ui.esc(u.name)}</b><small>${ui.esc(where(u))}<br>${ui.esc(info)}</small></span><em class="badge ${badge[0]}">${badge[1]}</em></button>`;
      };
      const fits = u => (!filter.role || u.role === filter.role) && (!filter.region || u.role === 'admin' || u.regions.includes(filter.region));
      const list = () => { const shown = people.filter(fits); return shown.length ? shown.map(row).join('') : '<p class="hint user-none">Personne ne correspond.</p>'; };
      const chip = (k, label) => `<button type="button" class="chip${filter.role === k ? ' on' : ''}" data-role="${k}" aria-pressed="${filter.role === k}">${label} ${people.filter(u => !k || u.role === k).length}</button>`;
      const chips = () => chip('', 'Tous') + Object.keys(PLURALS).filter(k => people.some(u => u.role === k)).map(k => chip(k, PLURALS[k])).join('');
      const regs = ui.regions().filter(r => isAdmin() || regions().includes(r.id));
      if (!regs.some(r => r.id === filter.region)) filter.region = '';
      if (filter.role && !people.some(u => u.role === filter.role)) filter.role = '';
      const shown = choose('Utilisateurs', `${isAdmin() ? `<div class="chips" id="u-chips">${chips()}</div>` : '<p class="hint">Les équipiers de vos régions, et vos invitations.</p>'}
        ${regs.length > 1 ? `<div class="field user-reg"><select id="u-region" aria-label="Filtrer par région"><option value="">Toutes les régions</option>${regs.map(r => `<option value="${ui.esc(r.id)}" ${filter.region === r.id ? 'selected' : ''}>${ui.esc(r.name)}</option>`).join('')}</select></div>` : ''}
        <div class="go-group" id="u-list">${list()}</div>
        ${can('inviter') ? '<button type="button" class="btn user-add" data-pick="new">＋ Inviter une personne</button>' : ''}`);
      const m = document.getElementById('modal');
      m.querySelector('#u-chips')?.addEventListener('click', e => {
        const c = e.target.closest('[data-role]');
        if (!c) return;
        filter.role = c.dataset.role;
        m.querySelector('#u-chips').innerHTML = chips();
        m.querySelector('#u-list').innerHTML = list();
      });
      m.querySelector('#u-region')?.addEventListener('change', e => { filter.region = e.target.value; m.querySelector('#u-list').innerHTML = list(); });
      const pick = await shown;
      if (!pick) return;
      if (pick === 'new') await showInvite();
      else {
        const u = people.find(x => `${x.kind}:${x.id}` === pick);
        await (u.kind === 'i' ? showPending(u) : showUser(u));
      }
    }
  }

  /* ---------- Rôle et régions, dans une fenêtre ---------- */
  function rolesFor(u) { return isLead() || u.role === 'admin' ? ['admin', 'gestionnaire', 'equipier'] : isAdmin() ? ['gestionnaire', 'equipier'] : ['equipier']; }
  const ownRole = u => (u.lead ? 'Vous êtes super-admin : transmettez d\'abord ce rôle à un autre administrateur.'
    : `Personne ne change son propre rôle : ${isLead() ? 'un autre administrateur' : 'le super-admin'} peut le faire.`);
  function grantHTML(u, fixed) {
    const regs = ui.regions().filter(r => isAdmin() || regions().includes(r.id));
    const roles = rolesFor(u);
    return `<div class="field"><span class="label">Rôle</span><div class="seg" id="g-role">${roles.map(k =>
        `<button type="button" data-v="${k}" class="${u.role === k ? 'on' : ''}" aria-pressed="${u.role === k}" ${fixed ? 'disabled' : ''}>${ROLES[k]}</button>`).join('')}</div>
        ${fixed ? `<span class="hint">${ui.esc(ownRole(u))}</span>` : ''}</div>
      <div class="field" id="g-regions" ${u.role === 'admin' ? 'hidden' : ''}><span class="label">Région(s)</span>${regs.length
        ? `<div class="check-list">${regs.map(r => `<label class="check"><input type="checkbox" value="${ui.esc(r.id)}" ${u.regions.includes(r.id) ? 'checked' : ''}><span>${ui.esc(r.name)}</span></label>`).join('')}</div>`
        : '<span class="hint">Aucune région : créez-en une dans ⋯ › Régions et secteurs.</span>'}
        <span class="hint" id="g-hint">${hint(u.role)}</span></div>`;
  }
  const hint = role => (role === 'gestionnaire' ? 'Un gestionnaire s\'occupe de ses régions et peut y inviter des équipiers.' : 'Un équipier travaille dans ses régions. Il voit les autres, sans les modifier.');
  function bindGrant(m) {
    m.querySelector('#g-role')?.addEventListener('click', e => {
      const b = e.target.closest('button[data-v]:not(:disabled)');
      if (!b) return;
      m.querySelectorAll('#g-role button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); });
      m.querySelector('#g-regions').hidden = b.dataset.v === 'admin';
      m.querySelector('#g-hint').textContent = hint(b.dataset.v);
    });
  }
  const readGrant = m => {
    const role = m.querySelector('#g-role .on')?.dataset.v || 'equipier';
    return { role, regions: role === 'admin' ? [] : [...m.querySelectorAll('#g-regions input:checked')].map(i => i.value) };
  };

  async function showInvite() {
    const mine = ui.regions().filter(r => isAdmin() || regions().includes(r.id));
    let v = { name: '', email: '', role: 'equipier', regions: mine.length === 1 ? [mine[0].id] : [] }, error = '';
    for (;;) {
      const shown = ui.formModal({
        title: 'Inviter une personne', okLabel: 'Créer le lien',
        html: `${error ? `<p class="form-error" role="alert">${ui.esc(error)}</p>` : ''}<div class="modal-fields">
          <div class="field"><label for="i-name">Prénom</label><input type="text" id="i-name" maxlength="80" autocomplete="off" value="${ui.esc(v.name)}"></div>
          <div class="field"><label for="i-mail">E-mail (sert à se connecter)</label><input type="email" id="i-mail" maxlength="200" autocomplete="off" autocapitalize="off" spellcheck="false" value="${ui.esc(v.email)}"></div>
          ${grantHTML(v)}</div>`,
        read: m => ({ name: m.querySelector('#i-name').value.trim(), email: m.querySelector('#i-mail').value.trim(), ...readGrant(m) }),
      });
      const m = document.getElementById('modal');
      bindGrant(m);
      if (!error) m.querySelector('#i-name').focus(); else m.querySelector('.modal-card').scrollTop = 0;
      const out = await shown;
      if (!out) return;
      v = out;
      if (!v.name) { error = 'Indiquez le prénom.'; continue; }
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email)) { error = 'Indiquez une adresse e-mail valable.'; continue; }
      if (v.role !== 'admin' && !v.regions.length) { error = 'Choisissez au moins une région.'; continue; }
      if (v.role === 'admin' && !(await ui.confirmBox('Inviter un administrateur ?', `<b>${ui.esc(v.name)}</b> pourra tout modifier dans tout le réseau, gérer les comptes et changer les droits.`, 'Créer le lien'))) { error = ''; continue; }
      try {
        const link = await busy(() => Sync.rpc('team_invite', { name_: v.name, email_: v.email, role_: v.role, regions_: v.regions }));
        last = null;
        return showLink(v.name, link);
      } catch (err) { error = explain(err); }
    }
  }

  const linkFor = token => `${location.origin}${location.pathname}#invitation=${token}`;
  async function showLink(name, link, reset = false) {
    const url = linkFor(link.token);
    const text = reset ? `${name}, voici le lien pour choisir un nouveau mot de passe VigiTrail (valable 24 heures) :`
      : `${name}, voici votre accès à VigiTrail. Ouvrez ce lien et choisissez votre mot de passe (valable 24 heures) :`;
    const shown = ui.modal({
      title: reset ? 'Lien prêt' : 'Invitation prête',
      html: `<p>Envoyez ce lien à <b>${ui.esc(name)}</b>, et à personne d'autre : il donne accès à son compte. Il sert une seule fois et reste valable 24 heures.</p>
        <input type="text" class="link-box" id="k-url" readonly value="${ui.esc(url)}" aria-label="Lien à envoyer">
        <div class="actions-row link-acts"><button type="button" class="btn" id="k-copy">Copier</button>${navigator.share ? '<button type="button" class="btn primary" id="k-share">Partager</button>' : ''}</div>
        <p class="hint">Ce lien ne sera plus affiché. ${reset ? 'Perdu ou expiré ? Créez-en un autre de la même façon.' : 'Perdu ou expiré ? Un nouveau se crée dans Utilisateurs, en touchant son nom.'}</p>`,
      buttons: [{ label: 'Fermer', value: null }],
    });
    const m = document.getElementById('modal'), box = m.querySelector('#k-url'), copy = m.querySelector('#k-copy');
    box.addEventListener('focus', () => box.select());
    copy.addEventListener('click', async () => {
      let ok = false;
      try { await navigator.clipboard.writeText(url); ok = true; } catch (_) { box.focus(); box.select(); try { ok = document.execCommand('copy'); } catch (__) { /* sélectionné, à copier à la main */ } }
      copy.textContent = ok ? 'Lien copié' : 'Lien sélectionné';
    });
    m.querySelector('#k-share')?.addEventListener('click', () => navigator.share({ title: 'VigiTrail', text, url }).catch(() => {}));
    await shown;
  }

  async function showPending(i) {
    const live = i.expires > Date.now();
    const pick = await choose(i.name, `<p class="hint">${ui.esc(i.email)} · ${ROLES[i.role]} · ${ui.esc(where(i))}<br>${live ? `Invitation en attente, lien valable jusqu'à ${until(i.expires)}.` : 'Le lien a expiré sans avoir servi.'}</p>
      <div class="go-group">${pickRow('again', 'Créer un nouveau lien', live ? 'L\'ancien lien ne marchera plus' : 'Valable 24 heures')}${pickRow('cancel', 'Annuler l\'invitation', '', 'danger')}</div>`);
    if (pick === 'again') { const l = await ask(() => Sync.rpc('team_invite_again', { id_: i.id })); if (l) await showLink(i.name, l); }
    if (pick === 'cancel' && await ui.confirmBox('Annuler cette invitation ?', `Le lien envoyé à <b>${ui.esc(i.name)}</b> ne marchera plus.`, 'Annuler l\'invitation', true)) {
      if (await ask(() => Sync.rpc('team_invite_cancel', { id_: i.id })) !== undefined) ui.toast('Invitation annulée');
    }
  }
  const pickRow = (k, title, sub = '', cls = '') => ui.goRow('', title, sub, cls).replace('data-go=""', `data-pick="${k}"`);

  async function showUser(u) {
    const self = u.id === Sync.session()?.uid;
    if (u.guarded) { // compte administrateur, vu par un autre administrateur que le super-admin
      await choose(u.name, `<p class="hint">${ui.esc(u.email)}<br>${ui.esc(origin(u))}${u.suspended ? '<br><b class="late-txt">Accès suspendu</b>' : ''}</p>
        <p>${u.lead ? 'Super-admin' : ROLES[u.role]} · ${ui.esc(where(u))}</p><p class="hint">Seul le super-admin peut modifier un compte administrateur.</p>`);
      return;
    }
    const acts = `<div class="go-group user-acts">
      ${access.named && !self && u.role === 'admin' && !u.suspended ? pickRow('lead', 'Nommer super-admin…', 'À votre place : maintenance et comptes administrateurs') : ''}
      ${isAdmin() && !self ? pickRow('reset', 'Mot de passe oublié', 'Crée un lien pour en choisir un nouveau') : ''}
      ${u.suspendable ? pickRow('suspend', u.suspended ? 'Rétablir l\'accès' : 'Suspendre l\'accès', u.suspended ? 'La personne retrouve son rôle et ses régions' : 'Coupe l\'accès tout de suite. Ses fiches restent') : ''}
      ${isAdmin() && !self ? pickRow('delete', 'Supprimer le compte…', '', 'danger') : ''}</div>`;
    const head = `<p class="hint">${ui.esc(u.email)}<br>${ui.esc(origin(u))}${u.lead ? '<br><b>Super-admin</b> : maintenance et comptes administrateurs' : ''}${u.suspended ? '<br><b class="late-txt">Accès suspendu</b>' : ''}</p>`;
    let pick = null;
    if (!isAdmin()) pick = await choose(u.name, `${head}<p>${ROLES[u.role]} · ${ui.esc(where(u))}</p>${u.suspendable ? acts : '<p class="hint">Cette personne travaille aussi dans une région qui n\'est pas la vôtre : seul un administrateur peut suspendre son accès.</p>'}`);
    else {
      const shown = ui.formModal({
        title: u.name, okLabel: 'Enregistrer', cancel: 'Fermer',
        html: `${head}<div class="modal-fields"><div class="field"><label for="i-name">Prénom</label><input type="text" id="i-name" maxlength="80" autocomplete="off" value="${ui.esc(u.name)}"></div>${grantHTML(u, self)}</div>${acts}`,
        read: m => ({ name: m.querySelector('#i-name').value.trim(), ...readGrant(m) }),
      });
      const m = document.getElementById('modal');
      bindGrant(m);
      m.querySelector('.modal-card').scrollTop = 0;
      m.querySelector('.user-acts').addEventListener('click', e => { const b = e.target.closest('[data-pick]'); if (b) { pick = b.dataset.pick; m.querySelector('.modal-actions .ghost').click(); } });
      const out = await shown;
      if (out) {
        if (out.role !== 'admin' && !out.regions.length) { ui.toast('Choisissez au moins une région.', 'error'); return showUser({ ...u, ...out, name: out.name || u.name }); }
        if (out.role === 'admin' && u.role !== 'admin' && !(await ui.confirmBox('Nommer administrateur ?', `<b>${ui.esc(out.name)}</b> pourra tout modifier dans tout le réseau, gérer les comptes et changer les droits.`, 'Nommer administrateur'))) return;
        if (await ask(() => Sync.rpc('team_update', { user_: u.id, name_: out.name, role_: out.role, regions_: out.regions })) !== undefined) { ui.toast('Utilisateur enregistré'); Sync.refreshTeam(); }
        return;
      }
    }
    const nom = `<b>${ui.esc(u.name)}</b>`;
    if (pick === 'reset') {
      if (!(await ui.confirmBox('Créer un lien de mot de passe ?', `${nom} pourra choisir un nouveau mot de passe. L'ancien marche encore jusque-là.`, 'Créer le lien'))) return;
      const l = await ask(() => Sync.rpc('team_reset', { user_: u.id }));
      if (l) await showLink(u.name, l, true);
    }
    if (pick === 'lead') {
      if (!(await ui.confirmBox('Transmettre le rôle de super-admin ?', `${nom} pourra lancer la maintenance et gérer les comptes administrateurs, <b>y compris le vôtre</b>. Vous restez administrateur, sans ces pouvoirs. ${nom} seul pourra vous les rendre dans l'app.`, 'Transmettre', true))) return;
      if (await ask(() => Sync.rpc('team_give_lead', { user_: u.id })) !== undefined) { ui.toast(`${u.name} est maintenant super-admin.`); await Sync.now(); }
    }
    if (pick === 'suspend') {
      if (!u.suspended && !(await ui.confirmBox('Suspendre l\'accès ?', `${nom} ne pourra plus rien lire ni envoyer. Ce qui est déjà sur ses appareils y reste. Vous pourrez rétablir l'accès à tout moment.`, 'Suspendre', true))) return;
      if (await ask(() => Sync.rpc('team_suspend', { user_: u.id, on_: !u.suspended })) !== undefined) ui.toast(u.suspended ? 'Accès rétabli' : 'Accès suspendu');
    }
    if (pick === 'delete') {
      if (!(await ui.confirmBox('Supprimer ce compte ?', `Le compte de ${nom} sera supprimé définitivement. Ses fiches partagées restent, sans son nom. Ses fiches privées ne seront plus visibles par personne. Pour couper l'accès sans rien perdre, choisissez plutôt « Suspendre l'accès ».`, 'Supprimer le compte', true))) return;
      if (await ask(() => Sync.account({ action: 'supprimer', user: u.id }, true)) !== undefined) { ui.toast('Compte supprimé'); Sync.refreshTeam(); }
    }
  }

  /* ---------- Droits des rôles ---------- */
  async function showRoles() {
    const cur = await ask(() => Sync.rpc('team_rights', {}), true);
    if (!cur) return;
    const set = { gestionnaire: new Set(cur.gestionnaire), equipier: new Set(cur.equipier) };
    let tab = 'gestionnaire';
    const body = () => `<div class="seg" id="r-tabs">${['gestionnaire', 'equipier'].map(k => `<button type="button" data-v="${k}" class="${tab === k ? 'on' : ''}" aria-pressed="${tab === k}">${ROLES[k]}</button>`).join('')}</div>
      <p class="hint">Dans ses régions seulement. Tout le monde voit l'ensemble du réseau.${tab === 'equipier' ? ' Un équipier n\'a jamais plus de droits qu\'un gestionnaire.' : ''}</p>
      ${RIGHTS.map(([group, list]) => {
        const rows = list.filter(r => tab === 'gestionnaire' || !r[3]);
        return !rows.length ? '' : `<h4 class="go-label">${group}</h4><div class="check-list">${rows.map(([k, label, sub]) => {
          const off = tab === 'equipier' && !set.gestionnaire.has(k);
          return `<label class="check" ${off ? 'aria-disabled="true"' : ''}><input type="checkbox" value="${k}" ${set[tab].has(k) ? 'checked' : ''} ${off ? 'disabled' : ''}><span>${label}${off ? '<small>Le gestionnaire n\'a pas ce droit</small>' : sub ? `<small>${sub}</small>` : ''}</span></label>`;
        }).join('')}</div>`;
      }).join('')}
      <p class="hint">Toujours réservé aux administrateurs : créer une région, nommer un gestionnaire, modifier ces droits, supprimer un compte. Réservé au super-admin : la maintenance et les comptes administrateurs.</p>`;
    const shown = ui.formModal({ title: 'Droits des rôles', okLabel: 'Enregistrer', html: `<div id="r-body">${body()}</div>`, read: () => true });
    const box = document.getElementById('r-body');
    box.closest('.modal-card').scrollTop = 0;
    box.addEventListener('click', e => { const b = e.target.closest('#r-tabs button'); if (b) { tab = b.dataset.v; box.innerHTML = body(); } });
    box.addEventListener('change', e => {
      const k = e.target.value;
      if (e.target.checked) set[tab].add(k); else set[tab].delete(k);
      if (tab === 'gestionnaire' && !e.target.checked && set.equipier.delete(k)) ui.toast('Retiré aussi aux équipiers.');
    });
    if (!(await shown)) return;
    if (await ask(() => Sync.rpc('team_set_rights', { gestionnaire: [...set.gestionnaire], equipier: [...set.equipier] })) !== undefined) ui.toast('Droits enregistrés : ils s\'appliquent dès la prochaine synchronisation de chacun.');
  }

  /* ---------- Lien reçu : choisir son mot de passe ---------- */
  const TOKEN = /^#invitation=([0-9a-f]{64})$/;
  let opening = false;
  // done(e-mail, mot de passe, compte existant) : connexion, faite par js/app.js.
  async function openInvitation(done) {
    const token = (location.hash.match(TOKEN) || [])[1];
    if (!token || opening) return false;
    opening = true;
    const clear = () => history.replaceState(null, '', location.pathname + location.search);
    try {
      let info;
      try { info = await busy(() => Sync.account({ action: 'apercu', token })); } catch (err) {
        // Sans réseau, le lien reste dans l'adresse : il suffit de rouvrir la page.
        if (!/Réseau indisponible/.test(err.message)) clear();
        await ui.modal({ title: 'Invitation', html: `<p>${ui.esc(/Réseau indisponible/.test(err.message) ? 'Pas de réseau : rouvrez ce lien avec une connexion Internet.' : explain(err))}</p>`, buttons: [{ label: 'Fermer', cls: 'primary', value: null }] });
        return true;
      }
      const reset = info.kind === 'reset';
      let error = '';
      for (;;) {
        const shown = ui.formModal({
          title: reset ? 'Nouveau mot de passe' : `Bienvenue ${info.name}`, okLabel: reset ? 'Enregistrer' : 'Créer mon compte', cancel: 'Plus tard',
          html: `${error ? `<p class="form-error" role="alert">${ui.esc(error)}</p>` : `<p>${reset ? `Choisissez un nouveau mot de passe, ${ui.esc(info.name)}.` : `${ui.esc(info.by || 'Un administrateur')} vous invite sur VigiTrail. Choisissez votre mot de passe.`}</p>`}<div class="modal-fields">
            <div class="field"><label for="n-mail">E-mail</label><input type="email" id="n-mail" autocomplete="username" readonly value="${ui.esc(info.email)}"></div>
            <div class="field"><label for="n-pass">Mot de passe (${PASS_MIN} caractères au moins)</label><input type="password" id="n-pass" autocomplete="new-password" minlength="${PASS_MIN}" maxlength="72"></div>
            <div class="field"><label for="n-pass2">Le même, une deuxième fois</label><input type="password" id="n-pass2" autocomplete="new-password" maxlength="72"></div></div>`,
          read: m => ({ a: m.querySelector('#n-pass').value, b: m.querySelector('#n-pass2').value }),
        });
        document.getElementById('n-pass').focus();
        const v = await shown;
        if (!v) { clear(); return true; }
        if (v.a.length < PASS_MIN) { error = `Le mot de passe doit avoir au moins ${PASS_MIN} caractères.`; continue; }
        if (v.a !== v.b) { error = 'Les deux mots de passe sont différents.'; continue; }
        try { await busy(() => Sync.account({ action: 'mot-de-passe', token, password: v.a })); } catch (err) { error = explain(err); continue; }
        clear();
        await done(info.email, v.a, reset);
        return true;
      }
    } finally { opening = false; }
  }

  return {
    ROLES, can, edit, remove, regions, isAdmin, isLead, manages, settingsRows, showUsers, showInvite, showRoles, openInvitation,
    free, access: () => access,
    // Montrer un sentier au public : gestionnaires et administrateurs (même règle dans private.check_change).
    canPublish: () => ['admin', 'gestionnaire'].includes(access?.role) && can('sentiers'),
    // Rôle et régions, en une ligne, pour la fenêtre du compte.
    describe: () => (!access || access.suspended ? '' : `${access.named ? 'Super-admin' : ROLES[access.role]} · ${where({ role: access.role, regions: regions() })}`),
    set(value) { access = value || null; if (!manages()) last = null; },
    init(tools) { ui = tools; },
  };
})();

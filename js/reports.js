/* « À valider » : les signalements envoyés sans compte depuis la carte publique (carte/signaler.js).
   Les gestionnaires voient ceux de leurs régions, les administrateurs tous. Rien n'arrive dans les fiches avant leur accord.
   La base a toujours le dernier mot (reports_waiting, report_decide, supabase/schema.sql). Il faut du réseau pour décider. */
const Reports = (() => {
  'use strict';
  const SAME = 60, EVERY = 55000; // mètres ; millisecondes
  const REASONS = ['déjà réparé', 'rien trouvé sur place', 'pas un problème du sentier', 'pas assez précis'];
  let ui = null, list = null, open = true, readAt = 0, busy = false, urls = [];
  const seen = new Set();
  const $ = s => document.querySelector(s);
  const plural = (n, one, many = one + 's') => `${n} ${n > 1 ? many : one}`;
  const far = (a, b) => Geo.dist([a.lat, a.lng], [b.lat, b.lng]);
  const metres = m => `${Math.max(1, Math.round(m))}\u00a0m`;

  // Même catégorie, à moins de 60 m : un seul problème, signalé par plusieurs personnes.
  function groups() {
    const out = [];
    [...(list || [])].sort((a, b) => a.made - b.made).forEach(r => {
      const g = out.find(x => x[0].category === r.category && far(x[0], r) <= SAME);
      if (g) g.push(r); else out.push([r]);
    });
    return out.reverse(); // le plus récent d'abord
  }
  const usable = r => r && typeof r.id === 'string' && Number.isFinite(r.lat) && Number.isFinite(r.lng) && Number.isFinite(r.made);

  async function read() {
    const got = await Sync.rpc('reports_waiting', {}); // null : pas le droit de valider
    readAt = Date.now();
    list = got ? (Array.isArray(got.list) ? got.list : []).filter(usable) : null;
    open = got?.open !== false;
    paint();
  }
  // Après chaque synchronisation. Base pas encore mise à jour, ou pas de réseau : rien ne s'affiche.
  async function check() {
    if (busy || Date.now() - readAt < EVERY) return;
    busy = true;
    readAt = Date.now();
    try {
      await read();
      const fresh = (list || []).filter(r => !seen.has(r.id)).length;
      (list || []).forEach(r => seen.add(r.id));
      if (fresh) ui.toast(`${plural(fresh, 'signalement')} du public à valider (menu ⋯)`);
    } catch (err) { console.warn('Signalements non lus', err.message); }
    busy = false;
  }
  function paint() {
    const n = list ? groups().length : 0, text = n > 99 ? '99+' : n;
    const item = $('#menu-reports'), dot = $('#menu-count');
    item.hidden = !list;
    item.querySelector('span').textContent = text;
    item.querySelector('span').hidden = dot.hidden = !n;
    dot.textContent = text;
    $('#btn-menu').setAttribute('aria-label', n ? `Menu, ${plural(n, 'signalement')} à valider` : 'Menu');
  }
  // Un appel qui échoue est expliqué, jamais ignoré.
  async function ask(fn) {
    try { return await fn(); } catch (err) { ui.toast(err.message || 'Réessayez plus tard.', 'error'); return undefined; }
  }

  /* ---------- Liste ---------- */
  async function show() {
    if (await ask(read) === undefined && !list) return;
    if (!list) { ui.toast('Vos droits ne permettent pas de valider les signalements.', 'error'); return; }
    list.forEach(r => seen.add(r.id));
    const all = groups();
    const pick = await choose('À valider', `${all.length ? `<div class="go-group">${all.map((g, i) => ui.goRow(i, `${ui.esc(g[0].category)}${g.length > 1 ? ` <span class="rep-n">× ${g.length}</span>` : ''}`,
      [ui.trailName(g[0].trail), ui.when(g[g.length - 1].made), g.some(r => r.photo) && 'avec photo'].filter(Boolean).join(' · '))).join('')}</div>`
      : `<p>${open ? 'Rien à valider pour le moment.' : 'Le public ne peut pas envoyer de signalement pour le moment.'}</p>`}
      <p class="hint">Signalés sans compte depuis la carte publique. Rien n'est visible avant votre accord.</p>
      ${Team.access()?.role === 'admin' ? `<div class="field"><label class="switch-row"><span><b>Recevoir les signalements du public</b><small>Éteint, le bouton disparaît de la carte publique.</small></span><input type="checkbox" class="switch" role="switch" data-gate ${open ? 'checked' : ''}></label></div>` : ''}`, 'Fermer');
    if (pick != null) detail(all[pick]);
  }
  // Fenêtre dont les lignes [data-go] répondent ; null si on la ferme.
  function choose(title, html, back) {
    return new Promise(resolve => {
      let got = null;
      ui.modal({ title, html, buttons: [{ label: back, cls: 'ghost', value: null }] }).then(() => { urls.forEach(URL.revokeObjectURL); urls = []; resolve(got); });
      const m = $('#modal'), body = m.querySelector('.modal-body');
      m.querySelector('.modal-card').scrollTop = 0;
      body.addEventListener('click', e => {
        const go = e.target.closest('[data-go]')?.dataset.go;
        if (go !== undefined) { got = go; m.querySelector('.modal-actions .btn').click(); }
      });
      body.querySelector('[data-gate]')?.addEventListener('change', async e => {
        const on = e.target.checked;
        e.target.disabled = true;
        if (await ask(async () => { await Sync.rpc('set_reports_open', { on_: on }); return true; })) { open = on; ui.toast(on ? 'Le public peut signaler.' : 'Signalements du public coupés.'); } else e.target.checked = !on;
        e.target.disabled = false;
      });
    });
  }

  /* ---------- Un signalement, ou plusieurs pour le même problème ---------- */
  const picture = async id => {
    const b64 = await Sync.rpc('report_photo', { id_: id });
    if (!b64) return null;
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    return ui.compressImage(new Blob([bytes], { type: 'image/jpeg' })); // redessinée : seule une vraie image entre dans les fiches
  };
  async function detail(g) {
    const first = g[0], phones = new Set(g.map(r => r.same)), known = ui.problems().map(p => ({ p, d: far(p, first) })).filter(x => x.d <= 300).sort((a, b) => a.d - b.d).slice(0, 4);
    const past = [first.ok && plural(first.ok, 'accepté'), first.no && plural(first.no, 'refusé')].filter(Boolean).join(', ');
    const notes = [...new Set(g.map(r => r.note).filter(Boolean))], shots = g.filter(r => r.photo).slice(0, 6), blobs = new Map();
    const close = known[0]?.d <= SAME ? known[0] : null;
    const loading = Promise.all(shots.map(async r => { const b = await picture(r.id).catch(() => null); if (b) blobs.set(r.id, b); }));
    const shown = choose(first.category, `<p>${ui.esc(ui.trailName(first.trail))}<br><span class="hint">Marqué ${ui.esc(ui.when(first.made))}${first.acc ? `, à ${metres(first.acc)} près` : ''}</span></p>
      ${g.length > 1 ? `<p><b>${plural(g.length, 'signalement')}</b> au même endroit, de ${plural(phones.size, 'téléphone')}.</p>` : `<p class="hint">${past ? `Ce téléphone : ${past}.` : 'Premier signalement de ce téléphone.'}</p>`}
      ${shots.length ? '<div class="rep-photos" id="rep-photos" aria-live="polite"><span class="hint">Chargement de la photo…</span></div>' : ''}
      ${notes.map(n => `<p class="rep-note">« ${ui.esc(n)} »</p>`).join('')}
      ${close ? `<p class="rep-known"><b>Déjà connu ?</b> « ${ui.esc(close.p.title)} » est à ${metres(close.d)}.</p>` : ''}
      <div class="rep-acts"><button type="button" class="btn primary" data-go="ok">Accepter</button>
        ${known.length ? '<button type="button" class="btn" data-go="join">Joindre à un problème connu…</button>' : ''}
        <button type="button" class="btn" data-go="map">Voir sur la carte</button>
        <button type="button" class="btn danger-text" data-go="no">Refuser…</button></div>`, 'Retour');
    loading.then(() => {
      const box = $('#rep-photos');
      if (!box) return;
      const got = shots.filter(r => blobs.has(r.id)).map(r => { const u = URL.createObjectURL(blobs.get(r.id)); urls.push(u); return `<img src="${u}" alt="Photo reçue">`; });
      box.innerHTML = got.join('') || '<span class="hint">Photo non reçue. Vérifiez votre réseau, puis rouvrez le signalement.</span>';
    });
    const act = await shown, ids = g.map(r => r.id);
    if (act === 'map') { ui.showOnMap(first, first.category, () => detail(g)); return; }
    if (act === 'ok') {
      await loading;
      if (blobs.size < shots.length && !(await ui.confirmBox('Accepter sans la photo ?', 'La photo reçue n\'a pas pu être chargée. Elle sera perdue.', 'Accepter sans photo'))) { detail(g); return; }
      const id = ui.uid(), n = await decide(ids, 'ok', id);
      if (n) {
        await ask(() => ui.create({ id, category: first.category === 'Autre' ? '' : first.category, title: first.category === 'Autre' ? 'Problème signalé' : first.category, description: notes.join('\n'), trailId: first.trail, lat: first.lat, lng: first.lng, created: first.made }, [...blobs.values()]));
        ui.toast('Accepté : le problème est sur la carte.');
      }
    } else if (act === 'join') {
      const k = await choose('Quel problème ?', `<div class="go-group">${known.map((x, i) => ui.goRow(i, ui.esc(x.p.title), `À ${metres(x.d)}`)).join('')}</div><p class="hint">La personne verra « Accepté », puis « Réparé » quand ce problème sera terminé. ${shots.length ? 'La photo reçue n\'est pas gardée.' : ''}</p>`, 'Retour');
      if (k == null) { detail(g); return; }
      if (await decide(ids, 'ok', known[k].p.id)) ui.toast('Joint au problème connu.');
    } else if (act === 'no') {
      const others = phones.size === 1 ? list.filter(r => r.same === first.same && !ids.includes(r.id)) : [];
      const v = await ui.formModal({
        title: 'Refuser le signalement ?', okLabel: 'Refuser', cancel: 'Retour',
        html: `<p>La personne verra ce motif. Le signalement est effacé après 30 jours.</p><div class="check-list">${REASONS.map((x, i) => `<label class="check"><input type="radio" name="rep-why" value="${x}" ${i ? '' : 'checked'}><span>${x.charAt(0).toUpperCase() + x.slice(1)}</span></label>`).join('')}</div>
          <div class="field"><label for="rep-other">Ou un autre motif</label><input type="text" id="rep-other" maxlength="120" autocomplete="off"></div>
          ${others.length ? `<label class="check"><input type="checkbox" id="rep-all"><span>Refuser aussi les autres signalements de ce téléphone (${others.length})</span></label>` : ''}`,
        read: m => ({ why: m.querySelector('#rep-other').value.trim() || m.querySelector('[name="rep-why"]:checked')?.value || '', all: !!m.querySelector('#rep-all')?.checked }),
      });
      if (!v) { detail(g); return; }
      const n = await decide([...ids, ...(v.all ? others.map(r => r.id) : [])], 'no', null, v.why);
      if (n) ui.toast(n > 1 ? `${n} signalements refusés.` : 'Signalement refusé.');
    }
    show(); // la suite de la liste
  }
  // Nombre de signalements décidés. 0 : quelqu'un d'autre est passé avant.
  async function decide(ids, action, point = null, reason = null) {
    const n = await ask(() => Sync.rpc('report_decide', { ids, action, point_: point, reason_: reason }));
    if (n === 0) ui.toast('Déjà traité par quelqu\'un d\'autre.');
    return n || 0;
  }

  return { init(o) { ui = o; }, check, show, clear() { list = null; readAt = 0; seen.clear(); paint(); } };
})();

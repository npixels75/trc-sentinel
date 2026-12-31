/* Chasse aux trésors, côté équipe : ⋯ › Chasse aux trésors (la page publique : carte/chasse.js).
   Deux formules. Sans code : la personne marque sa trouvaille et garde l'objet. Avec QR code (« code » dans la base) : elle scanne l'étiquette ;
   si l'équipe a indiqué où retirer le lot, elle reçoit un numéro de lot. Les cadeaux peuvent être préparés à l'avance, sans position.
   Les trésors ne sont pas des fiches : positions et codes restent dans la base jusqu'à l'heure (supabase/schema.sql).
   La dernière liste reçue reste sur l'appareil. Un trésor placé sans réseau attend ici et part ensuite. */
const Hunt = (() => {
  'use strict';
  const KEY = 'hunts', EVERY = 55000, DAY = 864e5;
  const MOST = 200, FAR = 100, SHUT = 50; // trésors par chasse ; mètres : trop loin d'un sentier, trop près d'un sentier fermé
  const MODES = { objet: ['Sans code', 'La personne marque sa trouvaille et garde l\'objet'], code: ['Avec QR code', 'Elle scanne l\'étiquette du cadeau'] };
  const CHEST = '<svg viewBox="0 0 24 24" class="i" aria-hidden="true"><path d="M4 11V9.500a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4V11M3.500 11h17v8h-17zM10 11v3.200h4V11"/></svg>';
  let ui = null, list = null, queue = [], owner = null, readAt = 0, busy = false, layer = null;
  const $ = s => document.querySelector(s);
  const plural = (n, one, many = one + 's') => `${n} ${n > 1 ? many : one}`;
  const p2 = n => String(n).padStart(2, '0');
  const isoDay = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
  const isoTime = d => `${p2(d.getHours())}:${p2(d.getMinutes())}`;
  const hour = ts => { const d = new Date(ts); return `${d.getHours()}\u00a0h${d.getMinutes() ? `\u00a0${p2(d.getMinutes())}` : ''}`; };
  const day = ts => new Date(ts).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  const sameDay = (a, b) => isoDay(new Date(a)) === isoDay(new Date(b));
  const period = h => (sameDay(h.start, h.stop) ? `${day(h.start)}, ${hour(h.start)} à ${hour(h.stop)}` : `du ${day(h.start)}, ${hour(h.start)}, au ${day(h.stop)}, ${hour(h.stop)}`);
  const stage = h => (Date.now() < h.start ? 'soon' : Date.now() <= h.stop ? 'on' : 'over');

  /* ---------- Données ---------- */
  const usable = h => h && typeof h.id === 'string' && Number.isFinite(h.start) && Number.isFinite(h.stop) && Array.isArray(h.treasures);
  const byId = id => (list || []).find(h => h.id === id);
  // Trésors d'une chasse, avec ce qui n'est pas encore parti de cet appareil.
  function treasures(h) {
    const out = h.treasures.map(t => ({ ...t }));
    queue.filter(q => q.hunt === h.id).forEach(q => {
      const t = out.find(x => x.id === q.id);
      if (t) Object.assign(t, q, { late: true }); else out.push({ ...q, late: true });
    });
    return out;
  }
  const placed = t => Number.isFinite(t.lat) && Number.isFinite(t.lng); // sinon : cadeau préparé, pas encore caché
  const lots = h => h.mode === 'code' && !!h.place; // un lot à retirer ailleurs ; sinon l'objet trouvé est à la personne
  const label = t => (t.n ? `Trésor ${t.n}` : 'Nouveau trésor');
  const keep = () => DB.setMeta(KEY, { value: { uid: owner, list, queue } }).catch(() => {});
  const refused = err => Sync.refused(err) && err.code !== 404 && !/^Maintenance/.test(err.message);
  const why = err => (err.code === 404 ? 'La base partagée n\'est pas encore à jour pour la chasse aux trésors.' : Sync.offline(err) ? 'Pas de réseau. Réessayez plus tard.' : err.message || 'Réessayez plus tard.');

  // Une liste et des envois en attente n'appartiennent qu'à un compte.
  async function adopt() {
    const uid = Sync.session()?.uid || null;
    if (!uid || uid === owner) return;
    owner = uid; list = null; queue = []; readAt = 0;
    try {
      const v = (await DB.meta(KEY)).value;
      if (v?.uid === uid) { list = Array.isArray(v.list) ? v.list.filter(usable) : null; queue = Array.isArray(v.queue) ? v.queue : []; }
    } catch (_) { /* pas de stockage */ }
  }
  // Envoie les trésors en attente. Un refus est expliqué et retiré : il ne passerait pas davantage plus tard.
  async function flush() {
    let all = true;
    while (queue.length) {
      const q = queue[0];
      try { await Sync.rpc('treasure_save', { t: q }); } catch (err) {
        if (!refused(err)) throw err;
        ui.toast(`Trésor non enregistré : ${err.message}`, 'error');
        all = false;
      }
      queue = queue.filter(x => x !== q); // modifié entre-temps : la nouvelle version reste à envoyer
      await keep();
    }
    return all;
  }
  async function read() {
    await adopt();
    readAt = Date.now();
    const sent = await flush();
    const got = await Sync.rpc('hunts_list', {}); // null : pas le droit
    list = got ? (Array.isArray(got.list) ? got.list : []).filter(usable) : null;
    keep();
    paint();
    return sent;
  }
  // Après chaque synchronisation. Base pas encore mise à jour, ou pas de réseau : la dernière liste reste.
  async function check() {
    await adopt();
    if (busy || !Team.can('chasse') || Date.now() - readAt < EVERY) { paint(); return; }
    busy = true;
    try { await read(); } catch (err) { if (err.code !== 404) console.warn('Chasse non lue', err.message); }
    busy = false;
    paint();
  }
  const may = () => !!Sync.session() && Team.can('chasse');
  function paint() {
    $('#menu-hunt').hidden = !may();
    draw();
  }
  // Un appel qui échoue est expliqué, jamais ignoré.
  async function ask(name, args) {
    try { await Sync.rpc(name, args); } catch (err) { ui.toast(why(err), 'error'); return false; }
    try { await read(); } catch (_) { /* fait, mais pas relu : la suite le montrera */ }
    return true;
  }

  /* ---------- Carte ---------- */
  function draw() {
    layer?.clearLayers();
    const live = may() && list ? list.filter(h => h.stop > Date.now() - DAY) : [];
    if (!layer) { if (!live.length) return; layer = ui.layer(); }
    live.forEach(h => treasures(h).filter(placed).forEach(t => L.marker([t.lat, t.lng], {
      icon: L.divIcon({ className: `tr${t.found ? ' ok' : ''}`, html: `${CHEST}<em>${t.found ? '✓ ' : ''}${t.n || '…'}</em>`, iconSize: [36, 36] }),
      title: `${label(t)} (${h.name})${t.found ? ' : trouvé' : ''}`, alt: label(t), zIndexOffset: 900,
    }).on('click', e => { if (!ui.modeClick(e.latlng)) detail(h.id, t.id); }).addTo(layer)));
  }
  // Ce qui peut mettre quelqu'un en danger, ou l'envoyer hors d'un sentier.
  function warning(h, t) {
    if (!placed(t)) return '';
    const s = ui.spot(t, h.start, h.stop);
    if (s.zone) return 'dans une zone fermée pendant la chasse';
    if (s.shut && s.shut.far <= SHUT) return `à ${ui.metres(s.shut.far)} de « ${s.shut.name} », fermé pendant la chasse`;
    if (!s.near) return 'aucun sentier à proximité';
    if (s.near.far > FAR) return `à ${ui.metres(s.near.far)} du sentier le plus proche`;
    if (!s.open || s.open.far > FAR) return `près de « ${s.near.name} », que le public ne voit pas`;
    return '';
  }

  /* ---------- Fenêtres ---------- */
  // Fenêtre dont les lignes [data-go] répondent ; null si on la ferme.
  function choose(title, html, back, wire) {
    return new Promise(resolve => {
      let got = null;
      ui.modal({ title, html, buttons: [{ label: back, cls: 'ghost', value: null }] }).then(() => resolve(got));
      const m = $('#modal'), body = m.querySelector('.modal-body');
      m.querySelector('.modal-card').scrollTop = 0;
      body.addEventListener('click', e => {
        const go = e.target.closest('[data-go]')?.dataset.go;
        if (go !== undefined) { got = go; m.querySelector('.modal-actions .btn').click(); }
      });
      wire?.(body);
    });
  }
  const stateText = h => {
    const all = treasures(h).filter(placed), n = all.filter(t => t.found).length;
    if (stage(h) === 'soon') return h.shown ? (Date.now() < h.tell ? `Annoncée à partir du ${day(h.tell)}` : 'Annoncée au public') : 'En préparation, invisible pour le public';
    return `${stage(h) === 'on' ? (h.shown ? 'En cours' : 'Masquée au public') : 'Terminée'} · ${n} ${n > 1 ? 'trouvés' : 'trouvé'} sur ${all.length}`;
  };
  async function show() {
    try { await read(); } catch (err) {
      if (!list) { ui.toast(why(err), 'error'); return; }
      ui.toast('Sans réseau : dernières données reçues.');
    }
    if (!list) { ui.toast('Vos droits ne permettent pas d\'organiser une chasse.', 'error'); return; }
    if (list.length === 1) { open(list[0].id); return; }
    const pick = await choose('Chasse aux trésors', `${list.length ? `<div class="go-group">${list.map(h => ui.goRow(h.id, ui.esc(h.name), `${stateText(h)} · ${period(h)}`)).join('')}</div>`
      : '<p>Cachez des objets le long des sentiers, placez-les sur la carte. Le public les voit à l\'heure dite et marque ce qu\'il trouve.</p>'}
      <div class="rep-acts"><button type="button" class="btn primary" data-go="new">Préparer une chasse</button></div>`, 'Fermer');
    if (pick === 'new') form(); else if (pick) open(pick);
  }

  /* ---------- Une chasse ---------- */
  async function open(id) {
    const h = byId(id);
    if (!h) { show(); return; }
    const all = treasures(h), found = all.filter(t => t.found), given = found.filter(t => t.given).length, late = all.filter(t => t.late).length, out = all.filter(placed).length, wait = all.length - out;
    const risks = all.map(t => [t, warning(h, t)]).filter(x => x[1]);
    const act = await choose(h.name, `<div class="field"><label class="switch-row"><span><b>Montrer la chasse au public</b><small>Éteint, plus rien n'est visible : ni annonce, ni trésors.</small></span><input type="checkbox" class="switch" role="switch" ${h.shown ? 'checked' : ''}></label></div>
      <p class="hint hunt-state">${ui.esc(stateText(h))}<br>${ui.esc(period(h))}</p>
      ${risks.length || wait ? `<div class="rep-known"><b>À vérifier</b><ul class="hunt-risks">${wait ? `<li>${waiting(wait)}</li>` : ''}${risks.slice(0, 6).map(([t, w]) => `<li>${label(t)} : ${ui.esc(w)}</li>`).join('')}${risks.length > 6 ? `<li>et ${risks.length - 6} autres</li>` : ''}</ul></div>` : ''}
      <div class="go-group">${ui.goRow('form', 'Formule, dates et secteur', `${MODES[h.mode][0]} · ${ui.regionLabel(h.region) || 'région supprimée'}`)}
        ${ui.goRow('list', 'Trésors', `${all.length ? plural(out, 'placé') : 'Aucun pour le moment'}${wait ? ` · ${wait} à placer` : ''}${late ? ` · ${late} pas encore ${late > 1 ? 'envoyés' : 'envoyé'}` : ''}`)}
        ${ui.goRow('track', 'Suivi', plural(found.length, 'trouvé') + (lots(h) ? ` · ${given} ${given > 1 ? 'lots remis' : 'lot remis'}` : ''))}
        ${all.some(t => t.code) ? ui.goRow('print', 'Imprimer les étiquettes', h.mode === 'code' ? 'Le QR code à coller sur chaque cadeau' : 'À coller sur chaque objet') : ''}</div>
      <div class="rep-acts">${list.length > 1 ? '<button type="button" class="btn" data-go="all">Toutes les chasses</button>' : '<button type="button" class="btn" data-go="new">Préparer une autre chasse</button>'}
        <button type="button" class="btn danger-text" data-go="remove">Supprimer cette chasse…</button></div>`, 'Fermer', body => body.querySelector('.switch').addEventListener('change', async e => {
      const on = e.target.checked;
      e.target.disabled = true;
      if (await ask('hunt_save', { h: { ...plain(h), shown: on } })) {
        const now = byId(id);
        if (now && body.isConnected) body.querySelector('.hunt-state').firstChild.textContent = stateText(now);
        ui.toast(!on ? 'La chasse est masquée.' : !out ? 'La chasse est montrée. Il reste à placer les trésors.' : stage(h) === 'soon' ? `Les trésors apparaîtront ${day(h.start)} à ${hour(h.start)}.` : 'La chasse est montrée.');
      } else e.target.checked = !on;
      e.target.disabled = false;
    }));
    if (act === 'form') form(byId(id));
    else if (act === 'list') places(id);
    else if (act === 'track') track(id);
    else if (act === 'print') labels(h, all);
    else if (act === 'new') form();
    else if (act === 'all') show();
    else if (act === 'remove') {
      if (await ui.confirmBox('Supprimer cette chasse ?', `« ${ui.esc(h.name)} », ses trésors et ses trouvailles seront effacés pour toute l'équipe. C'est définitif.`, 'Supprimer', true)) {
        if (await ask('hunt_remove', { id_: id })) { queue = queue.filter(q => q.hunt !== id); keep(); paint(); ui.toast('Chasse supprimée.'); return; }
      }
      open(id);
    }
  }
  const plain = h => ({ id: h.id, name: h.name, region: h.region, mode: h.mode, start: h.start, stop: h.stop, tell: h.tell, perPhone: h.perPhone, place: h.place, shown: h.shown });

  /* ---------- Formule, dates et secteur ---------- */
  function fresh() {
    const at = new Date();
    at.setDate(at.getDate() + ((6 - at.getDay() + 7) % 7 || 7)); // samedi prochain
    at.setHours(14, 0, 0, 0);
    const start = at.getTime();
    return { id: ui.uid(), name: 'Chasse aux trésors', region: '', mode: 'objet', start, stop: start + 4 * 36e5, tell: Date.now(), perPhone: null, place: '', shown: false };
  }
  async function form(h = null, v = null) {
    v = v || (h ? plain(h) : fresh());
    const locked = !!h && treasures(h).some(t => t.found), s = new Date(v.start), e = new Date(v.stop);
    const when = (id, text, d) => `<div class="field"><span class="label">${text}</span><div class="two-cols"><div><input type="date" id="h-${id}" aria-label="${text}, jour" value="${isoDay(d)}"></div><div><input type="time" id="h-${id}t" aria-label="${text}, heure" value="${isoTime(d)}"></div></div></div>`;
    const limits = [...new Set([1, 2, 3, 5, 10, v.perPhone].filter(Boolean))].sort((a, b) => a - b);
    const done = ui.formModal({
      title: h ? 'Formule, dates et secteur' : 'Préparer une chasse', okLabel: 'Enregistrer', cancel: h ? 'Retour' : 'Annuler',
      html: `<div class="field"><label for="h-name">Nom</label><input type="text" id="h-name" maxlength="60" autocomplete="off" value="${ui.esc(v.name)}"></div>
        <div class="field"><span class="label">Formule</span><div class="check-list">${Object.entries(MODES).map(([k, [t, sub]]) => `<label class="check"><input type="radio" name="h-mode" value="${k}" ${v.mode === k ? 'checked' : ''} ${locked ? 'disabled' : ''}><span>${t}<small>${sub}</small></span></label>`).join('')}</div>
          ${locked ? '<p class="hint">Un trésor a déjà été trouvé : la formule ne change plus.</p>' : ''}</div>
        <div class="field" id="h-place-f" ${v.mode === 'code' ? '' : 'hidden'}><label for="h-place">Lot à retirer ailleurs ? Indiquez où (facultatif)</label><input type="text" id="h-place" maxlength="80" autocomplete="off" placeholder="Exemple : au parking du stade" value="${ui.esc(v.place)}"></div>
        <div class="field"><label for="h-region">Secteur</label><select id="h-region">${ui.regions().map(r => `<option value="${ui.esc(r.id)}" ${r.id === v.region ? 'selected' : ''}>${ui.esc(r.label)}</option>`).join('')}</select></div>
        ${when('start', 'Début', s)}${when('stop', 'Fin', e)}
        <div class="field"><label for="h-tell">Annoncer au public à partir du</label><input type="date" id="h-tell" value="${isoDay(new Date(v.tell))}"></div>
        <div class="field"><label for="h-max">Trésors par personne</label><select id="h-max"><option value="">Sans limite</option>${limits.map(n => `<option ${n === v.perPhone ? 'selected' : ''}>${n}</option>`).join('')}</select></div>`,
      read: m => {
        const at = id => new Date(`${m.querySelector(`#h-${id}`).value}T${m.querySelector(`#h-${id}t`).value || '00:00'}`).getTime(), get = id => m.querySelector(`#h-${id}`).value;
        const mode = m.querySelector('[name="h-mode"]:checked')?.value || v.mode;
        return { ...v, name: get('name').trim(), mode, region: get('region'), start: at('start'), stop: at('stop'),
          tell: new Date(`${get('tell')}T00:00`).getTime(), place: mode === 'code' ? get('place').trim() : '', perPhone: Number(get('max')) || null };
      },
    });
    const body = $('#modal .modal-body');
    let touched = !!h;
    body.addEventListener('change', x => {
      if (x.target.id === 'h-max') touched = true;
      if (x.target.name !== 'h-mode') return;
      $('#h-place-f').hidden = x.target.value !== 'code';
      if (!touched) $('#h-max').value = x.target.value === 'code' ? '1' : ''; // un cadeau par personne, sauf autre choix
    });
    const out = await done;
    if (!out) { if (h) open(h.id); return; }
    const bad = !out.name ? 'Donnez un nom à la chasse.' : !out.region ? 'Choisissez un secteur.' : ![out.start, out.stop].every(Number.isFinite) ? 'Indiquez le début et la fin.' : out.stop <= out.start ? 'La fin doit être après le début.' : '';
    if (bad) { ui.toast(bad, 'error'); form(h, usableForm(out, v)); return; }
    if (!Number.isFinite(out.tell)) out.tell = out.start;
    if (!(await ask('hunt_save', { h: out }))) { form(h, out); return; }
    ui.toast('Chasse enregistrée.');
    open(out.id);
  }
  // Une date vidée reprend sa valeur d'avant, le reste de la saisie est gardé.
  const usableForm = (out, v) => ({ ...out, ...Object.fromEntries(['start', 'stop', 'tell'].filter(k => !Number.isFinite(out[k])).map(k => [k, v[k]])) });

  /* ---------- Trésors ---------- */
  async function places(id) {
    const h = byId(id);
    if (!h) return;
    const all = treasures(h), code = h.mode === 'code', wait = all.filter(t => !placed(t)).length;
    const row = t => {
      const risk = warning(h, t), tag = t.found ? ['ouvert', 'Trouvé'] : !placed(t) ? ['', 'Pas encore placé'] : code ? ['ouvert', 'Placé'] : null;
      return ui.goRow(t.id, `${label(t)}${tag ? ` <span class="badge ${tag[0]}">${tag[1]}</span>` : ''}`, [risk && `⚠ ${risk}`, t.late && 'pas encore envoyé', t.hint || t.note || 'sans indice'].filter(Boolean).join(' · '));
    };
    const btn = (go, text, main = false) => `<button type="button" class="btn${main ? ' primary' : ''}" data-go="${go}">${text}</button>`;
    const act = await choose(`Trésors${all.length ? ` (${all.length})` : ''}`, `<div class="rep-acts hunt-add">${!code ? btn('+', 'Placer un trésor', true)
      : wait ? btn('scan', 'Placer un cadeau en le scannant', true) + btn('gifts', 'Préparer d\'autres cadeaux') : btn('gifts', `Préparer ${all.length ? 'd\'autres' : 'des'} cadeaux`, true) + btn('+', 'Placer un trésor sur la carte')}</div>
      ${wait ? `<div class="rep-known hunt-wait"><b>À vérifier</b><br>${waiting(wait)}</div>` : ''}
      ${all.length ? `<div class="go-group">${all.map(row).join('')}</div>` : `<p class="hint">${code ? 'Préparez les cadeaux chez vous, imprimez leurs étiquettes, puis cachez-les et scannez-les sur place.' : 'Placez chaque trésor là où il est caché : touchez la carte, ou utilisez votre position sur place.'}</p>`}`, 'Retour');
    if (act === null) open(id); else if (act === '+') add(id); else if (act === 'gifts') gifts(id); else if (act === 'scan') hideOut(id); else detail(id, act, () => places(id));
  }
  const waiting = n => `${n} ${n > 1 ? 'cadeaux pas encore placés. Le public ne les verra' : 'cadeau pas encore placé. Le public ne le verra'} pas.`;

  /* ---------- Cadeaux préparés à l'avance ---------- */
  async function gifts(id) {
    const h = byId(id), room = MOST - treasures(h).length;
    if (room < 1) { ui.toast(`Une chasse a ${MOST} trésors au plus.`, 'error'); places(id); return; }
    const v = await ui.formModal({
      title: 'Préparer des cadeaux', okLabel: 'Créer',
      html: `<p class="hint">Chaque cadeau reçoit un numéro et un QR code. Vous les placerez sur le terrain.</p>
        <div class="field"><label for="g-n">Combien de cadeaux ?</label><input type="number" id="g-n" inputmode="numeric" min="1" max="${room}" value="${Math.min(12, room)}"></div>
        <div class="field"><label for="g-note">Note pour l'équipe (jamais publique)</label><input type="text" id="g-note" maxlength="200" autocomplete="off" placeholder="Exemple : boîtes vertes"></div>`,
      read: m => ({ n: Number(m.querySelector('#g-n').value), note: m.querySelector('#g-note').value.trim() }),
    });
    if (!v) { places(id); return; }
    if (!Number.isInteger(v.n) || v.n < 1 || v.n > room) { ui.toast(`Indiquez un nombre de 1 à ${room}.`, 'error'); gifts(id); return; }
    const made = Array.from({ length: v.n }, () => ({ id: ui.uid(), hunt: id, hint: '', note: v.note })), ids = new Set(made.map(t => t.id));
    queue = [...queue, ...made];
    await keep();
    if (v.n > 5) ui.toast('Création des cadeaux…');
    try { if (!(await read())) { places(id); return; } } catch (err) {
      ui.toast(err.code === 404 ? why(err) : 'Cadeaux gardés ici. Leurs QR codes seront créés dès que le réseau revient.');
      places(id);
      return;
    }
    const now = byId(id), done = now ? now.treasures.filter(t => ids.has(t.id)) : [];
    const see = done.length && await ui.modal({ title: plural(done.length, 'cadeau créé', 'cadeaux créés'), html: `<p>Imprimez ${done.length > 1 ? 'les étiquettes, puis collez-en une sur chaque cadeau' : 'l\'étiquette, puis collez-la sur le cadeau'}.</p>`,
      buttons: [{ label: 'Plus tard', cls: 'ghost', value: false }, { label: done.length > 1 ? 'Voir les étiquettes' : 'Voir l\'étiquette', cls: 'primary', value: true }] });
    if (see) labels(now, done); else places(id);
  }
  // Sur le terrain : cacher le cadeau, viser son QR code. Il est placé à l'endroit du téléphone, même sans réseau.
  async function hideOut(id) {
    const last = {};
    // La position est cherchée pendant qu'on vise : elle est plus précise au moment du scan.
    const watch = navigator.geolocation?.watchPosition(p => Object.assign(last, { latlng: { lat: p.coords.latitude, lng: p.coords.longitude }, acc: p.coords.accuracy, ts: Date.now() }), () => {}, { enableHighAccuracy: true });
    const stop = () => { if (watch != null) navigator.geolocation.clearWatch(watch); };
    const find = q => { const h = byId(id); return h && treasures(h).find(t => t.n === q.n && t.code === q.code); };
    const got = await Qr.scan({ title: 'Placer un cadeau', sub: 'Cachez-le, puis visez son QR code', accept: q => { const t = find(q); return !t ? 'Cette étiquette n\'est pas dans cette chasse.' : t.found ? `Trésor ${t.n} : déjà trouvé.` : ''; } });
    const t = got && find(got);
    if (!t) { stop(); places(id); return; }
    if (placed(t) && !(await ui.confirmBox(`Déplacer le trésor ${t.n} ici ?`, 'Il est déjà placé. Sa nouvelle place sera celle de votre téléphone.', 'Déplacer ici'))) { stop(); places(id); return; }
    ui.toast('Recherche de la position…');
    let at = null, err = null;
    try { at = await Geo.here(last); } catch (e) { err = e; }
    stop();
    if (at) { put(id, { ...t, lat: at.lat, lng: at.lng }, `Position enregistrée, précise à ${ui.metres(at.acc)} environ.`); return; }
    const text = err.code === 1 ? 'La localisation est refusée. Autorisez-la dans les réglages du téléphone, ou touchez l\'endroit sur la carte.'
      : err.acc ? `Le téléphone hésite sur ${ui.metres(err.acc)}. Réessayez à découvert, ou touchez l'endroit sur la carte.` : 'Réessayez à découvert, ou touchez l\'endroit sur la carte.';
    const act = await ui.modal({ title: err.acc ? 'Position trop imprécise' : 'Position introuvable', html: `<p>${text}</p>`, buttons: [{ label: 'Sur la carte', cls: 'ghost', value: 'map' }, { label: 'Réessayer', cls: 'primary', value: 'scan' }] });
    if (act === 'scan') hideOut(id); else if (act === 'map') correct(id, t); else places(id);
  }
  async function correct(id, t) {
    if (placed(t)) ui.aimAt(t); else ui.showRegion(byId(id).region);
    const at = await ui.pick(`<b>${label(t)}</b> — touchez la carte à l'endroit de la cachette.`);
    if (at) put(id, { ...t, lat: at.lat, lng: at.lng }, 'Position choisie sur la carte.'); else if (placed(t)) put(id, t, 'Position inchangée.'); else places(id);
  }
  // « Trésor 7 placé ici » : l'indice, puis le cadeau suivant.
  async function put(id, t, said) {
    t = { ...t, hunt: id };
    save(t, true); // sans attendre : sans réseau, on continue
    const risk = warning(byId(id), t);
    let hint = t.hint;
    const act = await choose(`${label(t)} placé ici`, `<p class="hunt-said">${ui.esc(said)}</p>${risk ? `<p class="rep-known"><b>À vérifier</b><br>${ui.esc(risk.charAt(0).toUpperCase() + risk.slice(1))}.</p>` : ''}
      <div class="field"><label for="t-hint">Indice (visible par le public)</label><textarea id="t-hint" rows="2" maxlength="160" placeholder="Facultatif">${ui.esc(t.hint)}</textarea></div>
      <div class="rep-acts"><button type="button" class="btn primary hunt-next" data-go="scan">Scanner le cadeau suivant</button><button type="button" class="btn" data-go="map">Corriger l'endroit sur la carte</button></div>`, 'Terminé',
    body => body.querySelector('#t-hint').addEventListener('input', e => { hint = e.target.value; }));
    hint = hint.trim();
    if (hint !== t.hint) { t.hint = hint; save(t, true); }
    if (act === 'scan') hideOut(id); else if (act === 'map') correct(id, t); else places(id);
  }

  /* ---------- Un trésor ---------- */
  async function add(id) {
    ui.showRegion(byId(id).region);
    const at = await ui.pick('<b>Nouveau trésor</b> — touchez la carte à l\'endroit de la cachette.');
    if (at) await edit(id, { id: ui.uid(), hunt: id, lat: at.lat, lng: at.lng, hint: '', note: '' }); else places(id);
  }
  async function edit(id, t) {
    const h = byId(id), risk = warning(h, t);
    const v = await ui.formModal({
      title: label(t), okLabel: 'Enregistrer', cancel: 'Annuler',
      html: `${risk ? `<p class="rep-known"><b>À vérifier</b><br>${ui.esc(risk.charAt(0).toUpperCase() + risk.slice(1))}.</p>` : ''}
        <div class="field"><label for="t-hint">Indice (visible par le public)</label><textarea id="t-hint" rows="2" maxlength="160" placeholder="Facultatif">${ui.esc(t.hint)}</textarea></div>
        <div class="field"><label for="t-note">Note pour l'équipe (jamais publique)</label><input type="text" id="t-note" maxlength="200" autocomplete="off" placeholder="Exemple : boîte verte sous la souche" value="${ui.esc(t.note)}"></div>`,
      read: m => ({ hint: m.querySelector('#t-hint').value.trim(), note: m.querySelector('#t-note').value.trim() }),
    });
    if (!v) { if (t.n || t.late) detail(id, t.id); else places(id); return; }
    await save({ ...t, ...v });
    places(id);
  }
  async function save(t, quiet = false) {
    const q = { id: t.id, hunt: t.hunt, ...(placed(t) ? { lat: Geo.round6(t.lat), lng: Geo.round6(t.lng) } : {}), hint: t.hint, note: t.note };
    queue = [...queue.filter(x => x.id !== q.id), q];
    await keep();
    paint();
    try { if (await read() && !quiet) ui.toast('Trésor enregistré.'); } catch (err) { ui.toast(err.code === 404 ? why(err) : 'Trésor gardé ici. Il partira dès que le réseau revient.'); }
  }
  async function detail(id, tid, back = () => {}) {
    const h = byId(id), t = h && treasures(h).find(x => x.id === tid);
    if (!t) { back(); return; }
    const code = h.mode === 'code', lot = lots(h), here = placed(t), same = t.same ? treasures(h).filter(x => x.same === t.same).length : 0, risk = warning(h, t);
    const btn = (go, text, cls = '') => `<button type="button" class="btn ${cls}" data-go="${go}">${text}</button>`;
    const act = await choose(label(t), `${t.found ? `<p>Marqué trouvé le ${ui.esc(ui.when(t.found))}${t.same ? '' : ' par l\'équipe'}${lot ? (t.given ? ', lot remis' : ', lot pas encore remis') : ''}.${same > 1 ? `<br><span class="hint">Ce téléphone a marqué ${same} trésors.</span>` : ''}</p>` : `<p>${!here ? 'Pas encore placé : le public ne le voit pas.' : t.late ? 'Pas encore envoyé.' : 'À trouver.'}</p>`}
      ${risk ? `<p class="rep-known"><b>À vérifier</b><br>${ui.esc(risk.charAt(0).toUpperCase() + risk.slice(1))}.</p>` : ''}
      ${t.hint ? `<p class="rep-note"><small>Indice</small>${ui.esc(t.hint)}</p>` : ''}${t.note ? `<p class="rep-note"><small>Note pour l'équipe</small>${ui.esc(t.note)}</p>` : ''}
      ${code && t.code ? `<div class="hunt-code"><div><small>Code de l'étiquette</small><b>${ui.esc(t.code)}</b></div>${lot ? `<div><small>Numéro de lot</small><b>${ui.esc(t.lot)}</b></div>` : ''}</div>` : ''}
      <div class="rep-acts">${t.late || !here || stage(h) === 'soon' ? '' : t.found ? (lot ? btn(t.given ? 'kept' : 'given', t.given ? 'Lot pas encore remis' : 'Lot remis', t.given ? '' : 'primary') : '') + btn('free', 'Remettre à trouver…') : btn('found', 'Marquer trouvé')}
        ${here ? btn('map', 'Voir sur la carte') : btn('move', 'Placer sur la carte', 'primary')}${btn('edit', 'Indice et note')}${here ? btn('move', 'Déplacer sur la carte') : ''}${btn('remove', 'Supprimer…', 'danger-text')}</div>`, 'Retour');
    const again = () => detail(id, tid, back);
    if (act === null) back();
    else if (act === 'map') ui.showOnMap(t, label(t), again, 'Revenir au trésor');
    else if (act === 'edit') edit(id, { ...t, hunt: id });
    else if (act === 'move') {
      if (here) ui.aimAt(t); else ui.showRegion(h.region);
      const at = await ui.pick(`<b>${label(t)}</b> — touchez la carte ${here ? 'au nouvel endroit' : 'à l\'endroit de la cachette'}.`);
      if (at) await save({ ...t, hunt: id, lat: at.lat, lng: at.lng });
      again();
    } else if (act === 'remove') {
      if (!(await ui.confirmBox(`Supprimer ${label(t).toLowerCase()} ?`, 'Il disparaît de la carte, pour le public aussi. C\'est définitif.', 'Supprimer', true))) { again(); return; }
      queue = queue.filter(q => q.id !== tid);
      await keep();
      if (!t.n) paint(); else if (!(await ask('treasure_remove', { id_: tid }))) { again(); return; }
      ui.toast('Trésor supprimé.');
      places(id);
    } else {
      if (act === 'free' && !(await ui.confirmBox('Remettre à trouver ?', `Le trésor redevient visible comme « à trouver »${lot ? ', avec un nouveau numéro de lot' : ''}. La personne qui l'avait marqué en est prévenue sur son téléphone.`, 'Remettre à trouver'))) { again(); return; }
      await ask('treasure_mark', { id_: tid, state_: act });
      again();
    }
  }

  /* ---------- Suivi ---------- */
  async function track(id) {
    const h = byId(id);
    if (!h) return;
    const all = treasures(h), found = all.filter(t => t.found).sort((a, b) => b.found - a.found), lot = lots(h);
    const today = found.every(t => sameDay(t.found, h.start));
    const sub = t => `Trouvé ${today ? `à ${hour(t.found)}` : `le ${ui.esc(ui.when(t.found))}`}${t.same ? '' : ', marqué par l\'équipe'}`;
    // Lots à retirer : on coche ceux qui sont remis. Sinon l'objet reste à la personne, il n'y a rien à cocher.
    const act = await choose(`Suivi : ${found.length} ${found.length > 1 ? 'trouvés' : 'trouvé'} sur ${all.filter(placed).length}`, `${found.length ? (lot ? `<p class="hint">Cochez quand le lot est remis.</p>
      <div class="check-list">${found.map(t => `<label class="check"><input type="checkbox" data-id="${ui.esc(t.id)}" ${t.given ? 'checked' : ''}><span><b>Trésor ${t.n}</b> · ${ui.esc(t.lot)}<small>${sub(t)}</small></span></label>`).join('')}</div>` : `<div class="go-group">${found.map(t => ui.goRow(t.id, `Trésor ${t.n}`, sub(t))).join('')}</div>`)
      : '<p>Rien de trouvé pour le moment.</p>'}<div class="rep-acts"><button type="button" class="btn" data-go="again">Actualiser</button></div>`, 'Retour', body => body.addEventListener('change', async e => {
      const el = e.target, on = el.checked;
      el.disabled = true;
      if (!(await ask('treasure_mark', { id_: el.dataset.id, state_: on ? 'given' : 'kept' }))) el.checked = !on;
      el.disabled = false;
    }));
    if (act === 'again') { try { await read(); } catch (err) { ui.toast(why(err), 'error'); } track(id); } else if (act) detail(id, act, () => track(id)); else open(id);
  }

  /* ---------- Étiquettes ---------- */
  function labels(h, all) {
    const code = h.mode === 'code', site = 'app.vigitrail.app/carte';
    ui.print(`Étiquettes ${h.name}`, `<div class="hunt-labels">${all.filter(t => t.code).map(t => `<section><header><img src="icons/logo.png" alt=""><div><b>${ui.esc(h.name)}</b><small>${ui.esc(period(h))}</small></div></header>
      ${code ? `<div class="hunt-qr">${Qr.svg(Qr.link(t))}<div><h2>Trésor ${t.n}</h2><p><b>Vous l'avez trouvé !</b><br>Ouvrez <b>${site}</b>, touchez le trésor ${t.n} et scannez.${h.place ? `<br>Lot à retirer : ${ui.esc(h.place)}.` : ''}</p><code>${ui.esc(t.code)}</code></div></div>`
        : `<h2>Trésor ${t.n}</h2><p class="hunt-yes">Vous l'avez trouvé !</p><ol><li>Ouvrez <b>${site}</b></li><li>Touchez le trésor ${t.n}, puis « Je l'ai trouvé »</li><li>Gardez l'objet : il est à vous</li></ol>`}</section>`).join('')}</div>`, () => open(h.id));
  }

  async function init(o) {
    ui = o;
    await adopt();
    paint();
  }
  return {
    init, show, check, paint,
    // Déconnexion : codes et positions quittent l'appareil. Un trésor pas encore envoyé attend le retour du même compte.
    clear() {
      if (owner) { list = null; DB.setMeta(KEY, { value: queue.length ? { uid: owner, list, queue } : null }).catch(() => {}); }
      owner = null; queue = [];
      paint();
    },
  };
})();

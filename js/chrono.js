/* Chrono d'une tâche (Heures passées) : un seul par appareil, gardé dans la base locale (meta « chrono »).
   Il retient l'heure de départ : le temps compte aussi téléphone verrouillé ou app fermée. Rien n'est partagé avant « Enregistrer ».
   { id, title, started, since (null en pause), ms (temps déjà compté), ask (temps à partir duquel on demande s'il tourne encore), paused } */
const Chrono = (() => {
  'use strict';
  const KEY = 'chrono', LONG = 8 * 3600000, STEP = 5;
  let c = null, ui = null, busy = false;

  const bar = () => document.getElementById('chronobar');
  const elapsed = () => c ? c.ms + (c.since ? Math.max(0, Date.now() - c.since) : 0) : 0;
  const nb = s => s.replace(/ /g, '\u00a0');
  const hour = ts => { const d = new Date(ts); return nb(`${d.getHours()} h ${String(d.getMinutes()).padStart(2, '0')}`); };
  function when(ts) {
    const day = d => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), d = new Date(ts);
    const n = Math.round((day(new Date()) - day(d)) / 86400000);
    return `${n === 0 ? 'aujourd\'hui' : n === 1 ? 'hier' : 'le ' + nb(d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }))} à ${hour(ts)}`;
  }
  const words = ms => nb(Track.words(ms));
  const short = ms => { const m = Math.floor(ms / 60000); return nb(m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`); };
  const rounded = ms => Math.max(STEP, Math.round(ms / 60000 / STEP) * STEP); // minutes
  const isOf = id => !!c && c.id === id;

  /* ---------- Enregistrement ---------- */
  const valid = v => v && typeof v.id === 'string' && v.started > 0 && v.ms >= 0 ? v : null;
  async function load() {
    c = valid((await DB.meta(KEY)).value);
    draw();
  }
  async function save(value) {
    const before = c;
    c = value;
    draw();
    try { await DB.setMeta(KEY, { value }); } catch (err) {
      c = before;
      draw();
      ui.toast('Chrono non enregistré : ' + err.message, 'error');
      return false;
    }
    ui.changed();
    return true;
  }

  /* ---------- Bandeau ---------- */
  function draw() {
    const b = bar();
    if (!b) return;
    const was = b.hidden;
    b.hidden = !c;
    if (!c) b.innerHTML = '';
    else {
      if (!b.firstChild) {
        b.innerHTML = `<button type="button" class="tb-info" data-chrono="open"><b></b><small></small></button>
          <button type="button" class="btn" data-chrono="pause"></button><button type="button" class="btn primary" data-chrono="stop">Terminer</button>`;
      }
      const on = !!c.since, p = b.querySelector('[data-chrono="pause"]'), label = on ? 'Mettre le chrono en pause' : 'Reprendre le chrono';
      b.classList.toggle('on', on);
      b.querySelector('b').textContent = short(elapsed());
      b.querySelector('small').textContent = (on ? '' : 'En pause · ') + (ui.title(c.id) || c.title);
      if (p.getAttribute('aria-label') !== label) { p.setAttribute('aria-label', label); p.textContent = on ? '❚❚' : '▶︎'; }
    }
    if (was !== b.hidden) ui.onPlace();
  }

  /* ---------- Actions ---------- */
  // Une seule action à la fois ; l'état est relu, car une autre fenêtre de l'app a pu terminer le chrono.
  const once = fn => async (...args) => {
    if (busy) return;
    busy = true;
    try { await load(); await fn(...args); } finally { busy = false; }
  };
  async function startNow(id) {
    if (isOf(id)) return;
    if (c) {
      const go = await ui.modal({
        title: 'Un chrono tourne déjà', html: `<p>« ${ui.esc(ui.title(c.id) || c.title)} », démarré ${when(c.started)}. Terminez-le avant d'en lancer un autre.</p>`,
        buttons: [{ label: 'Annuler', cls: 'ghost', value: false }, { label: 'Terminer l\'autre', cls: 'primary', value: true }],
      });
      if (!go) return;
      await finish();
      if (c) return;
    }
    const now = Date.now();
    if (await save({ id, title: ui.title(id), started: now, since: now, ms: 0, ask: LONG, paused: null })) ui.toast('Chrono démarré', '', ui.offer());
  }
  async function pauseNow() {
    if (!c) return;
    await save(c.since ? { ...c, ms: elapsed(), since: null, paused: Date.now() } : { ...c, since: Date.now(), paused: null });
  }
  async function drop() {
    if (await ui.confirmBox('Supprimer ce temps ?', `Ce temps (${words(elapsed())}) sur « ${ui.esc(ui.title(c.id) || c.title)} » ne sera pas compté.`, 'Supprimer', true)) await save(null);
  }
  // end : heure de fin donnée après coup, pour un chrono oublié.
  async function finish(end = null) {
    if (!c) { ui.toast('Ce chrono est déjà terminé.'); return; }
    if (!ui.title(c.id)) {
      const gone = await ui.modal({
        title: 'Tâche introuvable', html: `<p>« ${ui.esc(c.title)} » n'est plus sur cet appareil : ce temps (${words(elapsed())}) ne peut pas y être rangé.</p>`,
        buttons: [{ label: 'Garder le chrono', cls: 'ghost', value: false }, { label: 'Supprimer', cls: 'danger', value: true }],
      });
      if (gone) await save(null);
      return;
    }
    const stop = end || (c.since ? Date.now() : c.paused), ms = end ? c.ms + end - c.since : elapsed(), rest = stop - c.started - ms;
    const sameDay = new Date(stop).toDateString() === new Date(c.started).toDateString();
    const t = await ui.ask({
      title: 'Temps passé', okLabel: 'Enregistrer', date: c.started, minutes: rounded(ms), drop: true,
      sub: (sameDay ? `De ${hour(c.started)} à ${hour(stop)}` : `Démarré ${when(c.started)}, terminé ${when(stop)}`) + (rest >= 60000 ? `, dont ${words(rest)} de pause.` : '.'),
    });
    if (t === 'drop') await drop();
    else if (t && await ui.add(c.id, t)) { const name = ui.title(c.id); if (await save(null)) ui.toast(`Temps enregistré : ${name}`); }
  }

  /* ---------- Chrono oublié ---------- */
  const due = () => !!c && (elapsed() >= c.ask || (!c.since && Date.now() - c.paused >= LONG));
  const local = ts => { const d = new Date(ts), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  async function askForgotten() {
    if (!due()) return;
    const name = `« ${ui.esc(ui.title(c.id) || c.title)} »`, on = !!c.since, row = (act, t, s, cls = '') => `<button type="button" class="go-row ${cls}" data-late="${act}"><span><b>${t}</b><small>${s}</small></span><i aria-hidden="true">›</i></button>`;
    const done = ui.modal({
      title: on ? 'Chrono toujours en route ?' : 'Chrono resté en pause',
      html: `<p>${name} : démarré ${when(c.started)}. Temps compté : ${words(elapsed())}.</p>` + (on ? `<div class="modal-fields"><div class="two-cols">
          <div><label for="c-day">Terminé le</label><input type="date" id="c-day" value="${local(c.since)}" min="${local(c.since)}" max="${local(Date.now())}"></div>
          <div><label for="c-hour">À</label><input type="time" id="c-hour"></div></div></div><p class="ch-sum" aria-live="polite"></p>` : '') +
        `<div class="go-group ch-late">${row('go', on ? 'Toujours en cours' : 'Le garder en pause', on ? 'Le chrono continue' : 'Je reprendrai plus tard')}${row('drop', 'Supprimer ce temps', 'Lancé par erreur', 'danger')}</div>`,
      buttons: [{ label: on ? 'Corriger et continuer' : 'Terminer', cls: 'primary', value: 'end' }],
    });
    const m = document.querySelector('#modal'), ok = m.querySelector('.modal-actions .primary');
    let end = null, late = '';
    const read = () => {
      end = new Date(`${m.querySelector('#c-day').value}T${m.querySelector('#c-hour').value}`).getTime();
      const good = end > c.since && end <= Date.now();
      ok.disabled = !good;
      m.querySelector('.ch-sum').textContent = good ? `Durée corrigée : ${words(c.ms + end - c.since)}` : Number.isFinite(end) ? `Entre ${when(c.since)} et maintenant.` : 'Indiquez l\'heure de fin.';
    };
    if (on) { m.querySelector('.modal-fields').addEventListener('input', read); read(); }
    m.querySelector('.ch-late').addEventListener('click', e => { late = e.target.closest('[data-late]')?.dataset.late || ''; if (late) m.click(); }); // referme la fenêtre
    const choice = await done;
    if (choice === 'end') await finish(on ? end : null);
    else if (late === 'drop') await drop();
    else await save({ ...c, ask: elapsed() + LONG, paused: c.since ? null : Date.now() }); // fermer la fenêtre, c'est continuer
  }
  const start = once(startNow), pause = once(pauseNow), stop = once(() => finish()), late = once(askForgotten);
  const check = () => { if (due() && !busy && !ui.occupied()) late().catch(err => console.error(err)); };

  function init(u) {
    ui = u;
    bar().addEventListener('click', e => {
      const act = e.target.closest('[data-chrono]')?.dataset.chrono;
      if (act === 'pause') pause(); else if (act === 'stop') stop(); else if (act === 'open' && ui.title(c?.id)) ui.open(c.id);
    });
    setInterval(() => { if (c) { draw(); check(); } }, 5000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && !busy) load().then(check, () => {}); });
  }
  return { init, load, check, start, stop, isOf, since: () => when(c.started), paused: () => !!c && !c.since, keep: () => c ? DB.setMeta(KEY, { value: c }) : null };
})();

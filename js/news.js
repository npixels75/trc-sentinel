/* Bandeau d'annonce (maintenance prévue). Le texte et les heures viennent de annonce.json, à la racine du site :
   changer ce fichier suffit, sans nouvelle version de l'app. « {} » : aucune annonce.
   Une pause des envois en cours (Réglages › Maintenance) passe devant l'annonce. */
const News = (() => {
  'use strict';
  const EVERY = 5 * 60000, KEY = 'jalon.annonce';
  let news = null, pause = null, readAt = 0, bar = null, onPlace = () => {}, shown = '';

  const text = (v, max) => typeof v === 'string' ? v.trim().slice(0, max) : '';
  function clean(d) {
    const start = Date.parse(d?.debut), end = Date.parse(d?.fin);
    if (!(end > start)) return null;
    return { title: text(d.titre, 40) || 'Maintenance', start, end, before: text(d.avant, 200), during: text(d.pendant, 200) };
  }

  const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
  const hour = ts => { const d = new Date(ts), m = d.getMinutes(); return `${d.getHours()}\u00a0h${m ? '\u00a0' + String(m).padStart(2, '0') : ''}`; }; // jamais coupé en fin de ligne
  const day = (ts, now) => sameDay(ts, now) ? 'aujourd\'hui' : new Date(ts).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

  // Ce que le bandeau dit à un instant donné ; null quand il n'y a rien à dire.
  function message(n, now) {
    if (!n || now >= n.end) return null;
    const one = sameDay(n.start, n.end);
    if (now >= n.start) return { id: `${n.start}-${n.end}-pendant`, title: `${n.title} en cours jusqu'${sameDay(n.end, now) ? '' : `au ${day(n.end, now)} `}à ${hour(n.end)}`, sub: n.during };
    const when = one ? `${day(n.start, now)}, de ${hour(n.start)} à ${hour(n.end)}` : `${day(n.start, now)} à ${hour(n.start)}, jusqu'au ${day(n.end, now)} à ${hour(n.end)}`;
    return { id: `${n.start}-${n.end}-avant`, title: `${n.title} ${when}`, sub: n.before };
  }

  // Pause des envois : jusqu'à son heure de fin, sans rien à fermer ensuite.
  function paused(p, now) {
    const end = Date.parse(p?.until);
    if (!(end > now)) return null;
    return {
      id: `pause-${end}`, title: `Maintenance en cours jusqu'${sameDay(end, now) ? '' : `au ${day(end, now)} `}à ${hour(end)}`,
      sub: [text(p.message, 200), p.mine ? 'Vos envois continuent, ceux des autres attendent.' : 'Vos changements restent sur cet appareil et partiront ensuite.'].filter(Boolean).join(' '),
    };
  }
  const current = () => paused(pause, Date.now()) || message(news, Date.now());

  function paint() {
    const m = current(), on = !!m && localStorage.getItem(KEY) !== m.id;
    const next = on ? `${m.id}|${m.title}|${m.sub}` : '';
    if (next === shown) return; // inchangé : un lecteur d'écran ne le relit pas
    shown = next;
    bar.hidden = !on;
    if (on) {
      bar.querySelector('b').textContent = m.title;
      bar.querySelector('small').textContent = m.sub;
    }
    onPlace();
  }

  async function check() {
    if (document.hidden) return;
    if (Date.now() - readAt >= EVERY) {
      readAt = Date.now();
      try {
        const res = await fetch('annonce.json', { cache: 'no-cache' });
        if (res.ok) news = clean(await res.json());
        else if (res.status === 404) news = null;
      } catch (_) { /* pas de réseau : la dernière annonce connue reste valable jusqu'à son heure de fin */ }
    }
    paint();
  }

  function init(o) {
    bar = document.querySelector('#newsbar');
    onPlace = o.onPlace;
    bar.querySelector('button').addEventListener('click', () => {
      const m = current();
      if (m) localStorage.setItem(KEY, m.id);
      paint();
    });
    check();
    setInterval(check, 30000);
    document.addEventListener('visibilitychange', check);
  }

  return { init, clean, message, paused, pause(p) { pause = p; if (bar) paint(); } };
})();

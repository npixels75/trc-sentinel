/* Alertes de proximité : repère, à chaque position GPS, les problèmes et ouvrages tout proches.
   Une alerte ne revient pour un même élément qu'après s'en être éloigné. */
const Near = (() => {
  'use strict';
  const KEY = 'jalon.near';
  const DEFAULTS = { on: true, radius: 20, work: true, onlyHigh: false, structs: true, closures: true, sound: false };
  const RADII = [20, 50, 100];
  const MAX_ACC = 40; // au-delà, la position est trop imprécise pour alerter

  function settings() {
    try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch (_) { return { ...DEFAULTS }; }
  }
  const save = s => localStorage.setItem(KEY, JSON.stringify(s));

  // Cap de a vers b, en degrés depuis le nord.
  function bearing(a, b) {
    const r = Math.PI / 180, [p1, p2] = [a[0] * r, b[0] * r], d = (b[1] - a[1]) * r;
    return (Math.atan2(Math.sin(d) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(d)) / r + 360) % 360;
  }
  // Où se trouve l'élément par rapport au sens de la marche.
  function side(heading, brg) {
    const d = ((brg - heading) % 360 + 540) % 360 - 180;
    return Math.abs(d) <= 45 ? 'devant vous' : Math.abs(d) >= 135 ? 'derrière vous' : d > 0 ? 'à votre droite' : 'à votre gauche';
  }

  // Éléments à moins de `radius` mètres (ou de leur propre it.radius), du plus proche au plus lointain.
  // fresh : au moins un n'a pas encore donné d'alerte. Renvoie null si la position est trop imprécise.
  function scan(alerted, here, acc, items, radius) {
    if (!(acc <= MAX_ACC)) return null;
    const reset = Math.max(50, radius + 30);
    const hits = [];
    for (const it of items) {
      const d = Geo.dist(here, [it.lat, it.lng]), r = it.radius || radius;
      if (d <= r) hits.push({ item: it, d });
      else if (d > (it.radius ? Math.max(50, r + 30) : reset)) alerted.delete(it.id);
    }
    hits.sort((a, b) => a.d - b.d);
    const fresh = hits.some(h => !alerted.has(h.item.id));
    hits.forEach(h => alerted.add(h.item.id));
    return { hits, fresh };
  }

  // Petit signal sonore (deux bips). Le son n'est possible qu'après un premier toucher dans l'app.
  let audio = null;
  function unlockSound() {
    try { audio ??= new (window.AudioContext || window.webkitAudioContext)(); audio.resume?.(); } catch (_) { audio = null; }
  }
  function beep() {
    if (!audio) return;
    [0, .22].forEach(t => {
      const o = audio.createOscillator(), g = audio.createGain(), at = audio.currentTime + t;
      o.frequency.value = 880;
      g.gain.setValueAtTime(.0001, at);
      g.gain.exponentialRampToValueAtTime(.25, at + .02);
      g.gain.exponentialRampToValueAtTime(.0001, at + .16);
      o.connect(g).connect(audio.destination);
      o.start(at); o.stop(at + .18);
    });
  }

  return { settings, save, RADII, MAX_ACC, bearing, side, scan, unlockSound, beep };
})();

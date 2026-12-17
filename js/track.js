/* Enregistrement d'un parcours au GPS : tri des positions, coupures, nettoyage du tracé.
   Un parcours : { pts: [[lat, lng], …], gaps: [indices des points atteints après une coupure], ms, since, … } */
const Track = (() => {
  'use strict';
  const MAX_ACC = 40;      // m : au-delà, la position est trop imprécise
  const GAP_MS = 30000;    // sans position correcte pendant ce temps, le suivi est considéré comme coupé
  const GAP_M = 40;        // coupure signalée seulement si l'on a vraiment avancé entre-temps
  const MAX_SPEED = 25;    // m/s : au-delà, c'est un saut du GPS
  const WARMUP = 15000;    // au départ, on laisse au GPS le temps de se préciser

  // Ajoute une position si elle est utile. Renvoie null, { added } ou { added, gap, ms } après une coupure.
  function add(t, { lat, lng, acc, time }, origin = null) {
    t.acc = acc;
    if (acc > MAX_ACC) return null;
    if (!t.pts.length && acc > 20 && time - t.begun < WARMUP) return null;
    const c = [Geo.round6(lat), Geo.round6(lng)];
    const prev = t.pts[t.pts.length - 1] || origin;
    const dt = t.last ? time - t.last.time : Infinity;
    let broken = t.cut || dt > GAP_MS;
    if (!broken && Geo.dist(t.last.c, c) / Math.max(dt / 1000, 1) > MAX_SPEED) {
      t.odd = (t.odd || 0) + 1;
      if (t.odd < 3) return null;
      broken = true; // trois fois de suite au même endroit : c'est bien là que l'on est
    }
    t.odd = 0;
    t.last = { c, time };
    const d = prev ? Geo.dist(prev, c) : Infinity;
    if (d < Math.max(5, Math.min(acc, 20))) return null; // à l'arrêt, le GPS tremble
    const gap = !!prev && broken && d > GAP_M;
    if (gap) t.gaps.push(t.pts.length);
    t.cut = false;
    t.pts.push(c);
    return gap ? { added: true, gap: d, ms: Number.isFinite(dt) ? dt : 0 } : { added: true };
  }

  // Le dernier point gardé peut être à quelques mètres de l'arrivée.
  function close(t) {
    const end = t.pts[t.pts.length - 1];
    if (end && t.last && !t.cut && Geo.dist(end, t.last.c) >= 3) t.pts.push(t.last.c);
  }

  // Lisse les tremblements du GPS puis retire les points inutiles. Extrémités et coupures ne bougent pas.
  function clean(pts, gaps) {
    const fixed = new Set([0, pts.length - 1, ...gaps, ...gaps.map(i => i - 1)]);
    const out = pts.map((c, i) => fixed.has(i) ? [...c] : c.map((v, k) => Geo.round6((pts[i - 1][k] + 2 * v + pts[i + 1][k]) / 4)));
    return Geo.simplify(out, 3);
  }

  const elapsed = t => t.ms + (t.since ? Date.now() - t.since : 0);
  const clock = ms => {
    const s = Math.floor(ms / 1000), p = n => String(n).padStart(2, '0');
    return `${Math.floor(s / 3600)}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`;
  };
  const words = ms => {
    const m = Math.round(ms / 60000);
    return m < 1 ? 'moins d\'une minute' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
  };

  return { add, close, clean, elapsed, clock, words, MAX_ACC };
})();

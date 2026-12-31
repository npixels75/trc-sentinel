/* Outils géographiques : distances, simplification, GPX / KML.
   Les coordonnées sont des tableaux [lat, lng]. */
const Geo = (() => {
  'use strict';
  const R = 6371008.8;
  const rad = d => d * Math.PI / 180;
  const round6 = n => Math.round(n * 1e6) / 1e6;

  function dist(a, b) {
    const dLat = rad(b[0] - a[0]);
    const dLng = rad(b[1] - a[1]);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  function length(coords) {
    let s = 0;
    for (let i = 1; i < coords.length; i++) s += dist(coords[i - 1], coords[i]);
    return s;
  }

  // Surface approximative (m²) d'un polygone [[lat, lng], …] — projection locale, suffisante à l'échelle d'un site.
  function area(coords) {
    if (!coords || coords.length < 3) return 0;
    const lat0 = coords.reduce((s, c) => s + c[0], 0) / coords.length * Math.PI / 180;
    const kx = 111320 * Math.cos(lat0), ky = 110540;
    let sum = 0;
    for (let i = 0; i < coords.length; i++) {
      const a = coords[i], b = coords[(i + 1) % coords.length];
      sum += (a[1] * kx) * (b[0] * ky) - (b[1] * kx) * (a[0] * ky);
    }
    return Math.abs(sum) / 2;
  }

  function fmtArea(m2) {
    if (m2 < 10000) return Math.round(m2).toLocaleString('fr-FR') + ' m²';
    return (m2 / 10000).toLocaleString('fr-FR', { maximumFractionDigits: m2 < 1e6 ? 2 : 1 }) + ' ha';
  }

  function fmtLen(m) {
    if (m < 1000) return Math.round(m) + ' m';
    return (m / 1000).toLocaleString('fr-FR', { maximumFractionDigits: m < 10000 ? 2 : 1 }) + ' km';
  }

  // Projection locale en mètres (suffisante à l'échelle d'un sentier).
  function projector(lat0) {
    const kx = Math.cos(rad(lat0)) * 111320;
    const ky = 110574;
    return c => [c[1] * kx, c[0] * ky];
  }

  function segDist(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const l2 = dx * dx + dy * dy;
    let t = l2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(a[0] + t * dx - p[0], a[1] + t * dy - p[1]);
  }

  function distToLine(pt, coords) {
    if (!coords || !coords.length) return Infinity;
    if (coords.length === 1) return dist(pt, coords[0]);
    const P = projector(pt[0]);
    const p = P(pt);
    let min = Infinity;
    let prev = P(coords[0]);
    for (let i = 1; i < coords.length; i++) {
      const cur = P(coords[i]);
      min = Math.min(min, segDist(p, prev, cur));
      prev = cur;
    }
    return min;
  }

  // Point de la ligne le plus proche de pt : { d (mètres), at ([lat, lng]) }.
  function nearestOnLine(pt, coords) {
    if (!coords || !coords.length) return { d: Infinity, at: null };
    if (coords.length === 1) return { d: dist(pt, coords[0]), at: coords[0] };
    const P = projector(pt[0]), p = P(pt), kx = Math.cos(rad(pt[0])) * 111320, ky = 110574;
    let best = { d: Infinity, at: null };
    for (let i = 1; i < coords.length; i++) {
      const a = P(coords[i - 1]), b = P(coords[i]);
      const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
      const x = a[0] + t * dx, y = a[1] + t * dy, d = Math.hypot(x - p[0], y - p[1]);
      if (d < best.d) best = { d, at: [y / ky, x / kx] };
    }
    return best;
  }
  // Le point est-il dans le polygone (liste de [lat, lng]) ?
  function inPolygon(pt, coords) {
    let inside = false;
    for (let i = 0, j = coords.length - 1; i < coords.length; j = i++) {
      const [yi, xi] = coords[i], [yj, xj] = coords[j];
      if ((yi > pt[0]) !== (yj > pt[0]) && pt[1] < (xj - xi) * (pt[0] - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  const centroid = coords => coords.reduce((s, c) => [s[0] + c[0] / coords.length, s[1] + c[1] / coords.length], [0, 0]);

  // Douglas-Peucker, tolérance en mètres.
  function simplify(coords, tol) {
    if (coords.length < 3) return coords.map(c => [...c]);
    const P = projector(coords[0][0]);
    const pts = coords.map(P);
    const keep = new Uint8Array(coords.length);
    keep[0] = keep[coords.length - 1] = 1;
    const stack = [[0, coords.length - 1]];
    while (stack.length) {
      const [s, e] = stack.pop();
      let maxD = 0, idx = -1;
      for (let i = s + 1; i < e; i++) {
        const d = segDist(pts[i], pts[s], pts[e]);
        if (d > maxD) { maxD = d; idx = i; }
      }
      if (idx > 0 && maxD > tol) {
        keep[idx] = 1;
        stack.push([s, idx], [idx, e]);
      }
    }
    return coords.filter((_, i) => keep[i]).map(c => [...c]);
  }

  /* ---------- XML ---------- */
  function parseXML(text) {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('Fichier XML illisible.');
    return doc;
  }
  const byTag = (root, tag) => Array.from(root.getElementsByTagNameNS('*', tag));
  const childText = (el, tag) => {
    const c = Array.from(el.children).find(n => n.localName === tag);
    return c ? c.textContent.trim() : '';
  };
  const stripHtml = s => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  // Description faite seulement d'attributs d'affichage (« stroke=#249CF2 », « timestamp=… »), ajoutés par
  // certains outils de dessin à l'export : ce n'est pas une vraie note, on l'ignore.
  const STYLE_KEYS = new Set(['name', 'title', 'desc', 'description', 'timestamp', 'time', 'id', 'stroke', 'stroke-opacity',
    'stroke-width', 'fill', 'fill-opacity', 'marker-color', 'marker-size', 'marker-symbol', 'styleurl', 'color', 'opacity', 'width']);
  const FREE_KEYS = new Set(['name', 'title', 'desc', 'description']);
  function styleOnly(s) {
    const t = String(s ?? '').trim();
    if (!/^[a-z][\w-]*=/i.test(t)) return false;
    const found = [...t.matchAll(/(?:^|\s)([a-z][\w-]*)=/gi)];
    const parts = found.map((m, i) => ({ key: m[1].toLowerCase(), value: t.slice(m.index + m[0].length, found[i + 1]?.index ?? t.length).trim() }));
    // Seuls les noms peuvent contenir des espaces : « stroke=#000 et la montée est raide » est une vraie note.
    return parts.every(p => STYLE_KEYS.has(p.key) && (FREE_KEYS.has(p.key) || !/\s/.test(p.value)))
      && parts.some(p => /^(stroke|fill|marker|timestamp)/.test(p.key));
  }
  const cleanDesc = s => (styleOnly(s) ? '' : s);
  const xmlEsc = s => String(s ?? '').replace(/[<>&'"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));

  function readPt(el) {
    const lat = parseFloat(el.getAttribute('lat'));
    const lng = parseFloat(el.getAttribute('lon'));
    return Number.isFinite(lat) && Number.isFinite(lng) ? [round6(lat), round6(lng)] : null;
  }

  function parseGPX(text) {
    const doc = parseXML(text);
    const trails = [], points = [];
    byTag(doc, 'trk').forEach(trk => {
      const coords = byTag(trk, 'trkpt').map(readPt).filter(Boolean);
      if (coords.length > 1) trails.push({ name: childText(trk, 'name'), notes: cleanDesc(childText(trk, 'desc')), coords });
    });
    byTag(doc, 'rte').forEach(rte => {
      const coords = byTag(rte, 'rtept').map(readPt).filter(Boolean);
      if (coords.length > 1) trails.push({ name: childText(rte, 'name'), notes: cleanDesc(childText(rte, 'desc')), coords });
    });
    byTag(doc, 'wpt').forEach(w => {
      const c = readPt(w);
      if (c) points.push({ lat: c[0], lng: c[1], name: childText(w, 'name'), desc: cleanDesc(childText(w, 'desc') || childText(w, 'cmt')), type: childText(w, 'type') });
    });
    return { trails, points };
  }

  function parseKMLCoords(s) {
    return (s || '').trim().split(/\s+/)
      .map(t => t.split(',').map(Number))
      .filter(a => a.length >= 2 && Number.isFinite(a[0]) && Number.isFinite(a[1]))
      .map(a => [round6(a[1]), round6(a[0])]);
  }

  function parseKML(text) {
    const doc = parseXML(text);
    const trails = [], points = [];
    byTag(doc, 'Placemark').forEach(pm => {
      const name = childText(pm, 'name');
      const desc = cleanDesc(stripHtml(childText(pm, 'description')));
      byTag(pm, 'LineString').forEach(ls => {
        const coords = parseKMLCoords(byTag(ls, 'coordinates')[0]?.textContent);
        if (coords.length > 1) trails.push({ name, notes: desc, coords });
      });
      byTag(pm, 'Point').forEach(pt => {
        const c = parseKMLCoords(byTag(pt, 'coordinates')[0]?.textContent)[0];
        if (c) points.push({ lat: c[0], lng: c[1], name, desc, type: '' });
      });
    });
    return { trails, points };
  }

  function buildGPX(trails, points, name) {
    const out = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<gpx version="1.1" creator="VigiTrail" xmlns="http://www.topografix.com/GPX/1/1">',
      `<metadata><name>${xmlEsc(name || 'VigiTrail')}</name><time>${new Date().toISOString()}</time></metadata>`,
    ];
    points.forEach(p => {
      out.push(`<wpt lat="${p.lat.toFixed(6)}" lon="${p.lng.toFixed(6)}"><name>${xmlEsc(p.title)}</name>` +
        (p.description ? `<desc>${xmlEsc(p.description)}</desc>` : '') + `<type>${xmlEsc(p.type)}</type></wpt>`);
    });
    trails.forEach(t => {
      out.push(`<trk><name>${xmlEsc(t.name)}</name>` + (t.notes ? `<desc>${xmlEsc(t.notes)}</desc>` : '') + '<trkseg>');
      t.coords.forEach(c => out.push(`<trkpt lat="${c[0].toFixed(6)}" lon="${c[1].toFixed(6)}"/>`));
      out.push('</trkseg></trk>');
    });
    out.push('</gpx>');
    return out.join('\n');
  }

  // Position du téléphone au moment du geste : la première assez précise. known : { latlng, acc, ts }, la dernière suivie.
  // Prise tout de suite à 30 m près, à 100 m près après 8 secondes, abandon après 25 secondes.
  const GOOD = 30, FAIR = 100, WAIT = 8000, LAST = 25000;
  function here(known = {}) {
    if (known.latlng && known.acc <= GOOD && Date.now() - known.ts < 6000) return Promise.resolve({ lat: known.latlng.lat, lng: known.latlng.lng, acc: known.acc });
    // Téléphone immobile : certains ne redonnent pas la position. Sans rien de plus neuf après 8 secondes, la dernière suivie sert.
    const last = known.latlng && Date.now() - known.ts < 30000 ? { lat: known.latlng.lat, lng: known.latlng.lng, acc: known.acc } : null;
    return new Promise((resolve, reject) => {
      let best = null, watch = null;
      const from = Date.now(), timer = setInterval(() => { const t = Date.now() - from; if (t > LAST || (t > WAIT && (best || last)?.acc <= FAIR)) end(); }, 500);
      const end = err => {
        clearInterval(timer);
        if (watch != null) navigator.geolocation.clearWatch(watch);
        best = best || last;
        if (best?.acc <= FAIR) resolve(best); else reject(err || { code: 3, acc: best?.acc });
      };
      watch = navigator.geolocation.watchPosition(p => {
        const { latitude: lat, longitude: lng, accuracy: acc } = p.coords;
        if (!best || acc < best.acc) best = { lat, lng, acc };
        if (acc <= GOOD) end();
      }, err => { if (err.code === 1 || !best) end(err); /* sinon, signal perdu un instant : il revient seul */ }, { enableHighAccuracy: true, maximumAge: 3000, timeout: 30000 });
    });
  }

  // Emplacements des flèches le long d'une ligne [[x, y], …] en pixels, espacées régulièrement.
  function arrowSpots(pts, gap) {
    const at = [0];
    for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const len = at[at.length - 1], n = Math.max(1, Math.floor(len / gap)), out = [];
    if (len < 24) return out;
    const point = (d, i) => { const r = (d - at[i - 1]) / ((at[i] - at[i - 1]) || 1); return [0, 1].map(k => pts[i - 1][k] + (pts[i][k] - pts[i - 1][k]) * r); };
    for (let k = 0, i = 1, j = 1; k < n; k++) {
      // Direction mesurée sur quelques pixels, pour ne pas suivre chaque petit zigzag du GPS.
      const d = len * (k + .5) / n, a = Math.max(0, d - 8), b = Math.min(len, d + 8);
      while (at[i] < a) i++;
      for (j = i; at[j] < b && j < at.length - 1;) j++;
      let m = i;
      while (at[m] < d) m++;
      const p = point(a, i), q = point(b, j), c = point(d, m);
      out.push({ x: c[0], y: c[1], a: Math.atan2(q[1] - p[1], q[0] - p[0]) });
    }
    return out;
  }

  return { arrowSpots, here, dist, length, area, fmtArea, fmtLen, distToLine, nearestOnLine, inPolygon, centroid, simplify, parseGPX, parseKML, buildGPX, round6, styleOnly };
})();

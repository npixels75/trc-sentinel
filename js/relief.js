/* Profil d'altitude d'un tracé, d'après un relief mondial libre (Terrain Tiles, Mapzen / AWS).
   Seules des images de relief de 3 km de côté sont demandées : le tracé ne quitte pas l'appareil.
   L'image PNG est lue ici octet par octet, sans canevas : certains navigateurs y brouillent les couleurs,
   et l'altitude est justement codée dans la couleur. */
const Relief = (() => {
  'use strict';
  const URL_TILES = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/';
  const ZOOM = 13;       // environ 13 m par pixel en Europe, plus fin que le relief d'origine
  const MAX_TILES = 30;  // au-delà (très long tracé), on prend un relief moins détaillé
  const STEP = 10;       // m entre deux mesures
  const SMOOTH = 30;     // m de part et d'autre, pour effacer le bruit du relief
  const THRESHOLD = 3;   // m : une variation plus faible ne compte pas dans le dénivelé
  const KEEP = 240;      // mesures gardées pour la courbe

  /* ---------- Lecture d'une image ---------- */
  async function decode(buffer) {
    const b = new Uint8Array(buffer), v = new DataView(buffer);
    if (v.getUint32(0) !== 0x89504e47) throw new Error('Image de relief illisible');
    let w = 0, h = 0, ch = 0;
    const parts = [];
    for (let p = 8; p < b.length;) {
      const n = v.getUint32(p), type = v.getUint32(p + 4);
      if (type === 0x49484452) { // IHDR
        w = v.getUint32(p + 8); h = v.getUint32(p + 12);
        ch = { 2: 3, 6: 4 }[b[p + 17]];
        if (b[p + 16] !== 8 || !ch || b[p + 20]) throw new Error('Image de relief non prévue');
      } else if (type === 0x49444154) parts.push(b.subarray(p + 8, p + 8 + n)); // IDAT
      p += 12 + n;
    }
    const stream = new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate'));
    const raw = new Uint8Array(await new Response(stream).arrayBuffer());
    const row = w * ch, px = new Uint8Array(row * h), alt = new Float32Array(w * h);
    for (let y = 0, s = 0; y < h; y++) {
      const filter = raw[s++];
      for (let x = 0; x < row; x++, s++) {
        const i = y * row + x;
        const a = x >= ch ? px[i - ch] : 0, up = y ? px[i - row] : 0, c = x >= ch && y ? px[i - row - ch] : 0;
        let add = 0;
        if (filter === 1) add = a;
        else if (filter === 2) add = up;
        else if (filter === 3) add = (a + up) >> 1;
        else if (filter === 4) {
          const pa = Math.abs(up - c), pb = Math.abs(a - c), pc = Math.abs(a + up - 2 * c);
          add = pa <= pb && pa <= pc ? a : pb <= pc ? up : c;
        }
        px[i] = raw[s] + add;
      }
    }
    for (let i = 0, j = 0; i < alt.length; i++, j += ch) alt[i] = px[j] * 256 + px[j + 1] + px[j + 2] / 256 - 32768;
    return alt;
  }

  const tiles = new Map();
  function tile(key) {
    if (!tiles.has(key)) {
      if (tiles.size >= 60) tiles.delete(tiles.keys().next().value);
      const job = (async () => {
        const stop = new AbortController();
        const timer = setTimeout(() => stop.abort(), 20000);
        try {
          const res = await fetch(`${URL_TILES}${key}.png`, { signal: stop.signal });
          if (!res.ok) throw new Error(`Relief indisponible (${res.status})`);
          return await decode(await res.arrayBuffer());
        } finally { clearTimeout(timer); }
      })();
      job.catch(() => tiles.delete(key));
      tiles.set(key, job);
    }
    return tiles.get(key);
  }

  /* ---------- Altitudes ---------- */
  // Point du tracé à la distance d (m) du départ.
  function walker(coords) {
    const at = [0];
    for (let i = 1; i < coords.length; i++) at.push(at[i - 1] + Geo.dist(coords[i - 1], coords[i]));
    const len = at[at.length - 1];
    return {
      len,
      point(d) {
        let lo = 0, hi = at.length - 1;
        while (hi - lo > 1) { const m = (lo + hi) >> 1; if (at[m] <= d) lo = m; else hi = m; }
        const seg = at[hi] - at[lo], r = seg ? Math.min(1, Math.max(0, (d - at[lo]) / seg)) : 0;
        return [coords[lo][0] + (coords[hi][0] - coords[lo][0]) * r, coords[lo][1] + (coords[hi][1] - coords[lo][1]) * r];
      },
    };
  }

  // Les quatre pixels qui entourent un point, et leur poids.
  function corners([lat, lng], z) {
    const n = 2 ** z, size = n * 256, s = Math.sin(lat * Math.PI / 180);
    const x = (lng + 180) / 360 * size - .5;
    const y = (.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * size - .5;
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    return [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]].map(([i, j, weight]) => {
      const px = (x0 + i + size) % size, py = Math.min(size - 1, Math.max(0, y0 + j));
      return { key: `${z}/${px >> 8}/${py >> 8}`, i: (py & 255) * 256 + (px & 255), weight };
    });
  }

  async function altitudes(points) {
    let z = ZOOM, want;
    for (;; z--) {
      want = points.map(p => corners(p, z));
      if (z <= 8 || new Set(want.flat().map(c => c.key)).size <= MAX_TILES) break;
    }
    const keys = [...new Set(want.flat().map(c => c.key))];
    const got = new Map();
    await Promise.all(keys.map(async k => got.set(k, await tile(k))));
    return want.map(cs => cs.reduce((sum, c) => sum + got.get(c.key)[c.i] * c.weight, 0));
  }

  function smooth(list, radius) {
    return list.map((_, i) => {
      const r = Math.min(radius, i, list.length - 1 - i); // fenêtre réduite aux extrémités
      let sum = 0;
      for (let k = i - r; k <= i + r; k++) sum += list[k];
      return sum / (2 * r + 1);
    });
  }

  // Montée et descente cumulées : on ne valide une pente qu'une fois le seuil franchi.
  function climb(list) {
    let up = 0, down = 0, low = list[0], high = list[0], dir = 0;
    for (const e of list) {
      if (dir >= 0 && e > high) high = e;
      if (dir <= 0 && e < low) low = e;
      if (dir === 0) {
        if (e - low >= THRESHOLD) { dir = 1; high = e; } else if (high - e >= THRESHOLD) { dir = -1; low = e; } else { high = Math.max(high, e); low = Math.min(low, e); }
      } else if (dir === 1 && high - e >= THRESHOLD) { up += high - low; dir = -1; low = e; } else if (dir === -1 && e - low >= THRESHOLD) { down += high - low; dir = 1; high = e; }
    }
    if (dir === 1) up += high - low;
    if (dir === -1) down += high - low;
    return { up: Math.round(up), down: Math.round(down) };
  }

  // Empreinte du tracé : le profil est à refaire dès qu'elle change.
  function key(coords) {
    let h = 2166136261;
    for (const c of coords) for (const n of [c[0], c[1]]) h = Math.imul(h ^ Math.round(n * 1e6), 16777619);
    return `${coords.length}-${(h >>> 0).toString(36)}`;
  }
  const fresh = t => !!t.profile?.e?.length && t.profile.k === key(t.coords);

  // Profil du même tracé parcouru à l'envers : pas besoin de réseau.
  const reversed = (p, coords) => ({ ...p, k: key(coords), e: [...p.e].reverse(), up: p.down, down: p.up });

  const jobs = new Map();
  function compute(coords) {
    const k = key(coords);
    if (!jobs.has(k)) jobs.set(k, build(coords, k).finally(() => jobs.delete(k)));
    return jobs.get(k);
  }
  async function build(coords, k) {
    const w = walker(coords);
    if (!(w.len > 0)) throw new Error('Tracé trop court');
    const n = Math.min(4000, Math.max(2, Math.ceil(w.len / STEP) + 1));
    const raw = await altitudes(Array.from({ length: n }, (_, i) => w.point(w.len * i / (n - 1))));
    if (raw.some(e => !(e > -500 && e < 9000))) throw new Error('Relief inconnu à cet endroit');
    const fine = smooth(raw, Math.round(SMOOTH / (w.len / (n - 1))));
    const m = Math.min(n, KEEP);
    const e = Array.from({ length: m }, (_, i) => Math.round(fine[Math.round(i * (n - 1) / (m - 1))] * 10) / 10);
    return { k, e, lo: Math.round(Math.min(...fine)), hi: Math.round(Math.max(...fine)), ...climb(fine) };
  }

  return { compute, fresh, reversed, walker, climb, supported: typeof DecompressionStream !== 'undefined' };
})();

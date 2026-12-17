/* Photo en plein écran, avec annotations.
   La photo n'est jamais modifiée : les annotations sont enregistrées à côté, en pixels de la photo :
   { w, h, items: [{ t: 'arrow' | 'circle' | 'line' | 'text', c: couleur, p: [x, y, …], s: texte }] }. */
const Annot = (() => {
  'use strict';
  const COLORS = [['#e11d2e', 'Rouge'], ['#ffd60a', 'Jaune'], ['#ffffff', 'Blanc']];
  const TEXT_MAX = 40;
  const ico = d => `<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const TOOLS = [
    ['arrow', 'Flèche', ico('<path d="M5 19 19 5M10 5h9v9"/>')],
    ['circle', 'Cercle', ico('<circle cx="12" cy="12" r="8"/>')],
    ['line', 'Trait', ico('<path d="M4 17c3-9 6-9 8-4s5 4 8-5"/>')],
    ['text', 'Texte', ico('<path d="M5 6h14M12 6v13M9 19h6"/>')],
    ['erase', 'Gomme', ico('<path d="m8.5 19-4-4a1.5 1.5 0 0 1 0-2.1l8.4-8.4a1.5 1.5 0 0 1 2.1 0l4.5 4.5a1.5 1.5 0 0 1 0 2.1L12 19zM9 8.5l6.5 6.5M8.5 19H20"/>')],
  ];
  const HINTS = {
    arrow: 'Glissez du départ vers la pointe de la flèche.', circle: 'Glissez pour entourer une zone.',
    line: 'Dessinez au doigt.', text: 'Touchez l\'endroit où écrire.', erase: 'Touchez une annotation pour l\'effacer.',
  };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const has = m => !!(m && m.w > 0 && m.h > 0 && Array.isArray(m.items) && m.items.length);

  /* ---------- Dessin ---------- */
  // Les annotations peuvent venir d'un autre appareil ou d'une sauvegarde : tout est contrôlé ici.
  function shape(it, w, h) {
    const u = Math.max(w, h) / 100;
    const p = (Array.isArray(it?.p) ? it.p : []).map(Number);
    if (p.length < 2 || !p.every(Number.isFinite)) return '';
    const c = /^#[0-9a-f]{6}$/i.test(it.c) ? it.c : COLORS[0][0];
    // Chaque trait est doublé d'un bord sombre, pour rester lisible sur tous les fonds.
    const both = (d, fill = '') => `<path d="${d}" fill="${fill ? '#000' : 'none'}" stroke="#000" stroke-opacity=".5" fill-opacity=".5" stroke-width="${1.35 * u}"/><path d="${d}" fill="${fill || 'none'}" stroke="${c}" stroke-width="${.8 * u}"/>`;
    if (it.t === 'arrow' && p.length >= 4) {
      const [x1, y1, x2, y2] = p, len = Math.hypot(x2 - x1, y2 - y1) || 1;
      const ux = (x2 - x1) / len, uy = (y2 - y1) / len, head = Math.min(4 * u, len * .6), half = head * .5;
      const bx = x2 - ux * head, by = y2 - uy * head;
      return both(`M${x1} ${y1}L${bx} ${by}`) + both(`M${x2} ${y2}L${bx - uy * half} ${by + ux * half}L${bx + uy * half} ${by - ux * half}Z`, c);
    }
    if (it.t === 'circle' && p.length >= 4) {
      const rx = Math.abs(p[2] - p[0]) / 2, ry = Math.abs(p[3] - p[1]) / 2, x = Math.min(p[0], p[2]), y = (p[1] + p[3]) / 2;
      return both(`M${x} ${y}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0`);
    }
    if (it.t === 'line' && p.length >= 4) {
      let d = `M${p[0]} ${p[1]}`;
      for (let i = 2; i + 1 < p.length; i += 2) d += `L${p[i]} ${p[i + 1]}`;
      return both(d);
    }
    if (it.t === 'text' && it.s) {
      const s = String(it.s).slice(0, TEXT_MAX), x = p[0];
      const anchor = x > w * .6 ? 'end' : x < w * .4 ? 'start' : 'middle';
      const room = anchor === 'end' ? x : anchor === 'start' ? w - x : 2 * Math.min(x, w - x);
      const size = Math.max(1.6 * u, Math.min(4.4 * u, room / (s.length * .6)));
      const y = Math.min(h - size * .6, Math.max(size * .6, p[1]));
      return `<text x="${x}" y="${y}" dy=".35em" text-anchor="${anchor}" font-size="${size}" fill="${c}" stroke="#000" stroke-opacity=".65" stroke-width="${size * .16}">${esc(s)}</text>`;
    }
    return '';
  }
  const inner = m => m.items.slice(0, 500).map((it, i) => `<g data-i="${i}">${shape(it, m.w, m.h)}</g>`).join('');
  // Calque posé sur une image : même cadrage que « object-fit: cover », ou « contain » si whole.
  const layer = (m, whole = false) => has(m) ? `<svg class="marks" viewBox="0 0 ${Number(m.w)} ${Number(m.h)}" preserveAspectRatio="xMidYMid ${whole ? 'meet' : 'slice'}" aria-hidden="true">${inner(m)}</svg>` : '';

  /* ---------- Plein écran ---------- */
  const box = document.getElementById('lightbox');
  const $ = s => box.querySelector(s);
  let v = null; // vue ouverte

  function open({ url, marks, edit = false, onSave, confirm }) {
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth, h = img.naturalHeight;
      v = {
        img, w, h, onSave, confirm, items: has(marks) ? structuredClone(marks.items) : [], saved: marks,
        edit: false, show: true, tool: 'arrow', color: COLORS[0][0], undo: [], k: 1, x: 0, y: 0, ptr: new Map(), draft: null,
      };
      // Une même photo garde ses proportions ; si l'image a changé de taille, les annotations suivent.
      if (has(marks) && marks.w !== w) v.items.forEach(it => { it.p = it.p.map(n => n * w / marks.w); });
      box.innerHTML = '<div class="an-stage"></div><div class="an-top"></div><form class="an-text" hidden><input type="text" maxlength="' + TEXT_MAX + '" placeholder="Votre texte" aria-label="Texte à écrire sur la photo" enterkeyhint="done" autocomplete="off"><button class="btn primary">OK</button></form><div class="an-tools"></div>';
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
      svg.setAttribute('class', 'marks');
      img.alt = 'Photo';
      img.draggable = false;
      $('.an-stage').append(img, svg);
      $('.an-text').addEventListener('submit', addText);
      box.hidden = false;
      setEdit(edit);
    };
    img.src = url;
  }
  function close() {
    v = null;
    box.hidden = true;
    box.innerHTML = '';
  }

  const changed = () => v.undo.length > 0;
  async function leave() {
    if (!v) return;
    if (!v.edit) return close();
    if (changed() && v.confirm && !(await v.confirm())) return;
    if (!v) return;
    v.items = has(v.saved) ? structuredClone(v.saved.items) : [];
    setEdit(false);
  }
  function done() {
    keepText();
    if (changed()) {
      v.saved = v.items.length ? { w: v.w, h: v.h, items: structuredClone(v.items) } : null;
      v.onSave?.(v.saved ? structuredClone(v.saved) : null);
    }
    close();
  }
  function setEdit(on) {
    v.edit = on;
    v.undo = [];
    v.draft = null;
    v.show = v.show || on;
    Object.assign(v, { k: 1, x: 0, y: 0 });
    box.classList.toggle('editing', on);
    stopText();
    bars();
    fit();
    paint();
  }

  function bars() {
    $('.an-top').innerHTML = v.edit
      ? `<button type="button" data-an="leave">Annuler</button><span class="an-hint">${HINTS[v.tool]}</span><button type="button" class="main" data-an="done">Terminer</button>`
      : `<button type="button" data-an="leave">Fermer</button><span class="an-hint"></span>
        ${v.items.length ? `<button type="button" data-an="show">${v.show ? 'Masquer' : 'Afficher'}</button>` : ''}
        ${v.onSave ? '<button type="button" class="main" data-an="edit">Annoter</button>' : ''}`;
    $('.an-tools').hidden = !v.edit;
    $('.an-tools').innerHTML = !v.edit ? '' : `<div>${TOOLS.map(([k, label, icon]) => `<button type="button" data-tool="${k}" aria-pressed="${v.tool === k}">${icon}<small>${label}</small></button>`).join('')}</div>
      <div>${COLORS.map(([c, label]) => `<button type="button" class="dot" data-color="${c}" style="--c:${c}" aria-label="${label}" aria-pressed="${v.color === c}"></button>`).join('')}
        <button type="button" class="undo" data-an="undo" ${changed() ? '' : 'disabled'}>↶ Défaire</button></div>`;
  }

  function paint() {
    const items = v.show ? [...v.items, ...(v.draft ? [v.draft] : [])] : [];
    $('.an-stage svg').innerHTML = inner({ w: v.w, h: v.h, items });
  }

  /* ---------- Cadrage, zoom et déplacement ---------- */
  function fit() {
    const top = $('.an-top').getBoundingClientRect().bottom + 8;
    const bottom = v.edit ? $('.an-tools').getBoundingClientRect().top - 8 : window.innerHeight - 12;
    const s = Math.min((window.innerWidth - 16) / v.w, Math.max(80, bottom - top) / v.h);
    const st = $('.an-stage').style;
    st.width = `${v.w * s}px`;
    st.height = `${v.h * s}px`;
    v.base = { l: (window.innerWidth - v.w * s) / 2, t: top + (Math.max(80, bottom - top) - v.h * s) / 2, w: v.w * s, h: v.h * s };
    move();
  }
  function move() {
    const b = v.base;
    v.k = Math.min(8, Math.max(1, v.k));
    if (v.k === 1) { v.x = 0; v.y = 0; }
    // La photo ne peut pas sortir complètement de l'écran.
    const lim = (pos, start, size, screen) => Math.min(screen * .6 - start, Math.max(screen * .4 - start - size * v.k, pos));
    v.x = lim(v.x, b.l, b.w, window.innerWidth);
    v.y = lim(v.y, b.t, b.h, window.innerHeight);
    $('.an-stage').style.transform = `translate(${b.l + v.x}px, ${b.t + v.y}px) scale(${v.k})`;
  }
  // Agrandit en gardant le point (cx, cy) de l'écran sous les doigts.
  function zoomAt(cx, cy, k) {
    k = Math.min(8, Math.max(1, k));
    const px = cx - v.base.l - v.x, py = cy - v.base.t - v.y;
    v.x -= px * (k / v.k - 1);
    v.y -= py * (k / v.k - 1);
    v.k = k;
    move();
  }
  // Écran → pixels de la photo, sans en sortir.
  function at(ev) {
    const r = $('.an-stage').getBoundingClientRect();
    const c = (n, max) => Math.round(Math.min(max, Math.max(0, n * max)));
    return [c((ev.clientX - r.left) / r.width, v.w), c((ev.clientY - r.top) / r.height, v.h)];
  }

  /* ---------- Gestes : un doigt dessine, deux doigts zooment ---------- */
  function commit(items) {
    v.undo.push(v.items);
    v.items = items;
    v.draft = null;
    bars();
    paint();
  }
  function down(ev) {
    if (!v || ev.target.closest('.an-top, .an-tools, .an-text')) return;
    ev.preventDefault();
    v.closing = false;
    if (!$('.an-text').hidden) { keepText(); return; }
    try { box.setPointerCapture(ev.pointerId); } catch (_) { /* pointeur déjà levé */ }
    v.ptr.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (v.ptr.size === 1) {
      v.tap = { x: ev.clientX, y: ev.clientY, moved: false };
      if (v.edit && ev.button <= 0 && ['arrow', 'circle', 'line'].includes(v.tool)) {
        const p = at(ev);
        v.draft = { t: v.tool, c: v.color, p: v.tool === 'line' ? p : [...p, ...p] };
      }
    } else { // deuxième doigt : c'était un zoom, le trait commencé est oublié
      v.draft = null;
      v.tap = null;
      paint();
    }
  }
  function drag(ev) {
    const was = v?.ptr.get(ev.pointerId);
    if (!was) return;
    const now = { x: ev.clientX, y: ev.clientY };
    if (v.ptr.size >= 2) {
      const [a, b] = [...v.ptr.values()];
      const gap = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      v.ptr.set(ev.pointerId, now);
      const [c, d] = [...v.ptr.values()];
      v.x += (c.x + d.x) / 2 - cx;
      v.y += (c.y + d.y) / 2 - cy;
      zoomAt((c.x + d.x) / 2, (c.y + d.y) / 2, v.k * Math.hypot(c.x - d.x, c.y - d.y) / Math.max(1, gap));
      return;
    }
    v.ptr.set(ev.pointerId, now);
    if (v.tap && Math.hypot(now.x - v.tap.x, now.y - v.tap.y) > 8) v.tap.moved = true;
    if (v.draft) {
      const p = v.draft.p, q = at(ev);
      if (v.draft.t !== 'line') v.draft.p = [p[0], p[1], ...q];
      else {
        const gap = 3 * v.w / $('.an-stage').getBoundingClientRect().width;
        if (Math.hypot(q[0] - p[p.length - 2], q[1] - p[p.length - 1]) >= gap) p.push(...q);
      }
      paint();
    } else if (!v.edit && v.k > 1) {
      v.x += now.x - was.x;
      v.y += now.y - was.y;
      move();
    }
  }
  function up(ev) {
    if (!v?.ptr.delete(ev.pointerId)) return;
    const { draft, tap } = v;
    if (v.ptr.size || !tap) { v.tap = null; return; }
    v.tap = null;
    if (ev.type === 'pointercancel') { v.draft = null; paint(); return; }
    if (draft) {
      if (tap.moved && draft.p.length >= 4) commit([...v.items, draft]);
      else { v.draft = null; paint(); }
    } else if (tap.moved) return;
    else if (!v.edit) { if (v.k === 1) v.closing = true; } // fermé au « click » qui suit, pour qu'il ne touche rien dessous
    else if (v.tool === 'erase') erase(ev);
    else if (v.tool === 'text') startText(ev);
  }
  function erase(ev) {
    let hit = null;
    for (const r of [0, 6, 12, 18]) {
      for (let a = 0; a < 8 && !hit; a++) {
        const el = document.elementFromPoint(ev.clientX + r * Math.cos(a * Math.PI / 4), ev.clientY + r * Math.sin(a * Math.PI / 4));
        hit = el?.closest('.an-stage [data-i]');
      }
      if (hit) break;
    }
    if (hit) commit(v.items.filter((_, i) => i !== Number(hit.dataset.i)));
  }

  /* ---------- Texte ---------- */
  function startText(ev) {
    v.textAt = at(ev);
    $('.an-text').hidden = false;
    const input = $('.an-text input');
    input.value = '';
    input.focus();
  }
  function stopText() {
    $('.an-text').hidden = true;
    $('.an-text input').blur();
  }
  function addText(ev) {
    ev.preventDefault();
    keepText();
  }
  function keepText() {
    if ($('.an-text').hidden) return;
    const s = $('.an-text input').value.trim();
    stopText();
    if (s) commit([...v.items, { t: 'text', c: v.color, p: v.textAt, s }]);
  }

  box.addEventListener('pointerdown', down);
  box.addEventListener('pointermove', drag);
  box.addEventListener('pointerup', up);
  box.addEventListener('pointercancel', up);
  box.addEventListener('wheel', ev => { if (v) { ev.preventDefault(); zoomAt(ev.clientX, ev.clientY, v.k * Math.exp(-ev.deltaY / 300)); } }, { passive: false });
  box.addEventListener('click', ev => {
    if (!v) return;
    if (v.closing) return close();
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.tool) { keepText(); v.tool = b.dataset.tool; bars(); }
    if (b.dataset.color) { keepText(); v.color = b.dataset.color; bars(); }
    const act = b.dataset.an;
    if (act === 'leave') leave();
    if (act === 'edit') setEdit(true);
    if (act === 'done') done();
    if (act === 'show') { v.show = !v.show; bars(); paint(); }
    if (act === 'undo' && changed()) { v.items = v.undo.pop(); bars(); paint(); }
  });
  window.addEventListener('resize', () => { if (v && $('.an-text').hidden) fit(); });

  return { open, leave, layer, has, isOpen: () => !!v };
})();

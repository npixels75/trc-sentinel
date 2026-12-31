/* Contrôle des fiches qui viennent d'ailleurs : sauvegarde importée, réseau partagé, base de l'appareil.
   Les codes, identifiants, dates, couleurs et nombres doivent avoir la forme attendue ; sinon ils sont retirés
   ou remplacés par une valeur neutre. Les textes libres ne sont pas modifiés : ils sont échappés à l'affichage.
   Une fiche sans identifiant ou sans position utilisable est écartée (null). Une fiche normale ressort identique. */
const Clean = (() => {
  'use strict';
  const isCode = v => (typeof v === 'string' && /^[\w:.-]{1,100}$/.test(v)) || Number.isFinite(v);
  const isId = v => typeof v === 'string' && /^[\w:.-]{1,100}$/.test(v);
  const isDay = v => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v + 'T12:00:00'));
  const isTime = v => typeof v === 'string' && /^\d\d:\d\d$/.test(v);
  const isNum = v => Number.isFinite(v) || (typeof v === 'string' && /^-?\d{1,15}([.,]\d{1,15})?$/.test(v));
  const isColor = v => typeof v === 'string' && /^#[0-9a-f]{3,8}$/i.test(v);
  const isPair = c => Array.isArray(c) && c.length >= 2 && c.every(Number.isFinite) && Math.abs(c[0]) <= 90 && Math.abs(c[1]) <= 540;
  const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);

  // Champs vides acceptés : null, undefined et « » veulent dire « pas de valeur » dans les fiches.
  const empty = v => v === undefined || v === null || v === '';
  const only = (o, test, keys) => keys.forEach(k => { if (!empty(o[k]) && !test(o[k])) delete o[k]; });
  const or = (o, test, defaults) => Object.entries(defaults).forEach(([k, v]) => { if (!test(o[k])) o[k] = v; });
  const text = (o, keys) => keys.forEach(k => { if (!empty(o[k]) && typeof o[k] !== 'string') { if (Number.isFinite(o[k])) o[k] = String(o[k]); else delete o[k]; } });
  const need = (o, keys) => keys.forEach(k => { if (typeof o[k] !== 'string') o[k] = ''; });
  const list = (o, test, keys, required) => keys.forEach(k => {
    if (Array.isArray(o[k])) { if (!o[k].every(test)) o[k] = o[k].filter(test); } else if (required) o[k] = []; else if (o[k] !== undefined) delete o[k];
  });
  const rows = (o, key, fix) => { // tableau de petites fiches (heures, inspections, cases d'une tournée)
    if (o[key] === undefined) return;
    if (!Array.isArray(o[key])) { delete o[key]; return; }
    o[key] = o[key].filter(isObj).map(x => ({ ...x })).filter(fix);
  };
  const place = o => isPair([o.lat, o.lng]);
  const path = o => { if (!Array.isArray(o.coords)) return false; if (!o.coords.every(isPair)) o.coords = o.coords.filter(isPair); return o.coords.length > 0; };

  const RULES = {
    trails(o) {
      if (!path(o)) return false;
      need(o, ['name']);
      or(o, isCode, { status: 'ouvert', difficulty: 'moyen' });
      only(o, isCode, ['type', 'activity', 'direction', 'tech', 'phys', 'regionId']);
      list(o, isCode, ['practices']);
      text(o, ['notes']);
      if (o.public !== undefined && typeof o.public !== 'boolean') delete o.public;
      const p = o.profile;
      if (p !== undefined && !(isObj(p) && isCode(p.k) && Array.isArray(p.e) && p.e.every(Number.isFinite) && ['lo', 'hi', 'up', 'down'].every(k => p[k] === undefined || Number.isFinite(p[k])))) delete o.profile; // recalculé
      return true;
    },
    points(o) {
      if (!place(o)) return false;
      need(o, ['title']);
      or(o, isCode, { type: 'poi', status: 'nouveau', priority: 'moyenne' });
      only(o, isCode, ['trailId', 'projectId']);
      only(o, isDay, ['due']);
      only(o, Number.isFinite, ['doneAt']);
      list(o, isId, ['photoIds'], true);
      list(o, isId, ['voiceIds', 'afterIds']);
      text(o, ['category', 'description']);
      if (o.from !== undefined && o.from !== 'public') delete o.from; // signalé sans compte, depuis la carte publique
      rows(o, 'times', t => { only(t, isNum, ['hours', 'people']); text(t, ['who', 'note']); return isId(t.id) && isDay(t.date); });
      return true;
    },
    shapes(o) {
      if (!path(o) || !isCode(o.kind)) return false;
      need(o, ['label']);
      or(o, isColor, { color: '#dc2626' });
      only(o, isCode, ['category']);
      text(o, ['notes']);
      return true;
    },
    structures(o) {
      if (!place(o)) return false;
      need(o, ['name']);
      or(o, isCode, { kind: 'autre', condition: 'bon' });
      only(o, isCode, ['trailId', 'interval', 'everyUnit']);
      only(o, isNum, ['everyN']);
      list(o, isId, ['photoIds'], true);
      list(o, isId, ['voiceIds']);
      text(o, ['notes', 'material', 'installed']);
      rows(o, 'inspections', i => { or(i, isCode, { condition: 'bon' }); only(i, Number.isFinite, ['created']); text(i, ['inspector', 'notes']); return isId(i.id) && isDay(i.date); });
      return true;
    },
    projects(o) { need(o, ['name']); only(o, isDay, ['due']); text(o, ['notes']); return true; },
    checklists(o) {
      need(o, ['name']);
      only(o, isCode, ['interval']);
      list(o, v => typeof v === 'string', ['items'], true);
      list(o, isId, ['targets'], true);
      text(o, ['notes']);
      return true;
    },
    rounds(o) {
      need(o, ['name']);
      or(o, isId, { target: 'all' });
      only(o, isId, ['checklistId']);
      only(o, Number.isFinite, ['doneAt']);
      text(o, ['targetName', 'who', 'notes']);
      if (!Array.isArray(o.items)) o.items = [];
      rows(o, 'items', i => { text(i, ['text']); if (typeof i.ok !== 'boolean') i.ok = !!i.ok; return true; });
      return true;
    },
    regions(o) {
      need(o, ['name']);
      only(o, isId, ['parentId']);
      list(o, isPair, ['outline']);
      return true;
    },
    closures(o) {
      if (!isDay(o.from)) return false;
      or(o, isCode, { reason: 'autre' });
      only(o, isDay, ['to']);
      only(o, isTime, ['fromTime', 'toTime']);
      only(o, isId, ['zoneId']);
      only(o, isNum, ['alertRadius']);
      list(o, isId, ['trailIds'], true);
      list(o, isId, ['regionIds']);
      text(o, ['contact', 'notes']);
      return true;
    },
    photos(o) { // les annotations sont contrôlées trait par trait dans annot.js
      only(o, isId, ['pointId']);
      only(o, isCode, ['kind']);
      only(o, Number.isFinite, ['dur']);
      if (o.marks !== undefined && !isObj(o.marks)) delete o.marks;
      if (o.blob && !(o.blob instanceof Blob)) delete o.blob;
      return true;
    },
  };

  // Rend une copie contrôlée de la fiche, ou null si elle est inutilisable.
  function record(store, rec) {
    if (!RULES[store] || !isObj(rec) || !isId(rec.id)) return null;
    const o = { ...rec };
    only(o, Number.isFinite, ['created', 'updated']);
    if (o.private !== undefined && typeof o.private !== 'boolean') o.private = o.private === 'true';
    return RULES[store](o) ? o : null;
  }
  return { record, id: isId };
})();

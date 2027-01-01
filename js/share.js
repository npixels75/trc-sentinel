/* « Partager l'app », commun à l'app (index.html) et à la carte publique (carte/) : QR code, lien, images pour Instagram.
   Toujours l'adresse de la carte publique. Aucun bouton de réseau social : le partage passe par le téléphone, rien n'est envoyé à des tiers. */
const Share = (() => {
  'use strict';
  const { toast, modal } = UI;
  const URL_ = 'https://app.vigitrail.app/carte/', SHOWN = 'app.vigitrail.app/carte';
  const BASE = new URL('../partage/', document.currentScript.src).href;
  const KINDS = {
    story: { label: 'Story', file: 'story.jpg', w: 1080, h: 1920, hint: 'Dans votre story, ajoutez l\'autocollant «\u00a0Lien\u00a0» avec l\'adresse de la carte : une image seule ne s\'ouvre pas.' },
    publication: { label: 'Publication', file: 'publication.jpg', w: 1080, h: 1350, hint: 'L\'adresse est écrite sur l\'image. Instagram n\'ouvre pas les liens d\'une publication : ajoutez-le aussi à votre profil.' },
  };
  const body = () => document.querySelector('#modal .modal-body');
  const touch = () => matchMedia('(pointer: coarse)').matches;

  async function send() {
    try { await navigator.share({ title: 'VigiTrail', text: 'Sentiers VTT : ouverts ou fermés ? La carte est gratuite, sans compte.', url: URL_ }); } catch (err) {
      if (err.name !== 'AbortError') toast('Partage impossible sur cet appareil. Copiez le lien.', 'error');
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(URL_);
      const done = body()?.querySelector('[data-share="copy"] small'); // dit sur la ligne même : un message couvrirait la fenêtre
      if (done) done.textContent = 'Lien copié ✓';
    } catch (_) { toast('Copie impossible. L\'adresse est écrite sous le code.', 'error'); }
  }

  function open() {
    const row = (act, name, sub) => `<button type="button" class="go-row" data-share="${act}"><span><b>${name}</b><small${act === 'copy' ? ' role="status"' : ''}>${sub}</small></span><i aria-hidden="true">›</i></button>`;
    modal({
      title: 'Partager l\'app',
      html: `<p>Faites scanner ce code, ou envoyez le lien. Il ouvre la carte publique, sans compte.</p>
        <div class="share-qr">${Qr.svg(URL_)}<b>${SHOWN}</b></div>
        ${navigator.share ? '<button type="button" class="btn primary share-send" data-share="send">Envoyer le lien</button>' : ''}
        <div class="go-group">${row('copy', 'Copier le lien', 'Pour le coller où vous voulez')}${row('image', 'Image pour Instagram', 'Story ou publication')}</div>`,
      buttons: [{ label: 'Fermer', cls: 'ghost', value: null }],
    });
    body().addEventListener('click', e => ({ send, copy, image: () => image('story') })[e.target.closest('[data-share]')?.dataset.share]?.());
  }

  /* ---------- Images pour Instagram ---------- */
  const files = new Map(); // gardées le temps de la visite : le téléphone n'accepte le partage que juste après l'appui
  async function load(kind) {
    if (files.has(kind)) return files.get(kind);
    const res = await fetch(BASE + KINDS[kind].file);
    const blob = res.ok ? await res.blob() : null;
    if (!blob?.type.startsWith('image/')) throw new Error('Image indisponible');
    const file = new File([blob], `vigitrail-${kind}.jpg`, { type: 'image/jpeg' });
    files.set(kind, file);
    return file;
  }
  async function image(kind) {
    const done = modal({
      title: 'Image pour Instagram',
      html: `<div class="chips share-kinds">${Object.entries(KINDS).map(([k, x]) => `<button type="button" class="chip" data-kind="${k}">${x.label}</button>`).join('')}</div>
        <div class="share-img" aria-live="polite"></div><p class="hint"></p>`,
      buttons: [{ label: 'Retour', cls: 'ghost', value: 'back' }, { label: 'Enregistrer l\'image', cls: 'primary', value: 'save' }],
    });
    const b = body(), save = document.querySelector('#modal .modal-actions .primary'), box = b.querySelector('.share-img');
    let url = '';
    const show = async k => {
      kind = k;
      b.querySelectorAll('[data-kind]').forEach(c => { c.classList.toggle('on', c.dataset.kind === k); c.setAttribute('aria-pressed', c.dataset.kind === k); });
      b.querySelector('.hint').textContent = KINDS[k].hint;
      save.disabled = true;
      box.textContent = 'Chargement…';
      try {
        const file = await load(k);
        if (kind !== k || !b.isConnected) return; // autre format choisi, ou fenêtre fermée
        URL.revokeObjectURL(url);
        url = URL.createObjectURL(file);
        box.innerHTML = `<img src="${url}" width="${KINDS[k].w}" height="${KINDS[k].h}" alt="Ouvert ou fermé ? Vérifiez l'état des sentiers VTT avant de rouler. app.vigitrail.app">`;
        save.disabled = false;
      } catch (_) {
        if (kind === k && b.isConnected) box.textContent = 'Image indisponible sans réseau. Réessayez une fois connecté.';
      }
    };
    b.addEventListener('click', e => { const k = e.target.closest('[data-kind]')?.dataset.kind; if (k && k !== kind) show(k); });
    show(kind);
    const choice = await done;
    URL.revokeObjectURL(url);
    if (choice === 'back') open();
    else if (choice === 'save') { await keep(files.get(kind)); if (document.querySelector('#modal').hidden) image(kind); }
  }
  // Téléphone : la feuille de partage propose « Enregistrer l'image » et Instagram. Ordinateur : un fichier.
  async function keep(file) {
    if (touch() && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; } catch (err) { if (err.name === 'AbortError') return; }
    }
    const a = document.createElement('a'), url = URL.createObjectURL(file);
    a.href = url; a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    toast('Image téléchargée.');
  }

  return { open };
})();

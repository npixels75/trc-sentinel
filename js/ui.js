/* Outils d'affichage communs à l'app (index.html) et à la carte publique (carte/) : messages, fenêtres, photo
   réduite, liens de guidage. La page doit contenir #toasts et #modal. */
const UI = (() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function toast(msg, kind = '', action = null) { // action : { label, run }, un bouton dans le message
    const el = document.createElement('div');
    el.className = 'toast ' + kind;
    el.textContent = msg;
    if (action) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = action.label;
      b.onclick = () => { el.remove(); action.run(); };
      el.classList.add('has-action');
      el.appendChild(b);
    }
    $('#toasts').appendChild(el);
    setTimeout(() => el.remove(), action ? 12000 : kind === 'error' ? 5000 : 3000);
  }

  function modal({ title, html, buttons, hideTitle }) { // hideTitle : titre lu par les lecteurs d'écran, pas affiché
    return new Promise(resolve => {
      const m = $('#modal');
      m.innerHTML = `<div class="modal-card" role="dialog" aria-modal="true"><h3${hideTitle ? ' class="sr-only"' : ''}>${esc(title)}</h3>
        <div class="modal-body">${html || ''}</div><div class="modal-actions"></div></div>`;
      const act = m.querySelector('.modal-actions');
      const done = v => { m.hidden = true; m.innerHTML = ''; resolve(v); };
      buttons.forEach(b => {
        const el = document.createElement('button');
        el.className = 'btn ' + (b.cls || '');
        el.textContent = b.label;
        el.onclick = () => done(b.value);
        act.appendChild(el);
      });
      m.onclick = e => { if (e.target === m) done(null); };
      m.hidden = false;
      act.lastElementChild?.focus({ preventScroll: true }); // une longue fenêtre s'ouvre en haut
    });
  }
  const confirmBox = (title, text, okLabel = 'Confirmer', danger = false) => modal({
    title, html: `<p>${text}</p>`,
    buttons: [{ label: 'Annuler', cls: 'ghost', value: false }, { label: okLabel, cls: danger ? 'danger' : 'primary', value: true }],
  });

  // Fenêtre avec champs : les valeurs sont lues au clic sur le bouton principal, avant la fermeture.
  async function formModal({ title, html, okLabel, read, cancel = 'Annuler' }) {
    const m = $('#modal');
    let out = null;
    const onClick = e => {
      if (e.target.closest('.modal-actions .primary')) out = read(m);
    };
    m.addEventListener('click', onClick, true);
    const ok = await modal({
      title, html, buttons: [{ label: cancel, cls: 'ghost', value: false }, { label: okLabel, cls: 'primary', value: true }],
    });
    m.removeEventListener('click', onClick, true);
    return ok ? out : null;
  }

  // Réduit la photo (1600 px max, JPEG) pour économiser le stockage.
  function compressImage(file, max = 1600, quality = 0.82) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        canvas.toBlob(b => b ? resolve(b) : reject(new Error('Conversion impossible')), 'image/jpeg', quality);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`Format d'image non pris en charge (${file.name})`)); };
      img.src = url;
    });
  }

  // « Me guider » : itinéraire en voiture. La position n'est transmise qu'au moment de l'appui.
  // Plans (Apple) n'a pas d'app sur Android : le bouton n'y est pas proposé.
  const GUIDES = [
    { label: 'Google Maps', url: ll => `https://www.google.com/maps/dir/?api=1&destination=${ll}&travelmode=driving` },
    { label: 'Waze', url: ll => `https://waze.com/ul?ll=${ll}&navigate=yes` },
    { label: 'Plans', url: ll => `https://maps.apple.com/?daddr=${ll}&dirflg=d`, skip: () => /Android/i.test(navigator.userAgent) },
  ];
  const guideLinks = s => GUIDES.filter(g => !g.skip?.()).map(g =>
    `<a class="btn" target="_blank" rel="noopener noreferrer" href="${esc(g.url(`${Number(s.lat).toFixed(6)},${Number(s.lng).toFixed(6)}`))}">${g.label}</a>`).join('');

  // Ce que VigiTrail garde, et combien de temps. Toujours dans un nouvel onglet : un signalement en cours reste ouvert.
  const privacyLink = (text = 'Vie privée') => `<a href="https://vigitrail.app/vie-privee.html" target="_blank" rel="noopener">${text}</a>`;

  return { esc, privacyLink, toast, modal, confirmBox, formModal, compressImage, guideLinks };
})();

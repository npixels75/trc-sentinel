/* Première ouverture : un visiteur va à la carte publique (carte/), l'équipe reste dans l'app.
   Chargé avant tout le reste. Un appareil qui a déjà servi à l'équipe (réglages « jalon. »), un lien d'invitation (#…)
   ou une notification (?open=…) ne sont jamais détournés. Le choix se change dans le menu ⋯ des deux pages. */
(function () {
  try {
    if (location.search || location.hash || localStorage.getItem('jalon.session')) return;
    var mode = localStorage.getItem('vigitrail.mode'); // 'public' ou 'equipe', choisi sur la page d'accueil
    var known = Object.keys(localStorage).some(function (k) { return k.indexOf('jalon.') === 0; });
    if (mode === 'public' || (!mode && !known)) {
      window.vtLeaving = true; // js/app.js ne démarre pas
      document.documentElement.style.visibility = 'hidden';
      location.replace('carte/');
    }
  } catch (_) { /* stockage bloqué par le navigateur : l'app s'ouvre comme avant */ }
})();

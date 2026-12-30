/* Premier écran : sans compte connecté, la carte publique (carte/) ; avec un compte connecté, l'app de l'équipe.
   Chargé avant tout le reste. Restent dans l'app : le bouton « Connexion équipe » (?equipe), un lien d'invitation (#…)
   et une notification (?open=…). Les fiches déjà sur l'appareil ne sont pas touchées. */
(function () {
  if (location.search || location.hash) return;
  try {
    if (localStorage.getItem('jalon.session')) return;
  } catch (_) { /* stockage bloqué par le navigateur : aucune connexion possible */ }
  window.vtLeaving = true; // js/app.js ne démarre pas
  document.documentElement.style.visibility = 'hidden';
  location.replace('carte/');
})();

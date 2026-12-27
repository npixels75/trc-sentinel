/* Thème choisi, posé avant l'affichage pour éviter un éclair de couleur.
   Dans un fichier à part : la règle de sécurité de index.html interdit tout script écrit dans la page. */
(function () {
  var t = localStorage.getItem('jalon.theme');
  if (t === 'sauge') t = 'citron';
  if (t === 'citron' || t === 'blason') document.body.classList.add('theme-' + t);
})();

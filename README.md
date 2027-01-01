# VigiTrail — gestion de sentiers

Application web pour cartographier un réseau de sentiers et suivre leur entretien.
L'app fonctionne **sans réseau** : tout est enregistré sur l'appareil. Avec un compte, les données sont aussi partagées entre appareils (Supabase).

## Lancer l'app

**Sur Mac :** double-cliquez sur `lancer.command`. Le navigateur s'ouvre sur http://localhost:8000.

**Ou dans un terminal :**

```bash
cd trc-sentinel
python3 -m http.server 8000
```

puis ouvrez http://localhost:8000.

> On peut aussi ouvrir `index.html` directement, mais le GPS ne marche alors pas toujours.
> Passer par `localhost` est plus fiable.

## Version en ligne (https) et installation sur téléphone

L'app est hébergée par Cloudflare Pages en https (GitHub Pages reste en secours). C'est nécessaire pour que le GPS du téléphone fonctionne. Une adresse inconnue affiche `404.html`.

- **Installer** :
  - sur iPhone, dans Safari : Partager, puis « Sur l'écran d'accueil » ;
  - sur Android, dans Chrome : menu ⋮, puis « Installer l'application ».
- **Hors ligne** : une fois ouverte une première fois, l'app se lance sans réseau. Les zones de carte déjà affichées restent en cache, jusqu'à environ 3 000 tuiles.
- **Données séparées** : celles de la version en ligne ne sont pas les mêmes que celles de `localhost`. Pour passer de l'une à l'autre, exportez la sauvegarde (.json) d'un côté et importez-la de l'autre.
- **Mise à jour** : après un `git push` (avec un nouveau numéro de version dans `sw.js` et `js/about.js`), l'app installe la nouvelle version en entier à l'ouverture suivante, puis se recharge seule si rien n'est en cours. Si un fichier manque, l'ancienne version complète reste en service.
- **Annoncer une maintenance** : modifier `annonce.json` (titre, début, fin, textes), sans changer le numéro de version. Le bandeau s'affiche chez tous ceux qui ouvrent l'app avec du réseau, puis disparaît seul à l'heure de fin. Il informe seulement : il ne bloque ni l'app ni la synchronisation. Pour annoncer **et** mettre les envois en pause, utiliser plutôt ⋯ → Réglages → Maintenance.

## Fonctions

- **Fonds de carte** : topographique (OpenTopoMap) ou OpenStreetMap. Choix avec le bouton des calques, en haut à droite.
- **Barre du bas** : sur smartphone, elle se limite à Liste, ＋ et Ma position. Le ＋ déplie Point, Sentier et Dessin. Sur ordinateur, tous les boutons restent visibles.
- **Fiche sur smartphone** : trois hauteurs, à changer en glissant ou en touchant la poignée. Réduite, elle garde l'essentiel et laisse voir la carte ; moyenne, elle montre par exemple le profil sous le sentier ; haute, elle sert à remplir les champs. La glisser tout en bas la ferme.
- **Mon parcours** (＋ sur smartphone) : enregistre le chemin parcouru, avec la distance, la durée, une pause et « Terminer », qui crée le sentier et nettoie le tracé. On peut ajouter des points en route. Le parcours est sauvegardé au fur et à mesure : si l'app se ferme, elle propose de le reprendre. Une coupure du suivi est reliée en ligne droite, en pointillés.
- **Ma position** : la carte se centre sur vous et vous suit. La déplacer au doigt arrête le suivi ; retoucher le bouton le reprend. En marchant, une flèche sur le point bleu montre la direction ; elle pâlit à l'arrêt. Le suivi est en pause quand une fiche est ouverte ou pendant un dessin à la main.
- **Points** : problème, tâche, photo ou point d'intérêt. Chacun a un titre, une catégorie, une priorité, un statut, un sentier lié, une description et des photos. Les photos sont réduites à 1600 px.
  Pour en créer un : `＋ Point`, puis toucher la carte (ou « À ma position »). On peut déplacer le marqueur en le faisant glisser.
- **Sentiers** : `✏️ Sentier`, puis toucher la carte point par point, ou « Suivre au GPS » pour continuer en marchant. Chaque sentier a un nom, un type (sentier ou liaison), une difficulté (couleur), un état (ouvert, travaux, fermé), ses pratiques autorisées (VTT descente / enduro, VTT, vélo électrique, randonnée, trail), un niveau technique (S0 à S5), un niveau physique (1 à 5), une région et des notes. La longueur est calculée. Une liaison est toujours tracée en orange et en pointillés.
  Pour modifier un tracé : ouvrir le sentier, puis « Modifier le tracé ». On peut déplacer, ajouter ou supprimer des sommets, prolonger ou simplifier le tracé.
  **Sens** : double sens ou sens unique (flèches le long du tracé, sur la carte et dans le rapport). Quand la fiche est ouverte, « D » et « A » marquent le départ et l'arrivée ; « Inverser le sens » les échange et retourne le profil.
  La fiche montre le **profil d'altitude** : courbe, montée, descente, point haut et point bas. Glisser sur la courbe situe l'endroit sur la carte. Les altitudes viennent d'un relief mondial libre ([Terrain Tiles](https://registry.opendata.aws/terrain-tiles/), environ 30 m de précision au sol) : ce sont des estimations. Le calcul demande du réseau une fois par tracé, puis le profil reste disponible hors ligne.
- **Ouvrages** : `＋ Point` puis « Ouvrage » (ou l'onglet Ouvrages). Passerelle, panneau, escalier, barrière, caillebotis, buse, mobilier, abri, parking (« P » blanc sur fond bleu)… avec un état (bon, à surveiller, dégradé, dangereux), une fréquence d'inspection, un matériau, une année de pose, des notes et des photos. Chaque inspection (date, inspecteur, état constaté, observations) met à jour l'état ; l'app signale les inspections en retard (« ! » sur la carte, compteur « À inspecter ») et peut créer une tâche de réparation liée. Un parking a en plus un encadré « Me guider » : Google Maps, Waze ou Plans (sauf sur Android) ouvre l'itinéraire en voiture vers sa position ; sur la carte, toucher un parking affiche directement ces boutons dans une bulle, avec « Détails » pour ouvrir la fiche.
- **Calendrier des travaux** (tableau de bord) : chaque tâche avec une « date prévue » apparaît comme une pastille de couleur le jour prévu, selon sa priorité (P) ou sa catégorie (C). Les prochaines inspections d'ouvrages y figurent aussi (pastille carrée). Jours en retard encadrés en rouge ; touchez un jour pour voir ses travaux ou ajouter une tâche ce jour-là. « Exporter vers un agenda (.ics) » (ou ⋯ → Importer / exporter) crée un fichier à importer dans Calendrier (iPhone), Google Agenda ou Outlook : tâches non terminées et inspections à venir, en événements sur la journée.
- **Photos avant / après** : sur un problème ou une tâche, les photos sont rangées en « avant » et « après » travaux (⇄ pour déplacer une photo). La fiche les affiche côte à côte, avec la date de fin.
- **Annotations sur une photo** : ouvrir la photo, puis « Annoter ». Flèche, cercle, trait, texte court et gomme, en trois couleurs ; deux doigts pour zoomer. La photo d'origine n'est pas modifiée : les annotations sont enregistrées à part, avec la fiche, et restent modifiables. Elles apparaissent sur les miniatures et dans le rapport.
- **Notes vocales** : dans un point ou un ouvrage, « Ajouter une note vocale » enregistre au micro (2 minutes maximum, écran allumé). Elles sont synchronisées comme les photos, mais n'apparaissent ni dans la recherche ni dans le rapport.
- **Heures passées** (`js/chrono.js`) : dans la fiche d'une tâche, « Démarrer le chrono » ou « Saisir un temps à la main ». À la fin, la durée est remplie (arrondie à 5 minutes, modifiable), on coche les membres présents et on ajoute au besoin des personnes sans compte, avec leur nombre. Le chrono compte aussi téléphone verrouillé ou app fermée ; un seul par appareil, et rien n'est partagé avant « Enregistrer ». Après 8 heures, l'app demande s'il tourne encore et permet de donner l'heure de fin. Totaux par mois et par sentier dans le tableau de bord.
- **Position des équipiers** (`js/crew.js`) : ⋯ → Équipiers, pour les membres connectés. Chacun partage sa position s'il le veut : 1 heure, jusqu'à ce soir (20 h) ou jusqu'à l'arrêt, avec un rappel chaque jour. Le partage est aussi proposé au démarrage d'un chrono. Elle est visible des membres qui ont une région en commun et des administrateurs, jamais du public. Sur la carte : initiales et heure, en gris après 15 minutes sans nouvelles. La base garde une seule position par personne, sans historique ; elle est effacée à l'arrêt, à l'heure de fin ou après 24 heures sans nouvelles. Envoi toutes les 30 secondes environ, seulement app ouverte et écran allumé : ce n'est pas un système de secours.
- **Projets** : regroupent des tâches, avec une échéance et une barre d'avancement.
- **Checklists** : listes de points à vérifier, par sentier ou pour tout le réseau, avec répétition (1, 3, 6 ou 12 mois). Trois modèles sont fournis. Chaque case cochée est enregistrée ; le triangle signale un problème sur la carte. La prochaine tournée apparaît dans le calendrier et l'export .ics.
- **Rapport** (⋯ ou fiche d'un sentier) : tout le réseau ou un sentier, sur la période choisie, avec carte, tableaux et photos. « Imprimer ou enregistrer en PDF » ouvre l'impression du navigateur. La carte demande du réseau si la zone n'est pas en cache.
- **Dessins** : `Dessin`, puis choisir zone, ligne, flèche ou texte et une couleur. Les zones ont une catégorie (chantier, fermeture, coupe de bois, danger, stationnement, autre) et une surface calculée. Les dessins ont leur onglet dans la liste, un calque « Dessins » et sont inclus dans la sauvegarde .json (pas dans l'export GPX).
- **Régions et secteurs** (⋯ → Régions et secteurs) : deux niveaux, la région puis ses secteurs. Un sentier se range dans l'une ou l'autre depuis sa fiche ; points, ouvrages et dessins suivent leur sentier, ou le plus proche (3 km au plus). Une fiche enregistrée hors de la région affichée le signale et propose « Tout afficher ». Le sélecteur « Région » en haut du tableau de bord filtre carte, chiffres, calendrier, listes et rapport. « Plus de statistiques » donne les chiffres par région.
- **Fermetures datées** (onglet Fermetures, ou « Fermer ce sentier… » dans la fiche d'un sentier) : motif (battue, travaux, coupe de bois, événement, danger, autre), période avec heures facultatives, secteurs ou régions entiers (tous leurs sentiers, même ajoutés plus tard), sentiers et/ou zone, contact. « Fermer… » dans ⋯ → Régions et secteurs ferme tout un secteur. Distance d'alerte propre à chaque fermeture (100 m, 300 m, 500 m ou 1 km ; par défaut 500 m pour une battue, 100 m sinon), mesurée depuis le point le plus proche de n'importe quel sentier fermé, du bord de la zone ou du contour du secteur. Pendant la période : sentiers en pointillés gris, zone et contour hachurés, jours hachurés dans le calendrier, alerte de proximité, section du rapport.
- **Contour d'un secteur** (⋯ → Régions et secteurs → Contour…) : ses limites dessinées une fois pour toutes. Quand le secteur est fermé, le contour est hachuré et l'alerte prévient aussi hors des sentiers (« Vous êtes dans la zone fermée »). Les points posés à l'intérieur sont rangés dans ce secteur. Le contour du secteur choisi s'affiche en pointillés.
- **Carte publique** (`carte/`) : consultation sans compte des sentiers choisis. L'interrupteur « Visible sur la carte publique », dans la fiche d'un sentier, est éteint par défaut et réservé aux gestionnaires (dans leurs régions) et aux administrateurs ; le sentier doit être partagé et rangé dans une région. ⋯ → Réglages → Carte publique donne la liste par région, pour tout activer ou masquer en une fois. Le public voit le nom, le tracé, la difficulté, l'état, les pratiques, le profil, les fermetures, les parkings proches et la catégorie des problèmes en cours ; jamais les notes, les photos ni les noms de l'équipe. Sans compte connecté, l'adresse de l'app ouvre toujours cette page ; « Connexion équipe » mène à l'app. Lien direct vers un sentier : `carte/#s=ID`.
- **Chasse aux trésors** (`js/hunt.js`, `carte/chasse.js`) : ⋯ → Chasse aux trésors, pour les personnes qui ont ce droit. On prépare la chasse (secteur, début, fin, date d'annonce), on place les trésors, puis l'interrupteur « Montrer la chasse au public » l'allume. Deux formules : *sans code* (par défaut), la personne touche « Je l'ai trouvé » à moins de 50 m et garde l'objet, ou le remet dans sa cachette et touche « Remettre en jeu », sur place aussi ; *avec QR code*, elle scanne l'étiquette du cadeau (le code écrit dessous sert de secours) et garde l'objet, ou reçoit un numéro de lot si l'équipe a indiqué où le retirer. Avec QR code, les cadeaux se préparent à l'avance : l'app crée numéros et étiquettes, puis chaque cadeau est placé sur le terrain en scannant son étiquette, même sans réseau. Les QR codes sont créés et lus sur le téléphone (`js/qr.js`) ; l'image de la caméra n'est ni gardée ni envoyée. Quand le navigateur n'a pas son propre lecteur, l'app charge [jsQR](https://github.com/cozmo/jsQR) 1.4.0 (`lib/jsqr/`, licence Apache 2.0). Le public voit l'annonce, puis les trésors à l'heure du début seulement. Le premier envoi reçu gagne ; une trouvaille faite sans réseau attend sur le téléphone et est acceptée jusqu'à 30 minutes après la fin. L'app prévient si un trésor est près d'un sentier fermé ou loin de tout sentier. Les chasses ne sont pas des fiches : elles ne sont ni dans les exports, ni dans la sauvegarde.
- **Partager l'app** (`js/share.js`) : dans le menu ⋯ de l'app et dans celui de la carte publique. QR code, « Envoyer le lien » (feuille de partage du téléphone), « Copier le lien » et deux images pour Instagram. Toujours l'adresse de la carte publique ; aucun bouton de réseau social, donc aucun suivi par des tiers. Les images sont dans `partage/`, avec l'aperçu affiché quand on colle le lien sur Facebook ou WhatsApp (balises `og:`). Elles ne sont pas installées avec l'app : il faut du réseau la première fois.
- **Signaler sans compte** (`carte/signaler.js`) : sur la carte publique, « Marquer un problème ici » retient la position et l'heure en un geste, même sans réseau. La personne choisit ensuite une catégorie, ajoute une photo ou un mot, puis envoie ; « Mes signalements » montre la réponse. Limites : 300 m au plus d'un sentier public et 10 signalements par téléphone en 24 heures. Rien n'arrive à l'équipe avant l'accord d'une personne qui a le droit « Valider les signalements du public » : ⋯ → À valider (`js/reports.js`), avec les signalements du même endroit regroupés. Accepté, le signalement devient un problème ordinaire. Un administrateur peut couper les signalements au même endroit.
- **Liste et filtres** : recherche, filtre par type et par statut, tri par priorité. Les compteurs du haut indiquent les tâches à faire et les critiques.
- **Import** : GPX, KML, ou une sauvegarde VigiTrail (.json). « Fusionner » garde, pour chaque fiche, la version modifiée le plus récemment. Les attributs d'affichage ajoutés par certains outils de dessin (`stroke=…`, `timestamp=…`) ne sont pas repris dans les notes. **Export** : sauvegarde complète avec les photos (.json), ou GPX.

## Compte et synchronisation

- **Connexion** : menu ⋯ → « Se connecter » (e-mail et mot de passe). Elle est facultative : sans compte, les données restent sur l'appareil. Les comptes se créent dans l'app, sur invitation ; les inscriptions libres sont fermées.
- **Première connexion** : l'app propose d'envoyer les fiches déjà présentes sur l'appareil.
- **Ensuite** : les changements partent dès qu'il y a du réseau, app ouverte. Le nuage en haut montre l'état et le nombre de changements en attente.
- **Synchroniser maintenant** : bouton aux flèches tournantes, à gauche du nuage. Sinon, l'échange se fait seul, environ une fois par minute quand l'app est ouverte.
- **Conflit** : la version la plus récente d'une fiche est gardée.
- **Travaux terminés** : quand un autre compte passe un problème ou une tâche à « Terminé », un bandeau vert l'annonce à la synchronisation suivante, dans l'app ouverte.
- **Notifications push** (⋯ → Réglages → Notifications, réglage propre à chaque appareil) : reçues même app fermée et écran verrouillé quand un autre compte signale un problème ou une tâche (critiques seulement, ou tous), en termine un, ou crée une fermeture. Toucher la notification ouvre la fiche. Sur iPhone et iPad, l'app doit être installée sur l'écran d'accueil (iOS 16.4 ou plus récent). Mise en service côté Supabase : voir `supabase/PUSH.md`.
- **Rôles et régions** : administrateur, gestionnaire ou équipier. Chacun voit tout le réseau, mais agit seulement dans ses régions et selon les droits de son rôle, que les administrateurs règlent dans ⋯ → Réglages → Droits des rôles. La base refuse le reste : l'app le signale et remet la version partagée. Mise en service : voir `supabase/EQUIPE.md`.
- **Super-admin** : un seul administrateur, avec des pouvoirs en plus : lancer la maintenance, et nommer, modifier, suspendre ou supprimer un administrateur. Il transmet ce rôle dans ⋯ → Réglages → Utilisateurs. Tant que personne n'est choisi, tous les administrateurs ont ces pouvoirs. Choix du premier : voir `supabase/EQUIPE.md`.
- **Partagé ou privé** : un point, un sentier, un dessin ou un ouvrage peut être rendu privé par son créateur. Il reste synchronisé sur ses appareils, mais les autres membres ne le reçoivent pas. Les photos suivent leur fiche, les tournées suivent leur sentier. Projets, checklists, régions et fermetures sont toujours partagés. Un cadenas signale les fiches privées, et le rapport les laisse de côté sauf demande contraire.
- **Maintenance** (⋯ → Réglages, super-admin) : met les envois en pause, tout de suite ou à une date et une heure prévues, jusqu'à la date et l'heure de fin choisies (7 jours au plus). Une maintenance prévue s'annonce dans un bandeau dès son enregistrement et peut être modifiée ou supprimée. Chacun garde ses changements sur son appareil, ils partent seuls ensuite ; un bandeau l'explique et la carte publique reste lisible. Seule la personne qui l'a lancée peut encore envoyer.
- **« Vider cet appareil »** (⋯ → Réglages) retire les données de cet appareil et déconnecte. Le réseau partagé n'est pas touché. Sans compte, ce bouton s'appelle « Tout effacer » et l'effacement est définitif.

Mise en place de la base : coller `supabase/schema.sql` dans Supabase → SQL Editor, après avoir créé les comptes. Si le script a changé, le relancer. Les comptes présents à la première installation deviennent administrateurs ; les suivants se créent par invitation dans l'app (`supabase/EQUIPE.md`). La base garde 180 jours d'historique : voir `supabase/RESTAURER.md` pour revenir en arrière. La clé présente dans `js/sync.js` est publique ; la clé secrète ne doit jamais être dans ce dépôt.

Données publiques : la base prépare une seule fiche, `private.public_map`, refaite quand un sentier public, une fermeture ou une région change. `public_map()` ne donne que cette fiche, champ par champ. Les autres fonctions ouvertes sans compte sont `ping()`, `send_report()` (déposer un signalement), `report_status()` (suivre ceux de son téléphone), et pour la chasse aux trésors `public_hunts()`, `find_treasure()` et `undo_find()`.

Signalements : `private.reports` garde la position, l'heure, la catégorie, le texte, la photo et l'empreinte d'un numéro tiré au hasard par le téléphone. Un signalement refusé est effacé après 30 jours, sans réponse après 90 jours. Accepté, il est gardé un an sans sa photo ni son texte, qui sont alors dans la fiche du problème.

Réveil de la base : l'offre gratuite de Supabase met en pause une base peu utilisée pendant 7 jours. `.github/workflows/reveil-base.yml` l'appelle toutes les 4 heures pour l'éviter. GitHub arrête cette tâche après 60 jours sans activité dans le dépôt : la réactiver dans l'onglet Actions.

## Limites de cette version

- Sans compte, les données sont liées à **un navigateur, sur un appareil** : il faut passer par l'export et l'import d'une sauvegarde.
- La synchronisation demande que l'app soit ouverte (les notifications push, elles, arrivent app fermée). Si deux personnes modifient la même fiche hors ligne, une seule version est gardée.
- Vider les données du navigateur efface ce qui n'a pas été synchronisé. **Exportez une sauvegarde régulièrement** (⋯ → Importer / exporter).
- Le fond de carte demande une connexion Internet. Les données saisies restent disponibles sans réseau.
- **GPS sur téléphone** : le navigateur n'autorise la position que sur `localhost` ou en `https`. Depuis un téléphone qui ouvre `http://IP-du-Mac:8000`, l'app fonctionne mais sans GPS. Pour avoir le GPS, il faut héberger les fichiers en https (GitHub Pages, Netlify…). Les données restent locales au téléphone.
- Les alertes de proximité demandent l'app ouverte et l'écran allumé. Seule une app native (App Store, Play Store) pourrait les donner écran verrouillé.
- L'enregistrement d'un parcours ne fonctionne que si l'écran reste allumé et l'app ouverte. L'app demande au téléphone de garder l'écran allumé, ce que l'économie d'énergie peut refuser.

## Fichiers

```
index.html      page principale
css/app.css     styles (ordinateur et smartphone)
carte/          carte publique : page, styles et code (lecture seule)
js/entree.js    premier écran : app de l'équipe ou carte publique
js/ui.js        fenêtres, messages et liens de guidage, communs à l'app et à la carte publique
js/db.js        stockage local (IndexedDB)
js/sync.js      connexion et synchronisation (Supabase)
js/geo.js       distances, simplification, lecture et écriture GPX / KML
js/voice.js     enregistrement et lecture des notes vocales
js/track.js     parcours enregistré au GPS : tri des positions, coupures, nettoyage
js/relief.js    profil d'altitude d'un tracé
js/annot.js     photo en plein écran et annotations
js/near.js      alertes de proximité (problèmes et ouvrages à moins de 20 m)
js/team.js      rôles, droits, utilisateurs et invitations
js/car.js       « Mon véhicule » : position de stationnement, sur cet appareil seulement
js/news.js      bandeau d'annonce (maintenance prévue), lu dans annonce.json
annonce.json    texte et heures de l'annonce ; « {} » quand il n'y en a pas
js/push.js      inscription aux notifications push
js/about.js     version affichée dans « À propos » et logo NPIXELS animé
js/app.js       carte, points, sentiers, formulaires, import / export
supabase/       script de la base partagée, fonctions « notify » (notifications push) et « equipe » (comptes), PUSH.md, EQUIPE.md et RESTAURER.md
manuel/         guide de l'utilisateur (page web et PDF), généré
manual/         sources du guide : texte, styles, captures automatiques
lancer.command  lanceur pour macOS
```

## Guide de l'utilisateur

Le guide est en ligne à l'adresse `https://app.vigitrail.app/manuel/`. Pour le refaire après un changement de l'app (Node et Google Chrome nécessaires) :

```
cd manual
npm install
npm run manual    # captures (réseau fictif, manual/demo.mjs), puis page et PDF
```

`node build.mjs` seul refait la page et le PDF sans refaire les captures ; `node capture.mjs --only=tel-menu,tel-apropos` refait quelques captures.

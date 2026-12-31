# Équipe, rôles et invitations : mise en service

Depuis la version 0.61, chaque compte a un rôle et des régions. Les comptes se créent dans l'app, par invitation.

## Les rôles

| Rôle | Ce qu'il fait |
|---|---|
| **Administrateur** | Tout, dans tout le réseau. Crée les régions, nomme les gestionnaires et règle les droits des rôles. |
| **Super-admin** | Un seul administrateur, avec en plus la maintenance et les comptes administrateurs. |
| **Gestionnaire** | Gère les fiches de ses régions et peut y inviter des équipiers. |
| **Équipier** | Signale, fait avancer les tâches et contrôle les ouvrages dans ses régions. |

- Tous les membres voient l'ensemble du réseau, sauf les fiches privées des autres.
- Un administrateur change les droits des gestionnaires et des équipiers dans ⋯ › **Réglages › Droits des rôles**.
- La base vérifie chaque changement reçu. Un changement refusé est signalé et la version partagée revient sur l'appareil.
- Il reste toujours au moins un administrateur actif.

## Mise en service (une seule fois)

### 1. Faire une sauvegarde

Faites une copie complète de la base avant de continuer.

### 2. Mettre à jour la base

1. Ouvrez Supabase › **SQL Editor**.
2. Collez tout le contenu de `supabase/schema.sql`, puis cliquez sur **Run**.
3. Regardez le tableau affiché à la fin : chaque membre déjà présent doit avoir le rôle `admin`.

Le script peut être relancé sans risque : les rôles et les droits déjà réglés sont gardés.

### 3. Créer la fonction `equipe`

1. Ouvrez Supabase › **Edge Functions** › **Deploy a new function** › **Via Editor**.
2. Nommez-la exactement `equipe`.
3. Remplacez le code proposé par tout le contenu de `supabase/functions/equipe/index.ts`.
4. Cliquez sur **Deploy function**.

### 4. Désactiver la vérification JWT de la fonction

Dans les réglages de la fonction `equipe`, désactivez **Verify JWT** (le libellé peut être « Enforce JWT verification »).

C'est nécessaire, car une personne invitée n'a pas encore de compte quand elle ouvre son lien. La fonction vérifie elle-même le lien ou, pour supprimer un compte, que la demande vient d'un administrateur.

Il n'y a aucun secret à ajouter : Supabase fournit la clé du projet à la fonction.

### 5. Laisser les inscriptions fermées

Dans **Authentication › Sign In / Providers**, « Allow new users to sign up » reste désactivé. Les invitations fonctionnent quand même.

## Choisir le super-admin

Le super-admin est un administrateur, un seul. Lui seul peut :

- lancer, prévoir et arrêter la maintenance ;
- nommer, modifier, suspendre ou supprimer un administrateur, et créer son lien de mot de passe ;
- transmettre ce rôle à un autre administrateur (⋯ › **Réglages › Utilisateurs**, toucher la personne).

Tant que personne n'est choisi, tous les administrateurs ont ces pouvoirs. Le premier se choisit dans Supabase › **SQL Editor**, après le script, avec le prénom ou l'e-mail du compte :

```sql
select private.name_lead('prénom ou e-mail');
```

Si le super-admin n'a plus accès à son compte, la même commande donne le rôle à un autre administrateur. Celui-ci peut alors créer un lien de mot de passe pour lui, puis lui rendre le rôle.

## Inviter une personne

1. Dans l'app : ⋯ › **Réglages › Inviter une personne**.
2. Indiquez le prénom, l'e-mail, le rôle et les régions, puis créez le lien.
3. Envoyez ce lien à la personne, et à elle seule. Il sert une fois et reste valable 24 heures.
4. La personne ouvre le lien et choisit son mot de passe. Son compte est créé à ce moment-là.

Lien perdu ou expiré : ⋯ › **Réglages › Utilisateurs**, touchez le nom, puis créez un nouveau lien.

## Signalements du public

Depuis la version 0.70, le public peut signaler un problème sans compte, depuis la carte publique.

- **Qui valide** : les gestionnaires, pour leurs régions, et les administrateurs, partout. Le droit s'appelle « Valider les signalements du public » dans ⋯ › **Réglages › Droits des rôles**.
- **Où** : ⋯ › **À valider**. Une pastille sur le menu indique combien de problèmes attendent.
- **Accepter** crée un problème ordinaire. **Joindre** rattache le signalement à un problème déjà connu. **Refuser** envoie un court motif à la personne.
- **Couper les signalements** : ⋯ › **À valider**, interrupteur en bas de la liste (administrateurs seulement). Le bouton disparaît alors de la carte publique.

En cas d'envois abusifs en grand nombre, coupez les signalements, puis videz la liste d'attente dans Supabase › **SQL Editor** (définitif) :

```sql
delete from private.reports where state = 'wait';
```

## Chasse aux trésors

Depuis la version 0.71, une chasse aux trésors peut être montrée sur la carte publique.

- **Qui l'organise** : les gestionnaires, dans leurs régions, et les administrateurs, partout. Le droit s'appelle « Organiser une chasse aux trésors ». Les équipiers ne voient ni les trésors ni les codes avant l'heure.
- **Où** : ⋯ › **Chasse aux trésors**. Préparez la chasse, placez les trésors, vérifiez les avertissements, puis allumez « Montrer la chasse au public ».
- **Sans code** (par défaut) : la personne touche « Je l'ai trouvé », sur place, et garde l'objet. Si elle n'en veut pas, elle le remet dans sa cachette et touche « Remettre en jeu », sur place aussi : le trésor redevient à trouver. Rien ne prouve que l'objet y est vraiment ; en cas de doute, vérifiez la cachette. Pour un lot à remettre en main propre, choisissez « Avec QR code » : rien ne prouve ici que l'objet a vraiment été trouvé.
- **Avec QR code** : la personne scanne l'étiquette du cadeau. Elle garde l'objet ou, si vous avez indiqué où retirer le lot, reçoit un numéro de lot que vous retrouvez dans **Suivi**.
  1. À la maison : **Trésors** › **Préparer des cadeaux**, puis imprimez les étiquettes et collez-en une sur chaque cadeau. Plastifiez-les ; gardez au moins 3 cm pour le QR code.
  2. Sur place : cachez le cadeau, puis **Placer un cadeau en le scannant**. Sans réseau, cela marche aussi si la chasse a été ouverte une fois avant sur ce téléphone.
  3. Avant d'allumer : l'app compte les cadeaux pas encore placés. Le public ne les voit pas.
- **Une erreur, un abus** : ouvrez le trésor, puis **Remettre à trouver**.

Une chasse ne fait partie ni des exports de l'app, ni de la sauvegarde. Le lien entre un trésor et le téléphone qui l'a trouvé est effacé 30 jours après la fin.

## Départ ou mot de passe oublié

Dans ⋯ › **Réglages › Utilisateurs**, touchez la personne :

- **Mot de passe oublié** crée un lien pour en choisir un nouveau.
- **Suspendre l'accès** coupe l'accès au réseau partagé tout de suite. Les fiches déjà présentes sur l'appareil de la personne y restent.
- **Supprimer le compte** est définitif. Ses fiches partagées restent dans le réseau, sans son nom. Ses fiches privées ne seront plus visibles par personne.

## En cas de problème

- **« Équipe » n'apparaît pas dans les réglages** : le script de l'étape 2 n'a pas été lancé, ou l'app n'a pas encore synchronisé.
- **Le lien d'invitation affiche une erreur dès l'ouverture** : vérifiez le nom exact de la fonction (`equipe`) et l'étape 4.
- **Un compte créé à la main dans Supabase** n'est pas membre. Utilisez plutôt une invitation.

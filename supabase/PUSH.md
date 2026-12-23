# Notifications push : mise en service

Les notifications arrivent même app fermée et écran verrouillé. Elles partent quand **un autre compte** :

- signale un problème ou une tâche (ou le passe en priorité critique) ;
- termine un problème ou une tâche ;
- crée une fermeture (sentiers, zone, secteur ou région).

Chaque appareil choisit ce qu'il reçoit dans ⋯ › **Réglages › Notifications**. Les fiches privées ne donnent jamais de notification.

## Comment ça marche

1. L'appareil s'inscrit auprès du service push de son navigateur (Apple, Google ou Mozilla), puis enregistre cette inscription dans la table `push_subs`.
2. Quand une fiche importante change, un déclencheur de la base met un événement en file (`private.push_events`) et réveille la fonction `notify`.
3. La fonction lit la file avec la clé secrète du projet, rédige le message, puis l'envoie aux appareils des autres comptes. Une inscription périmée est supprimée.

La clé **publique** VAPID est dans le code (`js/push.js` et la fonction). La clé **privée** n'est que dans les secrets Supabase : elle ne doit jamais aller dans le dépôt.

## Mise en service (une seule fois)

### 1. Mettre à jour la base

1. Ouvrez Supabase › **SQL Editor**.
2. Collez tout le contenu de `supabase/schema.sql`, puis cliquez sur **Run**.

Ce script active l'extension `pg_net` et crée la table des inscriptions, la file et le déclencheur. Il peut être relancé sans risque.

### 2. Créer la fonction `notify`

1. Ouvrez Supabase › **Edge Functions** › **Deploy a new function** › **Via Editor**.
2. Nommez-la exactement `notify`.
3. Remplacez le code proposé par tout le contenu de `supabase/functions/notify/index.ts`.
4. Cliquez sur **Deploy function**.

### 3. Désactiver la vérification JWT de la fonction

Dans la fonction `notify`, ouvrez **Details** (ou **Settings**) et désactivez **Verify JWT** (le libellé peut être « Enforce JWT verification »).

C'est nécessaire, car la base réveille la fonction sans clé. C'est aussi sans danger : la fonction ne fait que lire la file, et sans événement en attente elle ne fait rien.

### 4. Ajouter la clé privée

1. Ouvrez Supabase › **Edge Functions** › **Secrets**.
2. Ajoutez un secret nommé `VAPID_PRIVATE_KEY`.
3. Comme valeur, collez celle du fichier `vigitrail-cle-push-PRIVEE.txt`. Ce fichier est sur l'ordinateur où la clé a été créée, hors du dépôt.

La clé secrète du projet est fournie automatiquement à la fonction : il n'y a rien d'autre à ajouter.

### 5. Activer les notifications sur chaque appareil

- **iPhone ou iPad** (iOS 16.4 ou plus récent) : l'app doit être installée.
  1. Dans Safari, touchez **Partager** › **Sur l'écran d'accueil**.
  2. Ouvrez VigiTrail depuis son icône.
  3. Allez dans ⋯ › **Réglages › Notifications**, activez, puis touchez **Autoriser**.
- **Android ou ordinateur** : ⋯ › **Réglages › Notifications**, activez, puis autorisez.

## Vérifier

1. Sur l'appareil du compte A, créez un problème de priorité **Critique**.
2. Dès que A a synchronisé, l'appareil du compte B doit recevoir « Problème critique ».
3. Si rien n'arrive, ouvrez Supabase › **Edge Functions** › `notify` › **Logs**. La réponse indique le nombre d'événements et de notifications envoyées, ou l'erreur.
   - « Secret VAPID_PRIVATE_KEY manquant » : refaites l'étape 4.
   - Erreur 401 dans les journaux d'appel : la vérification JWT est encore active (étape 3).
   - Aucun appel : relancez `schema.sql` (étape 1).

Une notification n'est envoyée que si l'événement a moins de 6 heures. Un événement n'est notifié qu'une fois par période de 10 minutes.

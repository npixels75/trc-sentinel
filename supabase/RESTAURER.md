# Revenir en arrière

La base garde pendant 180 jours chaque version remplacée ou supprimée d'une fiche. Seul le propriétaire du projet Supabase peut s'en servir, depuis **SQL Editor**. L'heure à indiquer est l'heure belge.

Avant toute restauration, faites une sauvegarde.

## 1. Voir ce qui s'est passé

Remplacez la date et l'heure par un moment où tout allait encore bien :

```sql
select * from private.journal('2027-01-03 10:00');
```

Le résultat donne, par membre, le nombre de fiches créées, modifiées et supprimées depuis ce moment.

## 2. Remettre les fiches en place

Seulement ce qu'un membre a changé (son nom exact, comme dans le journal) :

```sql
select * from private.restore_since('2027-01-03 10:00', 'Nom du membre');
```

Ou tout le réseau, y compris le travail normal des autres depuis ce moment :

```sql
select * from private.restore_since('2027-01-03 10:00');
```

Le résultat donne le nombre de fiches remises et retirées. Les appareils reçoivent les fiches à la synchronisation suivante, sans notification. Les photos supprimées retrouvent leur image.

Une restauration peut elle-même être annulée : relancez la commande avec l'heure juste avant la restauration.

## Une seule fiche

Annule le dernier changement d'une fiche, dont il faut connaître le type et l'identifiant (table `records`) :

```sql
select private.restore_one('trails', 'identifiant');
```

## Limites

- Un membre peut supprimer 20 fiches et 60 photos ou tournées par heure. Au-delà, les fiches restent en place et l'app le signale.
- Les modifications ne sont pas limitées en nombre, mais elles sont toutes dans l'historique.
- Un compte piraté doit d'abord être bloqué : supprimez sa ligne dans `public.members`, puis changez son mot de passe.
- L'historique est dans la même base : il ne remplace pas les sauvegardes.
- Le fichier d'une photo supprimée reste dans l'espace `photos`. Pour l'effacer vraiment, supprimez-le dans Supabase › Storage.

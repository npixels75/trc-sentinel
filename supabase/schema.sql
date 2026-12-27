-- VigiTrail : base partagée (Supabase).
-- À coller dans Supabase > SQL Editor, puis « Run ». Peut être relancé sans risque.
-- Première installation : créer les comptes AVANT (Authentication > Users), ils deviennent membres.
-- Ensuite, un compte ajouté n'est jamais membre d'office : l'ajouter à la main dans public.members.

begin;

-- ---------- Membres ----------
create table if not exists public.members (
  user_id uuid primary key references auth.users (id) on delete cascade,
  name    text not null check (length(name) between 1 and 80),
  created timestamptz not null default now()
);

insert into public.members (user_id, name)
select id, left(coalesce(nullif(split_part(email, '@', 1), ''), 'membre'), 80) from auth.users
where not exists (select 1 from public.members)
on conflict (user_id) do nothing;

create schema if not exists private;

-- Vrai si la personne connectée est membre. Hors du schéma public : non exposée par l'API.
create or replace function private.is_member() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.members where user_id = (select auth.uid())) $$;

-- ---------- Fiches ----------
-- Une ligne par fiche (sentier, point, dessin…). « data » est la fiche telle que l'app la connaît.
create sequence if not exists private.record_rev;

create table if not exists public.records (
  store      text not null check (store in
    ('trails', 'points', 'photos', 'shapes', 'structures', 'projects', 'checklists', 'rounds', 'regions', 'closures')),
  id         text not null check (length(id) between 1 and 100),
  data       jsonb check (data is null or (jsonb_typeof(data) = 'object' and length(data::text) < 5000000)),
  updated    bigint not null,                 -- date de modification sur l'appareil (ms)
  deleted    boolean not null default false,  -- suppression mémorisée, pour prévenir les autres appareils
  rev        bigint not null,                 -- ordre d'arrivée sur le serveur
  created_by uuid references auth.users (id) on delete set null,
  updated_by uuid references auth.users (id) on delete set null,
  server_at  timestamptz not null default now(),
  primary key (store, id),
  check (deleted or data is not null)
);
create unique index if not exists records_rev on public.records (rev);
-- Base créée avec une version précédente : la liste des types de fiches s'agrandit (régions, fermetures).
alter table public.records drop constraint if exists records_store_check;
alter table public.records add constraint records_store_check check (store in
  ('trails', 'points', 'photos', 'shapes', 'structures', 'projects', 'checklists', 'rounds', 'regions', 'closures'));

-- Fiches privées : visibles par leur propriétaire seulement, sur tous ses appareils.
alter table public.records
  add column if not exists private    boolean not null default false,
  add column if not exists owner      uuid references auth.users (id) on delete set null,
  add column if not exists was_shared boolean not null default true; -- a déjà été visible par les autres membres
create index if not exists records_photo_point on public.records ((data ->> 'pointId')) where store = 'photos';
create index if not exists records_round_trail on public.records ((data ->> 'target')) where store = 'rounds';

-- Un identifiant ne contient jamais de signe utilisable dans une page web.
alter table public.records drop constraint if exists records_id_plain;
alter table public.records add constraint records_id_plain check (id ~ '^[A-Za-z0-9_:.-]+$') not valid;

-- Le serveur fixe lui-même l'auteur, l'heure, l'ordre et la visibilité : l'app ne peut pas les falsifier.
create or replace function private.stamp_record() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  parent public.records;
begin
  -- Les écritures passent une par une : un appareil qui lit « tout après rev N » n'en manque aucune.
  perform pg_advisory_xact_lock(727274);
  new.rev := nextval('private.record_rev');
  new.server_at := now();
  -- Sans session (suppression d'un compte par exemple), les auteurs restent tels quels.
  if me is not null then
    new.updated_by := me;
    new.created_by := case when tg_op = 'INSERT' then me else old.created_by end;
    new.owner := case when tg_op = 'INSERT' then me else old.owner end;
  end if;

  if new.store in ('points', 'trails', 'shapes', 'structures') then
    -- Seul le propriétaire peut rendre sa fiche privée.
    if tg_op = 'UPDATE' and me is not null and old.owner is distinct from me then
      new.data := new.data - 'private';
    end if;
    new.private := coalesce(new.data ->> 'private', '') = 'true';
  elsif new.store in ('photos', 'rounds') then
    -- Une photo suit son point ou son ouvrage ; une tournée suit son sentier.
    select * into parent from public.records p
      where (new.store = 'photos' and p.store in ('points', 'structures') and p.id = new.data ->> 'pointId')
         or (new.store = 'rounds' and p.store = 'trails' and p.id = new.data ->> 'target')
      limit 1;
    new.private := coalesce(parent.private, false);
    if me is not null then
      new.owner := case when new.private then parent.owner else new.created_by end;
    end if;
  else
    new.private := false;
    new.data := new.data - 'private';
  end if;
  new.was_shared := not new.private or (tg_op = 'UPDATE' and old.was_shared);
  return new;
end $$;

drop trigger if exists stamp_record on public.records;
update public.records set owner = created_by where owner is null and created_by is not null;
create trigger stamp_record before insert or update on public.records
for each row execute function private.stamp_record();

-- Quand une fiche change de visibilité, ses photos ou ses tournées changent avec elle.
create or replace function private.spread_privacy() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' and not new.private then return null; end if;
  if tg_op = 'UPDATE' and new.private = old.private then return null; end if;
  if new.store in ('points', 'structures') then
    update public.records set store = store where store = 'photos' and data ->> 'pointId' = new.id;
  elsif new.store = 'trails' then
    update public.records set store = store where store = 'rounds' and data ->> 'target' = new.id;
  end if;
  return null;
end $$;

drop trigger if exists spread_privacy on public.records;
create trigger spread_privacy after insert or update on public.records
for each row when (new.store in ('points', 'structures', 'trails')) execute function private.spread_privacy();

-- ---------- Historique ----------
-- Chaque version remplacée ou supprimée est gardée 180 jours. L'app n'y a pas accès, ni en lecture ni en écriture :
-- seul le propriétaire du projet s'en sert, depuis SQL Editor (voir supabase/RESTAURER.md).
create table if not exists private.history (
  id      bigint generated always as identity primary key,
  at      timestamptz not null default clock_timestamp(),
  by      uuid,             -- auteur du changement ; vide si le changement vient de SQL Editor
  op      text not null,    -- creation, modification, suppression, retour (fiche supprimée puis rétablie)
  store   text not null,
  rec_id  text not null,
  data    jsonb,            -- contenu AVANT le changement (vide pour une création)
  deleted boolean           -- la fiche était-elle supprimée AVANT le changement ?
);
create index if not exists history_at on private.history (at);
create index if not exists history_by on private.history (by, at);
create index if not exists history_rec on private.history (store, rec_id, id);
alter table private.history enable row level security; -- aucune règle : aucun accès depuis l'app
revoke all on private.history from public, anon, authenticated;

create or replace function private.keep_history() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into private.history (by, op, store, rec_id) values (auth.uid(), 'creation', new.store, new.id);
  elsif tg_op = 'DELETE' then
    insert into private.history (by, op, store, rec_id, data, deleted)
    values (auth.uid(), 'suppression', old.store, old.id, old.data, old.deleted);
  elsif new.data is distinct from old.data or new.deleted is distinct from old.deleted then
    insert into private.history (by, op, store, rec_id, data, deleted)
    values (auth.uid(), case when new.deleted and not old.deleted then 'suppression'
                             when old.deleted and not new.deleted then 'retour' else 'modification' end,
      old.store, old.id, old.data, old.deleted);
  end if;
  return null;
end $$;

drop trigger if exists keep_history on public.records;
create trigger keep_history after insert or update or delete on public.records
for each row execute function private.keep_history();

-- Ce qui a changé depuis un moment donné (heure belge), par membre et par genre de changement.
create or replace function private.journal(since timestamp)
returns table (membre text, changement text, type_de_fiche text, nombre bigint, premier timestamp, dernier timestamp)
language sql stable set search_path = ''
as $$
  select coalesce(m.name, case when h.by is null then '(SQL Editor)' else '(ancien membre)' end), h.op, h.store, count(*),
    date_trunc('second', min(h.at) at time zone 'Europe/Brussels'), date_trunc('second', max(h.at) at time zone 'Europe/Brussels')
  from private.history h left join public.members m on m.user_id = h.by
  where h.at >= since at time zone 'Europe/Brussels'
  group by 1, 2, 3 order by 1, 2, 3
$$;

-- Remet les fiches dans l'état où elles étaient à ce moment (heure belge). Avec un nom de membre : seulement les fiches
-- que ce membre a changées depuis. Une fiche créée depuis est retirée. Tout reste dans l'historique : on peut revenir en arrière.
create or replace function private.restore_since(since timestamp, member_name text default null)
returns table (remises bigint, retirees bigint)
language plpgsql volatile set search_path = ''
as $$
declare
  start_at timestamptz := since at time zone 'Europe/Brussels';
  who uuid;
begin
  if member_name is not null then
    select user_id into strict who from public.members where name = member_name;
  end if;
  perform pg_advisory_xact_lock(727274);
  alter table public.records disable trigger queue_push; -- pas de notification pour chaque fiche remise
  return query
  with first_change as (
    select distinct on (h.store, h.rec_id) h.store, h.rec_id, h.op, h.data, h.deleted
    from private.history h
    where h.at >= start_at and (who is null or h.by = who)
    order by h.store, h.rec_id, h.id
  ), back as (
    update public.records r
    set data = coalesce(f.data, r.data), deleted = f.op = 'creation' or f.deleted,
        updated = greatest((extract(epoch from clock_timestamp()) * 1000)::bigint, r.updated + 1)
    from first_change f
    where r.store = f.store and r.id = f.rec_id
      and (r.deleted is distinct from (f.op = 'creation' or f.deleted) or (f.op <> 'creation' and r.data is distinct from f.data))
    returning r.deleted
  )
  select count(*) filter (where not b.deleted), count(*) filter (where b.deleted) from back b;
  alter table public.records enable trigger queue_push;
end $$;

-- Annule le dernier changement d'une seule fiche.
create or replace function private.restore_one(store_ text, id_ text) returns text
language plpgsql volatile set search_path = ''
as $$
declare
  h private.history;
begin
  perform pg_advisory_xact_lock(727274);
  select * into h from private.history x where x.store = store_ and x.rec_id = id_ and x.op <> 'creation' order by x.id desc limit 1;
  if h.id is null then return 'Aucune version précédente'; end if;
  update public.records r set data = h.data, deleted = h.deleted,
    updated = greatest((extract(epoch from clock_timestamp()) * 1000)::bigint, r.updated + 1)
  where r.store = store_ and r.id = id_;
  return 'Version du ' || to_char(h.at at time zone 'Europe/Brussels', 'DD/MM/YYYY HH24:MI:SS') || ' annulée';
end $$;

-- Envoi groupé. La version la plus récente gagne ; une version plus ancienne est ignorée.
-- items : [{store, id, data, updated, deleted}].
-- applied : fiche retenue. refused : fiche privée de quelqu'un d'autre, à retirer de l'appareil.
-- held : suppression de trop. Un membre supprime au plus 20 fiches et 60 photos ou tournées par heure ; au-delà, la fiche
-- reste, et repart vers les appareils (nouvelle révision).
drop function if exists public.push_records(jsonb);
create function public.push_records(items jsonb)
returns table (r_store text, r_id text, applied boolean, refused boolean, held boolean)
language plpgsql volatile security definer set search_path = ''
as $$
begin
  if not private.is_member() then
    raise exception 'Accès réservé aux membres' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(727274);
  delete from private.history h where h.at < now() - interval '180 days';
  return query
  with incoming as (
    select distinct on (i.store, i.id) i.store, i.id, i.data, coalesce(i.deleted, false) as deleted,
      least(i.updated, (extract(epoch from now()) * 1000)::bigint + 300000) as updated,
      exists (select 1 from public.records h where h.store = i.store and h.id = i.id
        and h.private and h.owner is distinct from auth.uid()) as hidden
    from jsonb_to_recordset(items) as i (store text, id text, data jsonb, updated bigint, deleted boolean)
    order by i.store, i.id, i.updated desc
  ), removals as ( -- suppressions qui auraient un effet, numérotées
    select n.store, n.id, n.store in ('photos', 'rounds') as minor,
      row_number() over (partition by n.store in ('photos', 'rounds') order by n.store, n.id) as rank
    from incoming n join public.records c on c.store = n.store and c.id = n.id
    where n.deleted and not n.hidden and not c.deleted and n.updated > c.updated
  ), used as ( -- suppressions de ce membre depuis une heure
    select count(*) filter (where h.store not in ('photos', 'rounds')) as main, count(*) filter (where h.store in ('photos', 'rounds')) as minor
    from private.history h where h.by = auth.uid() and h.op = 'suppression' and h.at > now() - interval '1 hour'
  ), excess as (
    select x.store, x.id from removals x, used u
    where case when x.minor then u.minor + x.rank > 60 else u.main + x.rank > 20 end
  ), back as (
    update public.records r set store = r.store from excess e where r.store = e.store and r.id = e.id
  ), saved as (
    insert into public.records as r (store, id, data, updated, deleted, rev)
    select n.store, n.id, n.data, n.updated, n.deleted, 0 from incoming n
    where not n.hidden and not exists (select 1 from excess e where e.store = n.store and e.id = n.id)
    on conflict (store, id) do update
      set data = coalesce(excluded.data, r.data), -- une suppression garde le dernier contenu connu
          updated = excluded.updated,
          deleted = excluded.deleted
      where excluded.updated > r.updated
    returning r.store, r.id
  )
  select n.store, n.id, s.id is not null, n.hidden, e.id is not null
  from incoming n left join saved s on s.store = n.store and s.id = n.id
    left join excess e on e.store = n.store and e.id = n.id;
end $$;

-- Réception de tout ce qui a changé après la révision donnée.
-- Une fiche devenue privée est signalée aux autres membres (hidden), sans son contenu, pour qu'ils la retirent.
-- Une fiche privée depuis sa création ne leur est jamais signalée.
create or replace function public.pull_records(after bigint, max integer default 200)
returns table (store text, id text, data jsonb, updated bigint, deleted boolean, rev bigint,
  created_by uuid, updated_by uuid, hidden boolean)
language sql stable security definer set search_path = ''
as $$
  select r.store, r.id, case when v.hidden then null else r.data end, r.updated, r.deleted or v.hidden, r.rev,
    r.owner, r.updated_by, v.hidden
  from public.records r
  cross join lateral (select r.private and r.owner is distinct from auth.uid() as hidden) v
  where private.is_member() and r.rev > after and (not v.hidden or r.was_shared)
  order by r.rev
  limit least(greatest(max, 1), 500)
$$;

-- Vrai si cette photo appartient à une fiche privée de quelqu'un d'autre.
create or replace function private.photo_hidden(photo text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.records r where r.store = 'photos' and r.id = photo
    and r.private and r.owner is distinct from (select auth.uid()))
$$;

-- ---------- Droits ----------
-- Membres : lire les fiches partagées et les leurs. Toute écriture passe par push_records.
-- Pas d'effacement réel : une suppression est une mise à jour.
alter table public.members enable row level security;
alter table public.records enable row level security;

revoke all on public.members, public.records from anon, authenticated;
grant select on public.members to authenticated;
grant select on public.records to authenticated;

revoke all on schema private from public, anon;
grant usage on schema private to authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_member(), private.photo_hidden(text) to authenticated;
revoke all on function public.push_records(jsonb), public.pull_records(bigint, integer) from public, anon;
grant execute on function public.push_records(jsonb), public.pull_records(bigint, integer) to authenticated;

drop policy if exists members_read on public.members;
create policy members_read on public.members for select to authenticated
  using ((select private.is_member()));

drop policy if exists records_read on public.records;
create policy records_read on public.records for select to authenticated
  using ((select private.is_member()) and (not private or owner = (select auth.uid())));
drop policy if exists records_add on public.records;
drop policy if exists records_edit on public.records;

-- ---------- Photos ----------
-- L'espace « photos » contient aussi les notes vocales (audio/mp4, audio/webm).
-- Espace privé : aucune photo n'est accessible par simple lien. Les photos d'une fiche privée suivent sa visibilité.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'audio/mp4', 'audio/webm'])
on conflict (id) do update set public = false,
  file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Un fichier déposé n'est ni supprimé ni remplacé depuis l'app : une photo supprimée puis rétablie retrouve son image.
-- Seule exception, pour les anciennes versions de l'app : reprendre dans l'heure un envoi interrompu.
drop policy if exists vigitrail_photos on storage.objects;
drop policy if exists vigitrail_photos_read on storage.objects;
create policy vigitrail_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'photos' and (select private.is_member()) and not private.photo_hidden(name));
drop policy if exists vigitrail_photos_add on storage.objects;
create policy vigitrail_photos_add on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (select private.is_member()) and not private.photo_hidden(name));
drop policy if exists vigitrail_photos_retry on storage.objects;
create policy vigitrail_photos_retry on storage.objects for update to authenticated
  using (bucket_id = 'photos' and (select private.is_member()) and owner_id = (select auth.uid())::text and created_at > now() - interval '1 hour')
  with check (bucket_id = 'photos' and (select private.is_member()) and owner_id = (select auth.uid())::text);

-- ---------- Notifications push ----------
-- Chaque appareil qui active les notifications s'inscrit ici (adresse d'envoi fournie par le navigateur).
-- Quand une fiche importante change, un événement est mis en file et la fonction « notify » est réveillée :
-- elle envoie les notifications aux autres comptes, même écran verrouillé. Voir supabase/PUSH.md.
create extension if not exists pg_net with schema extensions;

create table if not exists public.push_subs (
  endpoint text primary key check (endpoint like 'https://%' and length(endpoint) < 1000),
  user_id  uuid not null references auth.users (id) on delete cascade,
  p256dh   text not null check (length(p256dh) < 200),
  auth     text not null check (length(auth) < 100),
  prefs    jsonb not null default '{}'::jsonb check (jsonb_typeof(prefs) = 'object' and length(prefs::text) < 1000),
  created  timestamptz not null default now(),
  updated  timestamptz not null default now()
);
alter table public.push_subs enable row level security; -- aucune règle : on passe par les fonctions ci-dessous
revoke all on public.push_subs from anon, authenticated;

create or replace function public.push_subscribe(sub jsonb, prefs jsonb) returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  if not private.is_member() then
    raise exception 'Accès réservé aux membres' using errcode = '42501';
  end if;
  insert into public.push_subs (endpoint, user_id, p256dh, auth, prefs)
  values (sub ->> 'endpoint', auth.uid(), sub -> 'keys' ->> 'p256dh', sub -> 'keys' ->> 'auth', coalesce(prefs, '{}'::jsonb))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, prefs = excluded.prefs, updated = now();
end $$;

create or replace function public.push_unsubscribe(endpoint_ text) returns void
language sql volatile security definer set search_path = ''
as $$ delete from public.push_subs where endpoint = endpoint_ and user_id = auth.uid() $$;

create table if not exists private.push_events (
  id      bigint generated always as identity primary key,
  kind    text not null,  -- new (problème ou tâche signalé, ou passé en critique), done (terminé), closure (fermeture)
  store   text not null,
  rec_id  text not null,
  actor   uuid,
  data    jsonb,
  created timestamptz not null default now(),
  claimed timestamptz
);

-- Repère les changements qui méritent une notification. Les fiches privées n'en donnent jamais.
create or replace function private.queue_push() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  ev text;
  was_open boolean := tg_op = 'UPDATE' and not old.deleted and not old.private;
begin
  if new.deleted or new.private or new.data is null then return null; end if;
  if new.store = 'points' and new.data ->> 'type' in ('probleme', 'tache') then
    if new.data ->> 'status' = 'termine' then
      if was_open and coalesce(old.data ->> 'status', '') <> 'termine' then ev := 'done'; end if;
    elsif not was_open or (new.data ->> 'priority' = 'critique' and coalesce(old.data ->> 'priority', '') <> 'critique') then
      ev := 'new';
    end if;
  elsif new.store = 'closures' and not was_open then
    ev := 'closure';
  end if;
  if ev is null then return null; end if;
  -- Même fiche, même événement il y a peu (allers-retours) : une seule notification.
  -- Un passage en critique compte comme un nouvel événement.
  if exists (select 1 from private.push_events e where e.rec_id = new.id and e.store = new.store and e.kind = ev
             and e.created > now() - interval '10 minutes'
             and coalesce(e.data ->> 'priority', '') = coalesce(new.data ->> 'priority', '')) then
    return null;
  end if;
  insert into private.push_events (kind, store, rec_id, actor, data) values (ev, new.store, new.id, new.updated_by, new.data);
  -- Réveille la fonction d'envoi (après la fin de l'écriture). Ce n'est qu'un signal : elle lit la file elle-même.
  perform net.http_post(url := 'https://iubswyobqmoacmessbzd.supabase.co/functions/v1/notify',
    body := '{}'::jsonb, headers := '{"Content-Type": "application/json"}'::jsonb);
  return null;
end $$;

drop trigger if exists queue_push on public.records;
create trigger queue_push after insert or update on public.records
for each row when (new.store in ('points', 'closures')) execute function private.queue_push();

-- Lue par la fonction « notify » seulement (clé secrète) : prend les événements en attente, une seule fois chacun.
create or replace function public.push_claim(max integer default 50)
returns table (id bigint, kind text, store text, rec_id text, actor uuid, data jsonb)
language plpgsql volatile security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  delete from private.push_events e where e.claimed < now() - interval '30 days';
  -- Trop ancien pour valoir une notification (fonction pas encore en service, panne) : on l'écarte.
  update private.push_events e set claimed = now() where e.claimed is null and e.created < now() - interval '6 hours';
  return query
  update private.push_events e set claimed = now()
  where e.id in (select x.id from private.push_events x where x.claimed is null
                 order by x.id limit least(greatest(max, 1), 200) for update skip locked)
  returning e.id, e.kind, e.store, e.rec_id, e.actor, e.data;
end $$;

revoke all on function public.push_subscribe(jsonb, jsonb), public.push_unsubscribe(text), public.push_claim(integer) from public, anon;
grant execute on function public.push_subscribe(jsonb, jsonb), public.push_unsubscribe(text) to authenticated;
revoke all on function public.push_claim(integer) from authenticated;
grant execute on function public.push_claim(integer) to service_role;
grant select, delete on public.push_subs to service_role;
-- La fonction lit aussi les noms des membres, sentiers et régions (le rôle de la clé secrète n'a pas ce droit d'office).
grant usage on schema public to service_role;
grant select on public.members, public.records to service_role;

-- ---------- Réveil ----------
-- Appelée chaque jour par GitHub (.github/workflows/reveil-base.yml) pour éviter la mise en pause.
-- Seule fonction ouverte sans compte : elle répond « true » et ne touche à aucune donnée.
create or replace function public.ping() returns boolean
language sql stable set search_path = ''
as $$ select true $$;
revoke all on function public.ping() from public;
grant execute on function public.ping() to anon, authenticated;

commit;

-- Contrôle : affiche les membres, et « true » si l'historique est en service.
select name, created, exists (select 1 from pg_trigger where tgname = 'keep_history' and tgenabled = 'O') as historique_actif
from public.members order by created;

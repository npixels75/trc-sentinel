-- VigiTrail : base partagée (Supabase).
-- À coller dans Supabase > SQL Editor, puis « Run ». Peut être relancé sans risque.
-- Première installation : créer les comptes AVANT (Authentication > Users), ils deviennent administrateurs.
-- Ensuite, les comptes se créent dans l'app, par invitation (voir supabase/EQUIPE.md). Un compte ajouté à la main
-- dans Supabase n'est jamais membre d'office.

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

-- Rôle et régions de chacun. Les membres présents à la première installation de cette version deviennent administrateurs.
alter table public.members
  add column if not exists role          text,
  add column if not exists regions       text[] not null default '{}',  -- régions (jamais des secteurs) ; vide pour un administrateur
  add column if not exists suspended     timestamptz,                   -- accès coupé depuis
  add column if not exists added_by      uuid references auth.users (id) on delete set null,
  add column if not exists added_by_name text;                          -- vide : compte d'origine
update public.members set role = 'admin' where role is null;
alter table public.members alter column role set default 'equipier', alter column role set not null;
alter table public.members drop constraint if exists members_role_check;
alter table public.members add constraint members_role_check check (role in ('admin', 'gestionnaire', 'equipier', 'visiteur'));

-- Vrai si la personne connectée est membre et que son accès n'est pas suspendu. Hors du schéma public : non exposée par l'API.
create or replace function private.is_member() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.members where user_id = (select auth.uid()) and suspended is null) $$;

-- Il reste toujours au moins un administrateur actif, quel que soit le chemin (app, SQL Editor, suppression du compte).
create or replace function private.keep_admin() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.role = 'admin' and old.suspended is null
    and (tg_op = 'DELETE' or new.role <> 'admin' or new.suspended is not null) then
    perform pg_advisory_xact_lock(727275);
    if not exists (select 1 from public.members where role = 'admin' and suspended is null and user_id <> old.user_id) then
      raise exception 'Il doit rester au moins un administrateur.';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists keep_admin on public.members;
create trigger keep_admin before update or delete on public.members for each row execute function private.keep_admin();

-- Le responsable (« super-admin » dans l'app) : un administrateur, un seul, avec des pouvoirs en plus (maintenance, comptes administrateurs).
-- Il se choisit ici, dans SQL Editor : select private.name_lead('prénom ou e-mail'); puis il peut transmettre ce rôle dans l'app.
-- Tant que personne n'est choisi, tous les administrateurs ont ces pouvoirs, comme avant.
alter table public.members add column if not exists lead boolean not null default false;
create unique index if not exists members_one_lead on public.members (lead) where lead;
alter table public.members drop constraint if exists members_lead_check;
alter table public.members add constraint members_lead_check check (not lead or (role = 'admin' and suspended is null));

create or replace function private.is_lead(who uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.members m where m.user_id = who and m.role = 'admin' and m.suspended is null
    and (m.lead or not exists (select 1 from public.members x where x.lead)))
$$;
-- Le compte « target » est-il protégé de « who » ? Un compte administrateur n'est géré que par le responsable.
create or replace function private.guarded(who uuid, target uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select who is distinct from target and exists (select 1 from public.members where user_id = target and role = 'admin') and not private.is_lead(who) $$;

create or replace function private.name_lead(who text) returns text
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ids uuid[];
  nom text;
begin
  select array_agg(m.user_id), min(m.name) into ids, nom from public.members m join auth.users u on u.id = m.user_id
  where m.role = 'admin' and m.suspended is null and (lower(m.name) = lower(trim(who)) or lower(u.email) = lower(trim(who)));
  if ids is null then raise exception 'Aucun administrateur actif avec ce prénom ou cet e-mail.'; end if;
  if cardinality(ids) > 1 then raise exception 'Plusieurs administrateurs ont ce prénom : indiquez l''e-mail.'; end if;
  update public.members set lead = false where lead and user_id <> ids[1];
  update public.members set lead = true where user_id = ids[1];
  perform private.log_team('responsable', nom, 'depuis SQL Editor');
  return nom || ' est super-admin.';
end $$;

-- Droits de chaque rôle, modifiables dans l'app par un administrateur. L'administrateur a toujours tous les droits.
create table if not exists private.roles (
  role   text primary key check (role in ('gestionnaire', 'equipier', 'visiteur')),
  rights text[] not null
);
alter table private.roles enable row level security;
insert into private.roles (role, rights) values
  ('gestionnaire', '{signaler,siens,tache,controle,etat,sentiers,ouvrages,fermetures,projets,dessins,suppr,secteurs,valider,chasse,rapport,export,import,inviter,retirer}'),
  ('equipier', '{signaler,siens,tache,controle,etat,rapport}'),
  ('visiteur', '{signaler}')
on conflict (role) do nothing;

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
  perform private.refresh_public_map();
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
  perform private.refresh_public_map();
  return 'Version du ' || to_char(h.at at time zone 'Europe/Brussels', 'DD/MM/YYYY HH24:MI:SS') || ' annulée';
end $$;

-- Pause des envois en cours ou prévue, une seule à la fois (voir set_pause plus bas).
create table if not exists private.pause (
  one     boolean primary key default true check (one),
  until   timestamptz not null,
  message text not null default '',
  by      uuid references auth.users (id) on delete cascade,
  by_name text
);
-- Une pause peut être prévue à l'avance : elle ne compte qu'à partir de cette heure.
alter table private.pause add column if not exists starts timestamptz not null default now();
alter table private.pause enable row level security;
revoke all on private.pause from public, anon, authenticated;

-- ---------- Régions et droits sur une fiche ----------
-- Tracé de chaque sentier, prêt pour un calcul de distance rapide. k corrige la largeur d'un degré de longitude.
create table if not exists private.trail_geo (
  id   text primary key,
  k    double precision not null,
  line path not null
);
alter table private.trail_geo enable row level security;

create or replace function private.keep_trail_geo() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  kx double precision;
begin
  delete from private.trail_geo where id = new.id;
  if new.deleted then return null; end if;
  begin
    kx := cos(radians((new.data -> 'coords' -> 0 ->> 0)::double precision));
    insert into private.trail_geo (id, k, line)
    select new.id, kx, ('[' || string_agg('(' || (c.value ->> 1)::double precision * kx || ',' || (c.value ->> 0)::double precision || ')', ',' order by c.ordinality) || ']')::path
    from jsonb_array_elements(new.data -> 'coords') with ordinality c;
  exception when others then null; -- tracé inutilisable : ce sentier ne sert pas à situer les autres fiches
  end;
  return null;
end $$;
drop trigger if exists keep_trail_geo on public.records;
create trigger keep_trail_geo after insert or update on public.records
for each row when (new.store = 'trails') execute function private.keep_trail_geo();
-- Première installation de cette version : sentiers déjà présents.
insert into private.trail_geo (id, k, line)
select r.id, cos(radians((r.data -> 'coords' -> 0 ->> 0)::double precision)),
  (select ('[' || string_agg('(' || (c.value ->> 1)::double precision * cos(radians((r.data -> 'coords' -> 0 ->> 0)::double precision)) || ',' || (c.value ->> 0)::double precision || ')', ',' order by c.ordinality) || ']')::path
   from jsonb_array_elements(r.data -> 'coords') with ordinality c)
from public.records r
where r.store = 'trails' and not r.deleted and not exists (select 1 from private.trail_geo g where g.id = r.id)
  and jsonb_typeof(r.data -> 'coords') = 'array' and jsonb_typeof(r.data -> 'coords' -> 0 -> 0) = 'number'
on conflict (id) do nothing;

-- Région d'un secteur, ou la région elle-même. Vide si elle n'existe pas ou plus.
create or replace function private.top_region(rid text) returns text
language sql stable security definer set search_path = ''
as $$
  select coalesce(p.id, r.id) from public.records r
  left join public.records p on p.store = 'regions' and p.id = r.data ->> 'parentId' and not p.deleted
  where r.store = 'regions' and r.id = rid and not r.deleted
$$;

-- Région d'un point, d'un ouvrage ou d'un dessin, avec la même règle que l'app (placeRegion, js/app.js) :
-- son sentier ; sinon le contour qui le contient ; sinon le sentier le plus proche, à 3 km au plus.
create or replace function private.place_region(d jsonb, me uuid) returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  rid text;
  lat double precision;
  lng double precision;
begin
  if coalesce(d ->> 'trailId', '') <> '' then
    select t.data ->> 'regionId' into rid from public.records t
    where t.store = 'trails' and t.id = d ->> 'trailId' and not t.deleted and (not t.private or t.owner = me);
    if found then return private.top_region(rid); end if;
  end if;
  if jsonb_typeof(d -> 'coords') = 'array' then
    select avg((c ->> 0)::double precision), avg((c ->> 1)::double precision) into lat, lng from jsonb_array_elements(d -> 'coords') c;
  else
    lat := (d ->> 'lat')::double precision;
    lng := (d ->> 'lng')::double precision;
  end if;
  if lat is null or lng is null then return null; end if;
  select r.id into rid from public.records r
  where r.store = 'regions' and not r.deleted and case when jsonb_typeof(r.data -> 'outline') = 'array' then jsonb_array_length(r.data -> 'outline') >= 3 else false end
    and (select ('(' || string_agg('(' || (c.value ->> 1) || ',' || (c.value ->> 0) || ')', ',' order by c.ordinality) || ')')::polygon
         from jsonb_array_elements(r.data -> 'outline') with ordinality c) @> point(lng, lat)
  order by (coalesce(r.data ->> 'parentId', '') = '') limit 1;
  if found then return private.top_region(rid); end if;
  select n.region into rid from (
    select t.data ->> 'regionId' as region, (point(lng * g.k, lat) <-> g.line) * 111194.93 as far
    from private.trail_geo g join public.records t on t.store = 'trails' and t.id = g.id
    where not t.deleted and (not t.private or t.owner = me)
    order by 2 limit 1
  ) n where n.far < 3000;
  return private.top_region(rid);
end $$;

-- Régions touchées par une fiche. Une case vide : une partie de la fiche n'a pas de région.
create or replace function private.regions_of(st text, rid text, d jsonb, me uuid) returns text[]
language plpgsql stable security definer set search_path = ''
as $$
declare
  list jsonb := case when st = 'checklists' then d -> 'targets' when st = 'rounds' then jsonb_build_array(d -> 'target') else d -> 'trailIds' end;
  out_ text[];
begin
  if st = 'trails' then return array[private.top_region(d ->> 'regionId')];
  elsif st in ('points', 'structures', 'shapes') then return array[private.place_region(d, me)];
  elsif st = 'regions' then
    return array[case when coalesce(d ->> 'parentId', '') = '' then rid else private.top_region(d ->> 'parentId') end];
  elsif st = 'projects' then -- un projet est là où sont ses tâches
    select array_agg(distinct private.place_region(p.data, me)) into out_ from public.records p
    where p.store = 'points' and not p.deleted and not p.private and p.data ->> 'projectId' = rid;
    return coalesce(out_, array[null::text]);
  end if;
  -- checklists, tournées et fermetures : leurs sentiers, plus les régions et la zone d'une fermeture
  if jsonb_typeof(list) = 'array' then
    select array_agg(distinct private.top_region(t.data ->> 'regionId')) into out_
    from jsonb_array_elements_text(list) x
    left join public.records t on t.store = 'trails' and t.id = x and not t.deleted and (not t.private or t.owner = me);
  end if;
  if st = 'closures' then
    if jsonb_typeof(d -> 'regionIds') = 'array' then
      out_ := out_ || (select array_agg(distinct private.top_region(x)) from jsonb_array_elements_text(d -> 'regionIds') x);
    end if;
    if coalesce(d ->> 'zoneId', '') <> '' then
      out_ := out_ || (select array_agg(private.place_region(z.data, me)) from public.records z where z.store = 'shapes' and z.id = d ->> 'zoneId' and not z.deleted);
    end if;
  end if;
  return case when coalesce(cardinality(out_), 0) = 0 then array[null::text] else out_ end;
end $$;

-- Ces régions sont-elles toutes dans les siennes ? Sans région : seulement pour l'auteur de la fiche.
create or replace function private.in_scope(places text[], mine text[], author boolean) returns boolean
language sql immutable set search_path = ''
as $$
  select not exists (select 1 from unnest(places) x where x is not null and x <> all (mine))
    and (author or not exists (select 1 from unnest(places) x where x is null))
$$;

-- Photos et notes vocales d'une fiche après un changement limité : celles des autres restent toujours.
create or replace function private.keep_files(old_ jsonb, new_ jsonb, me uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  with o as (select x, n from jsonb_array_elements_text(case when jsonb_typeof(old_) = 'array' then old_ else '[]' end) with ordinality t (x, n)),
       i as (select x, n from jsonb_array_elements_text(case when jsonb_typeof(new_) = 'array' then new_ else '[]' end) with ordinality t (x, n))
  select coalesce(jsonb_agg(a.x order by a.g, a.n), '[]') from (
    select 0 as g, o.x, o.n from o where o.x in (select i.x from i)
      or exists (select 1 from public.records f where f.store = 'photos' and f.id = o.x and not f.deleted and f.owner is distinct from me)
    union all select 1, i.x, i.n from i where i.x not in (select o.x from o)
  ) a
$$;

-- Le membre w peut-il faire ce changement ? cur : fiche actuelle (vide si nouvelle), inc : version reçue.
-- ok : accepté. full_edit : sans restriction ; sinon data ne reprend que les champs permis (état, heures…), le reste vient de cur.
create or replace function private.check_change(w public.members, st text, rid text, cur public.records, inc jsonb, del boolean,
  out ok boolean, out full_edit boolean, out data jsonb)
language plpgsql stable security definer set search_path = ''
as $$
declare
  r       text[];
  fresh   boolean := cur.id is null;
  author  boolean := cur.id is null or coalesce(cur.owner = w.user_id, false);
  parent  public.records;
  level   record;
  own     boolean;
  keys    text[] := '{}';
  k       text;
begin
  ok := false; full_edit := false; data := inc;
  if w.role = 'admin' then ok := true; full_edit := true; return; end if;
  select x.rights into r from private.roles x where x.role = w.role;
  r := coalesce(r, '{}');

  if st = 'photos' then -- une photo suit les droits de sa fiche ; chacun peut retirer les siennes
    select * into parent from public.records p
    where p.store in ('points', 'structures') and p.id = coalesce(cur.data, inc) ->> 'pointId' limit 1;
    if parent.id is null then ok := del and not fresh and author; full_edit := ok; return; end if;
    parent.deleted := false;
    own := coalesce(parent.owner = w.user_id, false) and 'signaler' = any (r);
    select * into level from private.check_change(w, parent.store, parent.id, parent, parent.data, false);
    if fresh then ok := level.ok or own;
    else ok := level.full_edit or (author and (level.ok or own));
    end if;
    if ok and not fresh and not del and inc ->> 'pointId' is distinct from cur.data ->> 'pointId' then ok := false; end if;
    full_edit := ok;
    return;
  end if;

  if not fresh then
    if not private.in_scope(private.regions_of(st, rid, cur.data, w.user_id), w.regions, author) then return; end if;
    -- Fiche supprimée par un gestionnaire : seul lui ou l'auteur peut la faire revenir.
    if cur.deleted and not author and not 'suppr' = any (r) then return; end if;
  end if;

  if st = 'points' then
    full_edit := case when fresh then 'signaler' = any (r) else (author and 'siens' = any (r)) or 'suppr' = any (r) end;
    if 'tache' = any (r) and cur.data ->> 'type' in ('probleme', 'tache') then keys := '{status,doneAt,times,photoIds,afterIds,voiceIds}'; end if;
    if 'projets' = any (r) then keys := keys || '{projectId}'::text[]; end if;
  elsif st = 'trails' then
    full_edit := 'sentiers' = any (r);
    if 'etat' = any (r) then keys := '{status}'; end if;
  elsif st = 'structures' then
    full_edit := 'ouvrages' = any (r);
    if 'controle' = any (r) then keys := '{inspections,condition,photoIds,voiceIds}'; end if;
  elsif st = 'shapes' then -- une zone de fermeture se dessine depuis la fermeture
    full_edit := 'dessins' = any (r) or ('fermetures' = any (r) and inc ->> 'category' is not distinct from 'fermeture'
      and (fresh or cur.data ->> 'category' is not distinct from 'fermeture'));
  elsif st in ('projects', 'checklists') then full_edit := 'projets' = any (r);
  elsif st = 'rounds' then full_edit := 'controle' = any (r);
  elsif st = 'closures' then full_edit := 'fermetures' = any (r);
  elsif st = 'regions' then -- créer ou supprimer une région, ou changer un secteur en région : administrateurs seulement
    full_edit := 'secteurs' = any (r) and case
      when fresh then coalesce(inc ->> 'parentId', '') <> ''
      when del then coalesce(cur.data ->> 'parentId', '') <> ''
      else (coalesce(inc ->> 'parentId', '') = '') = (coalesce(cur.data ->> 'parentId', '') = '') end;
  end if;

  if del then
    -- Lever une fermeture ou retirer un secteur fait partie du droit de le gérer. Le reste : ses fiches, ou « supprimer les fiches des autres ».
    ok := case when st in ('closures', 'regions') then full_edit else 'suppr' = any (r) or (author and full_edit) end;
    full_edit := ok;
    return;
  end if;
  if full_edit then
    ok := private.in_scope(private.regions_of(st, rid, inc, w.user_id), w.regions, author);
    full_edit := ok;
    -- Montrer un sentier au public : gestionnaires et administrateurs seulement, quels que soient les droits donnés aux autres.
    if st = 'trails' and w.role <> 'gestionnaire' then
      data := (inc - 'public') || case when cur.data ? 'public' then jsonb_build_object('public', cur.data -> 'public') else '{}'::jsonb end;
    end if;
    return;
  end if;
  if fresh or cur.deleted or cardinality(keys) = 0 then return; end if;
  data := (cur.data - keys) || jsonb_build_object('updated', inc -> 'updated');
  foreach k in array keys loop
    if k in ('photoIds', 'afterIds', 'voiceIds') then
      if cur.data ? k or inc ? k then data := data || jsonb_build_object(k, private.keep_files(cur.data -> k, inc -> k, w.user_id)); end if;
    elsif inc ? k then data := data || jsonb_build_object(k, inc -> k);
    end if;
  end loop;
  ok := true;
end $$;

-- Envoi groupé. La version la plus récente gagne ; une version plus ancienne est ignorée.
-- items : [{store, id, data, updated, deleted}].
-- applied : fiche retenue. refused : fiche privée de quelqu'un d'autre, à retirer de l'appareil.
-- denied : changement que les droits du membre ne permettent pas ; la version partagée repart vers les appareils.
-- unknown : fiche refusée que la base ne connaît pas (création refusée) ; elle reste sur l'appareil, non partagée.
-- held : suppression de trop. Un membre supprime au plus 20 fiches et 60 photos ou tournées par heure ; au-delà, la fiche
-- reste, et repart vers les appareils (nouvelle révision).
drop function if exists public.push_records(jsonb);
create function public.push_records(items jsonb)
returns table (r_store text, r_id text, applied boolean, refused boolean, held boolean, denied boolean, unknown boolean)
language plpgsql volatile security definer set search_path = ''
as $$
declare
  w         public.members;
  it        record;
  cur       public.records;
  verdict   record;
  minor     boolean;
  used_main  integer;
  used_minor integer;
  paused     timestamptz;
begin
  if not private.is_member() then
    raise exception 'Accès réservé aux membres' using errcode = '42501';
  end if;
  -- Pause des envois (maintenance) : réponse 503. L'app garde les changements et les renvoie après l'heure de fin.
  select p.until into paused from private.pause p where p.starts <= now() and p.until > now() and p.by is distinct from auth.uid();
  if found then
    raise exception using errcode = 'PT503',
      message = 'Maintenance en cours jusqu''au ' || to_char(paused at time zone 'Europe/Brussels', 'DD/MM "à" HH24"h"MI') || ' : vos changements partiront ensuite';
  end if;
  perform pg_advisory_xact_lock(727274);
  select * into w from public.members m where m.user_id = auth.uid();
  delete from private.history h where h.at < now() - interval '180 days';
  -- Suppressions de ce membre depuis une heure.
  select count(*) filter (where h.store not in ('photos', 'rounds')), count(*) filter (where h.store in ('photos', 'rounds'))
  into used_main, used_minor
  from private.history h where h.by = w.user_id and h.op = 'suppression' and h.at > now() - interval '1 hour';

  -- Régions et sentiers d'abord, photos ensuite, et les sentiers ou régions supprimés à la fin :
  -- la région de chaque fiche peut ainsi être retrouvée.
  for it in
    select x.* from (
      select distinct on (i.store, i.id) i.store, i.id, i.data, coalesce(i.deleted, false) as deleted,
        least(i.updated, (extract(epoch from now()) * 1000)::bigint + 300000) as updated
      from jsonb_to_recordset(items) as i (store text, id text, data jsonb, updated bigint, deleted boolean)
      order by i.store, i.id, i.updated desc
    ) x
    order by case when x.deleted then case x.store when 'trails' then 11 when 'regions' then 12 else 10 end
      else case x.store when 'regions' then 0 when 'trails' then 1 when 'shapes' then 2 when 'rounds' then 5 when 'photos' then 6 else 3 end end, x.store, x.id
  loop
    r_store := it.store; r_id := it.id;
    applied := false; refused := false; held := false; denied := false; unknown := false;
    select * into cur from public.records r where r.store = it.store and r.id = it.id;
    if cur.private and cur.owner is distinct from w.user_id then
      refused := true;
    elsif cur.id is not null and it.updated <= cur.updated then
      null; -- version plus ancienne que celle de la base : ignorée
    elsif cur.id is null and it.deleted and w.role <> 'admin' then
      null; -- fiche jamais partagée : rien à supprimer
    else
      select * into verdict from private.check_change(w, it.store, it.id, cur, it.data, it.deleted);
      minor := it.store in ('photos', 'rounds');
      if not verdict.ok then
        denied := true;
        unknown := cur.id is null;
      elsif it.deleted and cur.id is not null and not cur.deleted then
        if minor then used_minor := used_minor + 1; else used_main := used_main + 1; end if;
        held := case when minor then used_minor > 60 else used_main > 20 end;
      end if;
      if denied or held then
        update public.records r set store = r.store where r.store = it.store and r.id = it.id;
      else
        insert into public.records as r (store, id, data, updated, deleted, rev)
        values (it.store, it.id, verdict.data, it.updated, it.deleted, 0)
        on conflict (store, id) do update
          set data = coalesce(excluded.data, r.data), -- une suppression garde le dernier contenu connu
              updated = excluded.updated,
              deleted = excluded.deleted
          where excluded.updated > r.updated;
        applied := true;
      end if;
    end if;
    return next;
  end loop;
  perform private.refresh_public_map();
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
grant select (user_id, name) on public.members to authenticated; -- rôle, régions et parrain : par les fonctions « team_ » seulement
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

-- ---------- Équipe ----------
-- Mes droits, relus par l'app à chaque synchronisation. Vide si le compte n'est pas membre.
create or replace function public.my_access() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select case when m.suspended is not null then jsonb_build_object('suspended', true)
    else jsonb_build_object('role', m.role, 'name', m.name, 'regions', to_jsonb(m.regions), 'lead', private.is_lead(m.user_id), 'named', m.lead,
      'rights', case when m.role = 'admin' then '[]'::jsonb else coalesce((select to_jsonb(r.rights) from private.roles r where r.role = m.role), '[]') end)
      -- « planned » tant que la pause n'a pas commencé : une app d'avant la 0.69 arrêterait ses envois en lisant « pause ».
      || coalesce((select jsonb_build_object(case when p.starts <= now() then 'pause' else 'planned' end,
                     jsonb_build_object('start', p.starts, 'until', p.until, 'message', p.message, 'by', p.by_name, 'mine', p.by is not distinct from m.user_id))
                   from private.pause p where p.until > now()), '{}') end
  from public.members m where m.user_id = auth.uid()
$$;

-- Journal des changements d'équipe, lisible depuis SQL Editor : select * from private.team_log order by id desc;
create table if not exists private.team_log (
  id     bigint generated always as identity primary key,
  at     timestamptz not null default now(),
  by     text,
  action text not null,
  target text,
  detail text
);
alter table private.team_log enable row level security;
create or replace function private.log_team(action_ text, target_ text, detail_ text default null, by_ uuid default auth.uid()) returns void
language sql volatile security definer set search_path = ''
as $$ insert into private.team_log (by, action, target, detail) values ((select name from public.members where user_id = by_), action_, target_, detail_) $$;

-- Invitations et liens « mot de passe oublié ». Seule l'empreinte du lien est gardée, jamais le lien lui-même.
create table if not exists private.invites (
  id      uuid primary key default gen_random_uuid(),
  hash    text unique,       -- vide une fois le lien utilisé
  kind    text not null check (kind in ('invite', 'reset')),
  user_id uuid references auth.users (id) on delete cascade, -- compte concerné par un « mot de passe oublié »
  email   text not null,
  name    text not null,
  role    text not null,
  regions text[] not null default '{}',
  inviter uuid references auth.users (id) on delete cascade,
  inviter_name text,
  created timestamptz not null default now(),
  expires timestamptz not null,
  claimed timestamptz        -- utilisation en cours
);
alter table private.invites enable row level security;
revoke all on private.roles, private.trail_geo, private.team_log, private.invites from public, anon, authenticated;

create or replace function private.has_right(who uuid, right_ text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.members m left join private.roles r on r.role = m.role
    where m.user_id = who and m.suspended is null and (m.role = 'admin' or right_ = any (r.rights)))
$$;
create or replace function private.is_admin(who uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.members where user_id = who and role = 'admin' and suspended is null) $$;

-- Vérifie un rôle et ses régions avant de les donner. Personne ne donne plus que ce qu'il a.
create or replace function private.check_grant(who uuid, role_ text, regions_ text[]) returns text
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.has_right(who, 'inviter') then return 'Vos droits ne permettent pas d''inviter.'; end if;
  if role_ is null or role_ not in ('admin', 'gestionnaire', 'equipier') then return 'Rôle inconnu.'; end if;
  if role_ = 'admin' then
    return case when private.is_lead(who) then null when private.is_admin(who) then 'Seul le super-admin peut nommer un administrateur.'
      else 'Seul un administrateur peut donner ce rôle.' end;
  end if;
  if coalesce(cardinality(regions_), 0) = 0 then return 'Choisissez au moins une région.'; end if;
  if exists (select 1 from unnest(regions_) x where private.top_region(x) is distinct from x) then return 'Cette région n''existe plus.'; end if;
  if private.is_admin(who) then return null; end if;
  if role_ <> 'equipier' then return 'Seul un administrateur peut donner ce rôle.'; end if;
  if not regions_ <@ (select regions from public.members where user_id = who) then return 'Vous pouvez inviter seulement dans vos régions.'; end if;
  return null;
end $$;

-- Crée un lien pour cette invitation : 244 bits au hasard, valable 24 heures. L'ancien lien ne marche plus.
create or replace function private.new_link(invite uuid) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  until timestamptz := now() + interval '24 hours';
begin
  update private.invites set hash = encode(sha256(convert_to(token, 'UTF8')), 'hex'), expires = until, claimed = null where id = invite;
  return jsonb_build_object('id', invite, 'token', token, 'expires', (extract(epoch from until) * 1000)::bigint);
end $$;

create or replace function public.team_invite(name_ text, email_ text, role_ text, regions_ text[]) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  mail text := lower(trim(email_));
  nom text := trim(name_);
  regs text[] := case when role_ = 'admin' then '{}'::text[] else (select array_agg(distinct x) from unnest(regions_) x) end;
  why text := private.check_grant(me, role_, regs);
  new_id uuid;
begin
  if why is not null then raise exception '%', why; end if;
  if nom is null or length(nom) not between 1 and 80 then raise exception 'Indiquez un prénom.'; end if;
  if mail is null or length(mail) > 200 or mail !~ '^[^@[:space:]<>"]+@[^@[:space:]<>"]+[.][^@[:space:]<>"]+$' then raise exception 'Adresse e-mail non valable.'; end if;
  if exists (select 1 from auth.users u join public.members m on m.user_id = u.id where lower(u.email) = mail) then
    raise exception 'Cette adresse a déjà un compte.';
  end if;
  if exists (select 1 from private.invites i where i.kind = 'invite' and i.email = mail) then
    raise exception 'Cette adresse est déjà invitée : créez un nouveau lien depuis la liste des utilisateurs.';
  end if;
  if (select count(*) from private.invites i where i.inviter = me) >= 50 then raise exception 'Trop d''invitations en attente.'; end if;
  insert into private.invites (kind, email, name, role, regions, inviter, inviter_name, expires)
  values ('invite', mail, nom, role_, coalesce(regs, '{}'), me, (select name from public.members where user_id = me), now())
  returning id into new_id;
  perform private.log_team('invitation', nom, role_);
  return private.new_link(new_id);
end $$;

-- Nouveau lien ou annulation : par un administrateur, ou par la personne qui a invité.
create or replace function private.my_invite(id_ uuid) returns private.invites
language plpgsql stable security definer set search_path = ''
as $$
declare
  i private.invites;
begin
  select * into i from private.invites x where x.id = id_ and x.kind = 'invite'
    and (private.is_admin(auth.uid()) or (x.inviter = auth.uid() and private.has_right(auth.uid(), 'inviter')));
  if i.id is null then raise exception 'Invitation introuvable.'; end if;
  return i;
end $$;
create or replace function public.team_invite_again(id_ uuid) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  i private.invites := private.my_invite(id_);
  why text := private.check_grant(auth.uid(), i.role, i.regions);
begin
  if why is not null then raise exception '%', why; end if;
  update private.invites set inviter = auth.uid(), inviter_name = (select name from public.members where user_id = auth.uid()) where id = i.id;
  perform private.log_team('nouveau lien', i.name);
  return private.new_link(i.id);
end $$;
create or replace function public.team_invite_cancel(id_ uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  i private.invites := private.my_invite(id_);
begin
  delete from private.invites where id = i.id;
  perform private.log_team('invitation annulée', i.name);
end $$;

-- Un gestionnaire agit sur un équipier seulement si toutes ses régions sont aussi les siennes.
create or replace function private.under_me(who public.members) returns boolean
language sql stable security definer set search_path = ''
as $$
  select who.role = 'equipier' and cardinality(who.regions) > 0
    and exists (select 1 from public.members m where m.user_id = auth.uid() and m.role = 'gestionnaire' and m.suspended is null and who.regions <@ m.regions)
$$;

-- Administrateur : tout le monde. Gestionnaire : les équipiers de ses régions et ses propres invitations.
create or replace function public.team_list() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  me public.members;
  adm boolean := private.is_admin(auth.uid());
begin
  select * into me from public.members m where m.user_id = auth.uid() and m.suspended is null;
  if not (adm or (me.role = 'gestionnaire' and (private.has_right(me.user_id, 'inviter') or private.has_right(me.user_id, 'retirer')))) then
    raise exception 'Vos droits ne permettent pas de voir les utilisateurs.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'users', (select coalesce(jsonb_agg(jsonb_build_object('id', m.user_id, 'name', m.name, 'email', u.email, 'role', m.role, 'regions', to_jsonb(m.regions),
        'suspended', m.suspended is not null, 'lead', m.lead, 'guarded', private.guarded(me.user_id, m.user_id), 'by', m.added_by_name, 'created', (extract(epoch from m.created) * 1000)::bigint,
        'suspendable', m.user_id <> me.user_id and not private.guarded(me.user_id, m.user_id) and (adm or (private.has_right(me.user_id, 'retirer') and private.under_me(m)))) order by m.name), '[]')
      from public.members m join auth.users u on u.id = m.user_id
      where adm or (m.role = 'equipier' and m.regions && me.regions)),
    'invites', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'email', i.email, 'role', i.role, 'regions', to_jsonb(i.regions),
        'by', i.inviter_name, 'created', (extract(epoch from i.created) * 1000)::bigint, 'expires', (extract(epoch from i.expires) * 1000)::bigint) order by i.name), '[]')
      from private.invites i where i.kind = 'invite' and (adm or i.inviter = me.user_id)));
end $$;

-- Prénom, rôle et régions d'une personne : administrateurs seulement. Personne ne change son propre rôle.
create or replace function public.team_update(user_ uuid, name_ text, role_ text, regions_ text[]) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  cur public.members;
  regs text[] := case when role_ = 'admin' then '{}'::text[] else (select coalesce(array_agg(distinct x), '{}') from unnest(regions_) x) end;
  why text;
begin
  if not private.is_admin(auth.uid()) then raise exception 'Réservé aux administrateurs.' using errcode = '42501'; end if;
  select * into cur from public.members where user_id = user_;
  if cur.user_id is null then raise exception 'Utilisateur introuvable.'; end if;
  if length(trim(coalesce(name_, ''))) not between 1 and 80 then raise exception 'Indiquez un prénom.'; end if;
  if user_ = auth.uid() and role_ is distinct from cur.role then raise exception 'Vous ne pouvez pas changer votre propre rôle.'; end if;
  if private.guarded(auth.uid(), user_) then raise exception 'Seul le super-admin peut modifier un compte administrateur.' using errcode = '42501'; end if;
  -- Un administrateur garde le droit de corriger son propre prénom.
  why := case when user_ = auth.uid() and role_ = 'admin' then null else private.check_grant(auth.uid(), role_, regs) end;
  if why is not null then raise exception '%', why; end if;
  update public.members set name = trim(name_), role = role_, regions = regs where user_id = user_;
  if role_ is distinct from cur.role or regs is distinct from cur.regions then perform private.log_team('rôle ou régions', trim(name_), cur.role || ' -> ' || role_); end if;
end $$;

-- Suspendre coupe l'accès aux données tout de suite, même si la personne est connectée. Ses fiches restent.
create or replace function public.team_suspend(user_ uuid, on_ boolean) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  who public.members;
begin
  select * into who from public.members where user_id = user_;
  if user_ = auth.uid() then raise exception 'Vous ne pouvez pas suspendre votre propre accès.'; end if;
  if who.user_id is null or not (private.is_admin(auth.uid()) or (private.has_right(auth.uid(), 'retirer') and private.under_me(who))) then
    raise exception 'Vos droits ne permettent pas de suspendre cette personne.' using errcode = '42501';
  end if;
  if private.guarded(auth.uid(), user_) then raise exception 'Seul le super-admin peut suspendre un administrateur.' using errcode = '42501'; end if;
  update public.members set suspended = case when on_ then coalesce(suspended, now()) end where user_id = user_;
  if on_ then delete from public.push_subs where user_id = user_; end if;
  perform private.log_team(case when on_ then 'suspension' else 'accès rétabli' end, who.name);
end $$;

create or replace function public.team_reset(user_ uuid) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  who public.members;
  new_id uuid;
begin
  if not private.is_admin(auth.uid()) then raise exception 'Réservé aux administrateurs.' using errcode = '42501'; end if;
  select * into who from public.members where user_id = user_;
  if who.user_id is null then raise exception 'Utilisateur introuvable.'; end if;
  -- Sans cette règle, un administrateur pourrait choisir le mot de passe du responsable et prendre sa place.
  if private.guarded(auth.uid(), user_) then raise exception 'Seul le super-admin peut changer le mot de passe d''un administrateur.' using errcode = '42501'; end if;
  delete from private.invites where kind = 'reset' and user_id = user_;
  insert into private.invites (kind, user_id, email, name, role, inviter, inviter_name, expires)
  values ('reset', user_, (select email from auth.users where id = user_), who.name, who.role, auth.uid(), (select name from public.members where user_id = auth.uid()), now())
  returning id into new_id;
  perform private.log_team('lien mot de passe', who.name);
  return private.new_link(new_id);
end $$;

-- Appelée par la fonction « equipe » avec la session de l'administrateur, juste avant de supprimer le compte.
create or replace function public.team_delete_check(user_ uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  who public.members;
begin
  if not private.is_admin(auth.uid()) then raise exception 'Réservé aux administrateurs.' using errcode = '42501'; end if;
  if user_ = auth.uid() then raise exception 'Vous ne pouvez pas supprimer votre propre compte.'; end if;
  select * into who from public.members where user_id = user_;
  if who.user_id is null then raise exception 'Utilisateur introuvable.'; end if;
  if private.guarded(auth.uid(), user_) then raise exception 'Seul le super-admin peut supprimer un compte administrateur.' using errcode = '42501'; end if;
  perform private.log_team('suppression du compte', who.name, who.role);
end $$;

-- Transmettre le rôle de responsable à un autre administrateur : seulement par le responsable lui-même.
create or replace function public.team_give_lead(user_ uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  who public.members;
begin
  perform 1 from public.members where user_id = auth.uid() and lead for update;
  if not found then raise exception 'Seul le super-admin peut transmettre ce rôle.' using errcode = '42501'; end if;
  select * into who from public.members where user_id = user_ and user_id <> auth.uid() for update;
  if who.user_id is null or who.role <> 'admin' or who.suspended is not null then raise exception 'Choisissez un administrateur actif.'; end if;
  update public.members set lead = false where user_id = auth.uid();
  update public.members set lead = true where user_id = user_;
  perform private.log_team('responsable', who.name);
end $$;

create or replace function public.team_rights() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.is_admin(auth.uid()) then raise exception 'Réservé aux administrateurs.' using errcode = '42501'; end if;
  return (select jsonb_object_agg(role, to_jsonb(rights)) from private.roles);
end $$;

create or replace function public.team_set_rights(gestionnaire text[], equipier text[]) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  known text[] := '{signaler,siens,tache,controle,etat,sentiers,ouvrages,fermetures,projets,dessins,suppr,secteurs,valider,chasse,rapport,export,import,inviter,retirer}';
begin
  if not private.is_admin(auth.uid()) then raise exception 'Réservé aux administrateurs.' using errcode = '42501'; end if;
  if gestionnaire is null or equipier is null or not gestionnaire <@ known or not equipier <@ known or equipier && '{inviter,retirer}'::text[] then raise exception 'Droit inconnu.'; end if;
  if not equipier <@ gestionnaire then raise exception 'Un gestionnaire a au moins les droits d''un équipier.'; end if;
  update private.roles r set rights = team_set_rights.gestionnaire where r.role = 'gestionnaire';
  update private.roles r set rights = team_set_rights.equipier where r.role = 'equipier';
  perform private.log_team('droits des rôles', null, 'gestionnaire : ' || array_to_string(gestionnaire, ', ') || ' ; équipier : ' || array_to_string(equipier, ', '));
end $$;

-- Utilisées par la fonction « equipe » seulement (clé secrète) : la personne ouvre son lien et choisit son mot de passe.
-- Un lien ne marche plus si la personne qui l'a créé n'en a plus le droit.
create or replace function private.invite_ok(i private.invites) returns boolean
language sql stable security definer set search_path = ''
as $$
  select i.id is not null and i.expires > now() and case i.kind
    when 'invite' then private.check_grant(i.inviter, i.role, i.regions) is null
      and not exists (select 1 from auth.users u join public.members m on m.user_id = u.id where lower(u.email) = i.email) -- jamais un compte déjà membre
    else private.is_admin(i.inviter) and not private.guarded(i.inviter, i.user_id) and exists (select 1 from public.members m where m.user_id = i.user_id) end
$$;
create or replace function public.invite_peek(hash_ text) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('kind', i.kind, 'email', i.email, 'name', i.name, 'by', i.inviter_name)
  from private.invites i where i.hash = hash_ and private.invite_ok(i)
$$;
create or replace function public.invite_claim(hash_ text) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  i private.invites;
begin
  select * into i from private.invites x where x.hash = hash_ for update;
  if not private.invite_ok(i) or i.claimed > now() - interval '1 minute' then return null; end if;
  update private.invites set claimed = now() where id = i.id;
  return jsonb_build_object('id', i.id, 'kind', i.kind, 'email', i.email,
    'user_id', coalesce(i.user_id, (select u.id from auth.users u where lower(u.email) = i.email limit 1)));
end $$;
create or replace function public.invite_release(id_ uuid) returns void
language sql volatile security definer set search_path = ''
as $$ update private.invites set claimed = null where id = id_ $$;
create or replace function public.invite_done(id_ uuid, user_ uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  i private.invites;
begin
  select * into i from private.invites where id = id_ and claimed is not null for update;
  if i.id is null then raise exception 'Invitation introuvable.'; end if;
  if i.kind = 'invite' then
    insert into public.members (user_id, name, role, regions, added_by, added_by_name) values (user_, i.name, i.role, i.regions, i.inviter, i.inviter_name);
    perform private.log_team('compte créé', i.name, i.role, i.inviter);
  else
    perform private.log_team('nouveau mot de passe', i.name, null, user_);
    begin -- les appareils encore connectés avec l'ancien mot de passe devront se reconnecter
      delete from auth.sessions where user_id = user_;
    exception when others then null;
    end;
  end if;
  delete from private.invites where id = i.id;
end $$;

revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_member(), private.photo_hidden(text) to authenticated;
revoke all on function public.my_access(), public.team_invite(text, text, text, text[]), public.team_invite_again(uuid), public.team_invite_cancel(uuid),
  public.team_list(), public.team_update(uuid, text, text, text[]), public.team_suspend(uuid, boolean), public.team_reset(uuid),
  public.team_delete_check(uuid), public.team_give_lead(uuid), public.team_rights(), public.team_set_rights(text[], text[]) from public, anon;
grant execute on function public.my_access(), public.team_invite(text, text, text, text[]), public.team_invite_again(uuid), public.team_invite_cancel(uuid),
  public.team_list(), public.team_update(uuid, text, text, text[]), public.team_suspend(uuid, boolean), public.team_reset(uuid),
  public.team_delete_check(uuid), public.team_give_lead(uuid), public.team_rights(), public.team_set_rights(text[], text[]) to authenticated;
revoke all on function public.invite_peek(text), public.invite_claim(text), public.invite_release(uuid), public.invite_done(uuid, uuid) from public, anon, authenticated;
grant execute on function public.invite_peek(text), public.invite_claim(text), public.invite_release(uuid), public.invite_done(uuid, uuid) to service_role;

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

-- ---------- Signalements du public : table ----------
-- Un visiteur sans compte signale un problème depuis la carte publique (carte/signaler.js). Rien n'arrive dans les fiches
-- de l'équipe avant l'accord d'un gestionnaire de la région ou d'un administrateur (fonctions plus bas).
do $$ begin
  -- Première installation : les gestionnaires reçoivent le droit de valider, même si leurs droits ont déjà été réglés dans l'app.
  if to_regclass('private.reports') is null then
    update private.roles set rights = rights || '{valider}'::text[] where role = 'gestionnaire' and not 'valider' = any (rights);
  end if;
end $$;
create table if not exists private.reports (
  id       text primary key,                  -- tiré au hasard par le téléphone : un envoi répété ne crée pas de doublon
  phone    text not null,                     -- empreinte du numéro tiré au hasard pour ce téléphone, jamais le numéro lui-même
  made     timestamptz not null,              -- moment où la personne a marqué le problème
  sent     timestamptz not null default now(),
  lat      double precision not null,
  lng      double precision not null,
  acc      integer,                           -- précision annoncée par le téléphone, en mètres
  category text not null,
  note     text not null default '',
  photo    bytea,
  trail    text not null,                     -- sentier public le plus proche
  state    text not null default 'wait' check (state in ('wait', 'ok', 'no')),
  point    text,                              -- problème créé ou rejoint
  reason   text not null default '',          -- motif du refus, montré à la personne
  decided  timestamptz,
  by       uuid references auth.users (id) on delete set null
);
create index if not exists reports_phone on private.reports (phone, sent);
create index if not exists reports_state on private.reports (state, sent);
alter table private.reports enable row level security;
-- Interrupteur des administrateurs : reçoit-on les signalements du public ? Le bouton n'apparaît que si « open » est vrai.
create table if not exists private.report_gate (
  one  boolean primary key default true check (one),
  open boolean not null default true
);
insert into private.report_gate (one) values (true) on conflict do nothing;
alter table private.report_gate enable row level security;
revoke all on private.reports, private.report_gate from public, anon, authenticated;

-- ---------- Chasse aux trésors : tables ----------
-- Hors des fiches (records) : les positions et les codes ne doivent jamais arriver sur un téléphone avant l'heure.
-- La page publique ne lit que public_hunts, l'équipe que hunts_list (fonctions plus bas).
do $$ begin
  -- Première installation : les gestionnaires reçoivent le droit, même si leurs droits ont déjà été réglés dans l'app.
  if to_regclass('private.hunts') is null then
    update private.roles set rights = rights || '{chasse}'::text[] where role = 'gestionnaire' and not 'chasse' = any (rights);
  end if;
end $$;
create table if not exists private.hunts (
  id        text primary key check (id ~ '^[A-Za-z0-9_-]{8,60}$'),
  name      text not null,
  region    text not null,                    -- région ou secteur de la chasse
  mode      text not null default 'objet' check (mode in ('objet', 'code')), -- objet : on marque sa trouvaille. code : on scanne le QR code de l'étiquette, ou on tape son code
  start     timestamptz not null,
  stop      timestamptz not null check (stop > start),
  tell      timestamptz not null,             -- annoncée au public à partir de ce moment
  per_phone integer check (per_phone between 1 and 200), -- vide : sans limite
  place     text not null default '',         -- où retirer le lot (formule avec code)
  shown     boolean not null default false,   -- interrupteur « Montrer la chasse au public »
  created   timestamptz not null default now(),
  by        uuid references auth.users (id) on delete set null
);
create table if not exists private.treasures (
  id       text primary key check (id ~ '^[A-Za-z0-9_-]{8,60}$'),
  hunt     text not null references private.hunts (id) on delete cascade,
  n        integer not null,
  lat      double precision,                  -- vide : cadeau préparé, pas encore placé sur le terrain
  lng      double precision,
  hint     text not null default '',          -- indice, public
  note     text not null default '',          -- note de l'équipe, jamais publique
  code     text not null,                     -- jamais public
  lot      text not null,                     -- donné à la personne qui a trouvé, avec la formule à code
  found_at timestamptz,
  phone    text,                              -- empreinte du numéro tiré au hasard par le téléphone ; vide si l'équipe l'a marqué
  given    boolean not null default false,    -- lot remis
  unique (hunt, n), unique (hunt, code), unique (hunt, lot)
);
alter table private.treasures alter column lat drop not null, alter column lng drop not null;
create table if not exists private.treasure_tries ( -- codes faux
  treasure text not null references private.treasures (id) on delete cascade,
  phone    text not null,
  at       timestamptz not null default now()
);
create index if not exists treasure_tries_at on private.treasure_tries (treasure, at);
create index if not exists treasure_tries_phone on private.treasure_tries (phone, at);
alter table private.hunts enable row level security;
alter table private.treasures enable row level security;
alter table private.treasure_tries enable row level security;
revoke all on private.hunts, private.treasures, private.treasure_tries from public, anon, authenticated;

-- ---------- Carte publique ----------
-- Ce que tout le monde peut voir sans compte (page « carte/ »). Un sentier n'y est que si un gestionnaire ou un
-- administrateur l'a rendu visible (data.public), s'il n'est ni privé ni supprimé, et s'il est rangé dans une région.
-- Le contenu est préparé d'avance, une fois par envoi : une visite ne lit qu'une seule ligne.
-- La liste ci-dessous est écrite champ par champ. Ne jamais y mettre une fiche entière : notes, photos, titres,
-- contacts, noms de l'équipe et fiches privées n'y figurent pas.
create table if not exists private.public_map (
  one   boolean primary key default true check (one),
  data  jsonb,
  v     text,                              -- empreinte du contenu : l'app ne retélécharge que s'il a changé
  dirty boolean not null default true,     -- une fiche a changé depuis la dernière préparation
  at    timestamptz not null default now()
);
insert into private.public_map (one) values (true) on conflict do nothing;
alter table private.public_map enable row level security;
revoke all on private.public_map from public, anon, authenticated;

-- Un tracé en [latitude, longitude], sans rien d'autre (une altitude ou une heure d'un ancien import serait retirée).
create or replace function private.plain_path(c jsonb) returns jsonb
language sql immutable set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_array(x.p -> 0, x.p -> 1) order by x.n), '[]')
  from jsonb_array_elements(case when jsonb_typeof(c) = 'array' then c else '[]' end) with ordinality x (p, n)
  where jsonb_typeof(x.p -> 0) = 'number' and jsonb_typeof(x.p -> 1) = 'number'
$$;
-- Un code court de l'app, ou rien : jamais un texte libre.
create or replace function private.plain_code(v text) returns text
language sql immutable set search_path = ''
as $$ select case when v ~ '^[A-Za-z0-9_]{1,20}$' then v end $$;
-- Une liste d'identifiants, vide si la valeur n'en est pas une.
create or replace function private.ids(v jsonb) returns text[]
language sql immutable set search_path = ''
as $$ select coalesce(array_agg(x), '{}') from jsonb_array_elements_text(case when jsonb_typeof(v) = 'array' then v else '[]' end) x $$;

create or replace function private.build_public_map() returns jsonb
language sql stable security definer set search_path = ''
as $$
  with t as materialized (
    select r.id, r.data, r.data ->> 'regionId' as region, private.top_region(r.data ->> 'regionId') as top, private.plain_path(r.data -> 'coords') as line
    from public.records r
    where r.store = 'trails' and not r.deleted and not r.private and r.data -> 'public' = 'true'::jsonb and coalesce(r.data ->> 'private', '') <> 'true'
  ), trail as materialized (
    select t.*, b.* from t cross join lateral (
      select min((c -> 0)::double precision) as s, max((c -> 0)::double precision) as n, min((c -> 1)::double precision) as w, max((c -> 1)::double precision) as e
      from jsonb_array_elements(t.line) c) b
    where t.top is not null and jsonb_array_length(t.line) >= 2
  ), region as materialized (
    select r.id, r.data from public.records r
    where r.store = 'regions' and not r.deleted and r.id in (select region from trail union select top from trail)
  ), closure as materialized (
    select c.data, z.line as zone,
      (select coalesce(jsonb_agg(trail.id order by trail.id), '[]') from trail where trail.id = any (private.ids(c.data -> 'trailIds'))) as trails,
      (select coalesce(jsonb_agg(region.id order by region.id), '[]') from region where region.id = any (private.ids(c.data -> 'regionIds'))) as regions
    from public.records c
    left join lateral (
      select private.plain_path(s.data -> 'coords') as line from public.records s
      where s.store = 'shapes' and s.id = c.data ->> 'zoneId' and not s.deleted and not s.private and s.data ->> 'kind' = 'zone'
        -- la zone touche la zone d'un sentier public
        and exists (select 1 from trail, lateral (
          select min((p -> 0)::double precision) as s, max((p -> 0)::double precision) as n, min((p -> 1)::double precision) as w, max((p -> 1)::double precision) as e
          from jsonb_array_elements(private.plain_path(s.data -> 'coords')) p) b
          where b.s <= trail.n and b.n >= trail.s and b.w <= trail.e and b.e >= trail.w)
    ) z on true
    where c.store = 'closures' and not c.deleted and not c.private and c.data ->> 'from' ~ '^\d{4}-\d\d-\d\d$'
      -- les fermetures terminées ne sont plus montrées
      and coalesce(nullif(c.data ->> 'to', ''), c.data ->> 'from') >= ((now() at time zone 'Europe/Brussels')::date - 1)::text
  )
  select jsonb_build_object(
    'reports', (select open from private.report_gate), -- la page montre le bouton « Marquer un problème ici »
    'hunt', exists (select 1 from private.hunts where shown and stop > now() - interval '1 day'), -- la page demande alors les chasses (public_hunts)
    'trails', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', id, 'name', left(data ->> 'name', 120), 'coords', line, 'regionId', region,
        'difficulty', private.plain_code(data ->> 'difficulty'), 'type', private.plain_code(data ->> 'type'),
        'status', private.plain_code(data ->> 'status'), 'direction', private.plain_code(data ->> 'direction'),
        'tech', private.plain_code(data ->> 'tech'), 'phys', private.plain_code(data ->> 'phys'),
        'practices', (select jsonb_agg(x) from unnest(private.ids(data -> 'practices')) x where private.plain_code(x) is not null),
        'profile', case when jsonb_typeof(data -> 'profile' -> 'e') = 'array' then jsonb_build_object('k', data -> 'profile' -> 'k', 'e', data -> 'profile' -> 'e',
          'lo', data -> 'profile' -> 'lo', 'hi', data -> 'profile' -> 'hi', 'up', data -> 'profile' -> 'up', 'down', data -> 'profile' -> 'down') end
      )) order by id), '[]') from trail),
    'regions', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', id, 'name', left(data ->> 'name', 120), 'parentId', nullif(data ->> 'parentId', ''),
        -- le contour n'est donné que pour un lieu fermé en entier
        'outline', case when exists (select 1 from closure where closure.regions ? region.id or closure.regions ? (region.data ->> 'parentId')) then private.plain_path(data -> 'outline') end
      )) order by id), '[]') from region),
    'closures', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'from', data ->> 'from', 'to', case when data ->> 'to' ~ '^\d{4}-\d\d-\d\d$' then data ->> 'to' end,
        'fromTime', case when data ->> 'fromTime' ~ '^\d\d:\d\d$' then data ->> 'fromTime' end,
        'toTime', case when data ->> 'toTime' ~ '^\d\d:\d\d$' then data ->> 'toTime' end,
        'reason', private.plain_code(data ->> 'reason'), 'trails', trails, 'regions', regions, 'zone', zone
      )) order by data ->> 'from', trails::text, regions::text, zone::text), '[]') from closure
      where jsonb_array_length(trails) > 0 or jsonb_array_length(regions) > 0 or zone is not null),
    -- Problèmes encore ouverts sur un sentier public : la catégorie et l'endroit, rien d'autre.
    'problems', (select coalesce(jsonb_agg(jsonb_build_object('trailId', p.data ->> 'trailId', 'lat', p.data -> 'lat', 'lng', p.data -> 'lng',
        'category', case when p.data ->> 'category' in ('Arbre tombé', 'Érosion', 'Eau / drainage', 'Boue', 'Balisage / panneau', 'Passerelle / structure', 'Végétation', 'Déchets')
          then p.data ->> 'category' else 'Autre' end) order by p.id), '[]')
      from public.records p
      where p.store = 'points' and not p.deleted and not p.private and p.data ->> 'type' = 'probleme' and coalesce(p.data ->> 'status', '') <> 'termine'
        and p.data ->> 'trailId' in (select id from trail) and jsonb_typeof(p.data -> 'lat') = 'number' and jsonb_typeof(p.data -> 'lng') = 'number'),
    -- Parkings liés à un sentier public, ou à moins de 2 km de l'un d'eux.
    'parkings', (select coalesce(jsonb_agg(jsonb_build_object('name', left(coalesce(k.data ->> 'name', ''), 120), 'lat', k.data -> 'lat', 'lng', k.data -> 'lng') order by k.id), '[]')
      from public.records k
      where k.store = 'structures' and not k.deleted and not k.private and k.data ->> 'kind' = 'parking'
        and case when jsonb_typeof(k.data -> 'lat') = 'number' and jsonb_typeof(k.data -> 'lng') = 'number' then
          k.data ->> 'trailId' in (select id from trail)
          or exists (select 1 from private.trail_geo g where g.id in (select id from trail)
            and (point((k.data -> 'lng')::double precision * g.k, (k.data -> 'lat')::double precision) <-> g.line) * 111194.93 < 2000)
        else false end)
  )
$$;

-- Une fiche a changé : la carte publique est à refaire. Elle l'est à la fin de l'envoi, une seule fois.
create or replace function private.mark_public_map() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update private.public_map set dirty = true where not dirty;
  return null;
end $$;
drop trigger if exists mark_public_map on public.records;
create trigger mark_public_map after insert or update on public.records
for each row when (new.store in ('trails', 'closures', 'regions', 'structures', 'points', 'shapes')) execute function private.mark_public_map();
drop trigger if exists mark_public_map_del on public.records;
create trigger mark_public_map_del after delete on public.records
for each row execute function private.mark_public_map();

create or replace function private.refresh_public_map() returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  d jsonb;
begin
  if not exists (select 1 from private.public_map where dirty) then return; end if;
  d := private.build_public_map();
  update private.public_map set data = d, v = md5(d::text), dirty = false, at = now() where dirty; -- « where » exigé par Supabase
exception when others then -- jamais d'envoi de l'équipe bloqué par la carte publique : elle reste marquée à refaire
  raise warning 'Carte publique non préparée : %', sqlerrm;
end $$;

-- Lue sans compte par la page publique. known : empreinte déjà connue, pour ne renvoyer le contenu que s'il a changé.
-- Si la dernière préparation n'est plus à jour (changement fait dans SQL Editor), le contenu est refait à la volée :
-- un sentier retiré du public n'y reste jamais.
create or replace function public.public_map(known text default null) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  h text;
  d jsonb;
begin
  select v into h from private.public_map where not dirty;
  if h is null then
    d := private.build_public_map();
    h := md5(d::text);
  end if;
  if known = h then return jsonb_build_object('v', h, 'same', true); end if;
  if d is null then select data into d from private.public_map; end if;
  return jsonb_build_object('v', h, 'map', d);
end $$;
revoke all on function private.plain_path(jsonb), private.plain_code(text), private.ids(jsonb), private.build_public_map(),
  private.mark_public_map(), private.refresh_public_map() from public, anon, authenticated;
revoke all on function public.public_map(text) from public;
grant execute on function public.public_map(text) to anon, authenticated;
update private.public_map set dirty = true where not dirty; -- la préparation a pu changer avec cette version
select private.refresh_public_map();

-- ---------- Pause des envois ----------
-- Pendant une maintenance, le responsable met les envois en pause jusqu'à une date et une heure données (Réglages › Maintenance).
-- Sans début, la pause commence tout de suite. Avec un début, elle commence seule à ce moment-là.
-- Les autres continuent de lire et de travailler : leurs changements restent sur leur appareil et partent ensuite.
-- La personne qui a lancé la pause n'est pas arrêtée : elle peut faire ses essais. Rien à faire à la fin : l'heure suffit.
drop function if exists public.set_pause(timestamptz, text); -- avant la 0.69 : sans date de début
create or replace function public.set_pause(until_ timestamptz default null, message_ text default null, start_ timestamptz default null) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  begins timestamptz := greatest(coalesce(start_, now()), now());
begin
  if not private.is_lead(auth.uid()) then
    raise exception 'Réservé au super-admin.' using errcode = '42501';
  end if;
  if begins > now() + interval '60 days' then
    raise exception 'Le début doit être dans les 60 jours.';
  end if;
  if until_ <= begins then
    raise exception 'La fin doit être après le début et dans le futur.';
  end if;
  if until_ > begins + interval '7 days' then
    raise exception 'Une maintenance dure 7 jours au plus.';
  end if;
  delete from private.pause where one; -- Supabase refuse, depuis l'app, un « delete » sans « where »
  if until_ is not null then
    insert into private.pause (starts, until, message, by, by_name)
    values (begins, until_, left(coalesce(message_, ''), 200), auth.uid(), (select name from public.members where user_id = auth.uid()));
  end if;
end $$;
revoke all on function public.set_pause(timestamptz, text, timestamptz) from public, anon;
grant execute on function public.set_pause(timestamptz, text, timestamptz) to authenticated;

-- ---------- Signalements du public : fonctions ----------
-- Pause en cours : un signalement attend sur le téléphone, une décision attend la fin.
create or replace function private.paused() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from private.pause p where p.starts <= now() and p.until > now()) $$;

-- Sentier public le plus proche, et sa distance en mètres.
create or replace function private.near_public(lat double precision, lng double precision, out trail text, out far double precision)
language sql stable security definer set search_path = ''
as $$
  select g.id, (point(near_public.lng * g.k, near_public.lat) <-> g.line) * 111194.93
  from private.trail_geo g join public.records t on t.store = 'trails' and t.id = g.id
  where not t.deleted and not t.private and t.data -> 'public' = 'true'::jsonb and coalesce(t.data ->> 'private', '') <> 'true'
    and private.top_region(t.data ->> 'regionId') is not null
  order by 2 limit 1
$$;

-- À décider : en attente, ou accepté depuis plus d'un jour sans que le problème soit jamais arrivé (téléphone perdu, app effacée).
create or replace function private.report_open(r private.reports) returns boolean
language sql stable security definer set search_path = ''
as $$
  select r.state = 'wait' or (r.state = 'ok' and r.decided < now() - interval '1 day'
    and not exists (select 1 from public.records p where p.store = 'points' and p.id = r.point))
$$;

-- Cette personne décide-t-elle pour ce sentier ? Les administrateurs : partout, même si le sentier n'a plus de région.
create or replace function private.may_judge(who uuid, trail_ text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.has_right(who, 'valider') and (private.is_admin(who) or exists (
    select 1 from public.members m join public.records t on t.store = 'trails' and t.id = trail_ and not t.deleted and not t.private
    where m.user_id = who and private.top_region(t.data ->> 'regionId') = any (m.regions)))
$$;

-- Ce qui n'a plus à être gardé. Refusé : 30 jours. Sans réponse : 90 jours. Accepté : un an, sans la photo ni le texte,
-- qui sont déjà dans la fiche du problème.
create or replace function private.clean_reports() returns void
language sql volatile security definer set search_path = ''
as $$
  delete from private.reports r where (r.state = 'no' and r.decided < now() - interval '30 days')
    or (r.state = 'wait' and r.sent < now() - interval '90 days') or (r.state = 'ok' and r.decided < now() - interval '365 days');
  update private.reports r set photo = null, note = '' where r.state = 'ok' and (r.photo is not null or r.note <> '')
    and exists (select 1 from public.records p where p.store = 'points' and p.id = r.point);
$$;

-- Envoi, sans compte. Réponse : { ok } ou { error }.
-- closed : signalements coupés. pause : maintenance. limit : 10 par téléphone en 24 heures. busy : trop de signalements en attente.
-- far : à plus de 300 m d'un sentier public. bad : contenu inutilisable.
create or replace function public.send_report(report jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  rid   text := report ->> 'id';
  key_  text := report ->> 'phone';
  uuid_ constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  ms    double precision;
  la    double precision;
  lo    double precision;
  near  record;
  pic   text := report ->> 'photo';
  img   bytea;
begin
  if not (select open from private.report_gate) then return jsonb_build_object('error', 'closed'); end if;
  if private.paused() then return jsonb_build_object('error', 'pause'); end if;
  if coalesce(rid, '') !~ uuid_ or coalesce(key_, '') !~ uuid_ or jsonb_typeof(report -> 'lat') is distinct from 'number'
    or jsonb_typeof(report -> 'lng') is distinct from 'number' or jsonb_typeof(report -> 'made') is distinct from 'number' then
    return jsonb_build_object('error', 'bad');
  end if;
  la := (report ->> 'lat')::double precision; lo := (report ->> 'lng')::double precision; ms := (report ->> 'made')::double precision;
  if abs(la) > 90 or abs(lo) > 180 then return jsonb_build_object('error', 'bad'); end if;
  key_ := encode(sha256(convert_to(key_, 'UTF8')), 'hex');
  perform pg_advisory_xact_lock(hashtextextended('report' || key_, 0)); -- deux envois du même téléphone passent l'un après l'autre
  -- Déjà reçu : la réponse s'était perdue en route.
  if exists (select 1 from private.reports r where r.id = rid) then
    return case when exists (select 1 from private.reports r where r.id = rid and r.phone = key_) then jsonb_build_object('ok', true) else jsonb_build_object('error', 'bad') end;
  end if;
  perform private.clean_reports();
  if (select count(*) from private.reports r where r.phone = key_ and r.sent > now() - interval '24 hours') >= 10 then return jsonb_build_object('error', 'limit'); end if;
  if (select count(*) from private.reports r where r.state = 'wait') >= 1500 then return jsonb_build_object('error', 'busy'); end if;
  select * into near from private.near_public(la, lo);
  if near.far is null or near.far > 300 then return jsonb_build_object('error', 'far'); end if;
  -- Photo : JPEG seulement, 350 ko au plus. Trop de photos en attente : le signalement passe sans la sienne.
  if pic like '/9j/%' and length(pic) <= 480000 and (select count(*) from private.reports r where r.photo is not null) < 300 then
    begin
      img := decode(pic, 'base64');
    exception when others then img := null;
    end;
  end if;
  insert into private.reports (id, phone, made, lat, lng, acc, category, note, photo, trail)
  values (rid, key_, case when ms between extract(epoch from now() - interval '30 days') * 1000 and extract(epoch from now()) * 1000 then to_timestamp(ms / 1000) else now() end,
    round(la::numeric, 6), round(lo::numeric, 6),
    case when jsonb_typeof(report -> 'acc') = 'number' then least(greatest((report ->> 'acc')::double precision, 0), 5000)::integer end,
    case when report ->> 'category' in ('Arbre tombé', 'Érosion', 'Eau / drainage', 'Boue', 'Balisage / panneau', 'Passerelle / structure', 'Végétation', 'Déchets') then report ->> 'category' else 'Autre' end,
    left(trim(regexp_replace(coalesce(report ->> 'note', ''), '[[:cntrl:]]+', ' ', 'g')), 200), img, near.trail);
  return jsonb_build_object('ok', true);
end $$;

-- Ce que deviennent les signalements d'un téléphone. Il faut connaître son numéro, que seul ce téléphone possède.
-- wait : à valider. ok : accepté. fixed : réparé. closed : retiré par l'équipe. no : refusé, avec son motif.
create or replace function public.report_status(phone_ text) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'reason', x.reason, 'state', case
      when x.state <> 'ok' or p.id is null then x.state
      when p.data ->> 'status' = 'termine' then 'fixed' when p.deleted then 'closed' else 'ok' end)), '[]')
  from (select * from private.reports r where r.phone = encode(sha256(convert_to(phone_, 'UTF8')), 'hex') order by r.sent desc limit 100) x
  left join public.records p on p.store = 'points' and p.id = x.point
$$;

-- Liste d'attente d'un gestionnaire (ses régions) ou d'un administrateur. Vide si la personne n'a pas le droit de valider.
-- same : signe commun aux signalements d'un même téléphone. ok et no : ce qui a déjà été décidé pour ce téléphone.
create or replace function public.reports_waiting() returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
begin
  if not private.has_right(auth.uid(), 'valider') then return null; end if;
  perform private.clean_reports();
  return jsonb_build_object('open', (select open from private.report_gate), 'list', (
    select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'made', floor(extract(epoch from x.made) * 1000), 'lat', x.lat, 'lng', x.lng, 'acc', x.acc,
      'category', x.category, 'note', x.note, 'trail', x.trail, 'photo', x.photo is not null, 'same', left(x.phone, 8),
      'ok', (select count(*) from private.reports o where o.phone = x.phone and o.state = 'ok'),
      'no', (select count(*) from private.reports o where o.phone = x.phone and o.state = 'no')) order by x.made desc), '[]')
    from (select * from private.reports r where private.report_open(r) and private.may_judge(auth.uid(), r.trail) order by r.made desc limit 300) x));
end $$;

create or replace function public.report_photo(id_ text) returns text
language sql stable security definer set search_path = ''
as $$
  select replace(encode(r.photo, 'base64'), E'\n', '') from private.reports r
  where r.id = id_ and private.report_open(r) and private.may_judge(auth.uid(), r.trail)
$$;

-- Décision. ok : le problème « point_ » est créé par l'app, ou existe déjà (même endroit). no : refusé, avec un motif court.
-- Rend le nombre de signalements décidés : 0 si quelqu'un d'autre est passé avant.
create or replace function public.report_decide(ids text[], action text, point_ text default null, reason_ text default null) returns integer
language plpgsql volatile security definer set search_path = ''
as $$
declare
  n integer;
begin
  if not private.has_right(auth.uid(), 'valider') then raise exception 'Vos droits ne permettent pas de valider.' using errcode = '42501'; end if;
  if private.paused() then raise exception 'Maintenance en cours : réessayez après.'; end if;
  if action = 'ok' then
    if coalesce(point_, '') !~ '^[A-Za-z0-9_:.-]{1,100}$' then raise exception 'Problème inconnu.'; end if;
    if exists (select 1 from public.records p where p.store = 'points' and p.id = point_ and (p.deleted or p.private)) then raise exception 'Ce problème n''existe plus.'; end if;
  elsif action is distinct from 'no' then raise exception 'Décision inconnue.';
  end if;
  update private.reports r set state = action, decided = now(), by = auth.uid(),
    point = case when action = 'ok' then point_ end,
    reason = case when action = 'no' then left(trim(coalesce(reason_, '')), 120) else '' end,
    photo = case when action = 'ok' then r.photo end, note = case when action = 'ok' then r.note else '' end
  where r.id = any (ids) and private.report_open(r) and private.may_judge(auth.uid(), r.trail);
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.set_reports_open(on_ boolean) returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  if not private.is_admin(auth.uid()) then raise exception 'Réservé aux administrateurs.' using errcode = '42501'; end if;
  update private.report_gate set open = coalesce(on_, false) where one;
  update private.public_map set dirty = true where not dirty;
  perform private.refresh_public_map();
end $$;

revoke all on function private.paused(), private.near_public(double precision, double precision), private.report_open(private.reports),
  private.may_judge(uuid, text), private.clean_reports() from public, anon, authenticated;
revoke all on function public.send_report(jsonb), public.report_status(text) from public;
grant execute on function public.send_report(jsonb), public.report_status(text) to anon, authenticated;
revoke all on function public.reports_waiting(), public.report_photo(text), public.report_decide(text[], text, text, text), public.set_reports_open(boolean) from public, anon;
grant execute on function public.reports_waiting(), public.report_photo(text), public.report_decide(text[], text, text, text), public.set_reports_open(boolean) to authenticated;

-- ---------- Chasse aux trésors : fonctions ----------
-- Code d'étiquette : 5 signes, sans ceux qui se confondent (0 O, 1 I L).
create or replace function private.hunt_code() returns text
language sql volatile set search_path = ''
as $$
  select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + get_byte(x.b, i) % 31, 1), '')
  from (select sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8')) as b) x, generate_series(0, 4) i
$$;
-- Numéro de lot jamais utilisé dans cette chasse.
create or replace function private.hunt_lot(hunt_ text) returns text
language sql volatile security definer set search_path = ''
as $$
  select 'L-' || x.v from generate_series(100, 999) x (v)
  where not exists (select 1 from private.treasures t where t.hunt = hunt_ and t.lot = 'L-' || x.v) order by random() limit 1
$$;
create or replace function private.plain_text(v text, size integer) returns text
language sql immutable set search_path = ''
as $$ select left(trim(regexp_replace(coalesce(v, ''), '[[:cntrl:]]+', ' ', 'g')), size) $$;
create or replace function private.ms(t timestamptz) returns bigint
language sql immutable set search_path = ''
as $$ select floor(extract(epoch from t) * 1000)::bigint $$;

-- Cette personne organise-t-elle une chasse dans cette région ? Les administrateurs : partout.
create or replace function private.may_hunt(who uuid, region_ text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.has_right(who, 'chasse') and (private.is_admin(who) or exists (
    select 1 from public.members m where m.user_id = who and private.top_region(region_) = any (m.regions)))
$$;

-- Le lien entre un trésor et un téléphone est effacé 30 jours après la chasse, les codes faux après un jour.
create or replace function private.clean_hunts() returns void
language sql volatile security definer set search_path = ''
as $$
  update private.treasures t set phone = null from private.hunts h where h.id = t.hunt and t.phone is not null and h.stop < now() - interval '30 days';
  delete from private.treasure_tries x where x.at < now() - interval '1 day';
$$;

-- Lue sans compte par la page publique. Les trésors n'y sont que pendant la chasse ; ni code, ni lot, ni note, jamais.
-- Une chasse terminée reste annoncée jusqu'à la fin de la journée, trois heures au moins.
-- known : empreinte déjà connue, pour ne renvoyer la liste que si elle a changé. now : heure de la base, celle qui compte.
create or replace function public.public_hunts(known text default null) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  d jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'name', h.name, 'region', h.region, 'mode', h.mode,
      'start', private.ms(h.start), 'stop', private.ms(h.stop), 'perPhone', h.per_phone, 'place', h.place,
      'where', (select private.plain_text(r.data ->> 'name', 120) from public.records r where r.store = 'regions' and r.id = h.region and not r.deleted),
      'state', case when now() < h.start then 'soon' when now() <= h.stop then 'on' else 'over' end,
      'total', (select count(*) from private.treasures t where t.hunt = h.id and t.lat is not null),
      'found', (select count(*) from private.treasures t where t.hunt = h.id and t.lat is not null and t.found_at is not null),
      'treasures', case when now() between h.start and h.stop then (
        select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'n', t.n, 'lat', t.lat, 'lng', t.lng, 'hint', t.hint, 'found', t.found_at is not null) order by t.n), '[]')
        from private.treasures t where t.hunt = h.id and t.lat is not null) else '[]'::jsonb end) order by h.start, h.id), '[]') into d
  from private.hunts h
  where h.shown and h.tell <= now()
    and now() < greatest(h.stop + interval '3 hours', (date_trunc('day', h.stop at time zone 'Europe/Brussels') + interval '1 day') at time zone 'Europe/Brussels');
  return jsonb_build_object('v', md5(d::text), 'now', private.ms(now())) || case when known = md5(d::text) then '{"same": true}'::jsonb else jsonb_build_object('list', d) end;
end $$;

-- « Je l'ai trouvé », sans compte. Réponse : { ok, lot } ou { error }. Le premier envoi reçu gagne.
-- bad : contenu inutilisable. gone : trésor retiré, pas encore placé, ou chasse masquée. pause : maintenance. early, over : hors de la chasse.
-- taken : déjà trouvé. code : code faux (left : essais restants). wait : trop de codes faux. limit : nombre de trésors par personne atteint.
-- Trouvé sans réseau : accepté jusqu'à 30 minutes après la fin, si la personne l'a marqué avant la fin.
create or replace function public.find_treasure(find jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  key_  text := find ->> 'phone';
  t     private.treasures;
  h     private.hunts;
  made  timestamptz := now();
  wrong integer;
begin
  if coalesce(find ->> 'treasure', '') !~ '^[A-Za-z0-9_-]{8,60}$' or coalesce(key_, '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return jsonb_build_object('error', 'bad');
  end if;
  if private.paused() then return jsonb_build_object('error', 'pause'); end if;
  key_ := encode(sha256(convert_to(key_, 'UTF8')), 'hex');
  perform pg_advisory_xact_lock(hashtextextended('hunt' || key_, 0)); -- deux envois du même téléphone passent l'un après l'autre
  select * into t from private.treasures x where x.id = find ->> 'treasure';
  select * into h from private.hunts x where x.id = t.hunt and x.shown;
  if h.id is null or t.lat is null then return jsonb_build_object('error', 'gone'); end if;
  -- Déjà reçu : la réponse s'était perdue en route.
  if t.phone = key_ then return jsonb_build_object('ok', true, 'lot', case when h.mode = 'code' then t.lot end); end if;
  if now() < h.start then return jsonb_build_object('error', 'early'); end if;
  if now() > h.stop then
    if jsonb_typeof(find -> 'made') = 'number' and (find ->> 'made')::double precision between extract(epoch from h.start) * 1000 and extract(epoch from h.stop) * 1000 then
      made := to_timestamp((find ->> 'made')::double precision / 1000);
    end if;
    if made > h.stop or now() > h.stop + interval '30 minutes' then return jsonb_build_object('error', 'over'); end if;
  end if;
  if t.found_at is not null then return jsonb_build_object('error', 'taken'); end if;
  if h.per_phone is not null and (select count(*) from private.treasures x where x.hunt = h.id and x.phone = key_) >= h.per_phone then return jsonb_build_object('error', 'limit'); end if;
  if h.mode = 'code' then
    select count(*) into wrong from private.treasure_tries x where x.phone = key_ and x.at > now() - interval '10 minutes';
    if wrong >= 5 or (select count(*) from private.treasure_tries x where x.treasure = t.id and x.at > now() - interval '10 minutes') >= 2000 then
      return jsonb_build_object('error', 'wait');
    end if;
    if upper(regexp_replace(coalesce(find ->> 'code', ''), '[^A-Za-z0-9]', '', 'g')) <> t.code then
      perform private.clean_hunts();
      insert into private.treasure_tries (treasure, phone) values (t.id, key_);
      return jsonb_build_object('error', 'code', 'left', 4 - wrong);
    end if;
  end if;
  update private.treasures x set found_at = made, phone = key_, given = false where x.id = t.id and x.found_at is null;
  if not found then return jsonb_build_object('error', 'taken'); end if; -- quelqu'un d'autre, au même instant
  return jsonb_build_object('ok', true, 'lot', case when h.mode = 'code' then t.lot end);
end $$;

-- « Remettre en jeu » : la personne qui l'a marqué n'en veut pas et le remet à trouver. Formule sans code, avant la fin, tant que l'équipe n'a rien confirmé.
create or replace function public.undo_find(treasure_ text, phone_ text) returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
begin
  if private.paused() then return false; end if;
  update private.treasures t set found_at = null, phone = null from private.hunts h
  where h.id = t.hunt and h.mode = 'objet' and now() <= h.stop and t.id = treasure_ and not t.given and t.phone = encode(sha256(convert_to(phone_, 'UTF8')), 'hex');
  return found;
end $$;

-- ---------- Chasse aux trésors : équipe ----------
create or replace function private.hunt_gate(region_ text) returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if private.paused() then raise exception 'Maintenance en cours : réessayez après.'; end if;
  if not private.may_hunt(auth.uid(), region_) then raise exception 'Vos droits ne permettent pas d''organiser une chasse dans cette région.' using errcode = '42501'; end if;
end $$;
-- La page publique ne demande les chasses que si la carte lui dit qu'il y en a une.
create or replace function private.hunt_changed() returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  update private.public_map set dirty = true where not dirty;
  perform private.refresh_public_map();
end $$;

-- Chasses de ses régions, avec leurs trésors. Vide (null) si la personne n'a pas ce droit.
create or replace function public.hunts_list() returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
begin
  if not private.has_right(auth.uid(), 'chasse') then return null; end if;
  perform private.clean_hunts();
  return jsonb_build_object('now', private.ms(now()), 'list', (
    select coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'name', h.name, 'region', h.region, 'mode', h.mode, 'start', private.ms(h.start), 'stop', private.ms(h.stop),
      'tell', private.ms(h.tell), 'perPhone', h.per_phone, 'place', h.place, 'shown', h.shown, 'treasures', (
        select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'n', t.n, 'lat', t.lat, 'lng', t.lng, 'hint', t.hint, 'note', t.note, 'code', t.code, 'lot', t.lot,
          'found', private.ms(t.found_at), 'same', left(t.phone, 6), 'given', t.given) order by t.n), '[]')
        from private.treasures t where t.hunt = h.id)) order by h.start desc, h.id), '[]')
    from (select * from private.hunts x where private.may_hunt(auth.uid(), x.region) order by x.start desc limit 40) h));
end $$;

create or replace function public.hunt_save(h jsonb) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  old   private.hunts;
  begins timestamptz; ends timestamptz; tells timestamptz;
  title text := private.plain_text(h ->> 'name', 60);
  mode_ text := coalesce(h ->> 'mode', 'objet');
  on_   boolean := coalesce((h ->> 'shown')::boolean, false);
  max_  integer := (h ->> 'perPhone')::integer;
  other text;
begin
  perform private.hunt_gate(h ->> 'region');
  perform pg_advisory_xact_lock(hashtextextended('hunts', 0)); -- deux chasses au même endroit ne s'allument pas en même temps
  select * into old from private.hunts x where x.id = h ->> 'id';
  if old.id is not null then perform private.hunt_gate(old.region); end if;
  if private.top_region(h ->> 'region') is null then raise exception 'Cette région n''existe plus.'; end if;
  if title = '' then raise exception 'Donnez un nom à la chasse.'; end if;
  if mode_ not in ('objet', 'code') then raise exception 'Formule inconnue.'; end if;
  if max_ not between 1 and 200 then raise exception 'Le nombre de trésors par personne va de 1 à 200.'; end if;
  begins := to_timestamp((h ->> 'start')::double precision / 1000); ends := to_timestamp((h ->> 'stop')::double precision / 1000);
  if begins is null or ends is null or ends <= begins then raise exception 'La fin doit être après le début.'; end if;
  if ends > begins + interval '31 days' then raise exception 'Une chasse dure 31 jours au plus.'; end if;
  tells := least(coalesce(to_timestamp((h ->> 'tell')::double precision / 1000), begins), begins);
  if old.mode <> mode_ and exists (select 1 from private.treasures t where t.hunt = old.id and t.found_at is not null) then
    raise exception 'La formule ne change plus : un trésor a déjà été trouvé.';
  end if;
  if on_ then
    select x.name into other from private.hunts x
    where x.shown and x.id <> h ->> 'id' and x.start < ends and x.stop > begins
      and (x.region = h ->> 'region' or ((x.region = private.top_region(x.region) or h ->> 'region' = private.top_region(h ->> 'region'))
        and private.top_region(x.region) = private.top_region(h ->> 'region'))) limit 1;
    if other is not null then raise exception 'La chasse « % » a lieu au même endroit et au même moment.', other; end if;
  end if;
  insert into private.hunts as x (id, name, region, mode, start, stop, tell, per_phone, place, shown, by)
  values (h ->> 'id', title, h ->> 'region', mode_, begins, ends, tells, max_, private.plain_text(h ->> 'place', 80), on_, auth.uid())
  on conflict (id) do update set name = excluded.name, region = excluded.region, mode = excluded.mode, start = excluded.start, stop = excluded.stop,
    tell = excluded.tell, per_phone = excluded.per_phone, place = excluded.place, shown = excluded.shown;
  perform private.hunt_changed();
end $$;

create or replace function public.hunt_remove(id_ text) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  region_ text;
begin
  select x.region into region_ from private.hunts x where x.id = id_;
  if region_ is null then return; end if; -- déjà supprimée
  perform private.hunt_gate(region_);
  delete from private.hunts x where x.id = id_;
  perform private.hunt_changed();
end $$;

-- Pose ou modifie un trésor. L'identifiant vient de l'app : un envoi répété ne crée pas de doublon.
-- Sans position : un cadeau préparé à l'avance. Un trésor déjà placé garde alors sa place.
create or replace function public.treasure_save(t jsonb) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  hunt_   text := t ->> 'hunt';
  region_ text;
  la      double precision;
  lo      double precision;
  code_   text;
begin
  perform pg_advisory_xact_lock(hashtextextended('treasures' || coalesce(hunt_, ''), 0)); -- les numéros se suivent
  select x.region into region_ from private.hunts x where x.id = hunt_;
  if region_ is null then raise exception 'Cette chasse n''existe plus.'; end if;
  perform private.hunt_gate(region_);
  if exists (select 1 from private.treasures x where x.id = t ->> 'id' and x.hunt <> hunt_) then raise exception 'Ce trésor est dans une autre chasse.'; end if;
  if coalesce(jsonb_typeof(t -> 'lat'), 'null') <> 'null' or coalesce(jsonb_typeof(t -> 'lng'), 'null') <> 'null' then
    if jsonb_typeof(t -> 'lat') is distinct from 'number' or jsonb_typeof(t -> 'lng') is distinct from 'number' then raise exception 'Position inconnue.'; end if;
    la := round((t ->> 'lat')::numeric, 6); lo := round((t ->> 'lng')::numeric, 6);
    if abs(la) > 90 or abs(lo) > 180 then raise exception 'Position inconnue.'; end if;
  end if;
  update private.treasures x set lat = coalesce(la, x.lat), lng = coalesce(lo, x.lng), hint = private.plain_text(t ->> 'hint', 160), note = private.plain_text(t ->> 'note', 200) where x.id = t ->> 'id';
  if found then return; end if;
  if (select count(*) from private.treasures x where x.hunt = hunt_) >= 200 then raise exception 'Une chasse a 200 trésors au plus.'; end if;
  loop
    code_ := private.hunt_code();
    exit when not exists (select 1 from private.treasures x where x.hunt = hunt_ and x.code = code_);
  end loop;
  insert into private.treasures (id, hunt, n, lat, lng, hint, note, code, lot)
  values (t ->> 'id', hunt_, (select coalesce(max(x.n), 0) + 1 from private.treasures x where x.hunt = hunt_), la, lo,
    private.plain_text(t ->> 'hint', 160), private.plain_text(t ->> 'note', 200), code_, private.hunt_lot(hunt_));
end $$;

create or replace function public.treasure_remove(id_ text) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  region_ text;
begin
  select h.region into region_ from private.treasures t join private.hunts h on h.id = t.hunt where t.id = id_;
  if region_ is null then return; end if;
  perform private.hunt_gate(region_);
  delete from private.treasures t where t.id = id_;
end $$;

-- free : remis à trouver, avec un nouveau numéro de lot. found : trouvé, marqué par l'équipe. given : lot remis. kept : lot pas encore remis.
create or replace function public.treasure_mark(id_ text, state_ text) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  region_ text;
begin
  select h.region into region_ from private.treasures t join private.hunts h on h.id = t.hunt where t.id = id_;
  if region_ is null then raise exception 'Ce trésor n''existe plus.'; end if;
  perform private.hunt_gate(region_);
  if state_ = 'free' then
    update private.treasures t set found_at = null, phone = null, given = false, lot = private.hunt_lot(t.hunt) where t.id = id_ and t.found_at is not null;
  elsif state_ = 'found' then
    update private.treasures t set found_at = now(), phone = null, given = false where t.id = id_ and t.found_at is null;
  elsif state_ in ('given', 'kept') then
    update private.treasures t set given = state_ = 'given' where t.id = id_ and t.found_at is not null;
  else raise exception 'État inconnu.';
  end if;
end $$;

revoke all on function private.hunt_code(), private.hunt_lot(text), private.plain_text(text, integer), private.ms(timestamptz), private.may_hunt(uuid, text),
  private.clean_hunts(), private.hunt_gate(text), private.hunt_changed() from public, anon, authenticated;
revoke all on function public.public_hunts(text), public.find_treasure(jsonb), public.undo_find(text, text) from public;
grant execute on function public.public_hunts(text), public.find_treasure(jsonb), public.undo_find(text, text) to anon, authenticated;
revoke all on function public.hunts_list(), public.hunt_save(jsonb), public.hunt_remove(text), public.treasure_save(jsonb), public.treasure_remove(text), public.treasure_mark(text, text) from public, anon;
grant execute on function public.hunts_list(), public.hunt_save(jsonb), public.hunt_remove(text), public.treasure_save(jsonb), public.treasure_remove(text), public.treasure_mark(text, text) to authenticated;

-- ---------- Position des équipiers ----------
-- Chaque membre peut partager sa position, s'il le veut, pour une durée choisie. Une seule ligne par personne : la dernière position,
-- jamais de trajet ni d'historique. Visible des membres qui ont une région en commun et des administrateurs ; un administrateur,
-- présent dans toutes les régions, est vu de tous. Jamais du public ni d'un compte « visiteur ».
create table if not exists private.positions (
  user_id uuid primary key references public.members (user_id) on delete cascade,
  share   text not null check (length(share) between 1 and 60), -- partage en cours : un appareil ne prolonge pas celui d'un autre
  lat     double precision not null check (lat between -90 and 90),
  lng     double precision not null check (lng between -180 and 180),
  acc     integer not null,       -- précision, en mètres
  at      timestamptz not null,   -- heure de la position
  until   timestamptz             -- fin du partage ; vide : jusqu'à ce que la personne l'arrête
);
alter table private.positions enable row level security;
revoke all on private.positions from public, anon, authenticated;

-- Efface pour de bon ce qui est terminé, ce qui n'a plus donné de nouvelles depuis 24 heures, et les comptes suspendus.
create or replace function private.clean_positions() returns void
language sql volatile security definer set search_path = ''
as $$
  delete from private.positions p where p.until <= now() or p.at < now() - interval '24 hours'
    or not exists (select 1 from public.members m where m.user_id = p.user_id and m.suspended is null and m.role <> 'visiteur')
$$;
create or replace function private.position_member() returns public.members
language plpgsql stable security definer set search_path = ''
as $$
declare
  w public.members;
begin
  select * into w from public.members m where m.user_id = auth.uid() and m.suspended is null and m.role <> 'visiteur';
  if w.user_id is null then raise exception 'Accès réservé aux membres' using errcode = '42501'; end if;
  return w;
end $$;

-- start_ : début du partage ; il remplace celui d'un autre appareil. Ensuite, seul le partage en cours se met à jour.
-- age_ : ancienneté de la position, left_ : temps restant, en secondes. L'heure vient du serveur : celle du téléphone peut être fausse.
-- Renvoie false si ce partage est terminé : l'appareil l'arrête aussi.
create or replace function public.share_position(share_ text, start_ boolean, lat_ double precision, lng_ double precision,
  acc_ double precision, age_ double precision default 0, left_ double precision default null) returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare
  w     public.members := private.position_member();
  seen  timestamptz := now() - make_interval(secs => least(greatest(coalesce(age_, 0), 0), 86400));
  ends  timestamptz := now() + make_interval(secs => left_);
  la    double precision := round(lat_::numeric, 5);
  lo    double precision := round(lng_::numeric, 5);
  wide  integer := least(greatest(coalesce(acc_, 0), 0), 100000)::integer;
begin
  if la is null or lo is null or abs(la) > 90 or abs(lo) > 180 then raise exception 'Position inconnue.'; end if;
  if left_ > 86400 then raise exception 'Un partage dure 24 heures au plus.'; end if;
  perform private.clean_positions();
  if left_ <= 0 then
    delete from private.positions p where p.user_id = w.user_id and p.share = share_;
    return false;
  end if;
  if start_ then
    insert into private.positions as p (user_id, share, lat, lng, acc, at, until) values (w.user_id, share_, la, lo, wide, seen, ends)
    on conflict (user_id) do update set share = excluded.share, lat = excluded.lat, lng = excluded.lng, acc = excluded.acc, at = excluded.at, until = excluded.until;
    return true;
  end if;
  -- Deux envois peuvent arriver dans le désordre : la position la plus récente reste. La fin choisie au départ ne change pas.
  update private.positions p set lat = case when seen >= p.at then la else p.lat end, lng = case when seen >= p.at then lo else p.lng end,
    acc = case when seen >= p.at then wide else p.acc end, at = greatest(seen, p.at)
  where p.user_id = w.user_id and p.share = share_;
  return found;
end $$;

-- Arrêt : la position est effacée tout de suite. Sans share_ : quel que soit l'appareil qui partage.
create or replace function public.stop_position(share_ text default null) returns void
language sql volatile security definer set search_path = ''
as $$ delete from private.positions p where p.user_id = auth.uid() and (share_ is null or p.share = share_) $$;

-- Les positions que ce membre peut voir, et son propre partage s'il y en a un.
create or replace function public.team_positions() returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  w public.members := private.position_member();
begin
  perform private.clean_positions();
  return jsonb_build_object(
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', p.user_id, 'name', m.name, 'lat', p.lat, 'lng', p.lng, 'acc', p.acc,
        'age', round(extract(epoch from now() - p.at)), 'left', round(extract(epoch from p.until - now()))) order by m.name, p.user_id), '[]')
      from private.positions p join public.members m on m.user_id = p.user_id
      where p.user_id <> w.user_id and (w.role = 'admin' or m.role = 'admin' or m.regions && w.regions)),
    'mine', (select jsonb_build_object('share', p.share, 'left', round(extract(epoch from p.until - now())))
      from private.positions p where p.user_id = w.user_id));
end $$;

revoke all on function private.clean_positions(), private.position_member() from public, anon, authenticated;
revoke all on function public.share_position(text, boolean, double precision, double precision, double precision, double precision, double precision),
  public.stop_position(text), public.team_positions() from public, anon;
grant execute on function public.share_position(text, boolean, double precision, double precision, double precision, double precision, double precision),
  public.stop_position(text), public.team_positions() to authenticated;

-- ---------- Réveil ----------
-- Appelée chaque jour par GitHub (.github/workflows/reveil-base.yml) pour éviter la mise en pause.
-- Ouverte sans compte, comme public_map, send_report, report_status et les trois fonctions de la chasse aux trésors : elle répond « true » et ne touche à aucune donnée.
create or replace function public.ping() returns boolean
language sql stable set search_path = ''
as $$ select true $$;
revoke all on function public.ping() from public;
grant execute on function public.ping() to anon, authenticated;

commit;

-- Contrôle : affiche les membres et leur rôle, qui est responsable, « true » si l'historique est en service,
-- « true » si la carte publique est prête, si les signalements du public sont prêts, si la chasse aux trésors est prête,
-- si les cadeaux peuvent être préparés à l'avance, et si les équipiers peuvent partager leur position.
select name, role, lead as responsable, created, exists (select 1 from pg_trigger where tgname = 'keep_history' and tgenabled = 'O') as historique_actif,
  (select not dirty from private.public_map) as carte_publique_prete, to_regproc('public.send_report') is not null as signalements_prets,
  to_regproc('public.find_treasure') is not null as chasse_prete,
  exists (select 1 from pg_attribute where attrelid = 'private.treasures'::regclass and attname = 'lat' and not attnotnull) as cadeaux_prets,
  to_regproc('public.share_position') is not null as positions_pretes
from public.members order by created;

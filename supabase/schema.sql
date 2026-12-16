-- VigiTrail : base partagée (Supabase).
-- À coller dans Supabase > SQL Editor, puis « Run ». Peut être relancé sans risque.
-- Créer les comptes AVANT (Authentication > Users) : chaque compte existant devient membre.
-- Pour un compte ajouté plus tard, relancer ce script.

begin;

-- ---------- Membres ----------
create table if not exists public.members (
  user_id uuid primary key references auth.users (id) on delete cascade,
  name    text not null check (length(name) between 1 and 80),
  created timestamptz not null default now()
);

insert into public.members (user_id, name)
select id, left(coalesce(nullif(split_part(email, '@', 1), ''), 'membre'), 80) from auth.users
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
    ('trails', 'points', 'photos', 'shapes', 'structures', 'projects', 'checklists', 'rounds')),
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

-- Le serveur fixe lui-même l'auteur, l'heure et l'ordre : l'app ne peut pas les falsifier.
create or replace function private.stamp_record() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  -- Les écritures passent une par une : un appareil qui lit « tout après rev N » n'en manque aucune.
  perform pg_advisory_xact_lock(727274);
  new.rev := nextval('private.record_rev');
  new.server_at := now();
  -- Sans session (suppression d'un compte par exemple), les auteurs restent tels quels.
  if auth.uid() is not null then
    new.updated_by := auth.uid();
    new.created_by := case when tg_op = 'INSERT' then auth.uid() else old.created_by end;
  end if;
  return new;
end $$;

drop trigger if exists stamp_record on public.records;
create trigger stamp_record before insert or update on public.records
for each row execute function private.stamp_record();

-- Envoi groupé. La version la plus récente gagne ; une version plus ancienne est ignorée.
-- items : [{store, id, data, updated, deleted}]. Renvoie, pour chaque fiche, si elle a été retenue.
create or replace function public.push_records(items jsonb)
returns table (r_store text, r_id text, applied boolean)
language sql volatile security invoker set search_path = ''
as $$
  with incoming as (
    select distinct on (i.store, i.id) i.store, i.id, i.data, coalesce(i.deleted, false) as deleted,
      -- Horloge d'appareil en avance : on plafonne, sinon sa version gagnerait toujours.
      least(i.updated, (extract(epoch from now()) * 1000)::bigint + 300000) as updated
    from jsonb_to_recordset(items) as i (store text, id text, data jsonb, updated bigint, deleted boolean)
    order by i.store, i.id, i.updated desc
  ), saved as (
    insert into public.records as r (store, id, data, updated, deleted)
    select n.store, n.id, n.data, n.updated, n.deleted from incoming n
    on conflict (store, id) do update
      set data = coalesce(excluded.data, r.data), -- une suppression garde le dernier contenu connu
          updated = excluded.updated,
          deleted = excluded.deleted
      where excluded.updated > r.updated
    returning r.store, r.id
  )
  select n.store, n.id, s.id is not null
  from incoming n left join saved s on s.store = n.store and s.id = n.id
$$;

-- ---------- Droits ----------
-- Membres : lire, ajouter, modifier. Pas d'effacement réel : une suppression est une mise à jour.
alter table public.members enable row level security;
alter table public.records enable row level security;

revoke all on public.members, public.records from anon, authenticated;
grant select on public.members to authenticated;
grant select, insert, update on public.records to authenticated;

revoke all on schema private from public, anon;
grant usage on schema private to authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_member() to authenticated;
revoke all on function public.push_records(jsonb) from public, anon;
grant execute on function public.push_records(jsonb) to authenticated;

drop policy if exists members_read on public.members;
create policy members_read on public.members for select to authenticated
  using ((select private.is_member()));

drop policy if exists records_read on public.records;
create policy records_read on public.records for select to authenticated
  using ((select private.is_member()));
drop policy if exists records_add on public.records;
create policy records_add on public.records for insert to authenticated
  with check ((select private.is_member()));
drop policy if exists records_edit on public.records;
create policy records_edit on public.records for update to authenticated
  using ((select private.is_member())) with check ((select private.is_member()));

-- ---------- Photos ----------
-- Espace privé : aucune photo n'est accessible par simple lien.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false,
  file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists vigitrail_photos on storage.objects;
create policy vigitrail_photos on storage.objects for all to authenticated
  using (bucket_id = 'photos' and (select private.is_member()))
  with check (bucket_id = 'photos' and (select private.is_member()));

commit;

-- Contrôle : doit afficher les deux comptes.
select name, created from public.members order by created;

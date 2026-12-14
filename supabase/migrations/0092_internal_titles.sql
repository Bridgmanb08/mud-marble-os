-- Separate the name the team uses from the name a client sees.
-- Run this yourself in the Supabase SQL editor. Nothing in this repo applies it.
--
-- estimates.title and projects.name stay the client-facing names. This file
-- does not rewrite either of them. estimates.notes_internal and
-- projects.internal_notes already hold team-only comments; they are not
-- duplicated.
--
-- internal_title is a nullable text column with no default, so adding it
-- does not rewrite the table.

alter table estimates add column if not exists internal_title text;
alter table projects add column if not exists internal_title text;

comment on column estimates.title is
  'Client-facing title. The only estimate name printed on proposals and other client documents.';
comment on column estimates.internal_title is
  'Team-only name. Never print this on a client document.';
comment on column estimates.notes_internal is
  'Team-only notes. Never print this on a client document.';
comment on column projects.name is
  'Client-facing project name. Client documents print the text before a pipe.';
comment on column projects.internal_title is
  'Team-only name. Never print this on a client document.';
comment on column projects.internal_notes is
  'Team-only notes. Never print this on a client document.';

-- Backfill a team-only name from notes, and only in two shapes:
-- 1. The notes start with a short line that looks like a pricing title.
-- 2. The notes contain exactly one "original title was '...'." sentence
--    whose quote looks like a pricing title ($ /SF, per sq, profit, margin, target).
-- A long draft paragraph that mentions a price does not qualify. A quote
-- that only says "standard pricing" does not qualify. The client-facing
-- title column is not assigned.

update estimates
set internal_title = btrim(split_part(notes_internal, E'\n', 1))
where internal_title is null
  and notes_internal is not null
  and char_length(btrim(split_part(notes_internal, E'\n', 1))) between 1 and 120
  and btrim(split_part(notes_internal, E'\n', 1)) is distinct from coalesce(btrim(title), '')
  and btrim(split_part(notes_internal, E'\n', 1)) !~* 'original title was'
  and (
    btrim(split_part(notes_internal, E'\n', 1)) ~ '\$'
    or btrim(split_part(notes_internal, E'\n', 1)) ~* '(/sf|per sq|profit|margin|target)'
  );

update estimates
set internal_title = substring(notes_internal from 'original title was ''([^'']+)''\.')
where internal_title is null
  and notes_internal is not null
  and (
    length(notes_internal) - length(replace(notes_internal, 'original title was ''', ''))
  ) = length('original title was ''')
  and substring(notes_internal from 'original title was ''([^'']+)''\.') is not null
  and substring(notes_internal from 'original title was ''([^'']+)''\.') is distinct from coalesce(btrim(title), '')
  and (
    substring(notes_internal from 'original title was ''([^'']+)''\.') ~ '\$'
    or substring(notes_internal from 'original title was ''([^'']+)''\.') ~* '(/sf|per sq|profit|margin|target)'
  );

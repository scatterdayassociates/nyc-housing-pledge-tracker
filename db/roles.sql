-- Database roles for the web app (DECISIONS.md, fix A, extended in milestones 7 and 8).
--
-- Two group roles that cannot log in. The logins that use them, each with its own password, are
-- created by scripts/production-secrets.sh, so no password is ever written in this repository.
-- Run with the owner's connection after the migrations, and again whenever a migration adds a
-- schema. Safe to run more than once.
--
-- Not a migration: roles belong to the whole database server, not one database, so rolling a
-- migration back in one database could not drop roles another database still uses.

do $$
begin
  if not exists (select from pg_roles where rolname = 'web_reader') then
    create role web_reader nologin;
  end if;
  if not exists (select from pg_roles where rolname = 'link_reviewer') then
    create role link_reviewer nologin;
  end if;
end
$$;

-- The web app reads the mart views and the counting rules, nothing else. Mart views added by
-- later migrations (run as the owner) are readable automatically.
grant usage on schema mart, core to web_reader;
grant select on all tables in schema mart to web_reader;
grant select on core.counting_rules to web_reader;
alter default privileges in schema mart grant select on tables to web_reader;

-- The review page reads the queue and adds decisions. It reads core.link_reviews only so a save
-- can return its time; the queue view reads everything else with the owner's rights.
grant usage on schema core to link_reviewer;
grant select on core.link_review_queue to link_reviewer;
grant select, insert on core.link_reviews to link_reviewer;

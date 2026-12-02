-- migrate:up

create schema if not exists raw;
create schema if not exists core;
create schema if not exists mart;

-- Latest copy of every source row, one table for all datasets.
create table raw.records (
  dataset_key   text not null,            -- key in seeds/datasets.yaml
  record_key    text not null,            -- source row id, or a hash of the row
  payload       jsonb not null,
  payload_hash  text not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  primary key (dataset_key, record_key)
);

-- History only for datasets marked track_changes: true.
create table raw.record_history (
  dataset_key  text not null,
  record_key   text not null,
  changed_at   timestamptz not null default now(),
  payload      jsonb not null
);
create index record_history_key_idx on raw.record_history (dataset_key, record_key, changed_at);

-- channel and sources added so the table matches seeds/counting_rules.yaml (DECISIONS.md fix G).
create table core.counting_rules (
  rule_id      text primary key,
  program      text not null,
  channel      text not null check (channel in ('city_financed','required_share','unknown')),
  counts       text not null check (counts in ('yes','no','city_counts_no_new_home')),
  counts_when  text,
  confidence   text not null check (confidence in ('high','medium_high','medium','low')),
  basis        text not null,
  sources      text[] not null default '{}',
  last_checked date not null
);

create table core.projects (
  project_id          text primary key,     -- 'hpd-<project_id>'; candidates use 'zap-<id>' (DECISIONS.md item 1)
  name                text,
  borough             smallint,             -- 1 Manhattan, 2 Bronx, 3 Brooklyn, 4 Queens, 5 Staten Island
  community_district  smallint,             -- borough digit plus district, for example 310
  council_district    smallint,
  channel             text not null check (channel in ('city_financed','required_share','unknown')),
  rule_id             text references core.counting_rules(rule_id),
  path                text not null check (path in ('rezoning','as_of_right','unknown')),
  public_land         boolean,
  is_new_construction boolean not null,
  quality_grade       char(1) check (quality_grade in ('A','B','C')),
  total_homes         int,
  counted_homes       int,
  homes_0_30_ami      int,
  homes_31_50_ami     int,
  homes_51_80_ami     int,
  homes_81_120_ami    int,
  homes_121_165_ami   int
);

create table core.buildings (
  building_id   text primary key,           -- 'hpd-<building_id>'
  project_id    text not null references core.projects(project_id),
  bin           text,
  bbl           text,                       -- 10 digits
  base_bbl      text,                       -- condominium billing lots mapped to the base lot
  address       text,
  counted_homes int
);

create table core.project_links (
  project_id   text not null references core.projects(project_id),
  dataset_key  text not null,
  record_key   text not null,
  method       text not null,              -- bin, bbl, review_number, name_match, address
  score        numeric not null,
  status       text not null check (status in ('auto','queued','accepted','rejected')),
  primary key (project_id, dataset_key, record_key)
);

-- The only table people edit, through /admin/review.
create table core.link_reviews (
  dataset_key  text not null,
  record_key   text not null,
  project_id   text not null,
  decision     text not null check (decision in ('accept','reject')),
  reviewer     text not null,
  decided_at   timestamptz not null default now(),
  note         text
);

create table core.milestones (
  project_id   text not null references core.projects(project_id),
  building_id  text,
  milestone    text not null,
  occurred_on  date not null,
  dataset_key  text,
  record_key   text,
  is_estimated boolean not null default false
);

create table core.stage_spans (
  project_id  text not null references core.projects(project_id),
  stage       text not null,
  entered_on  date not null,
  exited_on   date,
  is_open     boolean not null
);

create table core.targets (
  metric       text not null,              -- new_affordable, deeply_affordable, homeless, city_financed
  fiscal_year  smallint,                   -- null for decade totals
  value        bigint not null,
  kind         text not null check (kind in ('published','interpolated','derived')),
  note         text,
  source_url   text
);

-- Keep every report's figure: past years get revised in later reports.
create table core.official_indicators (
  fiscal_year  smallint not null,
  indicator    text not null,
  value        numeric not null,
  unit         text not null,
  report       text not null,
  source_url   text not null,
  note         text
);

create table core.districts (
  community_district     smallint primary key,
  borough                smallint not null,
  name                   text not null,
  fast_track             boolean not null default false,
  target_total_2030      int,
  target_affordable_2030 int
);

create table core.published_benchmarks (
  measure     text not null,
  value_low   numeric,
  value_high  numeric,
  unit        text not null,
  value_text  text not null,
  kind        text not null,
  source      text not null,
  source_url  text not null,
  note        text
);

-- migrate:down

drop schema if exists mart cascade;
drop schema if exists core cascade;
drop schema if exists raw cascade;

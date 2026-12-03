-- migrate:up

-- Milestone 2: linking. core is rebuilt from raw, seeds and core.link_reviews on every run.

alter table core.projects
  add column source              text not null default 'hpd' check (source in ('hpd','candidate')),
  add column is_candidate        boolean not null default false,
  add column program_group       text,
  add column planned_tax_benefit text,
  add column start_date          date,
  add column completion_date     date,
  add column homes_are_estimated boolean not null default false,
  add column grade_reason        text;

alter table core.buildings
  add column start_date          date,
  add column completion_date     date,
  add column is_new_construction boolean not null default false,
  add column is_confidential     boolean not null default false,
  add column house_number        text,
  add column street_name         text,
  add column address_key         text,     -- normalized house number and street, for matching
  add column quality_grade       char(1) check (quality_grade in ('A','B','C')),
  add column grade_reason        text;

alter table core.project_links
  add column building_id          text,
  add column matched_on           text,
  add column source_date          date,
  add column superseded_by_review boolean not null default false;

create index project_links_record on core.project_links (dataset_key, record_key);
create index project_links_building on core.project_links (building_id);

-- Every tax lot mapped to its base lot: condominium billing lots and unit lots map to the
-- condominium's base lot; every other lot maps to itself (identity rows are not stored).
create table core.lot_map (
  bbl      text primary key,
  base_bbl text not null,
  source   text not null                 -- condo_billing or condo_units
);

create index link_reviews_link on core.link_reviews (dataset_key, record_key, project_id, decided_at desc);

-- migrate:down

drop index if exists core.link_reviews_link;
drop table if exists core.lot_map;
drop index if exists core.project_links_building;
drop index if exists core.project_links_record;
alter table core.project_links
  drop column if exists building_id,
  drop column if exists matched_on,
  drop column if exists source_date,
  drop column if exists superseded_by_review;
alter table core.buildings
  drop column if exists start_date,
  drop column if exists completion_date,
  drop column if exists is_new_construction,
  drop column if exists is_confidential,
  drop column if exists house_number,
  drop column if exists street_name,
  drop column if exists address_key,
  drop column if exists quality_grade,
  drop column if exists grade_reason;
alter table core.projects
  drop column if exists source,
  drop column if exists is_candidate,
  drop column if exists program_group,
  drop column if exists planned_tax_benefit,
  drop column if exists start_date,
  drop column if exists completion_date,
  drop column if exists homes_are_estimated,
  drop column if exists grade_reason;

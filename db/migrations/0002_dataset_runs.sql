-- migrate:up

-- One row per dataset per pipeline run. mart.meta reads the latest success per dataset.
create table raw.dataset_runs (
  run_id            bigint generated always as identity primary key,
  dataset_key       text not null,
  started_at        timestamptz not null default now(),
  finished_at       timestamptz,
  status            text not null default 'running' check (status in ('running','success','failed')),
  mode              text not null check (mode in ('full','incremental','seed')),
  updated_since     timestamptz,            -- incremental pulls: rows changed after this time
  rows_fetched      int,
  rows_inserted     int,
  rows_changed      int,
  rows_total        int,
  rows_missing      int,                    -- full loads: rows no longer in the source
  source_updated_at timestamptz,            -- the portal's rowsUpdatedAt for the dataset
  error             text
);
create index dataset_runs_key_idx on raw.dataset_runs (dataset_key, status, started_at desc);

-- Unchanged rows are never rewritten, which keeps storage flat across nightly runs.
-- last_seen_at is now the last time a row arrived new or changed. A row is current when
-- missing_since is null; a full load sets missing_since on rows the source no longer has.
alter table raw.records add column missing_since timestamptz;

-- migrate:down

alter table raw.records drop column if exists missing_since;
drop table if exists raw.dataset_runs;

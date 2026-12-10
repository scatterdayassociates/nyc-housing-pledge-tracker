-- migrate:up

-- Milestone 5: forecast, bottleneck flags and the reform scorecard.

-- The first day a project could be seen before it started: its earliest accepted land use
-- application or environmental review that the candidate rule watches (decision 1). Written by
-- `pipeline link`. Empty when the project had no such record.
alter table core.projects add column visible_on date;

-- Reform targets from seeds/reforms.yaml (decision 9), drafted from the cited documents.
create table core.reforms (
  reform_id         text primary key,
  name              text not null,
  stage             text not null,
  target_measure    text not null,             -- core.published_benchmarks.measure
  baseline_measure  text,                      -- the current figure the target improves on
  target_days       numeric,                   -- empty when the target is a saving
  saving_days       numeric,
  target_kind       text not null check (target_kind in ('cap', 'saving')),
  applies_to        text not null check (applies_to in ('all', 'fast_track_districts', 'publicly_financed')),
  start_date        date,                      -- empty when no start date is published
  start_basis       text not null,             -- how the start date is known, in plain words
  is_tracked        boolean not null,          -- false when our sources cannot measure it
  source            text not null,
  source_url        text not null,
  note              text
);

-- Forecast percentiles, written by `pipeline forecast`. kind 'live' is the forecast from the
-- production data's last day; 'backtest' is the same procedure from an earlier day, with the
-- actual starts beside it.
create table core.forecast (
  run_at             timestamptz not null,
  kind               text not null check (kind in ('live', 'backtest')),
  as_of              date not null,
  scenario           text not null,
  fiscal_year        smallint not null,
  channel            text not null check (channel in ('city_financed', 'required_share', 'all')),
  runs               int not null,
  p10                numeric not null,
  p50                numeric not null,
  p90                numeric not null,
  first_fiscal_year  smallint not null,         -- cumulative columns count from this year
  cumulative_p10     numeric not null,
  cumulative_p50     numeric not null,
  cumulative_p90     numeric not null,
  pipeline_p50       numeric,                   -- median homes from projects visible on as_of
  arrivals_p50       numeric,                   -- median homes from projects not yet visible
  actual_homes       numeric,                   -- back-test only
  is_within_band     boolean,                   -- back-test only
  rule_ids           text[] not null,
  lowest_confidence  text,
  method             text not null
);

-- One row per stage and measure (build plan section 8, bottleneck flags).
create table core.bottleneck_measures (
  run_at             timestamptz not null,
  stage              text not null,
  stage_order        smallint not null,
  measure            text not null check (measure in ('median_days', 'flow_ratio', 'queue_trend', 'stalled_share', 'real_clock_share')),
  measure_order      smallint not null,
  value              numeric,
  unit               text not null,
  threshold          numeric,
  red_when           text,                       -- 'above' or 'below'; empty for context
  compared_with      text,                       -- plain words: what the threshold is
  benchmark_measure  text,
  source_url         text,
  status             text not null check (status in ('red', 'clear', 'not_measured', 'context')),
  basis_count        int,                        -- spans or projects behind the value
  population         text not null,
  note               text,
  window_start       date not null,
  window_end         date not null
);

create table core.bottleneck_flags (
  run_at          timestamptz not null,
  stage           text not null,
  stage_order     smallint not null,
  red_count       smallint not null,
  measured_count  smallint not null,
  flag_threshold  smallint not null,
  is_flagged      boolean not null,
  window_start    date not null,
  window_end      date not null,
  note            text
);

create table core.reform_scorecard (
  run_at                  timestamptz not null,
  reform_id               text not null,
  name                    text not null,
  stage                   text not null,
  applies_to              text not null,
  target_days             numeric,
  target_text             text not null,
  baseline_days           numeric,
  baseline_text           text,
  start_date              date,
  start_basis             text not null,
  status                  text not null check (status in ('not_started', 'no_start_date', 'too_early', 'within_target', 'above_target', 'not_tracked')),
  recent_median_days      numeric,
  recent_spans            int,
  since_start_median_days numeric,
  since_start_spans       int,
  source                  text not null,
  source_url              text not null,
  window_start            date not null,
  window_end              date not null,
  note                    text
);

create materialized view mart.forecast as
select * from core.forecast where kind = 'live';
create unique index forecast_key on mart.forecast (scenario, fiscal_year, channel);

create materialized view mart.forecast_backtest as
select * from core.forecast where kind = 'backtest';
create unique index forecast_backtest_key on mart.forecast_backtest (as_of, scenario, fiscal_year, channel);

create materialized view mart.bottleneck_measures as
select * from core.bottleneck_measures;
create unique index bottleneck_measures_key on mart.bottleneck_measures (stage, measure);

create materialized view mart.bottleneck_flags as
select * from core.bottleneck_flags;
create unique index bottleneck_flags_key on mart.bottleneck_flags (stage);

create materialized view mart.reform_scorecard as
select * from core.reform_scorecard;
create unique index reform_scorecard_key on mart.reform_scorecard (reform_id);

-- migrate:down

drop materialized view if exists mart.reform_scorecard;
drop materialized view if exists mart.bottleneck_flags;
drop materialized view if exists mart.bottleneck_measures;
drop materialized view if exists mart.forecast_backtest;
drop materialized view if exists mart.forecast;
drop table if exists core.reform_scorecard;
drop table if exists core.bottleneck_flags;
drop table if exists core.bottleneck_measures;
drop table if exists core.forecast;
drop table if exists core.reforms;
alter table core.projects drop column if exists visible_on;

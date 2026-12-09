-- migrate:up

-- Milestone 4: scoreboard views and reconciliation.

-- The one fiscal-year helper in SQL (CLAUDE.md: one tested helper in each language). July 1
-- through June 30 belongs to the fiscal year named for the later year. Tested against
-- pipeline.fiscal.fiscal_year for every day from 2013 to 2037. Nothing else in SQL computes
-- fiscal years or their first and last days.
create function core.fiscal_year(d date) returns smallint
language sql immutable strict parallel safe
as $$ select (extract(year from d)::int + case when extract(month from d) >= 7 then 1 else 0 end)::smallint $$;

create function core.fiscal_year_start(fy int) returns date
language sql immutable strict parallel safe
as $$ select make_date(fy - 1, 7, 1) $$;

create function core.fiscal_year_end(fy int) returns date
language sql immutable strict parallel safe
as $$ select make_date(fy, 6, 30) $$;

-- Confidence levels from seeds/counting_rules.yaml, lowest first.
create function core.confidence_rank(confidence text) returns int
language sql immutable strict parallel safe
as $$ select array_position(array['low', 'medium', 'medium_high', 'high'], confidence) $$;

-- The last day the housing agency's production data covers: the end of the calendar quarter
-- holding the latest project start date, and no later than the day the dataset was last
-- updated (decided December 8, 2026; amends decision 8). Reconcile and the marts both use it.
create function core.production_data_through() returns date
language sql stable
as $$
  select least(
    (date_trunc('quarter', max(p.start_date)::timestamp) + interval '3 months' - interval '1 day')::date,
    (select (max(r.source_updated_at) at time zone 'America/New_York')::date
       from raw.dataset_runs r
      where r.dataset_key = 'hpd_production_buildings' and r.status = 'success')
  )
  from core.projects p
  where p.source = 'hpd'
$$;

-- Newest report first: see pipeline.sources.seeds.report_rank.
alter table core.official_indicators add column report_rank int not null default 0;

-- Every source the site cites: Open Data datasets, documents entered by hand, and the seed
-- files built from them. Loaded from seeds/datasets.yaml with the other seeds.
create table core.source_catalog (
  source_key text primary key,
  kind       text not null check (kind in ('dataset', 'document', 'seed')),
  name       text not null,
  publisher  text,
  identifier text,
  url        text,
  goes_to    text
);

-- One row per new building job record in each source, filed or permitted since Fiscal Year
-- 2014, written by `pipeline link`.
create table core.new_building_jobs (
  job_number      text not null,
  dataset_key     text not null,
  record_key      text not null,
  filed_on        date,
  first_permit_on date,
  is_withdrawn    boolean not null,
  proposed_homes  int,
  primary key (dataset_key, record_key)
);

-- The latest `pipeline reconcile` run, replaced each time.
create table core.reconciliation (
  run_at           timestamptz not null,
  indicator        text not null,
  fiscal_year      smallint,
  unit             text not null,
  ours             numeric,
  official         numeric,
  report           text,
  report_rank      int,
  is_newest        boolean not null,
  source_url       text,
  difference       numeric,
  difference_share numeric,
  status           text not null check (status in ('pass', 'warn', 'stop', 'info')),
  is_gate          boolean not null,
  note             text
);

-- ------------------------------------------------------------------------------- mart views
-- Refreshed by `pipeline marts` in the order of pipeline.marts.VIEWS, after reconcile passes.

-- One row per source, for the source and as-of date in every tile footer.
create materialized view mart.meta as
with runs as (
  select dataset_key, max(finished_at) as retrieved_at, max(source_updated_at) as source_updated_at
  from raw.dataset_runs
  where status = 'success'
  group by dataset_key
)
select
  c.source_key,
  c.kind,
  c.name,
  c.publisher,
  c.url,
  r.source_updated_at,
  r.retrieved_at,
  case when c.source_key in ('hpd_production_buildings', 'hpd_production_projects')
       then core.production_data_through() end as data_through
from core.source_catalog c
left join runs r on r.dataset_key = c.source_key
union all
select 'pipeline', 'pipeline', 'Housing Pledge Tracker nightly run', null, null, null, now(), null;

create unique index meta_key on mart.meta (source_key);

-- Homes by fiscal year, channel and counting rule. Started homes count by the project start
-- date. Finished and occupied count only homes started since the pledge began, so each layer
-- nests inside the one before (decision 5). completed_homes_agency is every home the agency
-- completed that year, by its own completion date: the context line that matches the Mayor's
-- Management Report. Preservation projects carry the `preservation` rule.
create materialized view mart.scoreboard_fy as
with pledge as (
  select core.fiscal_year_start(min(fiscal_year)) as first_day
  from core.targets
  where metric = 'new_affordable' and fiscal_year is not null
),
projects as (
  select
    p.*,
    coalesce(p.rule_id, case when not p.is_new_construction then 'preservation' end) as counting_rule
  from core.projects p
  where p.source = 'hpd'
),
started as (
  select
    core.fiscal_year(start_date) as fiscal_year,
    channel,
    counting_rule,
    sum(counted_homes) as started_homes,
    count(*) as started_projects,
    sum(coalesce(homes_0_30_ami, 0) + coalesce(homes_31_50_ami, 0)) as deeply_affordable_low,
    sum(coalesce(homes_0_30_ami, 0) + coalesce(homes_31_50_ami, 0) + coalesce(homes_51_80_ami, 0))
      as deeply_affordable_high
  from projects
  where start_date is not null
  group by 1, 2, 3
),
layers as (
  select
    core.fiscal_year(m.occurred_on) as fiscal_year,
    p.channel,
    p.counting_rule,
    sum(b.counted_homes) filter (where m.milestone = 'finished') as finished_homes,
    sum(b.counted_homes) filter (where m.milestone = 'occupied') as occupied_homes,
    sum(b.counted_homes) filter (where m.milestone = 'occupied' and m.is_estimated)
      as occupied_estimated_homes
  from core.milestones m
  join projects p using (project_id)
  join core.buildings b on b.building_id = m.building_id
  where m.milestone in ('finished', 'occupied')
    and p.start_date >= (select first_day from pledge)
  group by 1, 2, 3
),
completed as (
  select
    core.fiscal_year(b.completion_date) as fiscal_year,
    p.channel,
    p.counting_rule,
    sum(b.counted_homes) as completed_homes_agency
  from core.buildings b
  join projects p using (project_id)
  where b.completion_date is not null
  group by 1, 2, 3
),
keys as (
  select fiscal_year, channel, counting_rule from started
  union select fiscal_year, channel, counting_rule from layers
  union select fiscal_year, channel, counting_rule from completed
)
select
  k.fiscal_year,
  k.channel,
  k.counting_rule as rule_id,
  r.program,
  r.counts,
  r.confidence,
  k.fiscal_year >= core.fiscal_year((select first_day from pledge)) as is_pledge_year,
  coalesce(s.started_homes, 0) as started_homes,
  coalesce(s.started_projects, 0) as started_projects,
  coalesce(s.deeply_affordable_low, 0) as deeply_affordable_low,
  coalesce(s.deeply_affordable_high, 0) as deeply_affordable_high,
  coalesce(l.finished_homes, 0) as finished_homes,
  coalesce(l.occupied_homes, 0) as occupied_homes,
  coalesce(l.occupied_estimated_homes, 0) as occupied_estimated_homes,
  coalesce(c.completed_homes_agency, 0) as completed_homes_agency
from keys k
left join started s using (fiscal_year, channel, counting_rule)
left join layers l using (fiscal_year, channel, counting_rule)
left join completed c using (fiscal_year, channel, counting_rule)
left join core.counting_rules r on r.rule_id = k.counting_rule
where k.fiscal_year >= 2014;

create unique index scoreboard_fy_key on mart.scoreboard_fy (fiscal_year, channel, rule_id);

-- The yearly ramp: targets, labeled by kind, against started homes under rules that count.
-- Started homes are left empty for years the production data doesn't reach yet.
create materialized view mart.ramp as
with targets as (
  select fiscal_year, value, kind, note, source_url
  from core.targets
  where metric = 'new_affordable' and fiscal_year is not null
),
through as (
  select data_through from mart.meta where source_key = 'hpd_production_buildings'
),
started as (
  select
    fiscal_year,
    sum(started_homes) as homes,
    sum(started_homes) filter (where channel = 'city_financed') as city_financed_homes,
    array_agg(distinct rule_id order by rule_id) filter (where started_homes > 0) as rule_ids,
    (array_agg(confidence order by core.confidence_rank(confidence))
      filter (where started_homes > 0))[1] as lowest_confidence
  from mart.scoreboard_fy
  where counts = 'yes'
  group by fiscal_year
),
years as (
  select
    t.*,
    case
      when (select data_through from through) >= core.fiscal_year_end(t.fiscal_year) then 'full'
      when (select data_through from through) >= core.fiscal_year_start(t.fiscal_year) then 'partial'
      else 'none'
    end as data_coverage
  from targets t
)
select
  y.fiscal_year,
  y.value as target_homes,
  y.kind as target_kind,
  y.note as target_note,
  y.source_url as target_source_url,
  sum(y.value) over (order by y.fiscal_year) as cumulative_target,
  c.value as city_financed_target,
  y.data_coverage,
  case when y.data_coverage <> 'none' then coalesce(s.homes, 0) end as started_homes,
  case when y.data_coverage <> 'none' then coalesce(s.city_financed_homes, 0) end
    as city_financed_started_homes,
  case when y.data_coverage <> 'none'
       then sum(coalesce(s.homes, 0)) over (order by y.fiscal_year) end as cumulative_started,
  coalesce(s.rule_ids, '{}') as rule_ids,
  s.lowest_confidence
from years y
left join started s using (fiscal_year)
left join core.targets c
  on c.metric = 'city_financed' and c.fiscal_year = y.fiscal_year;

create unique index ramp_key on mart.ramp (fiscal_year);

-- The scoreboard headline, one row. Expected to date and the gap are measured at the last day
-- the production data covers, and left empty until that date reaches the pledge's first day.
create materialized view mart.progress_to_date as
with pledge as (
  select
    min(fiscal_year) as first_fiscal_year,
    max(fiscal_year) as last_fiscal_year,
    core.fiscal_year_start(min(fiscal_year)) as first_day,
    core.fiscal_year_end(max(fiscal_year)) as last_day
  from core.targets
  where metric = 'new_affordable' and fiscal_year is not null
),
source as (
  select data_through, source_updated_at
  from mart.meta
  where source_key = 'hpd_production_buildings'
),
goals as (
  select
    max(value) filter (where metric = 'new_affordable') as goal_homes,
    max(value) filter (where metric = 'deeply_affordable') as deeply_affordable_goal,
    max(value) filter (where metric = 'formerly_homeless') as formerly_homeless_goal,
    max(value) filter (where metric = 'preserved') as preserved_goal
  from core.targets
  where fiscal_year is null
),
pledge_rows as (
  select s.*
  from mart.scoreboard_fy s, pledge
  where s.fiscal_year >= pledge.first_fiscal_year
),
counted as (
  select
    sum(started_homes) filter (where counts = 'yes') as started_homes,
    sum(started_homes) filter (where counts = 'yes' and confidence = 'high')
      as started_high_confidence_homes,
    sum(started_homes) filter (where counts = 'yes' and confidence <> 'high')
      as started_best_guess_homes,
    sum(finished_homes) filter (where counts = 'yes') as finished_homes,
    sum(occupied_homes) filter (where counts = 'yes') as occupied_homes,
    sum(occupied_estimated_homes) filter (where counts = 'yes') as occupied_estimated_homes,
    sum(deeply_affordable_low) filter (where counts = 'yes') as deeply_affordable_low,
    sum(deeply_affordable_high) filter (where counts = 'yes') as deeply_affordable_high,
    sum(started_homes) filter (where counts = 'city_counts_no_new_home')
      as down_payment_assistance_homes,
    sum(started_homes) filter (where rule_id = 'preservation') as preserved_homes,
    array_agg(distinct rule_id order by rule_id)
      filter (where counts = 'yes' and started_homes > 0) as rule_ids,
    (array_agg(confidence order by core.confidence_rank(confidence))
      filter (where counts = 'yes' and started_homes > 0))[1] as lowest_confidence
  from pledge_rows
),
expected as (
  select
    case
      when source.data_through < pledge.first_day then null
      else (
        select round(
          coalesce(sum(t.value) filter (
            where core.fiscal_year_end(t.fiscal_year) <= source.data_through), 0)
          + coalesce(sum(t.value * (source.data_through - core.fiscal_year_start(t.fiscal_year) + 1)
              / (core.fiscal_year_end(t.fiscal_year) - core.fiscal_year_start(t.fiscal_year) + 1.0))
            filter (where t.fiscal_year = core.fiscal_year(source.data_through)
                      and core.fiscal_year_end(t.fiscal_year) > source.data_through), 0)
        )
        from core.targets t
        where t.metric = 'new_affordable' and t.fiscal_year is not null
      )
    end as expected_to_date
  from source, pledge
),
baseline as (
  select
    sum(s.started_homes) filter (where s.counts = 'yes') as baseline_started_homes,
    sum(s.started_homes) filter (where s.counts in ('yes', 'city_counts_no_new_home'))
      as baseline_city_count_homes
  from mart.scoreboard_fy s, pledge
  where s.fiscal_year = pledge.first_fiscal_year - 1
),
homeless as (
  select distinct on (fiscal_year) fiscal_year, value, report, source_url
  from core.official_indicators
  where indicator = 'homeless_units_started'
  order by fiscal_year, report_rank desc
),
unknown as (
  select
    coalesce(sum(counted_homes) filter (where channel = 'unknown'), 0)::numeric
      / nullif(sum(counted_homes), 0) as unknown_channel_share
  from core.projects
  where source = 'hpd' and is_new_construction
    and core.fiscal_year(start_date) >= 2022
)
select
  case when source.data_through < pledge.first_day then 'awaiting_data' else 'measuring' end
    as status,
  source.data_through,
  (source.source_updated_at at time zone 'America/New_York')::date as data_published_on,
  pledge.first_day as pledge_first_day,
  pledge.last_day as pledge_last_day,
  goals.goal_homes,
  coalesce(counted.started_homes, 0) as started_homes,
  coalesce(counted.started_high_confidence_homes, 0) as started_high_confidence_homes,
  coalesce(counted.started_best_guess_homes, 0) as started_best_guess_homes,
  coalesce(counted.finished_homes, 0) as finished_homes,
  coalesce(counted.occupied_homes, 0) as occupied_homes,
  coalesce(counted.occupied_estimated_homes, 0) as occupied_estimated_homes,
  expected.expected_to_date,
  coalesce(counted.started_homes, 0) - expected.expected_to_date as gap_homes,
  coalesce(counted.deeply_affordable_low, 0) as deeply_affordable_low,
  coalesce(counted.deeply_affordable_high, 0) as deeply_affordable_high,
  goals.deeply_affordable_goal,
  (select sum(h.value) from homeless h where h.fiscal_year >= pledge.first_fiscal_year)
    as formerly_homeless_homes,
  goals.formerly_homeless_goal,
  latest_homeless.fiscal_year as formerly_homeless_latest_fiscal_year,
  latest_homeless.value as formerly_homeless_latest_homes,
  latest_homeless.report as formerly_homeless_latest_report,
  latest_homeless.source_url as formerly_homeless_latest_source_url,
  coalesce(counted.down_payment_assistance_homes, 0) as down_payment_assistance_homes,
  coalesce(counted.preserved_homes, 0) as preserved_homes,
  goals.preserved_goal,
  pledge.first_fiscal_year - 1 as baseline_fiscal_year,
  baseline.baseline_started_homes,
  baseline.baseline_city_count_homes,
  unknown.unknown_channel_share,
  coalesce(counted.rule_ids, '{}') as rule_ids,
  counted.lowest_confidence
from pledge, source, goals, counted, expected, baseline, unknown
left join lateral (
  select * from homeless order by fiscal_year desc limit 1
) latest_homeless on true;

create unique index progress_to_date_key on mart.progress_to_date (status);

-- Homes in each stage now: open spans of new construction, agency projects and candidates,
-- leaving out down payment assistance. Building stages count the building's homes; land use
-- and pre-development count the project's. Permitting overlaps financing and construction.
create materialized view mart.pipeline_now as
with stages (stage, stage_order, overlaps_other_stages) as (
  values
    ('precertification', 1, false),
    ('land_use_review', 2, false),
    ('predevelopment', 3, false),
    ('permitting', 4, true),
    ('construction', 5, false),
    ('lease_up', 6, false)
),
spans as (
  select
    s.stage,
    p.channel,
    s.project_id,
    s.building_id,
    case when s.building_id is null then p.counted_homes else b.counted_homes end as homes,
    p.homes_are_estimated,
    current_date - s.entered_on as days_in_stage,
    coalesce(p.rule_id, 'unassigned') as rule_id,
    r.confidence,
    bm.p80_days
  from core.stage_spans s
  join core.projects p using (project_id)
  left join core.buildings b on b.building_id = s.building_id
  left join core.counting_rules r on r.rule_id = p.rule_id
  left join mart.stage_benchmarks bm
    on bm.stage = s.stage and bm.path = 'all' and bm.project_type = 'all'
  where s.is_open
    and p.is_new_construction
    and p.rule_id is distinct from 'down_payment_assistance'
    and s.stage in (select stage from stages)
),
grouped as (
  select
    stage,
    case when grouping(channel) = 1 then 'all' else channel end as channel,
    count(distinct project_id) as projects,
    count(distinct building_id) as buildings,
    coalesce(sum(homes), 0) as homes,
    coalesce(sum(homes) filter (where homes_are_estimated), 0) as estimated_homes,
    percentile_cont(0.5) within group (order by days_in_stage) as median_days_in_stage,
    max(p80_days) as p80_days,
    coalesce(sum(homes) filter (where days_in_stage > p80_days), 0)
      as homes_past_80th_percentile,
    array_agg(distinct rule_id order by rule_id) as rule_ids,
    (array_agg(confidence order by core.confidence_rank(confidence)))[1] as lowest_confidence
  from spans
  group by grouping sets ((stage, channel), (stage))
),
scaffold as (
  select s.stage, s.stage_order, s.overlaps_other_stages, c.channel
  from stages s
  cross join (values ('all'), ('city_financed'), ('required_share')) as c (channel)
  union
  select s.stage, s.stage_order, s.overlaps_other_stages, g.channel
  from stages s
  join grouped g using (stage)
)
select
  f.stage,
  f.stage_order,
  f.overlaps_other_stages,
  f.channel,
  coalesce(g.projects, 0) as projects,
  coalesce(g.buildings, 0) as buildings,
  coalesce(g.homes, 0) as homes,
  coalesce(g.estimated_homes, 0) as estimated_homes,
  g.median_days_in_stage,
  g.p80_days,
  coalesce(g.homes_past_80th_percentile, 0) as homes_past_80th_percentile,
  coalesce(g.rule_ids, '{}') as rule_ids,
  g.lowest_confidence,
  current_date as as_of
from scaffold f
left join grouped g using (stage, channel);

create unique index pipeline_now_key on mart.pipeline_now (stage, channel);

-- One row per community district. Started homes count rules that count toward the pledge.
-- The 2030 targets stay empty until they are entered by hand in milestone 7.
create materialized view mart.district_progress as
with pledge as (
  select core.fiscal_year_start(min(fiscal_year)) as first_day
  from core.targets
  where metric = 'new_affordable' and fiscal_year is not null
),
window_years as (
  select
    core.fiscal_year(core.production_data_through() + 1) - 5 as first_fiscal_year,
    core.fiscal_year(core.production_data_through() + 1) - 1 as last_fiscal_year
),
counted as (
  select p.*, r.confidence
  from core.projects p
  join core.counting_rules r on r.rule_id = p.rule_id
  where p.source = 'hpd' and r.counts = 'yes' and p.start_date is not null
),
started as (
  select
    community_district,
    sum(counted_homes) filter (where start_date >= (select first_day from pledge))
      as started_homes_since_pledge,
    sum(counted_homes) filter (
      where core.fiscal_year(start_date) between (select first_fiscal_year from window_years)
                                             and (select last_fiscal_year from window_years))
      as started_homes_last_five_years,
    array_agg(distinct rule_id order by rule_id) as rule_ids,
    (array_agg(confidence order by core.confidence_rank(confidence)))[1] as lowest_confidence
  from counted
  group by community_district
),
building_now as (
  select p.community_district, sum(b.counted_homes) as homes_under_construction
  from core.stage_spans s
  join core.projects p using (project_id)
  join core.buildings b on b.building_id = s.building_id
  where s.stage = 'construction' and s.is_open
    and p.rule_id is distinct from 'down_payment_assistance'
  group by p.community_district
),
candidates_now as (
  select p.community_district, sum(p.counted_homes) as candidate_homes_in_review
  from core.projects p
  where p.is_candidate and p.is_new_construction
    and exists (
      select 1 from core.stage_spans s
      where s.project_id = p.project_id and s.is_open
        and s.stage in ('precertification', 'land_use_review', 'predevelopment'))
  group by p.community_district
)
select
  d.community_district,
  d.borough,
  d.name,
  d.fast_track,
  d.target_total_2030,
  d.target_affordable_2030,
  coalesce(s.started_homes_since_pledge, 0) as started_homes_since_pledge,
  coalesce(s.started_homes_last_five_years, 0) as started_homes_last_five_years,
  (select first_fiscal_year from window_years) as last_five_first_fiscal_year,
  (select last_fiscal_year from window_years) as last_five_last_fiscal_year,
  coalesce(n.homes_under_construction, 0) as homes_under_construction,
  coalesce(c.candidate_homes_in_review, 0) as candidate_homes_in_review,
  coalesce(s.rule_ids, '{}') as rule_ids,
  s.lowest_confidence
from core.districts d
left join started s using (community_district)
left join building_now n using (community_district)
left join candidates_now c using (community_district);

create unique index district_progress_key on mart.district_progress (community_district);

-- Every milestone and stage span of each new construction project (agency projects other than
-- down payment assistance, and candidates), with the project's fields and a link to the source.
create materialized view mart.project_timeline as
with items as (
  select project_id, building_id, 'milestone' as kind, milestone as item,
         occurred_on as starts_on, null::date as ends_on, false as is_open, is_estimated,
         null::int as days, dataset_key, record_key
  from core.milestones
  union all
  select project_id, building_id, 'stage', stage, entered_on, exited_on, is_open, is_estimated,
         days, null, null
  from core.stage_spans
)
select
  p.project_id,
  p.name as project_name,
  p.borough,
  p.community_district,
  p.channel,
  p.rule_id,
  r.confidence,
  p.path,
  p.quality_grade,
  p.is_candidate,
  p.counted_homes as project_homes,
  p.homes_are_estimated,
  i.building_id,
  b.address,
  b.counted_homes as building_homes,
  i.kind,
  i.item,
  i.starts_on,
  i.ends_on,
  i.is_open,
  i.is_estimated,
  i.days,
  i.dataset_key,
  i.record_key,
  c.url as source_url
from items i
join core.projects p using (project_id)
left join core.counting_rules r on r.rule_id = p.rule_id
left join core.buildings b on b.building_id = i.building_id
left join core.source_catalog c on c.source_key = i.dataset_key
where p.is_new_construction
  and p.rule_id is distinct from 'down_payment_assistance';

create unique index project_timeline_key
  on mart.project_timeline (project_id, coalesce(building_id, ''), kind, item);
create index project_timeline_project on mart.project_timeline (project_id);

-- Citywide residential new building jobs by fiscal year: filed and first permitted, with the
-- homes they propose. One job across sources: earliest dates, the Housing Database's proposed
-- homes when it has the job, withdrawn jobs left out.
create materialized view mart.fuel as
with jobs as (
  select
    job_number,
    min(filed_on) as filed_on,
    min(first_permit_on) as first_permit_on,
    bool_or(is_withdrawn) as is_withdrawn,
    coalesce(max(proposed_homes) filter (where dataset_key = 'housing_database'),
             max(proposed_homes)) as proposed_homes
  from core.new_building_jobs
  group by job_number
),
residential as (
  select * from jobs where not is_withdrawn and proposed_homes > 0
),
filed as (
  select core.fiscal_year(filed_on) as fiscal_year, count(*) as jobs_filed,
         sum(proposed_homes) as homes_filed
  from residential where filed_on is not null group by 1
),
permitted as (
  select core.fiscal_year(first_permit_on) as fiscal_year, count(*) as jobs_permitted,
         sum(proposed_homes) as homes_permitted
  from residential where first_permit_on is not null group by 1
)
select
  fiscal_year,
  coalesce(f.jobs_filed, 0) as jobs_filed,
  coalesce(f.homes_filed, 0) as homes_filed,
  coalesce(p.jobs_permitted, 0) as jobs_permitted,
  coalesce(p.homes_permitted, 0) as homes_permitted,
  fiscal_year = core.fiscal_year(current_date) as is_current_year
from filed f
full join permitted p using (fiscal_year)
where fiscal_year between 2014 and core.fiscal_year(current_date);

create unique index fuel_key on mart.fuel (fiscal_year);

-- The latest reconciliation against official figures, for the method page.
create materialized view mart.reconciliation as
select * from core.reconciliation;

create unique index reconciliation_key
  on mart.reconciliation (indicator, coalesce(fiscal_year, 0), coalesce(report, ''));

-- migrate:down

drop materialized view if exists mart.reconciliation;
drop materialized view if exists mart.fuel;
drop materialized view if exists mart.project_timeline;
drop materialized view if exists mart.district_progress;
drop materialized view if exists mart.pipeline_now;
drop materialized view if exists mart.progress_to_date;
drop materialized view if exists mart.ramp;
drop materialized view if exists mart.scoreboard_fy;
drop materialized view if exists mart.meta;
drop table if exists core.reconciliation;
drop table if exists core.new_building_jobs;
drop table if exists core.source_catalog;
alter table core.official_indicators drop column if exists report_rank;
drop function if exists core.production_data_through();
drop function if exists core.confidence_rank(text);
drop function if exists core.fiscal_year_end(int);
drop function if exists core.fiscal_year_start(int);
drop function if exists core.fiscal_year(date);

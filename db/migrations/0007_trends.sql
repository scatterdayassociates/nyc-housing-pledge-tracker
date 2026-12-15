-- migrate:up

-- Milestone 7, part 1: quarterly trends, the mix of homes started, and permits by borough.

-- Fiscal quarters belong to the one fiscal-year helper in SQL (CLAUDE.md). The first quarter of
-- a fiscal year runs July to September, the fourth April to June. Tested against
-- pipeline.fiscal.fiscal_quarter for every day from 2013 to 2037. Nothing else in SQL computes
-- fiscal quarters or their first and last days.
create function core.fiscal_quarter(d date) returns smallint
language sql immutable strict parallel safe
as $$ select ((((extract(month from d)::int + 5) % 12) / 3) + 1)::smallint $$;

create function core.fiscal_quarter_start(fy int, q int) returns date
language sql immutable strict parallel safe
as $$ select (make_date(fy - 1, 7, 1) + make_interval(months => (q - 1) * 3))::date $$;

create function core.fiscal_quarter_end(fy int, q int) returns date
language sql immutable strict parallel safe
as $$ select (make_date(fy - 1, 7, 1) + make_interval(months => q * 3) - interval '1 day')::date $$;

-- The last day a group of open datasets covers: the latest day any of them was updated at the
-- source, in New York time.
create function core.datasets_updated_through(dataset_keys text[]) returns date
language sql stable
as $$
  select (max(source_updated_at) at time zone 'America/New_York')::date
  from raw.dataset_runs
  where status = 'success' and dataset_key = any(dataset_keys)
$$;

-- The borough of each job record, from its own source (1 Manhattan to 5 Staten Island).
alter table core.new_building_jobs add column borough smallint;

-- Homes reaching each step, by fiscal quarter, since Fiscal Year 2014.
--   started: homes under rules that count, by project start date (same rules as the scoreboard).
--   first_permit, finished, lottery_opened: homes in the buildings of tracked new construction
--     projects, by the dated record.
--   landuse_approved, first_public_trace: homes in candidate projects (not started yet).
-- Estimated dates are left out. A quarter the step's sources don't reach yet has no homes
-- (coverage 'none'); one they reach part of is 'partial'.
create materialized view mart.quarterly_activity as
with steps(step, step_order, unit, data_through) as (
  values
    ('started', 1, 'projects', core.production_data_through()),
    ('first_permit', 2, 'buildings',
     core.datasets_updated_through(array['dob_now_filings', 'dob_legacy_filings', 'housing_database'])),
    ('finished', 3, 'buildings',
     core.datasets_updated_through(
       array['dob_now_certificates', 'dob_legacy_certificates', 'hpd_production_buildings'])),
    ('lottery_opened', 4, 'buildings', core.datasets_updated_through(array['lotteries'])),
    ('landuse_approved', 5, 'projects', core.datasets_updated_through(array['landuse_projects'])),
    ('first_public_trace', 6, 'projects',
     core.datasets_updated_through(
       array['review_projects', 'landuse_projects', 'dob_now_filings', 'dob_legacy_filings']))
),
quarters as (
  select
    core.fiscal_year(d::date) as fiscal_year,
    core.fiscal_quarter(d::date) as quarter
  from generate_series(date '2013-07-01', (select max(data_through) from steps), interval '3 months') d
),
started as (
  select
    'started'::text as step,
    core.fiscal_year(p.start_date) as fiscal_year,
    core.fiscal_quarter(p.start_date) as quarter,
    sum(p.counted_homes) as homes,
    count(*) as units,
    bool_or(p.homes_are_estimated) as has_estimated,
    array_agg(distinct p.rule_id order by p.rule_id) as rule_ids,
    (array_agg(r.confidence order by core.confidence_rank(r.confidence)))[1] as lowest_confidence
  from core.projects p
  join core.counting_rules r on r.rule_id = p.rule_id
  where p.source = 'hpd' and r.counts = 'yes' and p.start_date is not null
  group by 2, 3
),
events as (
  select
    t.item as step,
    core.fiscal_year(t.starts_on) as fiscal_year,
    core.fiscal_quarter(t.starts_on) as quarter,
    case when t.is_candidate then t.project_homes else t.building_homes end as homes,
    t.is_candidate and t.homes_are_estimated as is_estimated,
    t.rule_id,
    t.confidence
  from mart.project_timeline t
  where t.kind = 'milestone' and not t.is_estimated
    and (t.item in ('first_permit', 'finished', 'lottery_opened')
         or (t.item in ('landuse_approved', 'first_public_trace') and t.is_candidate))
),
event_totals as (
  select
    step,
    fiscal_year,
    quarter,
    sum(homes) as homes,
    count(*) as units,
    bool_or(is_estimated) as has_estimated,
    array_agg(distinct rule_id order by rule_id) filter (where rule_id is not null) as rule_ids,
    (array_agg(confidence order by core.confidence_rank(confidence))
      filter (where confidence is not null))[1] as lowest_confidence
  from events
  group by 1, 2, 3
),
totals as (
  select * from started
  union all
  select * from event_totals
)
select
  q.fiscal_year,
  q.quarter,
  core.fiscal_quarter_start(q.fiscal_year, q.quarter) as first_day,
  core.fiscal_quarter_end(q.fiscal_year, q.quarter) as last_day,
  s.step,
  s.step_order,
  s.unit,
  s.data_through,
  case
    when s.data_through >= core.fiscal_quarter_end(q.fiscal_year, q.quarter) then 'full'
    when s.data_through >= core.fiscal_quarter_start(q.fiscal_year, q.quarter) then 'partial'
    else 'none'
  end as coverage,
  case when s.data_through >= core.fiscal_quarter_start(q.fiscal_year, q.quarter)
       then coalesce(t.homes, 0) end as homes,
  case when s.data_through >= core.fiscal_quarter_start(q.fiscal_year, q.quarter)
       then coalesce(t.units, 0) end as units,
  coalesce(t.has_estimated, false) as has_estimated_homes,
  coalesce(t.rule_ids, '{}') as rule_ids,
  t.lowest_confidence
from quarters q
cross join steps s
left join totals t
  on t.step = s.step and t.fiscal_year = q.fiscal_year and t.quarter = q.quarter;

create unique index quarterly_activity_key on mart.quarterly_activity (fiscal_year, quarter, step);

-- Citywide residential new building jobs first permitted in each fiscal quarter, by borough:
-- every new home, market-rate included. The same job rules as mart.fuel: one job across
-- sources, its earliest permit date, the Housing Database's proposed homes and borough when it
-- has the job, withdrawn jobs and jobs with no homes left out. data_through is the latest permit
-- date in the data; the quarter holding it is partial.
create materialized view mart.permits_quarterly as
with jobs as (
  select
    job_number,
    min(first_permit_on) as first_permit_on,
    bool_or(is_withdrawn) as is_withdrawn,
    coalesce(max(proposed_homes) filter (where dataset_key = 'housing_database'),
             max(proposed_homes)) as proposed_homes,
    coalesce(min(borough) filter (where dataset_key = 'housing_database'), min(borough)) as borough
  from core.new_building_jobs
  group by job_number
),
permitted as (
  select * from jobs
  where not is_withdrawn and proposed_homes > 0 and first_permit_on >= date '2013-07-01'
),
through as (
  select max(first_permit_on) as data_through from permitted
),
quarters as (
  select core.fiscal_year(d::date) as fiscal_year, core.fiscal_quarter(d::date) as quarter
  from generate_series(date '2013-07-01', (select data_through from through), interval '3 months') d
),
boroughs(borough) as (
  values (1::smallint), (2::smallint), (3::smallint), (4::smallint), (5::smallint), (null::smallint)
),
totals as (
  select
    core.fiscal_year(first_permit_on) as fiscal_year,
    core.fiscal_quarter(first_permit_on) as quarter,
    borough,
    count(*) as jobs,
    sum(proposed_homes) as homes
  from permitted
  group by 1, 2, 3
)
select
  q.fiscal_year,
  q.quarter,
  core.fiscal_quarter_start(q.fiscal_year, q.quarter) as first_day,
  core.fiscal_quarter_end(q.fiscal_year, q.quarter) as last_day,
  b.borough,
  coalesce(t.jobs, 0) as jobs,
  coalesce(t.homes, 0) as homes,
  case when th.data_through >= core.fiscal_quarter_end(q.fiscal_year, q.quarter)
       then 'full' else 'partial' end as coverage,
  th.data_through
from quarters q
cross join boroughs b
cross join through th
left join totals t
  on t.fiscal_year = q.fiscal_year and t.quarter = q.quarter
 and t.borough is not distinct from b.borough
where b.borough is not null or t.jobs is not null;

create unique index permits_quarterly_key
  on mart.permits_quarterly (fiscal_year, quarter, coalesce(borough, 0));

-- Homes started under rules that count, by fiscal year, split four ways: income band, channel,
-- zoning path and borough. Each split adds up to the scoreboard's started homes for the year.
-- Homes the agency doesn't place in an income band are 'not_reported'.
create materialized view mart.homes_mix as
with counted as (
  select p.*, r.confidence
  from core.projects p
  join core.counting_rules r on r.rule_id = p.rule_id
  where p.source = 'hpd' and r.counts = 'yes' and p.start_date is not null
),
parts as (
  select core.fiscal_year(c.start_date) as fiscal_year, 'income_band' as dimension,
         x.category, x.category_order, x.homes, c.rule_id, c.confidence
  from counted c
  cross join lateral (
    values
      ('0_30', 1, coalesce(c.homes_0_30_ami, 0)),
      ('31_50', 2, coalesce(c.homes_31_50_ami, 0)),
      ('51_80', 3, coalesce(c.homes_51_80_ami, 0)),
      ('81_120', 4, coalesce(c.homes_81_120_ami, 0)),
      ('121_165', 5, coalesce(c.homes_121_165_ami, 0)),
      ('not_reported', 6, greatest(c.counted_homes - coalesce(c.homes_0_30_ami, 0)
        - coalesce(c.homes_31_50_ami, 0) - coalesce(c.homes_51_80_ami, 0)
        - coalesce(c.homes_81_120_ami, 0) - coalesce(c.homes_121_165_ami, 0), 0))
  ) as x(category, category_order, homes)
  union all
  select core.fiscal_year(start_date), 'channel', coalesce(channel, 'unknown'),
         case channel when 'city_financed' then 1 when 'required_share' then 2 else 3 end,
         counted_homes, rule_id, confidence
  from counted
  union all
  select core.fiscal_year(start_date), 'path', coalesce(path, 'unknown'),
         case path when 'as_of_right' then 1 when 'rezoning' then 2 else 3 end,
         counted_homes, rule_id, confidence
  from counted
  union all
  select core.fiscal_year(start_date), 'borough', coalesce(borough::text, 'unknown'),
         coalesce(borough::int, 6), counted_homes, rule_id, confidence
  from counted
)
select
  fiscal_year,
  dimension,
  category,
  category_order,
  sum(homes) as homes,
  coalesce(array_agg(distinct rule_id order by rule_id) filter (where homes > 0), '{}') as rule_ids,
  (array_agg(confidence order by core.confidence_rank(confidence)) filter (where homes > 0))[1]
    as lowest_confidence
from parts
where fiscal_year >= 2014
group by 1, 2, 3, 4;

create unique index homes_mix_key on mart.homes_mix (fiscal_year, dimension, category);

-- migrate:down

drop materialized view if exists mart.homes_mix;
drop materialized view if exists mart.permits_quarterly;
drop materialized view if exists mart.quarterly_activity;
alter table core.new_building_jobs drop column if exists borough;
drop function if exists core.datasets_updated_through(text[]);
drop function if exists core.fiscal_quarter_end(int, int);
drop function if exists core.fiscal_quarter_start(int, int);
drop function if exists core.fiscal_quarter(date);

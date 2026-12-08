-- migrate:up

-- Milestone 3: stages and benchmarks. core.milestones and core.stage_spans are rebuilt from
-- core links and raw dates on every `pipeline stages` run.

alter table core.milestones
  add constraint milestones_name check (milestone in (
    'first_public_trace', 'review_filed', 'landuse_filed', 'landuse_certified',
    'landuse_approved', 'started', 'nb_filed', 'first_permit', 'finished',
    'final_certificate', 'lottery_opened', 'occupied'
  ));

create index milestones_project on core.milestones (project_id);
create index milestones_building on core.milestones (building_id);

-- Building-level stages (permitting, construction, lease-up and the clocks) carry building_id;
-- project-level stages (land use and predevelopment) leave it null.
alter table core.stage_spans
  add column building_id  text,
  add column is_estimated boolean not null default false,
  add column days         int,
  add constraint stage_spans_stage check (stage in (
    'precertification', 'land_use_review', 'predevelopment', 'permitting', 'construction',
    'lease_up', 'official_clock', 'real_clock', 'real_clock_to_occupied'
  ));

create index stage_spans_project on core.stage_spans (project_id);
create index stage_spans_stage_idx on core.stage_spans (stage);

-- Median and 80th percentile days by stage, path and project type (the channel), with "all"
-- rows for path and type. Closed spans only, from new construction graded A or B; candidate
-- projects and down payment assistance are left out. Building stages use the building's grade.
create materialized view mart.stage_benchmarks as
with spans as (
  select
    s.stage,
    p.path,
    p.channel as project_type,
    s.project_id,
    s.building_id,
    s.days,
    s.is_open,
    s.is_estimated
  from core.stage_spans s
  join core.projects p using (project_id)
  left join core.buildings b on b.building_id = s.building_id
  where p.is_new_construction
    and not p.is_candidate
    and p.rule_id is distinct from 'down_payment_assistance'
    and coalesce(b.is_new_construction, true)
    and coalesce(b.quality_grade, p.quality_grade) in ('A', 'B')
)
select
  stage,
  case when grouping(path) = 1 then 'all' else path end as path,
  case when grouping(project_type) = 1 then 'all' else project_type end as project_type,
  count(*) filter (where not is_open) as closed_spans,
  count(distinct building_id) filter (where not is_open) as buildings,
  count(distinct project_id) filter (where not is_open) as projects,
  percentile_cont(0.5) within group (order by days) filter (where not is_open) as median_days,
  percentile_cont(0.8) within group (order by days) filter (where not is_open) as p80_days,
  count(*) filter (where is_open) as open_spans,
  avg(case when is_estimated then 1.0 else 0.0 end) filter (where not is_open) as estimated_share
from spans
group by grouping sets ((stage, path, project_type), (stage, path), (stage, project_type), (stage));

create unique index stage_benchmarks_key on mart.stage_benchmarks (stage, path, project_type);

-- migrate:down

drop materialized view if exists mart.stage_benchmarks;
drop index if exists core.stage_spans_stage_idx;
drop index if exists core.stage_spans_project;
alter table core.stage_spans
  drop constraint if exists stage_spans_stage,
  drop column if exists building_id,
  drop column if exists is_estimated,
  drop column if exists days;
drop index if exists core.milestones_building;
drop index if exists core.milestones_project;
alter table core.milestones drop constraint if exists milestones_name;

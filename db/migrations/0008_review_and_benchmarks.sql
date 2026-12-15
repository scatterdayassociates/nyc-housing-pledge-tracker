-- migrate:up

-- Milestone 7, part 2: the link review queue and our stage times against published figures.

-- Every queued link with what a reviewer needs to decide it, and the latest decision saved since
-- (a decision applies at the next `pipeline link`, so the link stays queued until then). The one
-- definition of the queue: `pipeline review` writes its spreadsheet from this view, and the admin
-- review page reads it through the review connection (DECISIONS.md, fix A).
create view core.link_review_queue as
select
  l.project_id,
  p.name as project_name,
  b.addresses as project_address,
  p.start_date as project_start,
  b.homes as project_homes,
  b.lots as project_lots,
  l.dataset_key,
  l.record_key,
  l.method,
  l.score,
  l.matched_on,
  l.source_date as record_date,
  coalesce(r.payload->>'project_name', r.payload->>'lottery_name') as record_name,
  coalesce(r.payload->>'project_brief', r.payload->>'project_description',
           r.payload->>'lead_agency') as record_detail,
  case l.dataset_key
    when 'landuse_projects' then 'https://zap.planning.nyc.gov/projects/' || (r.payload->>'project_id')
    when 'review_projects' then r.payload->>'url'
  end as record_url,
  coalesce(r.payload->>'ceqr', r.payload->>'project_id') as record_reference,
  coalesce(r.payload->>'lead_agency', r.payload->>'ceqr_leadagency') as record_lead_agency,
  r.payload->>'primary_applicant' as record_applicant,
  rl.lots as record_lots,
  d.decision as saved_decision,
  d.reviewer as saved_by,
  d.decided_at as saved_at,
  d.note as saved_note
from core.project_links l
join core.projects p using (project_id)
left join lateral (
  select string_agg(distinct coalesce(address, bbl), '; ') as addresses,
         sum(counted_homes) as homes,
         array_agg(distinct bbl order by bbl) filter (where bbl is not null) as lots
  from core.buildings b where b.project_id = l.project_id and not b.is_confidential
) b on true
left join raw.records r on r.dataset_key = l.dataset_key and r.record_key = l.record_key
left join lateral (
  -- The record's own lots as block and lot pairs, such as 919/59 (the borough is the record's).
  select array_agg(distinct x.lot order by x.lot) as lots
  from (
    select (k.payload->>'block')::int || '/' || (k.payload->>'lot')::int as lot
    from raw.records k
    where l.dataset_key = 'review_projects' and k.dataset_key = 'review_locations'
      and k.missing_since is null and k.payload->>'ceqr' = r.payload->>'ceqr'
      and k.payload->>'block' ~ '^\d+$' and k.payload->>'lot' ~ '^\d+$'
    union all
    select coalesce(nullif(k.payload->>'validated_block', ''), k.payload->>'unverified_block')::int
           || '/' || coalesce(nullif(k.payload->>'validated_lot', ''), k.payload->>'unverified_lot')::int
    from raw.records k
    where l.dataset_key = 'landuse_projects' and k.dataset_key = 'landuse_lots'
      and k.missing_since is null and k.payload->>'project_id' = r.payload->>'project_id'
      and coalesce(nullif(k.payload->>'validated_block', ''), k.payload->>'unverified_block') ~ '^\d+$'
      and coalesce(nullif(k.payload->>'validated_lot', ''), k.payload->>'unverified_lot') ~ '^\d+$'
  ) x
) rl on true
left join lateral (
  select decision, reviewer, decided_at, note
  from core.link_reviews v
  where v.project_id = l.project_id and v.dataset_key = l.dataset_key
    and v.record_key = l.record_key
  order by decided_at desc
  limit 1
) d on true
where l.status = 'queued';

-- Every published stage time, and for the seven that measure a stretch we measure too, our figure
-- beside it (comparison_order is null for the rest). The pairs are fixed here; a test checks that
-- every pair finds its row in mart.stage_benchmarks. Refreshed after mart.stage_benchmarks, which
-- it reads. The Bottlenecks screen takes each benchmark's source name from here.
create materialized view mart.benchmark_comparison as
with pairs (measure, comparison_order, stage, path, project_type) as (
  values
    ('official_clock_median', 1, 'official_clock', 'all', 'city_financed'),
    ('real_clock_median', 2, 'real_clock', 'all', 'city_financed'),
    ('precertification_and_environmental_review', 3, 'precertification', 'all', 'all'),
    ('predevelopment_and_financing', 4, 'predevelopment', 'all', 'city_financed'),
    ('construction_after_permits', 5, 'construction', 'all', 'required_share'),
    ('lease_up_median', 6, 'lease_up', 'all', 'all'),
    ('conception_to_move_in', 7, 'real_clock_to_occupied', 'all', 'city_financed')
)
select
  b.measure,
  pr.comparison_order,
  pr.stage,
  pr.path,
  pr.project_type,
  s.median_days as our_median_days,
  s.p80_days as our_p80_days,
  s.closed_spans as our_spans,
  s.buildings as our_buildings,
  s.projects as our_projects,
  s.estimated_share as our_estimated_share,
  b.value_low,
  b.value_high,
  b.unit,
  b.value_text,
  b.kind,
  b.source,
  b.source_url,
  b.note
from core.published_benchmarks b
left join pairs pr using (measure)
left join mart.stage_benchmarks s
  on s.stage = pr.stage and s.path = pr.path and s.project_type = pr.project_type;

create unique index benchmark_comparison_key on mart.benchmark_comparison (measure);

-- migrate:down

drop materialized view if exists mart.benchmark_comparison;
drop view if exists core.link_review_queue;

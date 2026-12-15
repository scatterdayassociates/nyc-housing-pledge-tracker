\restrict dbmate

-- Dumped from database version 16.15 (Debian 16.15-1.pgdg13+2)
-- Dumped by pg_dump version 18.4 (Homebrew)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: core; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA core;


--
-- Name: mart; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA mart;


--
-- Name: raw; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA raw;


--
-- Name: confidence_rank(text); Type: FUNCTION; Schema: core; Owner: -
--

CREATE FUNCTION core.confidence_rank(confidence text) RETURNS integer
    LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
    AS $$ select array_position(array['low', 'medium', 'medium_high', 'high'], confidence) $$;


--
-- Name: datasets_updated_through(text[]); Type: FUNCTION; Schema: core; Owner: -
--

CREATE FUNCTION core.datasets_updated_through(dataset_keys text[]) RETURNS date
    LANGUAGE sql STABLE
    AS $$
  select (max(source_updated_at) at time zone 'America/New_York')::date
  from raw.dataset_runs
  where status = 'success' and dataset_key = any(dataset_keys)
$$;


--
-- Name: fiscal_quarter(date); Type: FUNCTION; Schema: core; Owner: -
--

CREATE FUNCTION core.fiscal_quarter(d date) RETURNS smallint
    LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
    AS $$ select ((((extract(month from d)::int + 5) % 12) / 3) + 1)::smallint $$;


--
-- Name: fiscal_quarter_end(integer, integer); Type: FUNCTION; Schema: core; Owner: -
--

CREATE FUNCTION core.fiscal_quarter_end(fy integer, q integer) RETURNS date
    LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
    AS $$ select (make_date(fy - 1, 7, 1) + make_interval(months => q * 3) - interval '1 day')::date $$;


--
-- Name: fiscal_quarter_start(integer, integer); Type: FUNCTION; Schema: core; Owner: -
--

CREATE FUNCTION core.fiscal_quarter_start(fy integer, q integer) RETURNS date
    LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
    AS $$ select (make_date(fy - 1, 7, 1) + make_interval(months => (q - 1) * 3))::date $$;


--
-- Name: fiscal_year(date); Type: FUNCTION; Schema: core; Owner: -
--

CREATE FUNCTION core.fiscal_year(d date) RETURNS smallint
    LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
    AS $$ select (extract(year from d)::int + case when extract(month from d) >= 7 then 1 else 0 end)::smallint $$;


--
-- Name: fiscal_year_end(integer); Type: FUNCTION; Schema: core; Owner: -
--

CREATE FUNCTION core.fiscal_year_end(fy integer) RETURNS date
    LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
    AS $$ select make_date(fy, 6, 30) $$;


--
-- Name: fiscal_year_start(integer); Type: FUNCTION; Schema: core; Owner: -
--

CREATE FUNCTION core.fiscal_year_start(fy integer) RETURNS date
    LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
    AS $$ select make_date(fy - 1, 7, 1) $$;


--
-- Name: production_data_through(); Type: FUNCTION; Schema: core; Owner: -
--

CREATE FUNCTION core.production_data_through() RETURNS date
    LANGUAGE sql STABLE
    AS $$
  select least(
    (date_trunc('quarter', max(p.start_date)::timestamp) + interval '3 months' - interval '1 day')::date,
    (select (max(r.source_updated_at) at time zone 'America/New_York')::date
       from raw.dataset_runs r
      where r.dataset_key = 'hpd_production_buildings' and r.status = 'success')
  )
  from core.projects p
  where p.source = 'hpd'
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: bottleneck_flags; Type: TABLE; Schema: core; Owner: -
--

CREATE TABLE core.bottleneck_flags (
    run_at timestamp with time zone NOT NULL,
    stage text NOT NULL,
    stage_order smallint NOT NULL,
    red_count smallint NOT NULL,
    measured_count smallint NOT NULL,
    flag_threshold smallint NOT NULL,
    is_flagged boolean NOT NULL,
    window_start date NOT NULL,
    window_end date NOT NULL,
    note text
);


--
-- Name: bottleneck_measures; Type: TABLE; Schema: core; Owner: -
--

CREATE TABLE core.bottleneck_measures (
    run_at timestamp with time zone NOT NULL,
    stage text NOT NULL,
    stage_order smallint NOT NULL,
    measure text NOT NULL,
    measure_order smallint NOT NULL,
    value numeric,
    unit text NOT NULL,
    threshold numeric,
    red_when text,
    compared_with text,
    benchmark_measure text,
    source_url text,
    status text NOT NULL,
    basis_count integer,
    population text NOT NULL,
    note text,
    window_start date NOT NULL,
    window_end date NOT NULL,
    CONSTRAINT bottleneck_measures_measure_check CHECK ((measure = ANY (ARRAY['median_days'::text, 'flow_ratio'::text, 'queue_trend'::text, 'stalled_share'::text, 'real_clock_share'::text]))),
    CONSTRAINT bottleneck_measures_status_check CHECK ((status = ANY (ARRAY['red'::text, 'clear'::text, 'not_measured'::text, 'context'::text])))
);


--
-- Name: buildings; Type: TABLE; Schema: core; Owner: -
--

CREATE TABLE core.buildings (
    building_id text NOT NULL,
    project_id text NOT NULL,
    bin text,
    bbl text,
    base_bbl text,
    address text,
    counted_homes integer,
    start_date date,
    completion_date date,
    is_new_construction boolean DEFAULT false NOT NULL,
    is_confidential boolean DEFAULT false NOT NULL,
    house_number text,
    street_name text,
    address_key text,
    quality_grade character(1),
    grade_reason text,
    CONSTRAINT buildings_quality_grade_check CHECK ((quality_grade = ANY (ARRAY['A'::bpchar, 'B'::bpchar, 'C'::bpchar])))
);


--
-- Name: counting_rules; Type: TABLE; Schema: core; Owner: -
--

CREATE TABLE core.counting_rules (
    rule_id text NOT NULL,
    program text NOT NULL,
    channel text NOT NULL,
    counts text NOT NULL,
    counts_when text,
    confidence text NOT NULL,
    basis text NOT NULL,
    sources text[] DEFAULT '{}'::text[] NOT NULL,
    last_checked date NOT NULL,
    CONSTRAINT counting_rules_channel_check CHECK ((channel = ANY (ARRAY['city_financed'::text, 'required_share'::text, 'unknown'::text]))),
    CONSTRAINT counting_rules_confidence_check CHECK ((confidence = ANY (ARRAY['high'::text, 'medium_high'::text, 'medium'::text, 'low'::text]))),
    CONSTRAINT counting_rules_counts_check CHECK ((counts = ANY (ARRAY['yes'::text, 'no'::text, 'city_counts_no_new_home'::text])))
);


--
-- Name: districts; Type: TABLE; Schema: core; Owner: -
--

CREATE TABLE core.districts (
    community_district smallint NOT NULL,
    borough smallint NOT NULL,
    name text NOT NULL,
    fast_track boolean DEFAULT false NOT NULL,
    target_total_2030 integer,
    target_affordable_2030 integer
);


--
-- Name: forecast; Type: TABLE; Schema: core; Owner: -
--

CREATE TABLE core.forecast (
    run_at timestamp with time zone NOT NULL,
    kind text NOT NULL,
    as_of date NOT NULL,
    scenario text NOT NULL,
    fiscal_year smallint NOT NULL,
    channel text NOT NULL,
    runs integer NOT NULL,
    p10 numeric NOT NULL,
    p50 numeric NOT NULL,
    p90 numeric NOT NULL,
    first_fiscal_year smallint NOT NULL,
    cumulative_p10 numeric NOT NULL,
    cumulative_p50 numeric NOT NULL,
    cumulative_p90 numeric NOT NULL,
    pipeline_p50 numeric,
    arrivals_p50 numeric,
    actual_homes numeric,
    is_within_band boolean,
    rule_ids text[] NOT NULL,
    lowest_confidence text,
    method text NOT NULL,
    CONSTRAINT forecast_channel_check CHECK ((channel = ANY (ARRAY['city_financed'::text, 'required_share'::text, 'all'::text]))),
    CONSTRAINT forecast_kind_check CHECK ((kind = ANY (ARRAY['live'::text, 'backtest'::text])))
);


--
-- Name: link_reviews; Type: TABLE; Schema: core; Owner: -
--

CREATE TABLE core.link_reviews (
    dataset_key text NOT NULL,
    record_key text NOT NULL,
    project_id text NOT NULL,
    decision text NOT NULL,
    reviewer text NOT NULL,
    decided_at timestamp with time zone DEFAULT now() NOT NULL,
    note text,
    CONSTRAINT link_reviews_decision_check CHECK ((decision = ANY (ARRAY['accept'::text, 'reject'::text])))
);


--
-- Name: project_links; Type: TABLE; Schema: core; Owner: -
--

CREATE TABLE core.project_links (
    project_id text NOT NULL,
    dataset_key text NOT NULL,
    record_key text NOT NULL,
    method text NOT NULL,
    score numeric NOT NULL,
    status text NOT NULL,
    building_id text,
    matched_on text,
    source_date date,
    superseded_by_review boolean DEFAULT false NOT NULL,
    CONSTRAINT project_links_status_check CHECK ((status = ANY (ARRAY['auto'::text, 'queued'::text, 'accepted'::text, 'rejected'::text])))
);


--
-- Name: projects; Type: TABLE; Schema: core; Owner: -
--

CREATE TABLE core.projects (
    project_id text NOT NULL,
    name text,
    borough smallint,
    community_district smallint,
    council_district smallint,
    channel text NOT NULL,
    rule_id text,
    path text NOT NULL,
    public_land boolean,
    is_new_construction boolean NOT NULL,
    quality_grade character(1),
    total_homes integer,
    counted_homes integer,
    homes_0_30_ami integer,
    homes_31_50_ami integer,
    homes_51_80_ami integer,
    homes_81_120_ami integer,
    homes_121_165_ami integer,
    source text DEFAULT 'hpd'::text NOT NULL,
    is_candidate boolean DEFAULT false NOT NULL,
    program_group text,
    planned_tax_benefit text,
    start_date date,
    completion_date date,
    homes_are_estimated boolean DEFAULT false NOT NULL,
    grade_reason text,
    visible_on date,
    CONSTRAINT projects_channel_check CHECK ((channel = ANY (ARRAY['city_financed'::text, 'required_share'::text, 'unknown'::text]))),
    CONSTRAINT projects_path_check CHECK ((path = ANY (ARRAY['rezoning'::text, 'as_of_right'::text, 'unknown'::text]))),
    CONSTRAINT projects_quality_grade_check CHECK ((quality_grade = ANY (ARRAY['A'::bpchar, 'B'::bpchar, 'C'::bpchar]))),
    CONSTRAINT projects_source_check CHECK ((source = ANY (ARRAY['hpd'::text, 'candidate'::text])))
);


--
-- Name: records; Type: TABLE; Schema: raw; Owner: -
--

CREATE TABLE raw.records (
    dataset_key text NOT NULL,
    record_key text NOT NULL,
    payload jsonb NOT NULL,
    payload_hash text NOT NULL,
    first_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    missing_since timestamp with time zone
);


--
-- Name: link_review_queue; Type: VIEW; Schema: core; Owner: -
--

CREATE VIEW core.link_review_queue AS
 SELECT l.project_id,
    p.name AS project_name,
    b.addresses AS project_address,
    p.start_date AS project_start,
    b.homes AS project_homes,
    b.lots AS project_lots,
    l.dataset_key,
    l.record_key,
    l.method,
    l.score,
    l.matched_on,
    l.source_date AS record_date,
    COALESCE((r.payload ->> 'project_name'::text), (r.payload ->> 'lottery_name'::text)) AS record_name,
    COALESCE((r.payload ->> 'project_brief'::text), (r.payload ->> 'project_description'::text), (r.payload ->> 'lead_agency'::text)) AS record_detail,
        CASE l.dataset_key
            WHEN 'landuse_projects'::text THEN ('https://zap.planning.nyc.gov/projects/'::text || (r.payload ->> 'project_id'::text))
            WHEN 'review_projects'::text THEN (r.payload ->> 'url'::text)
            ELSE NULL::text
        END AS record_url,
    COALESCE((r.payload ->> 'ceqr'::text), (r.payload ->> 'project_id'::text)) AS record_reference,
    COALESCE((r.payload ->> 'lead_agency'::text), (r.payload ->> 'ceqr_leadagency'::text)) AS record_lead_agency,
    (r.payload ->> 'primary_applicant'::text) AS record_applicant,
    rl.lots AS record_lots,
    d.decision AS saved_decision,
    d.reviewer AS saved_by,
    d.decided_at AS saved_at,
    d.note AS saved_note
   FROM (((((core.project_links l
     JOIN core.projects p USING (project_id))
     LEFT JOIN LATERAL ( SELECT string_agg(DISTINCT COALESCE(b_1.address, b_1.bbl), '; '::text) AS addresses,
            sum(b_1.counted_homes) AS homes,
            array_agg(DISTINCT b_1.bbl ORDER BY b_1.bbl) FILTER (WHERE (b_1.bbl IS NOT NULL)) AS lots
           FROM core.buildings b_1
          WHERE ((b_1.project_id = l.project_id) AND (NOT b_1.is_confidential))) b ON (true))
     LEFT JOIN raw.records r ON (((r.dataset_key = l.dataset_key) AND (r.record_key = l.record_key))))
     LEFT JOIN LATERAL ( SELECT array_agg(DISTINCT x.lot ORDER BY x.lot) AS lots
           FROM ( SELECT ((((k.payload ->> 'block'::text))::integer || '/'::text) || ((k.payload ->> 'lot'::text))::integer) AS lot
                   FROM raw.records k
                  WHERE ((l.dataset_key = 'review_projects'::text) AND (k.dataset_key = 'review_locations'::text) AND (k.missing_since IS NULL) AND ((k.payload ->> 'ceqr'::text) = (r.payload ->> 'ceqr'::text)) AND ((k.payload ->> 'block'::text) ~ '^\d+$'::text) AND ((k.payload ->> 'lot'::text) ~ '^\d+$'::text))
                UNION ALL
                 SELECT (((COALESCE(NULLIF((k.payload ->> 'validated_block'::text), ''::text), (k.payload ->> 'unverified_block'::text)))::integer || '/'::text) || (COALESCE(NULLIF((k.payload ->> 'validated_lot'::text), ''::text), (k.payload ->> 'unverified_lot'::text)))::integer)
                   FROM raw.records k
                  WHERE ((l.dataset_key = 'landuse_projects'::text) AND (k.dataset_key = 'landuse_lots'::text) AND (k.missing_since IS NULL) AND ((k.payload ->> 'project_id'::text) = (r.payload ->> 'project_id'::text)) AND (COALESCE(NULLIF((k.payload ->> 'validated_block'::text), ''::text), (k.payload ->> 'unverified_block'::text)) ~ '^\d+$'::text) AND (COALESCE(NULLIF((k.payload ->> 'validated_lot'::text), ''::text), (k.payload ->> 'unverified_lot'::text)) ~ '^\d+$'::text))) x) rl ON (true))
     LEFT JOIN LATERAL ( SELECT v.decision,
            v.reviewer,
            v.decided_at,
            v.note
           FROM core.link_reviews v
          WHERE ((v.project_id = l.project_id) AND (v.dataset_key = l.dataset_key) AND (v.record_key = l.record_key))
          ORDER BY v.decided_at DESC
         LIMIT 1) d ON (true))
  WHERE (l.status = 'queued'::text);


--
-- Name: lot_map; Type: TABLE; Schema: core; Owner: -
--

CREATE TABLE core.lot_map (
    bbl text NOT NULL,
    base_bbl text NOT NULL,
    source text NOT NULL
);


--
-- Name: milestones; Type: TABLE; Schema: core; Owner: -
--

CREATE TABLE core.milestones (
    project_id text NOT NULL,
    building_id text,
    milestone text NOT NULL,
    occurred_on date NOT NULL,
    dataset_key text,
    record_key text,
    is_estimated boolean DEFAULT false NOT NULL,
    CONSTRAINT milestones_name CHECK ((milestone = ANY (ARRAY['first_public_trace'::text, 'review_filed'::text, 'landuse_filed'::text, 'landuse_certified'::text, 'landuse_approved'::text, 'started'::text, 'nb_filed'::text, 'first_permit'::text, 'finished'::text, 'final_certificate'::text, 'lottery_opened'::text, 'occupied'::text])))
);


--
-- Name: new_building_jobs; Type: TABLE; Schema: core; Owner: -
--

CREATE TABLE core.new_building_jobs (
    job_number text NOT NULL,
    dataset_key text NOT NULL,
    record_key text NOT NULL,
    filed_on date,
    first_permit_on date,
    is_withdrawn boolean NOT NULL,
    proposed_homes integer,
    borough smallint
);


--
-- Name: official_indicators; Type: TABLE; Schema: core; Owner: -
--

CREATE TABLE core.official_indicators (
    fiscal_year smallint NOT NULL,
    indicator text NOT NULL,
    value numeric NOT NULL,
    unit text NOT NULL,
    report text NOT NULL,
    source_url text NOT NULL,
    note text,
    report_rank integer DEFAULT 0 NOT NULL
);


--
-- Name: published_benchmarks; Type: TABLE; Schema: core; Owner: -
--

CREATE TABLE core.published_benchmarks (
    measure text NOT NULL,
    value_low numeric,
    value_high numeric,
    unit text NOT NULL,
    value_text text NOT NULL,
    kind text NOT NULL,
    source text NOT NULL,
    source_url text NOT NULL,
    note text
);


--
-- Name: reconciliation; Type: TABLE; Schema: core; Owner: -
--

CREATE TABLE core.reconciliation (
    run_at timestamp with time zone NOT NULL,
    indicator text NOT NULL,
    fiscal_year smallint,
    unit text NOT NULL,
    ours numeric,
    official numeric,
    report text,
    report_rank integer,
    is_newest boolean NOT NULL,
    source_url text,
    difference numeric,
    difference_share numeric,
    status text NOT NULL,
    is_gate boolean NOT NULL,
    note text,
    CONSTRAINT reconciliation_status_check CHECK ((status = ANY (ARRAY['pass'::text, 'warn'::text, 'stop'::text, 'info'::text])))
);


--
-- Name: reform_scorecard; Type: TABLE; Schema: core; Owner: -
--

CREATE TABLE core.reform_scorecard (
    run_at timestamp with time zone NOT NULL,
    reform_id text NOT NULL,
    name text NOT NULL,
    stage text NOT NULL,
    applies_to text NOT NULL,
    target_days numeric,
    target_text text NOT NULL,
    baseline_days numeric,
    baseline_text text,
    start_date date,
    start_basis text NOT NULL,
    status text NOT NULL,
    recent_median_days numeric,
    recent_spans integer,
    since_start_median_days numeric,
    since_start_spans integer,
    source text NOT NULL,
    source_url text NOT NULL,
    window_start date NOT NULL,
    window_end date NOT NULL,
    note text,
    CONSTRAINT reform_scorecard_status_check CHECK ((status = ANY (ARRAY['not_started'::text, 'no_start_date'::text, 'too_early'::text, 'within_target'::text, 'above_target'::text, 'not_tracked'::text])))
);


--
-- Name: reforms; Type: TABLE; Schema: core; Owner: -
--

CREATE TABLE core.reforms (
    reform_id text NOT NULL,
    name text NOT NULL,
    stage text NOT NULL,
    target_measure text NOT NULL,
    baseline_measure text,
    target_days numeric,
    saving_days numeric,
    target_kind text NOT NULL,
    applies_to text NOT NULL,
    start_date date,
    start_basis text NOT NULL,
    is_tracked boolean NOT NULL,
    source text NOT NULL,
    source_url text NOT NULL,
    note text,
    CONSTRAINT reforms_applies_to_check CHECK ((applies_to = ANY (ARRAY['all'::text, 'fast_track_districts'::text, 'publicly_financed'::text]))),
    CONSTRAINT reforms_target_kind_check CHECK ((target_kind = ANY (ARRAY['cap'::text, 'saving'::text])))
);


--
-- Name: source_catalog; Type: TABLE; Schema: core; Owner: -
--

CREATE TABLE core.source_catalog (
    source_key text NOT NULL,
    kind text NOT NULL,
    name text NOT NULL,
    publisher text,
    identifier text,
    url text,
    goes_to text,
    CONSTRAINT source_catalog_kind_check CHECK ((kind = ANY (ARRAY['dataset'::text, 'document'::text, 'seed'::text])))
);


--
-- Name: stage_spans; Type: TABLE; Schema: core; Owner: -
--

CREATE TABLE core.stage_spans (
    project_id text NOT NULL,
    stage text NOT NULL,
    entered_on date NOT NULL,
    exited_on date,
    is_open boolean NOT NULL,
    building_id text,
    is_estimated boolean DEFAULT false NOT NULL,
    days integer,
    CONSTRAINT stage_spans_stage CHECK ((stage = ANY (ARRAY['precertification'::text, 'land_use_review'::text, 'predevelopment'::text, 'permitting'::text, 'construction'::text, 'lease_up'::text, 'official_clock'::text, 'real_clock'::text, 'real_clock_to_occupied'::text])))
);


--
-- Name: targets; Type: TABLE; Schema: core; Owner: -
--

CREATE TABLE core.targets (
    metric text NOT NULL,
    fiscal_year smallint,
    value bigint NOT NULL,
    kind text NOT NULL,
    note text,
    source_url text,
    CONSTRAINT targets_kind_check CHECK ((kind = ANY (ARRAY['published'::text, 'interpolated'::text, 'derived'::text])))
);


--
-- Name: stage_benchmarks; Type: MATERIALIZED VIEW; Schema: mart; Owner: -
--

CREATE MATERIALIZED VIEW mart.stage_benchmarks AS
 WITH spans AS (
         SELECT s.stage,
            p.path,
            p.channel AS project_type,
            s.project_id,
            s.building_id,
            s.days,
            s.is_open,
            s.is_estimated
           FROM ((core.stage_spans s
             JOIN core.projects p USING (project_id))
             LEFT JOIN core.buildings b ON ((b.building_id = s.building_id)))
          WHERE (p.is_new_construction AND (NOT p.is_candidate) AND (p.rule_id IS DISTINCT FROM 'down_payment_assistance'::text) AND COALESCE(b.is_new_construction, true) AND (COALESCE(b.quality_grade, p.quality_grade) = ANY (ARRAY['A'::bpchar, 'B'::bpchar])))
        )
 SELECT stage,
        CASE
            WHEN (GROUPING(path) = 1) THEN 'all'::text
            ELSE path
        END AS path,
        CASE
            WHEN (GROUPING(project_type) = 1) THEN 'all'::text
            ELSE project_type
        END AS project_type,
    count(*) FILTER (WHERE (NOT is_open)) AS closed_spans,
    count(DISTINCT building_id) FILTER (WHERE (NOT is_open)) AS buildings,
    count(DISTINCT project_id) FILTER (WHERE (NOT is_open)) AS projects,
    percentile_cont((0.5)::double precision) WITHIN GROUP (ORDER BY ((days)::double precision)) FILTER (WHERE (NOT is_open)) AS median_days,
    percentile_cont((0.8)::double precision) WITHIN GROUP (ORDER BY ((days)::double precision)) FILTER (WHERE (NOT is_open)) AS p80_days,
    count(*) FILTER (WHERE is_open) AS open_spans,
    avg(
        CASE
            WHEN is_estimated THEN 1.0
            ELSE 0.0
        END) FILTER (WHERE (NOT is_open)) AS estimated_share
   FROM spans
  GROUP BY GROUPING SETS ((stage, path, project_type), (stage, path), (stage, project_type), (stage))
  WITH NO DATA;


--
-- Name: benchmark_comparison; Type: MATERIALIZED VIEW; Schema: mart; Owner: -
--

CREATE MATERIALIZED VIEW mart.benchmark_comparison AS
 WITH pairs(measure, comparison_order, stage, path, project_type) AS (
         VALUES ('official_clock_median'::text,1,'official_clock'::text,'all'::text,'city_financed'::text), ('real_clock_median'::text,2,'real_clock'::text,'all'::text,'city_financed'::text), ('precertification_and_environmental_review'::text,3,'precertification'::text,'all'::text,'all'::text), ('predevelopment_and_financing'::text,4,'predevelopment'::text,'all'::text,'city_financed'::text), ('construction_after_permits'::text,5,'construction'::text,'all'::text,'required_share'::text), ('lease_up_median'::text,6,'lease_up'::text,'all'::text,'all'::text), ('conception_to_move_in'::text,7,'real_clock_to_occupied'::text,'all'::text,'city_financed'::text)
        )
 SELECT b.measure,
    pr.comparison_order,
    pr.stage,
    pr.path,
    pr.project_type,
    s.median_days AS our_median_days,
    s.p80_days AS our_p80_days,
    s.closed_spans AS our_spans,
    s.buildings AS our_buildings,
    s.projects AS our_projects,
    s.estimated_share AS our_estimated_share,
    b.value_low,
    b.value_high,
    b.unit,
    b.value_text,
    b.kind,
    b.source,
    b.source_url,
    b.note
   FROM ((core.published_benchmarks b
     LEFT JOIN pairs pr USING (measure))
     LEFT JOIN mart.stage_benchmarks s ON (((s.stage = pr.stage) AND (s.path = pr.path) AND (s.project_type = pr.project_type))))
  WITH NO DATA;


--
-- Name: bottleneck_flags; Type: MATERIALIZED VIEW; Schema: mart; Owner: -
--

CREATE MATERIALIZED VIEW mart.bottleneck_flags AS
 SELECT run_at,
    stage,
    stage_order,
    red_count,
    measured_count,
    flag_threshold,
    is_flagged,
    window_start,
    window_end,
    note
   FROM core.bottleneck_flags
  WITH NO DATA;


--
-- Name: bottleneck_measures; Type: MATERIALIZED VIEW; Schema: mart; Owner: -
--

CREATE MATERIALIZED VIEW mart.bottleneck_measures AS
 SELECT run_at,
    stage,
    stage_order,
    measure,
    measure_order,
    value,
    unit,
    threshold,
    red_when,
    compared_with,
    benchmark_measure,
    source_url,
    status,
    basis_count,
    population,
    note,
    window_start,
    window_end
   FROM core.bottleneck_measures
  WITH NO DATA;


--
-- Name: district_progress; Type: MATERIALIZED VIEW; Schema: mart; Owner: -
--

CREATE MATERIALIZED VIEW mart.district_progress AS
 WITH pledge AS (
         SELECT core.fiscal_year_start((min(targets.fiscal_year))::integer) AS first_day
           FROM core.targets
          WHERE ((targets.metric = 'new_affordable'::text) AND (targets.fiscal_year IS NOT NULL))
        ), window_years AS (
         SELECT (core.fiscal_year((core.production_data_through() + 1)) - 5) AS first_fiscal_year,
            (core.fiscal_year((core.production_data_through() + 1)) - 1) AS last_fiscal_year
        ), counted AS (
         SELECT p.project_id,
            p.name,
            p.borough,
            p.community_district,
            p.council_district,
            p.channel,
            p.rule_id,
            p.path,
            p.public_land,
            p.is_new_construction,
            p.quality_grade,
            p.total_homes,
            p.counted_homes,
            p.homes_0_30_ami,
            p.homes_31_50_ami,
            p.homes_51_80_ami,
            p.homes_81_120_ami,
            p.homes_121_165_ami,
            p.source,
            p.is_candidate,
            p.program_group,
            p.planned_tax_benefit,
            p.start_date,
            p.completion_date,
            p.homes_are_estimated,
            p.grade_reason,
            r.confidence
           FROM (core.projects p
             JOIN core.counting_rules r ON ((r.rule_id = p.rule_id)))
          WHERE ((p.source = 'hpd'::text) AND (r.counts = 'yes'::text) AND (p.start_date IS NOT NULL))
        ), started AS (
         SELECT counted.community_district,
            sum(counted.counted_homes) FILTER (WHERE (counted.start_date >= ( SELECT pledge.first_day
                   FROM pledge))) AS started_homes_since_pledge,
            sum(counted.counted_homes) FILTER (WHERE ((core.fiscal_year(counted.start_date) >= ( SELECT window_years.first_fiscal_year
                   FROM window_years)) AND (core.fiscal_year(counted.start_date) <= ( SELECT window_years.last_fiscal_year
                   FROM window_years)))) AS started_homes_last_five_years,
            array_agg(DISTINCT counted.rule_id ORDER BY counted.rule_id) AS rule_ids,
            (array_agg(counted.confidence ORDER BY (core.confidence_rank(counted.confidence))))[1] AS lowest_confidence
           FROM counted
          GROUP BY counted.community_district
        ), building_now AS (
         SELECT p.community_district,
            sum(b.counted_homes) AS homes_under_construction
           FROM ((core.stage_spans s_1
             JOIN core.projects p USING (project_id))
             JOIN core.buildings b ON ((b.building_id = s_1.building_id)))
          WHERE ((s_1.stage = 'construction'::text) AND s_1.is_open AND (p.rule_id IS DISTINCT FROM 'down_payment_assistance'::text))
          GROUP BY p.community_district
        ), candidates_now AS (
         SELECT p.community_district,
            sum(p.counted_homes) AS candidate_homes_in_review
           FROM core.projects p
          WHERE (p.is_candidate AND p.is_new_construction AND (EXISTS ( SELECT 1
                   FROM core.stage_spans s_1
                  WHERE ((s_1.project_id = p.project_id) AND s_1.is_open AND (s_1.stage = ANY (ARRAY['precertification'::text, 'land_use_review'::text, 'predevelopment'::text]))))))
          GROUP BY p.community_district
        )
 SELECT d.community_district,
    d.borough,
    d.name,
    d.fast_track,
    d.target_total_2030,
    d.target_affordable_2030,
    COALESCE(s.started_homes_since_pledge, (0)::bigint) AS started_homes_since_pledge,
    COALESCE(s.started_homes_last_five_years, (0)::bigint) AS started_homes_last_five_years,
    ( SELECT window_years.first_fiscal_year
           FROM window_years) AS last_five_first_fiscal_year,
    ( SELECT window_years.last_fiscal_year
           FROM window_years) AS last_five_last_fiscal_year,
    COALESCE(n.homes_under_construction, (0)::bigint) AS homes_under_construction,
    COALESCE(c.candidate_homes_in_review, (0)::bigint) AS candidate_homes_in_review,
    COALESCE(s.rule_ids, '{}'::text[]) AS rule_ids,
    s.lowest_confidence
   FROM (((core.districts d
     LEFT JOIN started s USING (community_district))
     LEFT JOIN building_now n USING (community_district))
     LEFT JOIN candidates_now c USING (community_district))
  WITH NO DATA;


--
-- Name: forecast; Type: MATERIALIZED VIEW; Schema: mart; Owner: -
--

CREATE MATERIALIZED VIEW mart.forecast AS
 SELECT run_at,
    kind,
    as_of,
    scenario,
    fiscal_year,
    channel,
    runs,
    p10,
    p50,
    p90,
    first_fiscal_year,
    cumulative_p10,
    cumulative_p50,
    cumulative_p90,
    pipeline_p50,
    arrivals_p50,
    actual_homes,
    is_within_band,
    rule_ids,
    lowest_confidence,
    method
   FROM core.forecast
  WHERE (kind = 'live'::text)
  WITH NO DATA;


--
-- Name: forecast_backtest; Type: MATERIALIZED VIEW; Schema: mart; Owner: -
--

CREATE MATERIALIZED VIEW mart.forecast_backtest AS
 SELECT run_at,
    kind,
    as_of,
    scenario,
    fiscal_year,
    channel,
    runs,
    p10,
    p50,
    p90,
    first_fiscal_year,
    cumulative_p10,
    cumulative_p50,
    cumulative_p90,
    pipeline_p50,
    arrivals_p50,
    actual_homes,
    is_within_band,
    rule_ids,
    lowest_confidence,
    method
   FROM core.forecast
  WHERE (kind = 'backtest'::text)
  WITH NO DATA;


--
-- Name: fuel; Type: MATERIALIZED VIEW; Schema: mart; Owner: -
--

CREATE MATERIALIZED VIEW mart.fuel AS
 WITH jobs AS (
         SELECT new_building_jobs.job_number,
            min(new_building_jobs.filed_on) AS filed_on,
            min(new_building_jobs.first_permit_on) AS first_permit_on,
            bool_or(new_building_jobs.is_withdrawn) AS is_withdrawn,
            COALESCE(max(new_building_jobs.proposed_homes) FILTER (WHERE (new_building_jobs.dataset_key = 'housing_database'::text)), max(new_building_jobs.proposed_homes)) AS proposed_homes
           FROM core.new_building_jobs
          GROUP BY new_building_jobs.job_number
        ), residential AS (
         SELECT jobs.job_number,
            jobs.filed_on,
            jobs.first_permit_on,
            jobs.is_withdrawn,
            jobs.proposed_homes
           FROM jobs
          WHERE ((NOT jobs.is_withdrawn) AND (jobs.proposed_homes > 0))
        ), filed AS (
         SELECT core.fiscal_year(residential.filed_on) AS fiscal_year,
            count(*) AS jobs_filed,
            sum(residential.proposed_homes) AS homes_filed
           FROM residential
          WHERE (residential.filed_on IS NOT NULL)
          GROUP BY (core.fiscal_year(residential.filed_on))
        ), permitted AS (
         SELECT core.fiscal_year(residential.first_permit_on) AS fiscal_year,
            count(*) AS jobs_permitted,
            sum(residential.proposed_homes) AS homes_permitted
           FROM residential
          WHERE (residential.first_permit_on IS NOT NULL)
          GROUP BY (core.fiscal_year(residential.first_permit_on))
        )
 SELECT fiscal_year,
    COALESCE(f.jobs_filed, (0)::bigint) AS jobs_filed,
    COALESCE(f.homes_filed, (0)::bigint) AS homes_filed,
    COALESCE(p.jobs_permitted, (0)::bigint) AS jobs_permitted,
    COALESCE(p.homes_permitted, (0)::bigint) AS homes_permitted,
    (fiscal_year = core.fiscal_year(CURRENT_DATE)) AS is_current_year
   FROM (filed f
     FULL JOIN permitted p USING (fiscal_year))
  WHERE ((fiscal_year >= 2014) AND (fiscal_year <= core.fiscal_year(CURRENT_DATE)))
  WITH NO DATA;


--
-- Name: homes_mix; Type: MATERIALIZED VIEW; Schema: mart; Owner: -
--

CREATE MATERIALIZED VIEW mart.homes_mix AS
 WITH counted AS (
         SELECT p.project_id,
            p.name,
            p.borough,
            p.community_district,
            p.council_district,
            p.channel,
            p.rule_id,
            p.path,
            p.public_land,
            p.is_new_construction,
            p.quality_grade,
            p.total_homes,
            p.counted_homes,
            p.homes_0_30_ami,
            p.homes_31_50_ami,
            p.homes_51_80_ami,
            p.homes_81_120_ami,
            p.homes_121_165_ami,
            p.source,
            p.is_candidate,
            p.program_group,
            p.planned_tax_benefit,
            p.start_date,
            p.completion_date,
            p.homes_are_estimated,
            p.grade_reason,
            p.visible_on,
            r.confidence
           FROM (core.projects p
             JOIN core.counting_rules r ON ((r.rule_id = p.rule_id)))
          WHERE ((p.source = 'hpd'::text) AND (r.counts = 'yes'::text) AND (p.start_date IS NOT NULL))
        ), parts AS (
         SELECT core.fiscal_year(c.start_date) AS fiscal_year,
            'income_band'::text AS dimension,
            x.category,
            x.category_order,
            x.homes,
            c.rule_id,
            c.confidence
           FROM (counted c
             CROSS JOIN LATERAL ( VALUES ('0_30'::text,1,COALESCE(c.homes_0_30_ami, 0)), ('31_50'::text,2,COALESCE(c.homes_31_50_ami, 0)), ('51_80'::text,3,COALESCE(c.homes_51_80_ami, 0)), ('81_120'::text,4,COALESCE(c.homes_81_120_ami, 0)), ('121_165'::text,5,COALESCE(c.homes_121_165_ami, 0)), ('not_reported'::text,6,GREATEST((((((c.counted_homes - COALESCE(c.homes_0_30_ami, 0)) - COALESCE(c.homes_31_50_ami, 0)) - COALESCE(c.homes_51_80_ami, 0)) - COALESCE(c.homes_81_120_ami, 0)) - COALESCE(c.homes_121_165_ami, 0)), 0))) x(category, category_order, homes))
        UNION ALL
         SELECT core.fiscal_year(counted.start_date) AS fiscal_year,
            'channel'::text,
            COALESCE(counted.channel, 'unknown'::text) AS "coalesce",
                CASE counted.channel
                    WHEN 'city_financed'::text THEN 1
                    WHEN 'required_share'::text THEN 2
                    ELSE 3
                END AS "case",
            counted.counted_homes,
            counted.rule_id,
            counted.confidence
           FROM counted
        UNION ALL
         SELECT core.fiscal_year(counted.start_date) AS fiscal_year,
            'path'::text,
            COALESCE(counted.path, 'unknown'::text) AS "coalesce",
                CASE counted.path
                    WHEN 'as_of_right'::text THEN 1
                    WHEN 'rezoning'::text THEN 2
                    ELSE 3
                END AS "case",
            counted.counted_homes,
            counted.rule_id,
            counted.confidence
           FROM counted
        UNION ALL
         SELECT core.fiscal_year(counted.start_date) AS fiscal_year,
            'borough'::text,
            COALESCE((counted.borough)::text, 'unknown'::text) AS "coalesce",
            COALESCE((counted.borough)::integer, 6) AS "coalesce",
            counted.counted_homes,
            counted.rule_id,
            counted.confidence
           FROM counted
        )
 SELECT fiscal_year,
    dimension,
    category,
    category_order,
    sum(homes) AS homes,
    COALESCE(array_agg(DISTINCT rule_id ORDER BY rule_id) FILTER (WHERE (homes > 0)), '{}'::text[]) AS rule_ids,
    (array_agg(confidence ORDER BY (core.confidence_rank(confidence))) FILTER (WHERE (homes > 0)))[1] AS lowest_confidence
   FROM parts
  WHERE (fiscal_year >= 2014)
  GROUP BY fiscal_year, dimension, category, category_order
  WITH NO DATA;


--
-- Name: dataset_runs; Type: TABLE; Schema: raw; Owner: -
--

CREATE TABLE raw.dataset_runs (
    run_id bigint NOT NULL,
    dataset_key text NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    status text DEFAULT 'running'::text NOT NULL,
    mode text NOT NULL,
    updated_since timestamp with time zone,
    rows_fetched integer,
    rows_inserted integer,
    rows_changed integer,
    rows_total integer,
    rows_missing integer,
    source_updated_at timestamp with time zone,
    error text,
    CONSTRAINT dataset_runs_mode_check CHECK ((mode = ANY (ARRAY['full'::text, 'incremental'::text, 'seed'::text]))),
    CONSTRAINT dataset_runs_status_check CHECK ((status = ANY (ARRAY['running'::text, 'success'::text, 'failed'::text])))
);


--
-- Name: meta; Type: MATERIALIZED VIEW; Schema: mart; Owner: -
--

CREATE MATERIALIZED VIEW mart.meta AS
 WITH runs AS (
         SELECT dataset_runs.dataset_key,
            max(dataset_runs.finished_at) AS retrieved_at,
            max(dataset_runs.source_updated_at) AS source_updated_at
           FROM raw.dataset_runs
          WHERE (dataset_runs.status = 'success'::text)
          GROUP BY dataset_runs.dataset_key
        )
 SELECT c.source_key,
    c.kind,
    c.name,
    c.publisher,
    c.url,
    r.source_updated_at,
    r.retrieved_at,
        CASE
            WHEN (c.source_key = ANY (ARRAY['hpd_production_buildings'::text, 'hpd_production_projects'::text])) THEN core.production_data_through()
            ELSE NULL::date
        END AS data_through
   FROM (core.source_catalog c
     LEFT JOIN runs r ON ((r.dataset_key = c.source_key)))
UNION ALL
 SELECT 'pipeline'::text AS source_key,
    'pipeline'::text AS kind,
    'Housing Pledge Tracker nightly run'::text AS name,
    NULL::text AS publisher,
    NULL::text AS url,
    NULL::timestamp with time zone AS source_updated_at,
    now() AS retrieved_at,
    NULL::date AS data_through
  WITH NO DATA;


--
-- Name: permits_quarterly; Type: MATERIALIZED VIEW; Schema: mart; Owner: -
--

CREATE MATERIALIZED VIEW mart.permits_quarterly AS
 WITH jobs AS (
         SELECT new_building_jobs.job_number,
            min(new_building_jobs.first_permit_on) AS first_permit_on,
            bool_or(new_building_jobs.is_withdrawn) AS is_withdrawn,
            COALESCE(max(new_building_jobs.proposed_homes) FILTER (WHERE (new_building_jobs.dataset_key = 'housing_database'::text)), max(new_building_jobs.proposed_homes)) AS proposed_homes,
            COALESCE(min(new_building_jobs.borough) FILTER (WHERE (new_building_jobs.dataset_key = 'housing_database'::text)), min(new_building_jobs.borough)) AS borough
           FROM core.new_building_jobs
          GROUP BY new_building_jobs.job_number
        ), permitted AS (
         SELECT jobs.job_number,
            jobs.first_permit_on,
            jobs.is_withdrawn,
            jobs.proposed_homes,
            jobs.borough
           FROM jobs
          WHERE ((NOT jobs.is_withdrawn) AND (jobs.proposed_homes > 0) AND (jobs.first_permit_on >= '2013-07-01'::date))
        ), through AS (
         SELECT max(permitted.first_permit_on) AS data_through
           FROM permitted
        ), quarters AS (
         SELECT core.fiscal_year((d.d)::date) AS fiscal_year,
            core.fiscal_quarter((d.d)::date) AS quarter
           FROM generate_series(('2013-07-01'::date)::timestamp with time zone, (( SELECT through.data_through
                   FROM through))::timestamp with time zone, '3 mons'::interval) d(d)
        ), boroughs(borough) AS (
         VALUES ((1)::smallint), ((2)::smallint), ((3)::smallint), ((4)::smallint), ((5)::smallint), (NULL::smallint)
        ), totals AS (
         SELECT core.fiscal_year(permitted.first_permit_on) AS fiscal_year,
            core.fiscal_quarter(permitted.first_permit_on) AS quarter,
            permitted.borough,
            count(*) AS jobs,
            sum(permitted.proposed_homes) AS homes
           FROM permitted
          GROUP BY (core.fiscal_year(permitted.first_permit_on)), (core.fiscal_quarter(permitted.first_permit_on)), permitted.borough
        )
 SELECT q.fiscal_year,
    q.quarter,
    core.fiscal_quarter_start((q.fiscal_year)::integer, (q.quarter)::integer) AS first_day,
    core.fiscal_quarter_end((q.fiscal_year)::integer, (q.quarter)::integer) AS last_day,
    b.borough,
    COALESCE(t.jobs, (0)::bigint) AS jobs,
    COALESCE(t.homes, (0)::bigint) AS homes,
        CASE
            WHEN (th.data_through >= core.fiscal_quarter_end((q.fiscal_year)::integer, (q.quarter)::integer)) THEN 'full'::text
            ELSE 'partial'::text
        END AS coverage,
    th.data_through
   FROM (((quarters q
     CROSS JOIN boroughs b)
     CROSS JOIN through th)
     LEFT JOIN totals t ON (((t.fiscal_year = q.fiscal_year) AND (t.quarter = q.quarter) AND (NOT (t.borough IS DISTINCT FROM b.borough)))))
  WHERE ((b.borough IS NOT NULL) OR (t.jobs IS NOT NULL))
  WITH NO DATA;


--
-- Name: pipeline_now; Type: MATERIALIZED VIEW; Schema: mart; Owner: -
--

CREATE MATERIALIZED VIEW mart.pipeline_now AS
 WITH stages(stage, stage_order, overlaps_other_stages) AS (
         VALUES ('precertification'::text,1,false), ('land_use_review'::text,2,false), ('predevelopment'::text,3,false), ('permitting'::text,4,true), ('construction'::text,5,false), ('lease_up'::text,6,false)
        ), spans AS (
         SELECT s.stage,
            p.channel,
            s.project_id,
            s.building_id,
                CASE
                    WHEN (s.building_id IS NULL) THEN p.counted_homes
                    ELSE b.counted_homes
                END AS homes,
            p.homes_are_estimated,
            (CURRENT_DATE - s.entered_on) AS days_in_stage,
            COALESCE(p.rule_id, 'unassigned'::text) AS rule_id,
            r.confidence,
            bm.p80_days
           FROM ((((core.stage_spans s
             JOIN core.projects p USING (project_id))
             LEFT JOIN core.buildings b ON ((b.building_id = s.building_id)))
             LEFT JOIN core.counting_rules r ON ((r.rule_id = p.rule_id)))
             LEFT JOIN mart.stage_benchmarks bm ON (((bm.stage = s.stage) AND (bm.path = 'all'::text) AND (bm.project_type = 'all'::text))))
          WHERE (s.is_open AND p.is_new_construction AND (p.rule_id IS DISTINCT FROM 'down_payment_assistance'::text) AND (s.stage IN ( SELECT stages.stage
                   FROM stages)))
        ), grouped AS (
         SELECT spans.stage,
                CASE
                    WHEN (GROUPING(spans.channel) = 1) THEN 'all'::text
                    ELSE spans.channel
                END AS channel,
            count(DISTINCT spans.project_id) AS projects,
            count(DISTINCT spans.building_id) AS buildings,
            COALESCE(sum(spans.homes), (0)::bigint) AS homes,
            COALESCE(sum(spans.homes) FILTER (WHERE spans.homes_are_estimated), (0)::bigint) AS estimated_homes,
            percentile_cont((0.5)::double precision) WITHIN GROUP (ORDER BY ((spans.days_in_stage)::double precision)) AS median_days_in_stage,
            max(spans.p80_days) AS p80_days,
            COALESCE(sum(spans.homes) FILTER (WHERE ((spans.days_in_stage)::double precision > spans.p80_days)), (0)::bigint) AS homes_past_80th_percentile,
            array_agg(DISTINCT spans.rule_id ORDER BY spans.rule_id) AS rule_ids,
            (array_agg(spans.confidence ORDER BY (core.confidence_rank(spans.confidence))))[1] AS lowest_confidence
           FROM spans
          GROUP BY GROUPING SETS ((spans.stage, spans.channel), (spans.stage))
        ), scaffold AS (
         SELECT s.stage,
            s.stage_order,
            s.overlaps_other_stages,
            c.channel
           FROM (stages s
             CROSS JOIN ( VALUES ('all'::text), ('city_financed'::text), ('required_share'::text)) c(channel))
        UNION
         SELECT s.stage,
            s.stage_order,
            s.overlaps_other_stages,
            g_1.channel
           FROM (stages s
             JOIN grouped g_1 USING (stage))
        )
 SELECT f.stage,
    f.stage_order,
    f.overlaps_other_stages,
    f.channel,
    COALESCE(g.projects, (0)::bigint) AS projects,
    COALESCE(g.buildings, (0)::bigint) AS buildings,
    COALESCE(g.homes, (0)::bigint) AS homes,
    COALESCE(g.estimated_homes, (0)::bigint) AS estimated_homes,
    g.median_days_in_stage,
    g.p80_days,
    COALESCE(g.homes_past_80th_percentile, (0)::bigint) AS homes_past_80th_percentile,
    COALESCE(g.rule_ids, '{}'::text[]) AS rule_ids,
    g.lowest_confidence,
    CURRENT_DATE AS as_of
   FROM (scaffold f
     LEFT JOIN grouped g USING (stage, channel))
  WITH NO DATA;


--
-- Name: scoreboard_fy; Type: MATERIALIZED VIEW; Schema: mart; Owner: -
--

CREATE MATERIALIZED VIEW mart.scoreboard_fy AS
 WITH pledge AS (
         SELECT core.fiscal_year_start((min(targets.fiscal_year))::integer) AS first_day
           FROM core.targets
          WHERE ((targets.metric = 'new_affordable'::text) AND (targets.fiscal_year IS NOT NULL))
        ), projects AS (
         SELECT p.project_id,
            p.name,
            p.borough,
            p.community_district,
            p.council_district,
            p.channel,
            p.rule_id,
            p.path,
            p.public_land,
            p.is_new_construction,
            p.quality_grade,
            p.total_homes,
            p.counted_homes,
            p.homes_0_30_ami,
            p.homes_31_50_ami,
            p.homes_51_80_ami,
            p.homes_81_120_ami,
            p.homes_121_165_ami,
            p.source,
            p.is_candidate,
            p.program_group,
            p.planned_tax_benefit,
            p.start_date,
            p.completion_date,
            p.homes_are_estimated,
            p.grade_reason,
            COALESCE(p.rule_id,
                CASE
                    WHEN (NOT p.is_new_construction) THEN 'preservation'::text
                    ELSE NULL::text
                END) AS counting_rule
           FROM core.projects p
          WHERE (p.source = 'hpd'::text)
        ), started AS (
         SELECT core.fiscal_year(projects.start_date) AS fiscal_year,
            projects.channel,
            projects.counting_rule,
            sum(projects.counted_homes) AS started_homes,
            count(*) AS started_projects,
            sum((COALESCE(projects.homes_0_30_ami, 0) + COALESCE(projects.homes_31_50_ami, 0))) AS deeply_affordable_low,
            sum(((COALESCE(projects.homes_0_30_ami, 0) + COALESCE(projects.homes_31_50_ami, 0)) + COALESCE(projects.homes_51_80_ami, 0))) AS deeply_affordable_high
           FROM projects
          WHERE (projects.start_date IS NOT NULL)
          GROUP BY (core.fiscal_year(projects.start_date)), projects.channel, projects.counting_rule
        ), layers AS (
         SELECT core.fiscal_year(m.occurred_on) AS fiscal_year,
            p.channel,
            p.counting_rule,
            sum(b.counted_homes) FILTER (WHERE (m.milestone = 'finished'::text)) AS finished_homes,
            sum(b.counted_homes) FILTER (WHERE (m.milestone = 'occupied'::text)) AS occupied_homes,
            sum(b.counted_homes) FILTER (WHERE ((m.milestone = 'occupied'::text) AND m.is_estimated)) AS occupied_estimated_homes
           FROM ((core.milestones m
             JOIN projects p USING (project_id))
             JOIN core.buildings b ON ((b.building_id = m.building_id)))
          WHERE ((m.milestone = ANY (ARRAY['finished'::text, 'occupied'::text])) AND (p.start_date >= ( SELECT pledge.first_day
                   FROM pledge)))
          GROUP BY (core.fiscal_year(m.occurred_on)), p.channel, p.counting_rule
        ), completed AS (
         SELECT core.fiscal_year(b.completion_date) AS fiscal_year,
            p.channel,
            p.counting_rule,
            sum(b.counted_homes) AS completed_homes_agency
           FROM (core.buildings b
             JOIN projects p USING (project_id))
          WHERE (b.completion_date IS NOT NULL)
          GROUP BY (core.fiscal_year(b.completion_date)), p.channel, p.counting_rule
        ), keys AS (
         SELECT started.fiscal_year,
            started.channel,
            started.counting_rule
           FROM started
        UNION
         SELECT layers.fiscal_year,
            layers.channel,
            layers.counting_rule
           FROM layers
        UNION
         SELECT completed.fiscal_year,
            completed.channel,
            completed.counting_rule
           FROM completed
        )
 SELECT k.fiscal_year,
    k.channel,
    k.counting_rule AS rule_id,
    r.program,
    r.counts,
    r.confidence,
    (k.fiscal_year >= core.fiscal_year(( SELECT pledge.first_day
           FROM pledge))) AS is_pledge_year,
    COALESCE(s.started_homes, (0)::bigint) AS started_homes,
    COALESCE(s.started_projects, (0)::bigint) AS started_projects,
    COALESCE(s.deeply_affordable_low, (0)::bigint) AS deeply_affordable_low,
    COALESCE(s.deeply_affordable_high, (0)::bigint) AS deeply_affordable_high,
    COALESCE(l.finished_homes, (0)::bigint) AS finished_homes,
    COALESCE(l.occupied_homes, (0)::bigint) AS occupied_homes,
    COALESCE(l.occupied_estimated_homes, (0)::bigint) AS occupied_estimated_homes,
    COALESCE(c.completed_homes_agency, (0)::bigint) AS completed_homes_agency
   FROM ((((keys k
     LEFT JOIN started s USING (fiscal_year, channel, counting_rule))
     LEFT JOIN layers l USING (fiscal_year, channel, counting_rule))
     LEFT JOIN completed c USING (fiscal_year, channel, counting_rule))
     LEFT JOIN core.counting_rules r ON ((r.rule_id = k.counting_rule)))
  WHERE (k.fiscal_year >= 2014)
  WITH NO DATA;


--
-- Name: progress_to_date; Type: MATERIALIZED VIEW; Schema: mart; Owner: -
--

CREATE MATERIALIZED VIEW mart.progress_to_date AS
 WITH pledge AS (
         SELECT min(targets.fiscal_year) AS first_fiscal_year,
            max(targets.fiscal_year) AS last_fiscal_year,
            core.fiscal_year_start((min(targets.fiscal_year))::integer) AS first_day,
            core.fiscal_year_end((max(targets.fiscal_year))::integer) AS last_day
           FROM core.targets
          WHERE ((targets.metric = 'new_affordable'::text) AND (targets.fiscal_year IS NOT NULL))
        ), source AS (
         SELECT meta.data_through,
            meta.source_updated_at
           FROM mart.meta
          WHERE (meta.source_key = 'hpd_production_buildings'::text)
        ), goals AS (
         SELECT max(targets.value) FILTER (WHERE (targets.metric = 'new_affordable'::text)) AS goal_homes,
            max(targets.value) FILTER (WHERE (targets.metric = 'deeply_affordable'::text)) AS deeply_affordable_goal,
            max(targets.value) FILTER (WHERE (targets.metric = 'formerly_homeless'::text)) AS formerly_homeless_goal,
            max(targets.value) FILTER (WHERE (targets.metric = 'preserved'::text)) AS preserved_goal
           FROM core.targets
          WHERE (targets.fiscal_year IS NULL)
        ), pledge_rows AS (
         SELECT s.fiscal_year,
            s.channel,
            s.rule_id,
            s.program,
            s.counts,
            s.confidence,
            s.is_pledge_year,
            s.started_homes,
            s.started_projects,
            s.deeply_affordable_low,
            s.deeply_affordable_high,
            s.finished_homes,
            s.occupied_homes,
            s.occupied_estimated_homes,
            s.completed_homes_agency
           FROM mart.scoreboard_fy s,
            pledge pledge_1
          WHERE (s.fiscal_year >= pledge_1.first_fiscal_year)
        ), counted AS (
         SELECT sum(pledge_rows.started_homes) FILTER (WHERE (pledge_rows.counts = 'yes'::text)) AS started_homes,
            sum(pledge_rows.started_homes) FILTER (WHERE ((pledge_rows.counts = 'yes'::text) AND (pledge_rows.confidence = 'high'::text))) AS started_high_confidence_homes,
            sum(pledge_rows.started_homes) FILTER (WHERE ((pledge_rows.counts = 'yes'::text) AND (pledge_rows.confidence <> 'high'::text))) AS started_best_guess_homes,
            sum(pledge_rows.finished_homes) FILTER (WHERE (pledge_rows.counts = 'yes'::text)) AS finished_homes,
            sum(pledge_rows.occupied_homes) FILTER (WHERE (pledge_rows.counts = 'yes'::text)) AS occupied_homes,
            sum(pledge_rows.occupied_estimated_homes) FILTER (WHERE (pledge_rows.counts = 'yes'::text)) AS occupied_estimated_homes,
            sum(pledge_rows.deeply_affordable_low) FILTER (WHERE (pledge_rows.counts = 'yes'::text)) AS deeply_affordable_low,
            sum(pledge_rows.deeply_affordable_high) FILTER (WHERE (pledge_rows.counts = 'yes'::text)) AS deeply_affordable_high,
            sum(pledge_rows.started_homes) FILTER (WHERE (pledge_rows.counts = 'city_counts_no_new_home'::text)) AS down_payment_assistance_homes,
            sum(pledge_rows.started_homes) FILTER (WHERE (pledge_rows.rule_id = 'preservation'::text)) AS preserved_homes,
            array_agg(DISTINCT pledge_rows.rule_id ORDER BY pledge_rows.rule_id) FILTER (WHERE ((pledge_rows.counts = 'yes'::text) AND (pledge_rows.started_homes > 0))) AS rule_ids,
            (array_agg(pledge_rows.confidence ORDER BY (core.confidence_rank(pledge_rows.confidence))) FILTER (WHERE ((pledge_rows.counts = 'yes'::text) AND (pledge_rows.started_homes > 0))))[1] AS lowest_confidence
           FROM pledge_rows
        ), expected AS (
         SELECT
                CASE
                    WHEN (source_1.data_through < pledge_1.first_day) THEN NULL::numeric
                    ELSE ( SELECT round((COALESCE(sum(t.value) FILTER (WHERE (core.fiscal_year_end((t.fiscal_year)::integer) <= source_1.data_through)), (0)::numeric) + COALESCE(sum((((t.value * ((source_1.data_through - core.fiscal_year_start((t.fiscal_year)::integer)) + 1)))::numeric / (((core.fiscal_year_end((t.fiscal_year)::integer) - core.fiscal_year_start((t.fiscal_year)::integer)))::numeric + 1.0))) FILTER (WHERE ((t.fiscal_year = core.fiscal_year(source_1.data_through)) AND (core.fiscal_year_end((t.fiscal_year)::integer) > source_1.data_through))), (0)::numeric))) AS round
                       FROM core.targets t
                      WHERE ((t.metric = 'new_affordable'::text) AND (t.fiscal_year IS NOT NULL)))
                END AS expected_to_date
           FROM source source_1,
            pledge pledge_1
        ), baseline AS (
         SELECT sum(s.started_homes) FILTER (WHERE (s.counts = 'yes'::text)) AS baseline_started_homes,
            sum(s.started_homes) FILTER (WHERE (s.counts = ANY (ARRAY['yes'::text, 'city_counts_no_new_home'::text]))) AS baseline_city_count_homes
           FROM mart.scoreboard_fy s,
            pledge pledge_1
          WHERE (s.fiscal_year = (pledge_1.first_fiscal_year - 1))
        ), homeless AS (
         SELECT DISTINCT ON (official_indicators.fiscal_year) official_indicators.fiscal_year,
            official_indicators.value,
            official_indicators.report,
            official_indicators.source_url
           FROM core.official_indicators
          WHERE (official_indicators.indicator = 'homeless_units_started'::text)
          ORDER BY official_indicators.fiscal_year, official_indicators.report_rank DESC
        ), unknown AS (
         SELECT ((COALESCE(sum(projects.counted_homes) FILTER (WHERE (projects.channel = 'unknown'::text)), (0)::bigint))::numeric / (NULLIF(sum(projects.counted_homes), 0))::numeric) AS unknown_channel_share
           FROM core.projects
          WHERE ((projects.source = 'hpd'::text) AND projects.is_new_construction AND (core.fiscal_year(projects.start_date) >= 2022))
        )
 SELECT
        CASE
            WHEN (source.data_through < pledge.first_day) THEN 'awaiting_data'::text
            ELSE 'measuring'::text
        END AS status,
    source.data_through,
    ((source.source_updated_at AT TIME ZONE 'America/New_York'::text))::date AS data_published_on,
    pledge.first_day AS pledge_first_day,
    pledge.last_day AS pledge_last_day,
    goals.goal_homes,
    COALESCE(counted.started_homes, (0)::numeric) AS started_homes,
    COALESCE(counted.started_high_confidence_homes, (0)::numeric) AS started_high_confidence_homes,
    COALESCE(counted.started_best_guess_homes, (0)::numeric) AS started_best_guess_homes,
    COALESCE(counted.finished_homes, (0)::numeric) AS finished_homes,
    COALESCE(counted.occupied_homes, (0)::numeric) AS occupied_homes,
    COALESCE(counted.occupied_estimated_homes, (0)::numeric) AS occupied_estimated_homes,
    expected.expected_to_date,
    (COALESCE(counted.started_homes, (0)::numeric) - expected.expected_to_date) AS gap_homes,
    COALESCE(counted.deeply_affordable_low, (0)::numeric) AS deeply_affordable_low,
    COALESCE(counted.deeply_affordable_high, (0)::numeric) AS deeply_affordable_high,
    goals.deeply_affordable_goal,
    ( SELECT sum(h.value) AS sum
           FROM homeless h
          WHERE (h.fiscal_year >= pledge.first_fiscal_year)) AS formerly_homeless_homes,
    goals.formerly_homeless_goal,
    latest_homeless.fiscal_year AS formerly_homeless_latest_fiscal_year,
    latest_homeless.value AS formerly_homeless_latest_homes,
    latest_homeless.report AS formerly_homeless_latest_report,
    latest_homeless.source_url AS formerly_homeless_latest_source_url,
    COALESCE(counted.down_payment_assistance_homes, (0)::numeric) AS down_payment_assistance_homes,
    COALESCE(counted.preserved_homes, (0)::numeric) AS preserved_homes,
    goals.preserved_goal,
    (pledge.first_fiscal_year - 1) AS baseline_fiscal_year,
    baseline.baseline_started_homes,
    baseline.baseline_city_count_homes,
    unknown.unknown_channel_share,
    COALESCE(counted.rule_ids, '{}'::text[]) AS rule_ids,
    counted.lowest_confidence
   FROM pledge,
    source,
    goals,
    counted,
    expected,
    baseline,
    (unknown
     LEFT JOIN LATERAL ( SELECT homeless.fiscal_year,
            homeless.value,
            homeless.report,
            homeless.source_url
           FROM homeless
          ORDER BY homeless.fiscal_year DESC
         LIMIT 1) latest_homeless ON (true))
  WITH NO DATA;


--
-- Name: project_timeline; Type: MATERIALIZED VIEW; Schema: mart; Owner: -
--

CREATE MATERIALIZED VIEW mart.project_timeline AS
 WITH items AS (
         SELECT milestones.project_id,
            milestones.building_id,
            'milestone'::text AS kind,
            milestones.milestone AS item,
            milestones.occurred_on AS starts_on,
            NULL::date AS ends_on,
            false AS is_open,
            milestones.is_estimated,
            NULL::integer AS days,
            milestones.dataset_key,
            milestones.record_key
           FROM core.milestones
        UNION ALL
         SELECT stage_spans.project_id,
            stage_spans.building_id,
            'stage'::text,
            stage_spans.stage,
            stage_spans.entered_on,
            stage_spans.exited_on,
            stage_spans.is_open,
            stage_spans.is_estimated,
            stage_spans.days,
            NULL::text,
            NULL::text
           FROM core.stage_spans
        )
 SELECT p.project_id,
    p.name AS project_name,
    p.borough,
    p.community_district,
    p.channel,
    p.rule_id,
    r.confidence,
    p.path,
    p.quality_grade,
    p.is_candidate,
    p.counted_homes AS project_homes,
    p.homes_are_estimated,
    i.building_id,
    b.address,
    b.counted_homes AS building_homes,
    i.kind,
    i.item,
    i.starts_on,
    i.ends_on,
    i.is_open,
    i.is_estimated,
    i.days,
    i.dataset_key,
    i.record_key,
    c.url AS source_url
   FROM ((((items i
     JOIN core.projects p USING (project_id))
     LEFT JOIN core.counting_rules r ON ((r.rule_id = p.rule_id)))
     LEFT JOIN core.buildings b ON ((b.building_id = i.building_id)))
     LEFT JOIN core.source_catalog c ON ((c.source_key = i.dataset_key)))
  WHERE (p.is_new_construction AND (p.rule_id IS DISTINCT FROM 'down_payment_assistance'::text))
  WITH NO DATA;


--
-- Name: quarterly_activity; Type: MATERIALIZED VIEW; Schema: mart; Owner: -
--

CREATE MATERIALIZED VIEW mart.quarterly_activity AS
 WITH steps(step, step_order, unit, data_through) AS (
         VALUES ('started'::text,1,'projects'::text,core.production_data_through()), ('first_permit'::text,2,'buildings'::text,core.datasets_updated_through(ARRAY['dob_now_filings'::text, 'dob_legacy_filings'::text, 'housing_database'::text])), ('finished'::text,3,'buildings'::text,core.datasets_updated_through(ARRAY['dob_now_certificates'::text, 'dob_legacy_certificates'::text, 'hpd_production_buildings'::text])), ('lottery_opened'::text,4,'buildings'::text,core.datasets_updated_through(ARRAY['lotteries'::text])), ('landuse_approved'::text,5,'projects'::text,core.datasets_updated_through(ARRAY['landuse_projects'::text])), ('first_public_trace'::text,6,'projects'::text,core.datasets_updated_through(ARRAY['review_projects'::text, 'landuse_projects'::text, 'dob_now_filings'::text, 'dob_legacy_filings'::text]))
        ), quarters AS (
         SELECT core.fiscal_year((d.d)::date) AS fiscal_year,
            core.fiscal_quarter((d.d)::date) AS quarter
           FROM generate_series(('2013-07-01'::date)::timestamp with time zone, (( SELECT max(steps.data_through) AS max
                   FROM steps))::timestamp with time zone, '3 mons'::interval) d(d)
        ), started AS (
         SELECT 'started'::text AS step,
            core.fiscal_year(p.start_date) AS fiscal_year,
            core.fiscal_quarter(p.start_date) AS quarter,
            sum(p.counted_homes) AS homes,
            count(*) AS units,
            bool_or(p.homes_are_estimated) AS has_estimated,
            array_agg(DISTINCT p.rule_id ORDER BY p.rule_id) AS rule_ids,
            (array_agg(r.confidence ORDER BY (core.confidence_rank(r.confidence))))[1] AS lowest_confidence
           FROM (core.projects p
             JOIN core.counting_rules r ON ((r.rule_id = p.rule_id)))
          WHERE ((p.source = 'hpd'::text) AND (r.counts = 'yes'::text) AND (p.start_date IS NOT NULL))
          GROUP BY (core.fiscal_year(p.start_date)), (core.fiscal_quarter(p.start_date))
        ), events AS (
         SELECT t_1.item AS step,
            core.fiscal_year(t_1.starts_on) AS fiscal_year,
            core.fiscal_quarter(t_1.starts_on) AS quarter,
                CASE
                    WHEN t_1.is_candidate THEN t_1.project_homes
                    ELSE t_1.building_homes
                END AS homes,
            (t_1.is_candidate AND t_1.homes_are_estimated) AS is_estimated,
            t_1.rule_id,
            t_1.confidence
           FROM mart.project_timeline t_1
          WHERE ((t_1.kind = 'milestone'::text) AND (NOT t_1.is_estimated) AND ((t_1.item = ANY (ARRAY['first_permit'::text, 'finished'::text, 'lottery_opened'::text])) OR ((t_1.item = ANY (ARRAY['landuse_approved'::text, 'first_public_trace'::text])) AND t_1.is_candidate)))
        ), event_totals AS (
         SELECT events.step,
            events.fiscal_year,
            events.quarter,
            sum(events.homes) AS homes,
            count(*) AS units,
            bool_or(events.is_estimated) AS has_estimated,
            array_agg(DISTINCT events.rule_id ORDER BY events.rule_id) FILTER (WHERE (events.rule_id IS NOT NULL)) AS rule_ids,
            (array_agg(events.confidence ORDER BY (core.confidence_rank(events.confidence))) FILTER (WHERE (events.confidence IS NOT NULL)))[1] AS lowest_confidence
           FROM events
          GROUP BY events.step, events.fiscal_year, events.quarter
        ), totals AS (
         SELECT started.step,
            started.fiscal_year,
            started.quarter,
            started.homes,
            started.units,
            started.has_estimated,
            started.rule_ids,
            started.lowest_confidence
           FROM started
        UNION ALL
         SELECT event_totals.step,
            event_totals.fiscal_year,
            event_totals.quarter,
            event_totals.homes,
            event_totals.units,
            event_totals.has_estimated,
            event_totals.rule_ids,
            event_totals.lowest_confidence
           FROM event_totals
        )
 SELECT q.fiscal_year,
    q.quarter,
    core.fiscal_quarter_start((q.fiscal_year)::integer, (q.quarter)::integer) AS first_day,
    core.fiscal_quarter_end((q.fiscal_year)::integer, (q.quarter)::integer) AS last_day,
    s.step,
    s.step_order,
    s.unit,
    s.data_through,
        CASE
            WHEN (s.data_through >= core.fiscal_quarter_end((q.fiscal_year)::integer, (q.quarter)::integer)) THEN 'full'::text
            WHEN (s.data_through >= core.fiscal_quarter_start((q.fiscal_year)::integer, (q.quarter)::integer)) THEN 'partial'::text
            ELSE 'none'::text
        END AS coverage,
        CASE
            WHEN (s.data_through >= core.fiscal_quarter_start((q.fiscal_year)::integer, (q.quarter)::integer)) THEN COALESCE(t.homes, (0)::bigint)
            ELSE NULL::bigint
        END AS homes,
        CASE
            WHEN (s.data_through >= core.fiscal_quarter_start((q.fiscal_year)::integer, (q.quarter)::integer)) THEN COALESCE(t.units, (0)::bigint)
            ELSE NULL::bigint
        END AS units,
    COALESCE(t.has_estimated, false) AS has_estimated_homes,
    COALESCE(t.rule_ids, '{}'::text[]) AS rule_ids,
    t.lowest_confidence
   FROM ((quarters q
     CROSS JOIN steps s)
     LEFT JOIN totals t ON (((t.step = s.step) AND (t.fiscal_year = q.fiscal_year) AND (t.quarter = q.quarter))))
  WITH NO DATA;


--
-- Name: ramp; Type: MATERIALIZED VIEW; Schema: mart; Owner: -
--

CREATE MATERIALIZED VIEW mart.ramp AS
 WITH targets AS (
         SELECT targets.fiscal_year,
            targets.value,
            targets.kind,
            targets.note,
            targets.source_url
           FROM core.targets
          WHERE ((targets.metric = 'new_affordable'::text) AND (targets.fiscal_year IS NOT NULL))
        ), through AS (
         SELECT meta.data_through
           FROM mart.meta
          WHERE (meta.source_key = 'hpd_production_buildings'::text)
        ), started AS (
         SELECT scoreboard_fy.fiscal_year,
            sum(scoreboard_fy.started_homes) AS homes,
            sum(scoreboard_fy.started_homes) FILTER (WHERE (scoreboard_fy.channel = 'city_financed'::text)) AS city_financed_homes,
            array_agg(DISTINCT scoreboard_fy.rule_id ORDER BY scoreboard_fy.rule_id) FILTER (WHERE (scoreboard_fy.started_homes > 0)) AS rule_ids,
            (array_agg(scoreboard_fy.confidence ORDER BY (core.confidence_rank(scoreboard_fy.confidence))) FILTER (WHERE (scoreboard_fy.started_homes > 0)))[1] AS lowest_confidence
           FROM mart.scoreboard_fy
          WHERE (scoreboard_fy.counts = 'yes'::text)
          GROUP BY scoreboard_fy.fiscal_year
        ), years AS (
         SELECT t.fiscal_year,
            t.value,
            t.kind,
            t.note,
            t.source_url,
                CASE
                    WHEN (( SELECT through.data_through
                       FROM through) >= core.fiscal_year_end((t.fiscal_year)::integer)) THEN 'full'::text
                    WHEN (( SELECT through.data_through
                       FROM through) >= core.fiscal_year_start((t.fiscal_year)::integer)) THEN 'partial'::text
                    ELSE 'none'::text
                END AS data_coverage
           FROM targets t
        )
 SELECT y.fiscal_year,
    y.value AS target_homes,
    y.kind AS target_kind,
    y.note AS target_note,
    y.source_url AS target_source_url,
    sum(y.value) OVER (ORDER BY y.fiscal_year) AS cumulative_target,
    c.value AS city_financed_target,
    y.data_coverage,
        CASE
            WHEN (y.data_coverage <> 'none'::text) THEN COALESCE(s.homes, (0)::numeric)
            ELSE NULL::numeric
        END AS started_homes,
        CASE
            WHEN (y.data_coverage <> 'none'::text) THEN COALESCE(s.city_financed_homes, (0)::numeric)
            ELSE NULL::numeric
        END AS city_financed_started_homes,
        CASE
            WHEN (y.data_coverage <> 'none'::text) THEN sum(COALESCE(s.homes, (0)::numeric)) OVER (ORDER BY y.fiscal_year)
            ELSE NULL::numeric
        END AS cumulative_started,
    COALESCE(s.rule_ids, '{}'::text[]) AS rule_ids,
    s.lowest_confidence
   FROM ((years y
     LEFT JOIN started s USING (fiscal_year))
     LEFT JOIN core.targets c ON (((c.metric = 'city_financed'::text) AND (c.fiscal_year = y.fiscal_year))))
  WITH NO DATA;


--
-- Name: reconciliation; Type: MATERIALIZED VIEW; Schema: mart; Owner: -
--

CREATE MATERIALIZED VIEW mart.reconciliation AS
 SELECT run_at,
    indicator,
    fiscal_year,
    unit,
    ours,
    official,
    report,
    report_rank,
    is_newest,
    source_url,
    difference,
    difference_share,
    status,
    is_gate,
    note
   FROM core.reconciliation
  WITH NO DATA;


--
-- Name: reform_scorecard; Type: MATERIALIZED VIEW; Schema: mart; Owner: -
--

CREATE MATERIALIZED VIEW mart.reform_scorecard AS
 SELECT run_at,
    reform_id,
    name,
    stage,
    applies_to,
    target_days,
    target_text,
    baseline_days,
    baseline_text,
    start_date,
    start_basis,
    status,
    recent_median_days,
    recent_spans,
    since_start_median_days,
    since_start_spans,
    source,
    source_url,
    window_start,
    window_end,
    note
   FROM core.reform_scorecard
  WITH NO DATA;


--
-- Name: schema_migrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schema_migrations (
    version character varying NOT NULL
);


--
-- Name: dataset_runs_run_id_seq; Type: SEQUENCE; Schema: raw; Owner: -
--

ALTER TABLE raw.dataset_runs ALTER COLUMN run_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME raw.dataset_runs_run_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: record_history; Type: TABLE; Schema: raw; Owner: -
--

CREATE TABLE raw.record_history (
    dataset_key text NOT NULL,
    record_key text NOT NULL,
    changed_at timestamp with time zone DEFAULT now() NOT NULL,
    payload jsonb NOT NULL
);


--
-- Name: buildings buildings_pkey; Type: CONSTRAINT; Schema: core; Owner: -
--

ALTER TABLE ONLY core.buildings
    ADD CONSTRAINT buildings_pkey PRIMARY KEY (building_id);


--
-- Name: counting_rules counting_rules_pkey; Type: CONSTRAINT; Schema: core; Owner: -
--

ALTER TABLE ONLY core.counting_rules
    ADD CONSTRAINT counting_rules_pkey PRIMARY KEY (rule_id);


--
-- Name: districts districts_pkey; Type: CONSTRAINT; Schema: core; Owner: -
--

ALTER TABLE ONLY core.districts
    ADD CONSTRAINT districts_pkey PRIMARY KEY (community_district);


--
-- Name: lot_map lot_map_pkey; Type: CONSTRAINT; Schema: core; Owner: -
--

ALTER TABLE ONLY core.lot_map
    ADD CONSTRAINT lot_map_pkey PRIMARY KEY (bbl);


--
-- Name: new_building_jobs new_building_jobs_pkey; Type: CONSTRAINT; Schema: core; Owner: -
--

ALTER TABLE ONLY core.new_building_jobs
    ADD CONSTRAINT new_building_jobs_pkey PRIMARY KEY (dataset_key, record_key);


--
-- Name: project_links project_links_pkey; Type: CONSTRAINT; Schema: core; Owner: -
--

ALTER TABLE ONLY core.project_links
    ADD CONSTRAINT project_links_pkey PRIMARY KEY (project_id, dataset_key, record_key);


--
-- Name: projects projects_pkey; Type: CONSTRAINT; Schema: core; Owner: -
--

ALTER TABLE ONLY core.projects
    ADD CONSTRAINT projects_pkey PRIMARY KEY (project_id);


--
-- Name: reforms reforms_pkey; Type: CONSTRAINT; Schema: core; Owner: -
--

ALTER TABLE ONLY core.reforms
    ADD CONSTRAINT reforms_pkey PRIMARY KEY (reform_id);


--
-- Name: source_catalog source_catalog_pkey; Type: CONSTRAINT; Schema: core; Owner: -
--

ALTER TABLE ONLY core.source_catalog
    ADD CONSTRAINT source_catalog_pkey PRIMARY KEY (source_key);


--
-- Name: schema_migrations schema_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schema_migrations
    ADD CONSTRAINT schema_migrations_pkey PRIMARY KEY (version);


--
-- Name: dataset_runs dataset_runs_pkey; Type: CONSTRAINT; Schema: raw; Owner: -
--

ALTER TABLE ONLY raw.dataset_runs
    ADD CONSTRAINT dataset_runs_pkey PRIMARY KEY (run_id);


--
-- Name: records records_pkey; Type: CONSTRAINT; Schema: raw; Owner: -
--

ALTER TABLE ONLY raw.records
    ADD CONSTRAINT records_pkey PRIMARY KEY (dataset_key, record_key);


--
-- Name: link_reviews_link; Type: INDEX; Schema: core; Owner: -
--

CREATE INDEX link_reviews_link ON core.link_reviews USING btree (dataset_key, record_key, project_id, decided_at DESC);


--
-- Name: milestones_building; Type: INDEX; Schema: core; Owner: -
--

CREATE INDEX milestones_building ON core.milestones USING btree (building_id);


--
-- Name: milestones_project; Type: INDEX; Schema: core; Owner: -
--

CREATE INDEX milestones_project ON core.milestones USING btree (project_id);


--
-- Name: project_links_building; Type: INDEX; Schema: core; Owner: -
--

CREATE INDEX project_links_building ON core.project_links USING btree (building_id);


--
-- Name: project_links_record; Type: INDEX; Schema: core; Owner: -
--

CREATE INDEX project_links_record ON core.project_links USING btree (dataset_key, record_key);


--
-- Name: stage_spans_project; Type: INDEX; Schema: core; Owner: -
--

CREATE INDEX stage_spans_project ON core.stage_spans USING btree (project_id);


--
-- Name: stage_spans_stage_idx; Type: INDEX; Schema: core; Owner: -
--

CREATE INDEX stage_spans_stage_idx ON core.stage_spans USING btree (stage);


--
-- Name: benchmark_comparison_key; Type: INDEX; Schema: mart; Owner: -
--

CREATE UNIQUE INDEX benchmark_comparison_key ON mart.benchmark_comparison USING btree (measure);


--
-- Name: bottleneck_flags_key; Type: INDEX; Schema: mart; Owner: -
--

CREATE UNIQUE INDEX bottleneck_flags_key ON mart.bottleneck_flags USING btree (stage);


--
-- Name: bottleneck_measures_key; Type: INDEX; Schema: mart; Owner: -
--

CREATE UNIQUE INDEX bottleneck_measures_key ON mart.bottleneck_measures USING btree (stage, measure);


--
-- Name: district_progress_key; Type: INDEX; Schema: mart; Owner: -
--

CREATE UNIQUE INDEX district_progress_key ON mart.district_progress USING btree (community_district);


--
-- Name: forecast_backtest_key; Type: INDEX; Schema: mart; Owner: -
--

CREATE UNIQUE INDEX forecast_backtest_key ON mart.forecast_backtest USING btree (as_of, scenario, fiscal_year, channel);


--
-- Name: forecast_key; Type: INDEX; Schema: mart; Owner: -
--

CREATE UNIQUE INDEX forecast_key ON mart.forecast USING btree (scenario, fiscal_year, channel);


--
-- Name: fuel_key; Type: INDEX; Schema: mart; Owner: -
--

CREATE UNIQUE INDEX fuel_key ON mart.fuel USING btree (fiscal_year);


--
-- Name: homes_mix_key; Type: INDEX; Schema: mart; Owner: -
--

CREATE UNIQUE INDEX homes_mix_key ON mart.homes_mix USING btree (fiscal_year, dimension, category);


--
-- Name: meta_key; Type: INDEX; Schema: mart; Owner: -
--

CREATE UNIQUE INDEX meta_key ON mart.meta USING btree (source_key);


--
-- Name: permits_quarterly_key; Type: INDEX; Schema: mart; Owner: -
--

CREATE UNIQUE INDEX permits_quarterly_key ON mart.permits_quarterly USING btree (fiscal_year, quarter, COALESCE((borough)::integer, 0));


--
-- Name: pipeline_now_key; Type: INDEX; Schema: mart; Owner: -
--

CREATE UNIQUE INDEX pipeline_now_key ON mart.pipeline_now USING btree (stage, channel);


--
-- Name: progress_to_date_key; Type: INDEX; Schema: mart; Owner: -
--

CREATE UNIQUE INDEX progress_to_date_key ON mart.progress_to_date USING btree (status);


--
-- Name: project_timeline_key; Type: INDEX; Schema: mart; Owner: -
--

CREATE UNIQUE INDEX project_timeline_key ON mart.project_timeline USING btree (project_id, COALESCE(building_id, ''::text), kind, item);


--
-- Name: project_timeline_project; Type: INDEX; Schema: mart; Owner: -
--

CREATE INDEX project_timeline_project ON mart.project_timeline USING btree (project_id);


--
-- Name: quarterly_activity_key; Type: INDEX; Schema: mart; Owner: -
--

CREATE UNIQUE INDEX quarterly_activity_key ON mart.quarterly_activity USING btree (fiscal_year, quarter, step);


--
-- Name: ramp_key; Type: INDEX; Schema: mart; Owner: -
--

CREATE UNIQUE INDEX ramp_key ON mart.ramp USING btree (fiscal_year);


--
-- Name: reconciliation_key; Type: INDEX; Schema: mart; Owner: -
--

CREATE UNIQUE INDEX reconciliation_key ON mart.reconciliation USING btree (indicator, COALESCE((fiscal_year)::integer, 0), COALESCE(report, ''::text));


--
-- Name: reform_scorecard_key; Type: INDEX; Schema: mart; Owner: -
--

CREATE UNIQUE INDEX reform_scorecard_key ON mart.reform_scorecard USING btree (reform_id);


--
-- Name: scoreboard_fy_key; Type: INDEX; Schema: mart; Owner: -
--

CREATE UNIQUE INDEX scoreboard_fy_key ON mart.scoreboard_fy USING btree (fiscal_year, channel, rule_id);


--
-- Name: stage_benchmarks_key; Type: INDEX; Schema: mart; Owner: -
--

CREATE UNIQUE INDEX stage_benchmarks_key ON mart.stage_benchmarks USING btree (stage, path, project_type);


--
-- Name: dataset_runs_key_idx; Type: INDEX; Schema: raw; Owner: -
--

CREATE INDEX dataset_runs_key_idx ON raw.dataset_runs USING btree (dataset_key, status, started_at DESC);


--
-- Name: record_history_key_idx; Type: INDEX; Schema: raw; Owner: -
--

CREATE INDEX record_history_key_idx ON raw.record_history USING btree (dataset_key, record_key, changed_at);


--
-- Name: buildings buildings_project_id_fkey; Type: FK CONSTRAINT; Schema: core; Owner: -
--

ALTER TABLE ONLY core.buildings
    ADD CONSTRAINT buildings_project_id_fkey FOREIGN KEY (project_id) REFERENCES core.projects(project_id);


--
-- Name: milestones milestones_project_id_fkey; Type: FK CONSTRAINT; Schema: core; Owner: -
--

ALTER TABLE ONLY core.milestones
    ADD CONSTRAINT milestones_project_id_fkey FOREIGN KEY (project_id) REFERENCES core.projects(project_id);


--
-- Name: project_links project_links_project_id_fkey; Type: FK CONSTRAINT; Schema: core; Owner: -
--

ALTER TABLE ONLY core.project_links
    ADD CONSTRAINT project_links_project_id_fkey FOREIGN KEY (project_id) REFERENCES core.projects(project_id);


--
-- Name: projects projects_rule_id_fkey; Type: FK CONSTRAINT; Schema: core; Owner: -
--

ALTER TABLE ONLY core.projects
    ADD CONSTRAINT projects_rule_id_fkey FOREIGN KEY (rule_id) REFERENCES core.counting_rules(rule_id);


--
-- Name: stage_spans stage_spans_project_id_fkey; Type: FK CONSTRAINT; Schema: core; Owner: -
--

ALTER TABLE ONLY core.stage_spans
    ADD CONSTRAINT stage_spans_project_id_fkey FOREIGN KEY (project_id) REFERENCES core.projects(project_id);


--
-- PostgreSQL database dump complete
--

\unrestrict dbmate


--
-- Dbmate schema migrations
--

INSERT INTO public.schema_migrations (version) VALUES
    ('0001'),
    ('0002'),
    ('0003'),
    ('0004'),
    ('0005'),
    ('0006'),
    ('0007'),
    ('0008');

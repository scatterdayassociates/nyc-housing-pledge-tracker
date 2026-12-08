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


SET default_tablespace = '';

SET default_table_access_method = heap;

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
-- Name: official_indicators; Type: TABLE; Schema: core; Owner: -
--

CREATE TABLE core.official_indicators (
    fiscal_year smallint NOT NULL,
    indicator text NOT NULL,
    value numeric NOT NULL,
    unit text NOT NULL,
    report text NOT NULL,
    source_url text NOT NULL,
    note text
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
    CONSTRAINT projects_channel_check CHECK ((channel = ANY (ARRAY['city_financed'::text, 'required_share'::text, 'unknown'::text]))),
    CONSTRAINT projects_path_check CHECK ((path = ANY (ARRAY['rezoning'::text, 'as_of_right'::text, 'unknown'::text]))),
    CONSTRAINT projects_quality_grade_check CHECK ((quality_grade = ANY (ARRAY['A'::bpchar, 'B'::bpchar, 'C'::bpchar]))),
    CONSTRAINT projects_source_check CHECK ((source = ANY (ARRAY['hpd'::text, 'candidate'::text])))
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
-- Name: schema_migrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schema_migrations (
    version character varying NOT NULL
);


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
    ('0004');

// The link review page's own connection (DECISIONS.md, fix A). It reads core.link_review_queue
// and adds rows to core.link_reviews, nothing else; the role and its grants arrive in milestone 8.
// Never cached: a reviewer must see the queue as it is.
import postgres from "postgres";
import type { Decision } from "@/lib/review";

let client: postgres.Sql | undefined;

export function reviewDb(): postgres.Sql | null {
  const url = process.env.DATABASE_URL_REVIEW;
  if (!url) return null;
  client ??= postgres(url, { max: 2, prepare: false, transform: postgres.camel });
  return client;
}

export type QueuedLink = {
  projectId: string;
  projectName: string | null;
  projectAddress: string | null;
  projectStart: string | null;
  projectHomes: number | null;
  projectLots: string[] | null;
  datasetKey: string;
  recordKey: string;
  method: string;
  score: number;
  matchedOn: string | null;
  recordDate: string | null;
  recordName: string | null;
  recordDetail: string | null;
  recordUrl: string | null;
  recordReference: string | null;
  recordLeadAgency: string | null;
  recordApplicant: string | null;
  recordLots: string[] | null;
  savedDecision: "accept" | "reject" | null;
  savedBy: string | null;
  savedOn: string | null;
  savedNote: string | null;
};

export async function getReviewQueue(sql: postgres.Sql): Promise<QueuedLink[]> {
  const rows = await sql<QueuedLink[]>`
    select project_id, project_name, project_address, project_start::text as project_start,
      project_homes::float8 as project_homes, project_lots, dataset_key, record_key, method,
      score::float8 as score, matched_on, record_date::text as record_date, record_name,
      record_detail, record_url, record_reference, record_lead_agency, record_applicant,
      record_lots, saved_decision, saved_by,
      to_char(saved_at at time zone 'America/New_York', 'YYYY-MM-DD') as saved_on, saved_note
    from core.link_review_queue
    order by dataset_key, score desc, project_id, record_key`;
  return rows.map((r) => ({ ...r }));
}

/**
 * Saves one decision for a link that is still queued; false when it is not. The same statement as
 * SAVE_SQL in pipeline/tests/test_fixtures.py, which checks that the next `pipeline link` applies it.
 */
export async function saveDecision(sql: postgres.Sql, d: Decision, reviewer: string): Promise<boolean> {
  const rows = await sql`
    insert into core.link_reviews (dataset_key, record_key, project_id, decision, reviewer, note)
    select dataset_key, record_key, project_id, ${d.decision}, ${reviewer}, ${d.note} from core.link_review_queue
    where project_id = ${d.projectId} and dataset_key = ${d.datasetKey} and record_key = ${d.recordKey}
    returning decided_at`;
  return rows.length > 0;
}

/** The page anchor for one link. */
export function linkAnchor(l: { projectId: string; datasetKey: string; recordKey: string }): string {
  return `link-${`${l.projectId}-${l.datasetKey}-${l.recordKey}`.replace(/[^A-Za-z0-9_-]/g, "-")}`;
}

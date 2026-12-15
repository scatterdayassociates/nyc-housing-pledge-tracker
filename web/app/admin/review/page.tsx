// Link review: the links the matching rules are unsure of, one card each, with the project and the
// source record side by side and a plain form to accept or reject. Behind the password in proxy.ts;
// not in the navigation and not for search engines. Never cached.
import type { Metadata } from "next";
import { headers } from "next/headers";
import { Suspense } from "react";
import { Card, Pill } from "@/components/Card";
import { reviewerFrom } from "@/lib/auth";
import { date, homes } from "@/lib/format";
import { datasetText, lotText, matchedOnText, methodText, NOTE_LIMIT, pairText, REVIEW_MESSAGES, type ReviewMessage } from "@/lib/review";
import { getReviewQueue, linkAnchor, reviewDb, type QueuedLink } from "@/lib/review-db";
import { pageTitle } from "@/lib/site";

export const metadata: Metadata = { title: pageTitle("Link review"), robots: { index: false, follow: false } };

export default function ReviewPage(props: PageProps<"/admin/review">) {
  return (
    <main className="flex flex-col gap-6">
      <section className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Link review</h1>
        <p className="mt-2 max-w-3xl text-base leading-relaxed text-ink-2 sm:text-lg">
          Records from different agencies rarely share an identifier, so the tracker links them to projects by tax lot and name. Links the rules
          are unsure of wait here for a person. Compare the project with the record: accept the link if they are the same development, reject it
          if not.
        </p>
      </section>
      <Suspense fallback={<p className="text-ink-2">Loading the queue</p>}>
        <Queue searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}

async function Queue({ searchParams }: Pick<PageProps<"/admin/review">, "searchParams">) {
  const reviewer = reviewerFrom((await headers()).get("authorization"));
  if (!reviewer) return <p>Sign in to review links.</p>;
  const sql = reviewDb();
  if (!sql) return <p>{REVIEW_MESSAGES.connection}</p>;
  const [queue, params] = await Promise.all([getReviewQueue(sql), searchParams]);
  const code = typeof params.message === "string" && params.message in REVIEW_MESSAGES ? (params.message as ReviewMessage) : null;
  const saved = queue.filter((l) => l.savedDecision != null).length;

  return (
    <>
      {code && (
        <p role="status" className={`rounded-md px-4 py-3 text-sm ${code === "saved" ? "bg-brand-wash text-ink" : "bg-flag-wash text-flag"}`}>
          {REVIEW_MESSAGES[code]}
        </p>
      )}
      <p className="text-sm text-ink-2">
        Signed in as <span className="font-semibold text-ink">{reviewer}</span>; decisions are saved under this name.{" "}
        {queue.length === 0
          ? "No links are waiting for review."
          : `${queue.length} ${queue.length === 1 ? "link is" : "links are"} waiting${saved > 0 ? `, ${saved} with a decision saved` : ""}.`}{" "}
        A saved decision applies at the next pipeline run, which runs nightly; until then the link stays here, and saving again replaces the
        decision.
      </p>
      <ol className="flex flex-col gap-4">
        {queue.map((link) => (
          <LinkCard key={linkAnchor(link)} link={link} />
        ))}
      </ol>
    </>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-ink-2">{label}</dt>
      <dd className="break-words">{children}</dd>
    </div>
  );
}

function lotsText(lots: string[] | null, format: (lot: string) => string): string {
  if (!lots || lots.length === 0) return "None listed";
  const shown = lots.slice(0, 6).map(format).join("; ");
  return lots.length > 6 ? `${shown}; and ${lots.length - 6} more` : shown;
}

function LinkCard({ link }: { link: QueuedLink }) {
  const anchor = linkAnchor(link);
  const matched = matchedOnText(link.method, link.matchedOn);
  return (
    <Card as="li" id={anchor} accent={link.savedDecision ? "neutral" : "brand"} className="flex scroll-mt-24 flex-col gap-4 p-5 sm:p-6">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
        <h2 className="text-lg font-semibold tracking-tight">{link.projectName ?? link.projectId}</h2>
        <span className="shrink-0 self-start">
          {link.savedDecision ? <Pill tone="brand">Saved: {link.savedDecision}</Pill> : <Pill>Waiting for a decision</Pill>}
        </span>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <section aria-label="Project" className="flex flex-col gap-2 rounded-md bg-footer p-4 text-sm">
          <h3 className="text-xs font-semibold tracking-wider text-ink-2 uppercase">Project</h3>
          <dl className="flex flex-col gap-2">
            <Field label="Name">{link.projectName ?? "Not given"}</Field>
            <Field label="Address">{link.projectAddress ?? "Not given"}</Field>
            <Field label="Started">{link.projectStart ? date(link.projectStart) : "Not yet"}</Field>
            <Field label="Homes counted">{link.projectHomes != null ? homes(link.projectHomes) : "Not given"}</Field>
            <Field label="Tax lots">{lotsText(link.projectLots, lotText)}</Field>
            <Field label="Project number">{link.projectId}</Field>
          </dl>
        </section>
        <section aria-label="Record" className="flex flex-col gap-2 rounded-md bg-footer p-4 text-sm">
          <h3 className="text-xs font-semibold tracking-wider text-ink-2 uppercase">{datasetText(link.datasetKey)}</h3>
          <dl className="flex flex-col gap-2">
            <Field label="Name">{link.recordName ?? "Not given"}</Field>
            {link.recordDetail && link.recordDetail !== link.recordLeadAgency && <Field label="Description, as filed">{link.recordDetail}</Field>}
            <Field label="First recorded">{link.recordDate ? date(link.recordDate) : "Not given"}</Field>
            {link.recordLeadAgency && <Field label="Lead agency">{link.recordLeadAgency}</Field>}
            {link.recordApplicant && <Field label="Applicant">{link.recordApplicant}</Field>}
            <Field label="Tax lots">{lotsText(link.recordLots, pairText)}</Field>
            <Field label="Reference">
              {link.recordUrl ? (
                <a href={link.recordUrl} className="underline underline-offset-2">
                  {link.recordReference ?? "Open the record"}
                </a>
              ) : (
                (link.recordReference ?? link.recordKey)
              )}
            </Field>
          </dl>
        </section>
      </div>
      <div className="flex flex-col gap-1 text-sm leading-relaxed">
        <p>
          <span className="font-semibold">Why it was matched.</span> {methodText(link.method)}
        </p>
        <p className="text-ink-2">
          {matched && <>Shared: {matched}. </>}Score {link.score.toFixed(1)} of 1. Links scoring 0.8 or more are made automatically; from 0.5 up to 0.8 they wait here.
        </p>
      </div>
      {link.savedDecision && (
        <p className="text-sm">
          <span className="font-semibold">Saved:</span> {link.savedDecision} by {link.savedBy}
          {link.savedOn ? ` on ${date(link.savedOn)}` : ""}.{link.savedNote ? ` Note: “${link.savedNote}”` : ""} It applies at the next pipeline run.
        </p>
      )}
      <form method="post" action="/admin/review/decide" className="flex flex-col gap-3 border-t border-grid pt-4">
        <input type="hidden" name="project_id" value={link.projectId} />
        <input type="hidden" name="dataset_key" value={link.datasetKey} />
        <input type="hidden" name="record_key" value={link.recordKey} />
        <fieldset className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <legend className="mb-2 text-sm font-semibold">{link.savedDecision ? "Change the decision" : "Decision"}</legend>
          {(["accept", "reject"] as const).map((choice) => (
            <label key={choice} className="inline-flex items-center gap-2 text-sm">
              <input type="radio" name="decision" value={choice} required defaultChecked={link.savedDecision === choice} className="size-4 accent-brand" />
              {choice === "accept" ? "Accept: the same development" : "Reject: a different development"}
            </label>
          ))}
        </fieldset>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-semibold">
            Note <span className="font-normal text-ink-2">(optional, up to {NOTE_LIMIT} characters)</span>
          </span>
          <textarea
            name="note"
            maxLength={NOTE_LIMIT}
            rows={2}
            defaultValue={link.savedNote ?? ""}
            className="rounded-md border border-axis bg-surface px-3 py-2"
          />
        </label>
        <div>
          <button
            type="submit"
            className="rounded-md bg-brand px-4 py-2 text-sm font-semibold text-white hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            Save decision
          </button>
        </div>
      </form>
    </Card>
  );
}

import { getAdapter } from "@/core/adapters";
import type { PlatformId, PostJob, PostJobStatus, PostJobStep } from "@/core/types";
import { chooseSpecifics } from "./ai";
import * as repo from "./repo";
import { BadRequest, NotFound, mustItem, platformListings } from "./service";

// F7: the app never talks to a marketplace. It hands an approved listing to the
// extension as a job; the extension fills the form in the user's browser, stops
// before the platform's Post button, and reports each step back here.

const FINAL: PostJobStatus[] = ["failed", "posted", "cancelled"];

export function startPostJob(itemId: string, platform: string): PostJob {
  const item = mustItem(itemId);
  const adapter = getAdapter(platform);
  if (!adapter?.available) throw new BadRequest("Unknown platform.");
  // F6.4: nothing goes out without approval for this platform.
  const row = repo.getListingRows(itemId).find((r) => r.platform === platform);
  if (!row?.approvedAt || !item.approvedPlatforms.includes(adapter.id)) throw new BadRequest(`Approve the ${adapter.name} listing first.`);
  if (row.listingUrl) throw new BadRequest(`Already live on ${adapter.name}.`);

  // F7.7: one job at a time. Starting a new one cancels any unfinished one.
  for (const j of repo.openPostJobs()) {
    repo.updatePostJob(j.id, { status: "cancelled", finishedAt: new Date().toISOString(), error: "Replaced by a newer job" });
    repo.audit(j.itemId, "post.cancelled", { jobId: j.id, platform: j.platform });
  }
  const job = repo.createPostJob(itemId, adapter.id);
  repo.audit(itemId, "post.started", { jobId: job.id, platform });
  return job;
}

/** What the extension needs to fill the form: the approved platform version and its photos. */
export function jobPayload(jobId: string, origin: string) {
  const job = mustJob(jobId);
  if (FINAL.includes(job.status)) throw new BadRequest(`This job is ${job.status}. Start a new one from the app.`);
  const item = mustItem(job.itemId);
  const view = platformListings(item).find((l) => l.platform === job.platform);
  if (!view?.approvedAt) throw new BadRequest("The listing is no longer approved; review it again in the app.");
  const adapter = getAdapter(job.platform)!;
  return {
    jobId: job.id,
    itemId: item.id,
    platform: job.platform,
    startUrl: adapter.postStartUrl,
    listing: {
      ...view.listing,
      brand: item.brand ?? "",
      model: item.model ?? "",
      conditionKey: item.master?.condition ?? item.condition ?? "good",
    },
    photos: view.listing.photoIds.map((id, i) => ({ id, url: `${origin}/api/ext/photos/${id}`, name: `photo-${i + 1}.jpg` })),
  };
}

export interface JobReport {
  step: string;
  ok: boolean;
  message?: string;
  /** "running" while filling, "filled" once stopped at the Post button, "failed", or "posted". */
  status?: PostJobStatus;
  listingUrl?: string;
}

export function reportJob(jobId: string, r: JobReport) {
  const job = mustJob(jobId);
  if (FINAL.includes(job.status) && r.status !== "posted") throw new BadRequest(`Job is already ${job.status}.`);
  const step: PostJobStep = { step: String(r.step).slice(0, 60), ok: !!r.ok, message: r.message?.slice(0, 500), at: new Date().toISOString() };
  const steps = [...job.steps, step].slice(-100);
  const status: PostJobStatus = r.status && ["running", "filled", "failed", "posted"].includes(r.status) ? r.status : job.status === "pending" ? "running" : job.status;

  if (status === "posted") {
    if (!r.listingUrl) throw new BadRequest("A posted report needs the listing URL.");
    recordListing(job.itemId, job.platform, r.listingUrl, jobId);
  }
  const updated = repo.updatePostJob(jobId, {
    status,
    steps,
    stepReached: step.step,
    error: r.ok ? job.error : step.message ?? `Step ${step.step} failed`,
    finishedAt: FINAL.includes(status) ? new Date().toISOString() : undefined,
  });
  if (!r.ok || status !== job.status) repo.audit(job.itemId, `post.${r.ok ? status : "step_failed"}`, { jobId, step: step.step, message: step.message });
  return updated;
}

/** F7.4 (and the manual fallback): store the live listing URL and mark it Listed. */
export function recordListing(itemId: string, platform: PlatformId, rawUrl: string, jobId?: string) {
  const item = mustItem(itemId);
  const adapter = getAdapter(platform);
  if (!adapter) throw new BadRequest("Unknown platform.");
  const parsed = adapter.parseListingUrl(rawUrl);
  if (!parsed) throw new BadRequest(`That doesn't look like a ${adapter.name} listing link.`);
  const row = repo.getListingRows(itemId).find((r) => r.platform === platform);
  if (!row?.approvedAt && row?.status !== "listed") throw new BadRequest(`The ${adapter.name} listing was not approved.`);
  repo.markListingLive(itemId, platform, parsed.url, parsed.id);
  repo.updateItem(itemId, { status: "listed" });
  if (jobId === undefined) {
    // A manual link closes any open job for this listing.
    for (const j of repo.openPostJobs().filter((j) => j.itemId === itemId && j.platform === platform))
      repo.updatePostJob(j.id, { status: "posted", finishedAt: new Date().toISOString() });
  }
  repo.audit(item.id, "listing.live", { platform, url: parsed.url, id: parsed.id, via: jobId ? "extension" : "manual" });
  return parsed;
}

export function cancelJob(jobId: string) {
  const job = mustJob(jobId);
  if (FINAL.includes(job.status)) return job;
  repo.audit(job.itemId, "post.cancelled", { jobId });
  return repo.updatePostJob(jobId, { status: "cancelled", finishedAt: new Date().toISOString() });
}

function mustJob(id: string): PostJob {
  const j = repo.getPostJob(id);
  if (!j) throw new NotFound("Job not found");
  return j;
}

/** Values for required marketplace fields the draft didn't cover (asked by the extension mid-fill). */
export async function suggestSpecifics(jobId: string, fields: { name: string; options: string[] }[]) {
  const job = mustJob(jobId);
  if (FINAL.includes(job.status)) throw new BadRequest(`This job is ${job.status}.`);
  const item = mustItem(job.itemId);
  const clean = (fields || [])
    .filter((f) => f && typeof f.name === "string" && f.name.trim())
    .slice(0, 12)
    .map((f) => ({ name: f.name.slice(0, 80), options: (Array.isArray(f.options) ? f.options : []).filter((o) => typeof o === "string").slice(0, 60).map((o) => o.slice(0, 80)) }));
  if (!clean.length) return { values: {} };
  const facts = {
    brand: item.brand,
    model: item.model,
    category: item.category,
    attributes: item.attributes,
    releaseYear: item.releaseYear,
    title: item.master?.title,
    description: item.master?.description,
  };
  const values = await chooseSpecifics(facts, clean);
  repo.audit(item.id, "post.specifics", { jobId, platform: job.platform, values });
  return { values };
}

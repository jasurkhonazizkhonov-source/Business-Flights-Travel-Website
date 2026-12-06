import { z } from "zod";
import type { CrmApiConfig } from "./config";
import type { RequestSigner } from "./visitor-context";

// HTTP client for the Compass Tools CRM, used only by the website's SERVER ACTIONS (never imported by a client component; the one place that
// reads the environment is src/server/crm-api.ts). It takes its configuration and `fetch` as arguments so every outcome can be tested against
// a local stand-in server.
//
// Contracts (verified against the CRM at commit 4d33c29 and against the CRM pull-request build 01e809d, which this client was run against
// with fake data; see docs/CRM_API_INTEGRATION.md):
//   * POST /api/v1/website/flight-inquiries   authenticated (Bearer), REQUIRED Idempotency-Key, strict JSON body. Safe to retry with the SAME key.
//   * POST /api/public/contact-inquiry        the CRM's browser-facing, UNauthenticated endpoint (companyId in the body). Idempotent per optional
//                                             `submissionId` (the CRM answers a repeat `{ ok: true, duplicate: true }`); one attempt per call.
//   * POST /api/public/subscribe              the same kind of endpoint. Server-side an upsert, but the CRM notifies on a new subscriber.
//
// Rules this module enforces:
//   * the key is sent only to the authenticated endpoint, only as a Bearer header, and is never logged or put in a message;
//   * a non-idempotent write (the contact inquiry) is attempted exactly ONCE - a timeout leaves the outcome unknown and is reported as such;
//   * the flight inquiry is retried only for failures the contract marks retryable (network error, timeout, 429, 500, 502-504, an unreadable
//     success reply), always with the SAME key and the SAME body, so a retry cannot create a second lead;
//   * a redirect is an error (the Authorization header must never be replayed somewhere else);
//   * nothing is ever written to a log here and nothing from a response body except the documented error `code` / field `path`s is exposed -
//     never a value the visitor typed, never the CRM's message text.

export const DEFAULT_TIMEOUT_MS = 10_000;
export const DEFAULT_FLIGHT_ATTEMPTS = 3;
const FLIGHT_PATH = "/api/v1/website/flight-inquiries";
const BACKOFF_MS = [1_000, 2_000, 4_000, 8_000];
const MAX_RETRY_AFTER_MS = 5_000;

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;
type Common = { fetchImpl?: FetchLike; timeoutMs?: number; sleep?: (ms: number) => Promise<void> };

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// ---- the flight inquiry --------------------------------------------------------------------------------------------------------------------

export type FlightInquiryOutcome =
  /**
   * 201 (created) or 200 (this key was already received for the same request). Either way the CRM has the lead.
   * `earlierOutcomeUnknown`: an earlier attempt of this same call got no usable answer, so a "duplicate" here is most likely that attempt's own lead.
   */
  | { status: "created" | "duplicate"; leadId: string; attempts: number; earlierOutcomeUnknown: boolean }
  /** 400 / 409 / 413 / 415: the CRM refused THIS request. Retrying cannot help. `fieldPaths` are rule paths only, never values. */
  | { status: "rejected"; httpStatus: number; code: string; fieldPaths: string[]; attempts: number }
  /** 401 / 404: the credential or the route is wrong (rotated key, public hostname). An operator problem; never retried. */
  | { status: "misconfigured"; httpStatus: number; attempts: number }
  /** Every attempt failed with something retryable. `outcomeUnknown`: at least one attempt may have reached the CRM and been stored. */
  | { status: "unavailable"; reason: "timeout" | "network" | "rate_limited" | "server_error" | "bad_response"; httpStatus?: number; attempts: number; outcomeUnknown: boolean };

const successSchema = z.object({ ok: z.literal(true), leadId: z.string().min(1).max(100), duplicate: z.boolean() });
const errorSchema = z.object({
  ok: z.literal(false),
  error: z.object({
    code: z.string().max(100),
    fields: z.array(z.object({ path: z.string().max(200) })).max(20).optional(),
  }),
});

async function readJson(res: Response): Promise<unknown> {
  try {
    return JSON.parse(await res.text());
  } catch {
    return undefined;
  }
}

function retryAfterMs(res: Response): number | undefined {
  const raw = res.headers.get("retry-after");
  if (!raw || !/^\d{1,4}$/.test(raw.trim())) return undefined;
  return Math.min(Number(raw.trim()) * 1000, MAX_RETRY_AFTER_MS);
}

export async function postFlightInquiry(
  options: Common & {
    config: CrmApiConfig;
    body: unknown;
    idempotencyKey: string;
    /**
     * Signs each ATTEMPT (signing v2, src/lib/crm-api/visitor-context.ts): a fresh timestamp and a fresh one-time nonce bound to this method, path, company and
     * the exact body bytes. Absent only when no LEAD_INGEST_SECRET is configured. A retry is signed again; the unchanged Idempotency-Key makes it a duplicate.
     */
    sign?: RequestSigner;
    maxAttempts?: number;
  },
): Promise<FlightInquiryOutcome> {
  const { config, idempotencyKey } = options;
  const fetchImpl: FetchLike = options.fetchImpl ?? ((input, init) => fetch(input, init));
  const sleep = options.sleep ?? defaultSleep;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxAttempts = Math.max(1, options.maxAttempts ?? DEFAULT_FLIGHT_ATTEMPTS);
  const url = `${config.baseUrl}${FLIGHT_PATH}`;
  // Serialised ONCE: every attempt sends exactly the same bytes.
  const payload = JSON.stringify(options.body);
  const baseHeaders: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
    Authorization: `Bearer ${config.apiKey ?? ""}`,
    "Idempotency-Key": idempotencyKey,
  };

  let last: Extract<FlightInquiryOutcome, { status: "unavailable" }>["reason"] = "network";
  let lastStatus: number | undefined;
  let outcomeUnknown = false;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let wait = BACKOFF_MS[Math.min(attempt - 1, BACKOFF_MS.length - 1)];
    let res: Response | undefined;
    try {
      // Signed afresh for every attempt: the CRM accepts each nonce once.
      const headers = { ...baseHeaders, ...(options.sign?.({ method: "POST", path: FLIGHT_PATH, companyId: config.companyId ?? "", body: payload }) ?? {}) };
      res = await fetchImpl(url, { method: "POST", headers, body: payload, signal: AbortSignal.timeout(timeoutMs), redirect: "error", cache: "no-store" });
    } catch (err) {
      const name = (err as { name?: string } | null)?.name;
      last = name === "TimeoutError" || name === "AbortError" ? "timeout" : "network";
      lastStatus = undefined;
    }

    if (res) {
      const status = res.status;
      lastStatus = status;
      const json = await readJson(res).catch(() => undefined);
      if (status === 200 || status === 201) {
        const parsed = successSchema.safeParse(json);
        if (parsed.success) return { status: parsed.data.duplicate ? "duplicate" : "created", leadId: parsed.data.leadId, attempts: attempt, earlierOutcomeUnknown: outcomeUnknown };
        last = "bad_response"; // an unreadable success reply: the lead may exist - the SAME key makes asking again safe
      } else if (status === 429) {
        last = "rate_limited";
        wait = retryAfterMs(res) ?? wait;
      } else if (status === 500 || status === 502 || status === 503 || status === 504) {
        last = "server_error";
      } else if (status === 401 || status === 404) {
        return { status: "misconfigured", httpStatus: status, attempts: attempt };
      } else {
        const parsed = errorSchema.safeParse(json);
        return {
          status: "rejected",
          httpStatus: status,
          code: parsed.success ? parsed.data.error.code : "unrecognised",
          fieldPaths: parsed.success ? (parsed.data.error.fields ?? []).map((f) => f.path) : [],
          attempts: attempt,
        };
      }
    }
    outcomeUnknown ||= mayHaveBeenStored(res?.status);
    if (attempt < maxAttempts) await sleep(wait);
  }
  return { status: "unavailable", reason: last, httpStatus: lastStatus, attempts: maxAttempts, outcomeUnknown };
}

/** After a failed attempt: could the CRM have stored it anyway? Not after a refusal it makes before saving (429 limited, 503 not available). */
const mayHaveBeenStored = (status: number | undefined) => status !== 429 && status !== 503;

// ---- a changed flight request (the same submission key, a different body) ------------------------------------------------------------------

export type FlightUpdateOutcome =
  /** The CRM accepted the change: applied to the lead ("updated"), attached as a note because somebody is working on it ("noted"), or already its latest version. */
  | { status: "changed"; outcome: "updated" | "noted" | "unchanged"; leadId: string; attempts: number; earlierOutcomeUnknown: boolean }
  /** This CRM has no update operation (404 or 405), or it refused the change (409, 428, 400...). Nothing was written. */
  | { status: "refused"; httpStatus: number; attempts: number }
  | { status: "unavailable"; httpStatus?: number; attempts: number; outcomeUnknown: boolean };

const updateSchema = z.object({ ok: z.literal(true), leadId: z.string().min(1).max(100), outcome: z.enum(["updated", "noted", "unchanged"]) });

/**
 * PUT /api/v1/website/flight-inquiries/{key}. `knownVersions` are the SHA-256 digests of the exact bodies this website sent before under the key: the CRM applies the
 * change only if its latest version is one of them, so a change can never silently overwrite another. Signed afresh per attempt; retrying the same body is safe.
 */
export async function putFlightInquiry(options: Common & { config: CrmApiConfig; body: unknown; idempotencyKey: string; knownVersions: string[]; sign?: RequestSigner; maxAttempts?: number }): Promise<FlightUpdateOutcome> {
  const { config } = options;
  const fetchImpl: FetchLike = options.fetchImpl ?? ((input, init) => fetch(input, init));
  const sleep = options.sleep ?? defaultSleep;
  const maxAttempts = Math.max(1, options.maxAttempts ?? DEFAULT_FLIGHT_ATTEMPTS);
  const path = `${FLIGHT_PATH}/${encodeURIComponent(options.idempotencyKey)}`;
  const payload = JSON.stringify(options.body);
  const baseHeaders: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
    Authorization: `Bearer ${config.apiKey ?? ""}`,
    "If-Match": options.knownVersions.map((v) => `"${v}"`).join(", "),
  };
  let lastStatus: number | undefined;
  let outcomeUnknown = false;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let wait = BACKOFF_MS[Math.min(attempt - 1, BACKOFF_MS.length - 1)];
    let res: Response | undefined;
    try {
      const headers = { ...baseHeaders, ...(options.sign?.({ method: "PUT", path, companyId: config.companyId ?? "", body: payload }) ?? {}) };
      res = await fetchImpl(`${config.baseUrl}${path}`, { method: "PUT", headers, body: payload, signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS), redirect: "error", cache: "no-store" });
    } catch {
      lastStatus = undefined;
    }
    if (res) {
      lastStatus = res.status;
      const json = await readJson(res).catch(() => undefined);
      if (res.status === 200) {
        const parsed = updateSchema.safeParse(json);
        if (parsed.success) return { status: "changed", outcome: parsed.data.outcome, leadId: parsed.data.leadId, attempts: attempt, earlierOutcomeUnknown: outcomeUnknown };
      } else if (res.status === 429) {
        wait = retryAfterMs(res) ?? wait;
      } else if (![500, 502, 503, 504].includes(res.status)) {
        return { status: "refused", httpStatus: res.status, attempts: attempt };
      }
    }
    outcomeUnknown ||= mayHaveBeenStored(res?.status);
    if (attempt < maxAttempts) await sleep(wait);
  }
  return { status: "unavailable", httpStatus: lastStatus, attempts: maxAttempts, outcomeUnknown };
}

// ---- the public (unauthenticated) endpoints: contact inquiry and newsletter -------------------------------------------------------------------

export type PublicOutcome =
  /** `duplicate` is true when the CRM recognised a repeat of an earlier submission (same submission key) and stored nothing new. Absent from older CRMs. */
  | { status: "ok"; duplicate?: boolean }
  /** 400: the CRM refused this submission (invalid, or an unknown company). 409: the submission key was already used for a different message. Not retried. */
  | { status: "rejected"; httpStatus: number }
  | { status: "rate_limited" }
  /** A single attempt failed (timeout, network, 5xx, unreadable reply). For a write that is not idempotent the outcome at the CRM is unknown. */
  | { status: "unavailable"; reason: "timeout" | "network" | "server_error" | "bad_response" | "unexpected_status"; httpStatus?: number };

const publicOkSchema = z.object({ ok: z.literal(true), duplicate: z.boolean().optional() });

async function postPublic(options: Common & { config: CrmApiConfig; path: string; body: unknown; sign?: RequestSigner }): Promise<PublicOutcome> {
  const fetchImpl: FetchLike = options.fetchImpl ?? ((input, init) => fetch(input, init));
  // Serialised once; the signature covers exactly these bytes, this method, this path and the company in them (signing v2).
  const payload = JSON.stringify(options.body);
  let res: Response;
  try {
    const signed = options.sign?.({ method: "POST", path: options.path, companyId: options.config.companyId ?? "", body: payload }) ?? {};
    res = await fetchImpl(`${options.config.baseUrl}${options.path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", ...signed },
      body: payload,
      signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      redirect: "error",
      cache: "no-store",
    });
  } catch (err) {
    const name = (err as { name?: string } | null)?.name;
    return { status: "unavailable", reason: name === "TimeoutError" || name === "AbortError" ? "timeout" : "network" };
  }
  const json = await readJson(res).catch(() => undefined);
  if (res.status >= 200 && res.status < 300) {
    const parsed = publicOkSchema.safeParse(json);
    if (!parsed.success) return { status: "unavailable", reason: "bad_response", httpStatus: res.status };
    return parsed.data.duplicate ? { status: "ok", duplicate: true } : { status: "ok" };
  }
  if (res.status === 429) return { status: "rate_limited" };
  if (res.status === 400 || res.status === 409) return { status: "rejected", httpStatus: res.status };
  if (res.status >= 500) return { status: "unavailable", reason: "server_error", httpStatus: res.status };
  return { status: "unavailable", reason: "unexpected_status", httpStatus: res.status };
}

/**
 * POST /api/public/contact-inquiry. Exactly ONE attempt per call - never retried automatically. With a `submissionId` the CRM stores one message per
 * key, so the VISITOR pressing Send again after a timeout or a lost answer is safe (the CRM answers `duplicate: true`); a CRM that predates the key
 * ignores the field and behaves as before.
 */
export function postContactInquiry(
  options: Common & {
    config: CrmApiConfig;
    body: { firstName: string; lastName: string; email: string; phone: string; subject: string; message: string; submissionId?: string };
    /** Signing v2 for this one attempt (src/lib/crm-api/visitor-context.ts): binds the method, path, company and exact body, and carries the visitor's IP and location. */
    sign?: RequestSigner;
  },
): Promise<PublicOutcome> {
  return postPublic({ ...options, path: "/api/public/contact-inquiry", body: { companyId: options.config.companyId, ...options.body } });
}

/** POST /api/public/subscribe. One attempt. */
export function postNewsletterSubscription(options: Common & { config: CrmApiConfig; email: string; source: string; sign?: RequestSigner }): Promise<PublicOutcome> {
  return postPublic({ ...options, path: "/api/public/subscribe", body: { companyId: options.config.companyId, email: options.email, source: options.source } });
}

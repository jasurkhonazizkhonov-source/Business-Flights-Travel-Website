"use server";

import { createHash, randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { after } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { limitFor, rateLimitClientKey } from "@/lib/rate-limit-client";
import { describeError } from "@/lib/safe-error";
import { isSpamSubmission } from "@/lib/anti-spam";
import { checkPhoneNumber, phoneProblemMessage } from "@/lib/phone";
import { findAirportByIata } from "@/data/airports";
import { canonicalSegments } from "@/lib/canonical-segments";
import { flightRequestSchema, type FlightRequestInput } from "@/lib/validations/flight-request";
import { sendFlightRequestNotification, type FlightRequestNotificationInput, type FlightRequestSegment } from "@/lib/email/flight-request-notification";
import { captureSubmissionInfo } from "@/lib/submission-info";
import { gmailMailer } from "@/lib/email/mailer";
import { postFlightInquiry, putFlightInquiry } from "@/lib/crm-api/client";
import { notificationLedger, versionKey } from "@/lib/notification-ledger";
import { createFlightNotifier } from "@/lib/flight-notifier";
import { submissionKeys } from "@/lib/submission-keys";
import { UNRESOLVED_CLIENT } from "@/lib/rate-limit-client";
import { buildFlightInquiryBody } from "@/lib/crm-api/flight-inquiry";
import { DATE_FLEXIBILITY_LABEL, resolveDateFlexibility } from "@/lib/validations/flight-request-options";
import { createRequestSigner } from "@/lib/crm-api/visitor-context";
import { crmApiConfig, crmOutageEmailEnabled } from "@/server/crm-api";
import { earlierFlightBody } from "@/server/earlier-flight-version";

export type SubmitFlightRequestResult =
  | {
      ok: true;
      summary: {
        tripType: string;
        route: string;
        departureDate: string;
        returnDate?: string;
        passengers: number;
        cabinClass: string;
        /** The date flexibility the customer chose, in the form's own words ("Exact dates", "± 2 days"); absent when the request did not say. */
        dateFlexibility?: string;
      };
      /** Present when this was a CHANGE to a request already received: "updated" = the request now shows it; "noted" = passed to the specialist already working on it. */
      change?: "updated" | "noted";
      /**
       * True only when this answer is the visitor's FIRST confirmation of this request (a new request; a repeat whose earlier answer was lost; a change that was applied or
       * noted): the one case an advertising conversion may be counted for. Absent for a repeat of something already confirmed. It says nothing about the lead and carries no
       * identifier (src/lib/flight-notifier.ts).
       */
      firstConfirmation?: true;
    }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

const MIN_FORM_FILL_MS = 2500;
/** How many earlier versions of this submission the form may send along (see `earlierAttempts`). */
const MAX_EARLIER_ATTEMPTS = 5;
const OUTAGE_MESSAGE =
  "We couldn't reach our booking system, so your request may not have been saved there. We have sent it to our travel team by email. If you don't hear from us soon, please call or email us.";

function friendlyError(message = "We're sorry, something went wrong while submitting your request. Please try again or contact our travel specialists directly."): SubmitFlightRequestResult {
  return { ok: false, error: message };
}

// Runs best-effort work after the response. next/server's after() runs it once the response is sent and reports errors thrown inside the
// task - but it throws SYNCHRONOUSLY at the call site where the platform provides no waitUntil. That must never turn an already-saved request
// into an error for the customer, so in that case the work runs before responding instead. Every task passed in catches its own failures.
async function afterResponse(task: () => Promise<unknown>, label: string): Promise<void> {
  try {
    after(task);
  } catch (err) {
    console.error(`[submitFlightRequest] after() is unavailable for ${label}; running it before responding instead (${describeError(err)})`);
    await task();
  }
}

// The flight request is created by the Compass Tools CRM, through its authenticated website API (POST /api/v1/website/flight-inquiries; contract:
// docs/CRM_API_INTEGRATION.md). The CRM owns everything about the Lead: contact matching, status and history, the creation activity, company
// attribution, the itinerary legs, the visitor-details record and queue distribution. This website keeps only what is the website's own: the
// public form's validation, rate limit and spam checks, the customer-facing result, and the internal notification email.
//
// There is NO database fallback. If the CRM cannot be reached the customer is told so and nothing is stored here; the same form keeps the
// same submission key, so pressing "submit" again after the CRM is back is safe.
export async function submitFlightRequest(input: FlightRequestInput & { earlierAttempts?: FlightRequestInput[] }): Promise<SubmitFlightRequestResult> {
  const headerList = await headers();
  const ip = rateLimitClientKey(headerList);

  const { allowed } = checkRateLimit(`flight-request:${ip}`, limitFor(8, ip));
  if (!allowed) {
    return friendlyError("You've submitted several requests recently. Please wait a few minutes and try again, or contact us directly.");
  }

  const parsed = flightRequestSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path.join(".") || "form";
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return { ok: false, error: "Please check the highlighted fields and try again.", fieldErrors };
  }
  const data = parsed.data;

  // Honeypot + timing check - see src/lib/anti-spam.ts for what this rejects and why.
  if (isSpamSubmission({ website: data.website, renderedAt: data.renderedAt, minFillMs: MIN_FORM_FILL_MS })) {
    return friendlyError();
  }

  // "Valid" is the numbering-plan sense (country code, length, an area code in use); it does not mean the number is assigned or reachable.
  const phoneCheck = checkPhoneNumber(data.phone);
  if (!phoneCheck.ok) {
    const message = phoneProblemMessage(phoneCheck, "Please enter a valid phone number, including the complete number, so our travel specialist can reach you.");
    return { ok: false, error: message, fieldErrors: { phone: message } };
  }
  const phone = phoneCheck;

  // What this server itself can tell about the request: the full IP (only from the headers the platform in front of the app sets - never a
  // form field) and the platform's approximate location. It goes to the CRM only inside the signed visitor context, and into the internal email.
  const { info: submissionInfo, ipUnavailable } = captureSubmissionInfo(headerList);

  const startedAt = performance.now();

  // EVERY leg's airports are checked against the application-owned dataset (src/data/airports.ts) - the one the autocomplete offered them from - and the client's own
  // name/city/country text is discarded (src/lib/canonical-segments.ts). The CRM resolves the IATA codes itself.
  const segments = await canonicalSegments(data.segments, findAirportByIata);
  if (!segments) {
    return friendlyError("One of the selected airports could not be found. Please reselect your origin and destination.");
  }
  const firstSegment = segments[0];
  const { from: canonicalFrom, to: canonicalTo } = firstSegment;

  const api = crmApiConfig("flight-inquiry", "flight request");
  if (!api.ok) return friendlyError();

  const body = buildFlightInquiryBody(data, phone.e164);
  // The submission key the form minted is the Idempotency-Key: every attempt of this submission - the automatic retry Next.js makes of a failed
  // Server Action POST, a retry inside postFlightInquiry, the visitor pressing submit again - carries the same key, and the CRM turns them into
  // ONE lead. A reloaded page has a new key, so for a short while the very same request is sent under the key it went under first
  // (src/lib/submission-keys.ts); only the visitor who first sent it may then change it. A caller without a key (an older cached client bundle) gets a fresh one,
  // subject to the same rules. `ip` is the rate limits' client key; when visitors cannot be told apart, nobody counts as the same one.
  const { key: idempotencyKey, reused, sameVisitor } = submissionKeys.resolve(data.submissionId ?? randomUUID(), JSON.stringify(body), ip === UNRESOLVED_CLIENT ? undefined : ip);
  const version = versionKey(idempotencyKey, JSON.stringify(body));
  const sign = createRequestSigner(submissionInfo, api.config.ingestSecret);
  const flexibility = resolveDateFlexibility(data);
  const route = `${canonicalFrom.city} (${canonicalFrom.iata}) → ${canonicalTo.city} (${canonicalTo.iata})`;
  const summary = {
    tripType: data.tripType,
    route,
    departureDate: firstSegment.departureDate,
    returnDate: data.returnDate,
    passengers: data.adults + data.children + data.infants,
    cabinClass: data.cabinClass,
    ...(flexibility.days !== null ? { dateFlexibility: DATE_FLEXIBILITY_LABEL[flexibility.days] } : flexibility.flexible ? { dateFlexibility: "Flexible" } : {}),
  };
  // The team's e-mail about this request. Everything in it was submitted by the customer or computed here; its legs are the resolved ones, never the browser's text.
  const emailSegments: FlightRequestSegment[] = segments.map(({ from, to, departureDate }) => ({ from, to, departureDate }));
  const notification = (kind?: FlightRequestNotificationInput["kind"]): FlightRequestNotificationInput => ({
    firstName: data.firstName,
    lastName: data.lastName,
    email: data.email,
    phoneE164: phone.e164,
    tripType: data.tripType,
    cabinClass: data.cabinClass,
    adults: data.adults,
    children: data.children,
    infants: data.infants,
    flexibleDates: flexibility.flexible,
    dateFlexibilityDays: flexibility.days,
    preferredAirline: data.preferredAirline,
    budget: data.budget,
    budgetCurrency: data.budgetCurrency,
    notes: data.notes,
    segments: emailSegments,
    returnDate: data.returnDate,
    submittedAt: submissionInfo.capturedAt,
    submission: { ip: submissionInfo.ip, location: submissionInfo.location, locationSource: submissionInfo.locationSource },
    ...(kind ? { kind } : {}),
  });
  // Internal-only notification - NOT the customer-facing response. Queued AFTER the CRM has the request, so an email failure can never roll back (or appear to roll
  // back) a successful submission; it runs after the response because the SMTP path has a real worst-case latency (~20s, src/lib/email/mailer.ts). When it is sent, and
  // how often, is src/lib/flight-notifier.ts; the outage e-mail is off unless CRM_OUTAGE_EMAIL_FALLBACK=on (it is awaited, so the visitor is told only the truth).
  const notifier = createFlightNotifier({
    ledger: notificationLedger,
    version,
    send: async (kind) => {
      const sent = await sendFlightRequestNotification(notification(kind), { mailer: gmailMailer }).catch((err) => {
        console.error(`[submitFlightRequest] internal notification email failed (${describeError(err)})`);
        return undefined;
      });
      return !!sent?.sent;
    },
    defer: (task) => afterResponse(task, "internal notification"),
    outageEmailEnabled: crmOutageEmailEnabled(),
  });
  const whenUnavailable = async (mayBeStored: boolean): Promise<SubmitFlightRequestResult> => {
    if (!(await notifier.unavailable(mayBeStored))) return friendlyError();
    console.warn("[submitFlightRequest] the CRM was unavailable; the request was e-mailed to the team as unconfirmed");
    return friendlyError(OUTAGE_MESSAGE);
  };

  const outcome = await postFlightInquiry({ config: api.config, body, idempotencyKey, sign });
  const ms = Math.round(performance.now() - startedAt);

  // The same submission key with a DIFFERENT request: the visitor changed the form after an attempt whose answer was lost. The form sends the versions it tried, and the
  // CRM applies the change only if its latest version is one of them (PUT, docs/CRM_API_INTEGRATION.md, "Changing a request").
  if (outcome.status === "rejected" && outcome.httpStatus === 409) {
    const current = JSON.stringify(body);
    const earlier = (Array.isArray(input.earlierAttempts) ? input.earlierAttempts.slice(-MAX_EARLIER_ATTEMPTS) : []).map(earlierFlightBody).filter((b): b is string => !!b && b !== current);
    // A request sent under an earlier key (after a reload) may be the CRM's latest version of that lead: naming it as known makes the CRM answer "unchanged".
    // Somebody else's identical request names only itself, which can confirm what the CRM holds but never replace it with something else.
    const candidates = reused ? (sameVisitor ? [...earlier, current] : [current]) : data.submissionId ? earlier : [];
    if (candidates.length > 0) {
      const knownVersions = [...new Set(candidates)].map((b) => createHash("sha256").update(b, "utf8").digest("hex"));
      const update = await putFlightInquiry({ config: api.config, body, idempotencyKey, knownVersions, sign });
      if (update.status === "changed") {
        submissionKeys.changed(idempotencyKey, current);
        console.info(`[submitFlightRequest] a changed request was accepted by the CRM (${update.outcome}, attempts: ${update.attempts})`);
        const first = await notifier.changed(update.outcome, update.earlierOutcomeUnknown);
        // "unchanged": this version is already the CRM's latest; whether it was applied or noted is not said, so the visitor is told neither.
        return { ok: true, summary, ...(update.outcome === "unchanged" ? {} : { change: update.outcome }), ...(first ? { firstConfirmation: true as const } : {}) };
      }
      if (update.status === "unavailable") {
        console.error(`[submitFlightRequest] the CRM could not be reached to change a request (${update.httpStatus ?? "no answer"}, attempts: ${update.attempts})`);
        return whenUnavailable(update.outcomeUnknown);
      }
      console.error(`[submitFlightRequest] the CRM did not accept a change (HTTP ${update.httpStatus})`);
    }
    submissionKeys.refused(current, sameVisitor); // so that the reload the message asks for really sends a new request (only for the visitor who holds the key)
    return friendlyError("We've already received a request from this page. Please reload the page to send a new one, or contact our travel specialists directly.");
  }

  if (outcome.status !== "created" && outcome.status !== "duplicate") {
    // Fixed tags and codes only - never the request, the customer's details, the key, or the CRM's message text.
    switch (outcome.status) {
      case "misconfigured":
        console.error(`[submitFlightRequest] the CRM refused the website's credential or route (HTTP ${outcome.httpStatus}); check CRM_API_URL / CRM_API_KEY / LEAD_INGEST_SECRET (the credential, the request signature, and that both servers' clocks agree) and that the CRM is reached over its private network`);
        break;
      case "rejected":
        console.error(`[submitFlightRequest] the CRM rejected the request (HTTP ${outcome.httpStatus}, ${outcome.code}${outcome.fieldPaths.length ? `, fields: ${outcome.fieldPaths.join(", ")}` : ""})`);
        break;
      case "unavailable":
        console.error(`[submitFlightRequest] the CRM could not be reached after ${outcome.attempts} attempt(s) (${outcome.reason}${outcome.httpStatus ? `, HTTP ${outcome.httpStatus}` : ""}) in ${ms}ms`);
        break;
    }
    return outcome.status === "unavailable" ? whenUnavailable(outcome.outcomeUnknown) : friendlyError();
  }

  // Never the address itself - only whether one was captured and, if not, the value-free reason (see src/lib/client-ip.ts).
  const ipStatus = submissionInfo.ip ? "captured" : `unavailable (${ipUnavailable ?? "unknown"})`;
  console.info(
    `[submitFlightRequest] accepted by the CRM in ${ms}ms (attempts: ${outcome.attempts}; request ${api.config.ingestSecret ? "signed (v2)" : "not signed: LEAD_INGEST_SECRET is not configured"}; ip ${ipStatus}; location ${submissionInfo.location ? "captured" : "unavailable"})${outcome.status === "duplicate" ? " - duplicate of an already-received submission" : ""}`,
  );

  // The CRM already has the request. A "duplicate" gets the same success. Its e-mail is sent only when this website knows the first answer was lost - an earlier attempt of
  // this call, or an earlier submission of this same version, that went unanswered - so the team hears of a request exactly once, and never twice for an ordinary repeat.
  // After a restart that memory is gone and a repeat sends nothing (the CRM still has the lead and offers it to an agent).
  const first = await notifier.accepted(outcome.status, outcome.earlierOutcomeUnknown);

  return { ok: true, summary, ...(first ? { firstConfirmation: true as const } : {}) };
}

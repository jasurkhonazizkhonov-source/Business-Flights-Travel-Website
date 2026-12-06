import "server-only";
import { buildFlightInquiryBody } from "@/lib/crm-api/flight-inquiry";
import { checkPhoneNumber } from "@/lib/phone";
import { flightRequestSchema } from "@/lib/validations/flight-request";

/**
 * The exact bytes the website would have sent to the CRM for an earlier version of a submission (what the form sends back when the visitor changes a request whose answer
 * was lost), or undefined if that version is not a valid request. The input is untrusted: it only ever yields a digest the CRM compares with what it already holds, so a
 * made-up version matches nothing and changes nothing. Called after the action's own rate limit and checks (src/server/actions/submit-flight-request.ts).
 */
export function earlierFlightBody(raw: unknown): string | undefined {
  const parsed = flightRequestSchema.safeParse(raw);
  if (!parsed.success) return undefined;
  const phone = checkPhoneNumber(parsed.data.phone);
  return phone.ok ? JSON.stringify(buildFlightInquiryBody(parsed.data, phone.e164)) : undefined;
}

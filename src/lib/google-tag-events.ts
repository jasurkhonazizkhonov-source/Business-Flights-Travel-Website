"use client";

import { hasConsent } from "@/lib/consent";
import { GOOGLE_TAG_CONSENT_CATEGORY } from "@/lib/google-tag";

// The one business event this website gives the Tag Manager container: a flight request that the server has just confirmed for the first time
// (src/server/actions/submit-flight-request.ts, `firstConfirmation`). Google Ads can count a conversion from it; nothing else is sent.
//
// What the event carries, and nothing more: the event name, where the form was (the home page or the flights page) and a random one-time id. The id is made here, for this
// one confirmation: it is not derived from, and cannot be traced to, the request, the lead, the submission key or the visitor. No name, e-mail, phone, address, passenger,
// route, date, price or CRM identifier ever enters the data layer.
//
// It is sent only at the moment of the confirmation, and only while BOTH hold at that moment: the visitor's saved choice includes "marketing", and the Tag Manager loader
// (src/components/analytics/GoogleTag.tsx) has set the data layer up. Otherwise nothing is pushed and nothing is kept: an event is never queued for later, so a visitor who
// accepts marketing after sending a request does not have that request counted, and with no container configured the data layer does not exist.
export const FLIGHT_REQUEST_EVENT = "flight_request_submitted";
export type FlightRequestSource = "home_hero" | "flights_page";

function oneTimeId(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  const bytes = new Uint8Array(16);
  c.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** True if the event was pushed. Never throws: tracking must not be able to break a confirmation the visitor is looking at. */
export function trackFlightRequestSubmitted(source: FlightRequestSource): boolean {
  try {
    if (typeof window === "undefined") return false;
    if (!hasConsent(GOOGLE_TAG_CONSENT_CATEGORY)) return false;
    const layer = (window as unknown as { dataLayer?: unknown }).dataLayer;
    if (!Array.isArray(layer)) return false;
    layer.push({ event: FLIGHT_REQUEST_EVENT, source, transaction_id: oneTimeId() });
    return true;
  } catch {
    return false;
  }
}

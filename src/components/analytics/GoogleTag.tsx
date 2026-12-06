"use client";

import Script from "next/script";
import { useSyncExternalStore } from "react";
import { hasConsent, onConsentChange } from "@/lib/consent";
import { GOOGLE_TAG_CONSENT_CATEGORY, GOOGLE_TAG_INIT_SCRIPT, googleTagScriptUrl } from "@/lib/google-tag";

// Loads the Google Tag Manager container (src/lib/google-tag.ts) once, and only while the visitor's saved choice includes the "marketing" category. The root layout renders
// this component only when GTM_CONTAINER_ID is set, so by default it does not exist.
//
//  - Before any choice, after "Reject", and with only "Analytics" accepted, nothing is requested from Google and no data layer exists: the server renders nothing (it cannot
//    read the browser's saved choice) and the component renders nothing until the saved choice says yes.
//  - It is not a second consent manager: it reads the choice through the same `hasConsent` and `onConsentChange` the cookie notice writes with, and changes nothing about it.
//  - Loading is idempotent: the two scripts have fixed ids, which next/script remembers, so a later page, a re-render, or accepting again adds nothing. This component pushes
//    nothing into the data layer beyond Google's own set-up, reads no form and sends no page detail.
//  - Withdrawing consent stops the tag from loading on the next page. A tag that already started in this page view cannot be unloaded; the choice takes full effect on the next load.
//
// The inline set-up and the container script carry this response's CSP nonce (passed from the layout), which Tag Manager hands on to the scripts it adds.
const subscribe = (notify: () => void) => onConsentChange(notify);
const granted = () => hasConsent(GOOGLE_TAG_CONSENT_CATEGORY);

export function GoogleTag({ containerId, nonce }: { containerId: string; nonce?: string }) {
  // The server snapshot is "no", so the server HTML and the first client render agree and contain no tag.
  const allowed = useSyncExternalStore(subscribe, granted, () => false);
  if (!allowed) return null;
  return (
    <>
      <Script id="google-tag-init" nonce={nonce} strategy="afterInteractive" dangerouslySetInnerHTML={{ __html: GOOGLE_TAG_INIT_SCRIPT }} />
      <Script id="google-tag-manager" nonce={nonce} strategy="afterInteractive" src={googleTagScriptUrl(containerId)} />
    </>
  );
}

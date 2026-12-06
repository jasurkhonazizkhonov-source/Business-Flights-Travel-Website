// The Google Tag Manager container, loaded ONLY after the visitor has accepted the "marketing" cookie category (src/components/analytics/GoogleTag.tsx), and only when
// GTM_CONTAINER_ID is set. It is not set anywhere by default: with no value this site loads nothing from Google and its Content-Security-Policy is unchanged.
//
// One Google tag, not two. The Google Ads destination (AW-...) is configured INSIDE the Tag Manager container, so the page carries the container and nothing else:
// a second gtag.js snippet for the same destination would load Google's code twice and could count every page view twice. The AW id is therefore deliberately not in
// this repository.

/** The consent category that controls the container: it carries the Google Ads destination, which is advertising ("marketing"), not site analytics. */
export const GOOGLE_TAG_CONSENT_CATEGORY = "marketing" as const;

const CONTAINER_ID = /^GTM-[A-Z0-9]{4,12}$/;

/**
 * The container id from the environment, or undefined when it is empty or malformed. The value is put into a script address, so anything but the plain id form is
 * ignored rather than repaired (read per request: a restart changes it, no rebuild).
 */
export function googleTagContainerId(env: Record<string, string | undefined> = process.env): string | undefined {
  const value = env.GTM_CONTAINER_ID?.trim();
  return value && CONTAINER_ID.test(value) ? value : undefined;
}

export const googleTagScriptUrl = (containerId: string) => `https://www.googletagmanager.com/gtm.js?id=${containerId}`;

/**
 * The data layer set-up of Google's current installation snippet (Tag Manager, "Install a web container"): the data layer, a `gtag` function that pushes into it, and the
 * start-time entry. Nothing else is pushed by this website: no page title, no form field, no visitor detail.
 */
export const GOOGLE_TAG_INIT_SCRIPT = "window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());";

/**
 * Hosts added to the Content-Security-Policy when the container is enabled, from Google's CSP guide for Tag Manager with Google Ads (conversion, remarketing and
 * conversion linker). Scripts are NOT allowed by host: the container's script and every script it adds carry this response's nonce (Tag Manager propagates the nonce of the
 * tag it was loaded with), so `script-src` stays `'self' 'nonce-...'`. These hosts only receive requests the page makes (images, beacons, one frame); none can run code.
 * Not covered, on purpose: other Google country domains (google.de, google.co.uk, ...), which Google asks to be listed one by one, and the Tag Manager preview mode.
 */
export const GOOGLE_TAG_CSP = {
  img: [
    "https://www.googletagmanager.com",
    "https://www.googleadservices.com",
    "https://googleads.g.doubleclick.net",
    "https://pagead2.googlesyndication.com",
    "https://www.google.com",
  ],
  connect: [
    "https://www.googletagmanager.com",
    "https://www.googleadservices.com",
    "https://googleads.g.doubleclick.net",
    "https://pagead2.googlesyndication.com",
    "https://www.google.com",
    "https://ad.doubleclick.net",
  ],
  frame: ["https://www.googletagmanager.com"],
} as const;

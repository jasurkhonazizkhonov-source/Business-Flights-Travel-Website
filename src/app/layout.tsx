import type { Metadata, Viewport } from "next";
import { Instrument_Sans, Playfair_Display } from "next/font/google";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { DeferredFloatingDealsButton } from "@/components/layout/DeferredFloatingDealsButton";
import { DeferredCookieConsent } from "@/components/consent/DeferredCookieConsent";
import { GoogleTag } from "@/components/analytics/GoogleTag";
import { googleTagContainerId } from "@/lib/google-tag";
import { headers } from "next/headers";
import { MotionProvider } from "@/components/MotionProvider";
import { EARLY_INPUT_CAPTURE_SCRIPT } from "@/lib/early-input-capture";
import { Toaster } from "@/components/Toaster";
import { SeasonalEffects } from "@/components/seasonal/SeasonalEffects";
import { seasonalEffectsEnabled } from "@/lib/seasonal/enabled";
import { getNavMenuRegions } from "@/data/destinations";
import {
  SITE_DESCRIPTION,
  SITE_NAME,
  SITE_URL,
  CONTACT_PHONE_E164,
  CONTACT_EMAIL,
  COMPANY_ADDRESS_PARTS,
  SOCIAL_LINKS,
  ORGANIZATION_ID,
  WEBSITE_ID,
  BRAND_MARK_URL,
} from "@/lib/constants";
import { jsonLd } from "@/lib/json-ld";
import "./globals.css";

// Instrument Sans, not Inter — Inter is the de facto default of every
// AI-generated and template-built site, and reads as such. Instrument Sans
// has the same clean, highly-legible grotesque bones (safe for dense body
// copy, form labels, and data) but with slightly warmer curves that sit
// better next to Playfair Display's editorial serif than Inter's more
// clinical, UI-chrome character does.
const sans = Instrument_Sans({
  variable: "--font-sans",
  subsets: ["latin"],
  display: "swap",
});

const playfair = Playfair_Display({
  variable: "--font-display",
  subsets: ["latin"],
  display: "swap",
});

// Browser UI colour (mobile address bar) matches the cream page and header.
// Every page is rendered per request: the Content-Security-Policy carries a nonce that is fresh for each response (src/proxy.ts, docs/CSP_HARDENING.md), and Next can only
// stamp a nonce on its inline scripts while it renders. The pages' content is unchanged; they are no longer prerendered HTML files.
export const dynamic = "force-dynamic";

export const viewport: Viewport = {
  themeColor: "#fbf9f5",
  colorScheme: "light",
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: `${SITE_NAME} | Premium Business-Class Flights & Travel Assistance`,
    template: `%s | ${SITE_NAME}`,
  },
  // A further, explicit "this site's name is X" signal alongside the
  // title/OG siteName/JSON-LD below — browsers use it for tab groups and
  // "install site" prompts, and it costs nothing to also give it to
  // crawlers. None of these signals can force a specific Google search
  // result presentation on their own, but consistently naming the brand
  // the same way everywhere gives Google the clearest possible signal for
  // what to call this business, versus the bare domain it falls back to
  // when no strong signal is present.
  applicationName: SITE_NAME,
  description: SITE_DESCRIPTION,
  keywords: [
    "business class flights",
    "business class flight tickets",
    "business class airfare",
    "business class flight deals",
    "discounted business class flights",
    "international business class flights",
    "international flights",
    "first class flights",
    "premium cabin flights",
    "long-haul business class",
    "corporate travel",
    "premium travel agency",
    "business class travel agency",
  ],
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    title: `${SITE_NAME} | Premium Business-Class Flights & Travel Assistance`,
    description: SITE_DESCRIPTION,
    url: SITE_URL,
  },
  twitter: {
    card: "summary_large_image",
    title: `${SITE_NAME} | Premium Business-Class Flights & Travel Assistance`,
    description: SITE_DESCRIPTION,
  },
  alternates: {
    canonical: "/",
  },
  // No Google Search Console verification configured — add a `verification:
  // { google: "..." }` field here if/when the domain is verified.
};

// A dedicated, genuinely square brand mark (src/app/brand-mark.png) for
// `logo` — Google's own guidance for how a business's logo can appear in
// the Knowledge Panel and other search surfaces asks for a square (1:1)
// image; the site's real wordmark is a wide ~2.68:1 lockup, which a search
// engine can't use the same way and may simply decline to show at all
// (falling back to a bare, unbranded domain in the result instead). This
// doesn't change the on-page logo anywhere — the header/footer still use
// the full wordmark (public/brand/logo-navy.png, logo-white.png).
const brandMarkUrl = BRAND_MARK_URL;

const organizationJsonLd = {
  "@context": "https://schema.org",
  "@type": "TravelAgency",
  // The one business entity: WebSite.publisher and every Article.publisher reference this @id.
  "@id": ORGANIZATION_ID,
  name: SITE_NAME,
  url: SITE_URL,
  description: SITE_DESCRIPTION,
  logo: brandMarkUrl,
  image: brandMarkUrl,
  telephone: CONTACT_PHONE_E164,
  email: CONTACT_EMAIL,
  // How customers reach the agency, stated exactly as the site does.
  contactPoint: {
    "@type": "ContactPoint",
    contactType: "customer service",
    telephone: CONTACT_PHONE_E164,
    email: CONTACT_EMAIL,
    availableLanguage: "English",
  },
  address: {
    "@type": "PostalAddress",
    ...COMPANY_ADDRESS_PARTS,
  },
  // Only real, verified Business Flights Travel profiles belong here (see
  // SOCIAL_LINKS in lib/constants.ts) — omitted entirely while that list is
  // empty rather than emitting an empty array.
  ...(SOCIAL_LINKS.length > 0 ? { sameAs: SOCIAL_LINKS.map((s) => s.href) } : {}),
};

const websiteJsonLd = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  "@id": WEBSITE_ID,
  name: SITE_NAME,
  url: SITE_URL,
  // Ties the site to the same Organization above by @id (previously a
  // separate, unlinked Organization object that merely repeated the name
  // and logo), so WebSite and TravelAgency are one connected entity —
  // another small, legitimate signal for what "businessflights.travel"
  // actually is.
  publisher: { "@id": ORGANIZATION_ID },
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // The per-response CSP nonce (set by src/proxy.ts) for the one inline script below.
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const googleTagId = googleTagContainerId();
  // Computed server-side (this file has no "use client") and passed down as
  // a small, already-derived prop — see the comment on getNavMenuRegions
  // for why Header/DestinationsMegaMenu (both Client Components) must not
  // import the full destinations dataset directly.
  const navMenuRegions = getNavMenuRegions(5);

  return (
    <html lang="en" className={`${sans.variable} ${playfair.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col bg-[var(--color-cream-50)]">
        {/* Remembers what is typed into a form before React hydrates it, so hydration cannot wipe it (src/lib/early-input-capture.ts). A plain inline script, first in the body: Next's own
            beforeInteractive scripts wait for its JavaScript, which is exactly the window this has to cover. Carries this response's CSP nonce. */}
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: EARLY_INPUT_CAPTURE_SCRIPT }} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(organizationJsonLd) }} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(websiteJsonLd) }} />
        {/* First focusable element on every page — invisible until
            keyboard-focused, then lets a keyboard/screen-reader user jump
            straight past the header/nav to the actual page content instead
            of tabbing through the same nav links on every single page. */}
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:rounded-lg focus:bg-[var(--color-navy-950)] focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-white focus:shadow-lg"
        >
          Skip to main content
        </a>
        <MotionProvider>
          <Header navMenuRegions={navMenuRegions} />
          <main id="main-content" className="flex-1">
            {children}
          </main>
          <Footer />
          <DeferredFloatingDealsButton />
          <DeferredCookieConsent googleTag={googleTagId !== undefined} />
          {/* Absent unless GTM_CONTAINER_ID is set; then still loads only after the visitor accepts the marketing category (src/lib/google-tag.ts, docs/ENVIRONMENT.md). */}
          {googleTagId && <GoogleTag containerId={googleTagId} nonce={nonce} />}
        </MotionProvider>
        <Toaster />
        {/* Decoration only, after everything else: loads when the page is idle (src/components/seasonal, docs/SEASONAL_EFFECTS.md). */}
        {seasonalEffectsEnabled() && <SeasonalEffects />}
      </body>
    </html>
  );
}

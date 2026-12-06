"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { Cookie, X } from "lucide-react";
import { useClickOutside } from "@/hooks/useClickOutside";
import { cn } from "@/lib/cn";
import { getStoredConsent, saveConsent, onOpenPreferencesRequest, type ConsentPreferences } from "@/lib/consent";

const DEFAULT_OPTIONAL: Omit<ConsentPreferences, "necessary"> = { analytics: false, marketing: false };

function Switch({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean;
  onChange?: (v: boolean) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange?.(!checked)}
      className={cn(
        "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors",
        checked ? "bg-[var(--color-gold-500)]" : "bg-[var(--color-navy-950)]/20",
        disabled && "opacity-60",
      )}
    >
      <span
        className={cn(
          "inline-block h-[18px] w-[18px] transform rounded-full bg-white shadow transition-transform",
          checked ? "translate-x-6" : "translate-x-1",
        )}
      />
    </button>
  );
}

// Lightweight by design (per the requirement that a consent UI shouldn't
// noticeably add to page weight) — plain Tailwind transitions, no animation
// library, no third-party consent SDK. Deferred via next/dynamic (see
// DeferredCookieConsent.tsx) so it's never part of the critical initial
// bundle either.
// `googleTag` = the server has a Google Tag Manager container configured (GTM_CONTAINER_ID, src/lib/google-tag.ts). It changes only the DESCRIPTIONS below, so that they match
// what the site does; the categories, their defaults and the choices are the same either way. Without a container (the default) the original wording stands.
export function CookieConsent({ googleTag = false }: { googleTag?: boolean }) {
  // Lazy initializers, not an effect: this component is only ever mounted
  // client-side (loaded via next/dynamic with ssr:false — see
  // DeferredCookieConsent.tsx), so there's no server-rendered markup that
  // could mismatch and no "flash of banner" window to guard against —
  // localStorage is readable from the very first render.
  const [bannerVisible, setBannerVisible] = useState(() => !getStoredConsent());
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [draft, setDraft] = useState<Omit<ConsentPreferences, "necessary">>(() => {
    const stored = getStoredConsent();
    return stored ? { analytics: stored.preferences.analytics, marketing: stored.preferences.marketing } : DEFAULT_OPTIONAL;
  });

  const dialogRef = useRef<HTMLDivElement>(null);
  const bannerRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  // Tell the page how much room the fixed banner takes so keyboard focus never lands underneath it (see globals.css, WCAG 2.4.11).
  useEffect(() => {
    const el = bannerRef.current;
    if (!bannerVisible || !el) return;
    const root = document.documentElement;
    const publish = () => root.style.setProperty("--cookie-banner-h", `${el.offsetHeight}px`);
    publish();
    root.dataset.cookieBanner = "open"; // the floating call button steps aside while this is set (it would sit hidden under the banner)
    const observer = new ResizeObserver(publish);
    observer.observe(el);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--cookie-banner-h");
      delete root.dataset.cookieBanner;
    };
  }, [bannerVisible]);

  useEffect(() => {
    return onOpenPreferencesRequest(() => {
      const current = getStoredConsent();
      setDraft(current ? { analytics: current.preferences.analytics, marketing: current.preferences.marketing } : DEFAULT_OPTIONAL);
      setPreferencesOpen(true);
    });
  }, []);

  useClickOutside(dialogRef, () => setPreferencesOpen(false), preferencesOpen);

  // Return focus to a sensible place once the dialog closes, and move it
  // into the dialog when it opens — standard modal focus management.
  // The control that was last activated by a click or tap. Safari (and Firefox on macOS) do not give a button keyboard focus when it is clicked, so document.activeElement
  // is then <body> and focus could not be returned to the opener. Recorded in the capture phase, i.e. before the click handler opens the dialog.
  const lastActivatedRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const record = (e: MouseEvent) => {
      const control = e.target instanceof Element ? e.target.closest<HTMLElement>("button, a[href], [role='button']") : null;
      if (control && !dialogRef.current?.contains(control)) lastActivatedRef.current = control;
    };
    document.addEventListener("click", record, true);
    return () => document.removeEventListener("click", record, true);
  }, []);

  useEffect(() => {
    if (!preferencesOpen) return;
    // Whatever opened the dialog (the banner's "Manage Preferences", or the footer's "Cookie Settings") has focus right now, or, where a click does not focus a button, was just clicked.
    const active = document.activeElement;
    const opener = active instanceof HTMLElement && active !== document.body ? active : lastActivatedRef.current;
    dialogRef.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, [preferencesOpen]);

  // The dialog is aria-modal, so Tab must not walk out into the page behind it (it used to: after six Tab presses focus
  // reached the end of the document). Keep it cycling between the dialog's own controls.
  function keepFocusInDialog(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "Tab") return;
    const items = Array.from(
      e.currentTarget.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])'),
    );
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  function acceptAll() {
    saveConsent({ analytics: true, marketing: true });
    setBannerVisible(false);
    setPreferencesOpen(false);
  }
  function rejectNonEssential() {
    saveConsent({ analytics: false, marketing: false });
    setBannerVisible(false);
    setPreferencesOpen(false);
  }
  function savePreferences() {
    saveConsent(draft);
    setBannerVisible(false);
    setPreferencesOpen(false);
  }

  return (
    <>
      {bannerVisible && (
        <div
          ref={bannerRef}
          data-hide-floating-cta
          role="region"
          aria-label="Cookie notice"
          className="fixed inset-x-0 bottom-0 z-50 border-t border-[var(--color-navy-950)]/10 bg-white/97 px-3 py-2.5 shadow-[0_-12px_32px_-12px_rgba(10,26,48,0.25)] backdrop-blur sm:px-6 sm:py-4"
        >
          {/* Side by side only from 768 px: between 640 and about 700 px the three buttons left the text a column so narrow that the notice filled over half of the screen (and 88% of a landscape phone). */}
          {/* On a phone the notice stays low so it covers as little of the page as possible: no icon, and the three choices share one row (44 px tall each). */}
          <div className="mx-auto flex max-w-7xl flex-col gap-2 md:flex-row md:items-center md:justify-between md:gap-3">
            <div className="flex items-start gap-3 md:max-w-2xl">
              <Cookie size={20} className="mt-0.5 hidden shrink-0 text-[var(--color-gold-600)] sm:block" aria-hidden="true" />
              <p className="text-[0.8125rem] leading-snug text-[var(--color-navy-950)]/80 sm:text-sm sm:leading-relaxed">
                {googleTag
                  ? "We use only what's required to run this site unless you accept Marketing, which loads Google Tag Manager to measure whether our Google advertising leads to a flight request. Your choice here controls it. See our "
                  : "We don't use advertising or tracking cookies — only what's required to run this site. If we ever add optional analytics, your choice here will control it. See our "}
                <Link href="/cookie-policy" className="underline decoration-dotted underline-offset-2 hover:text-[var(--color-gold-600)]">
                  Cookie Policy
                </Link>
                .
              </p>
            </div>
            <div className="grid grid-cols-3 gap-2 md:flex md:shrink-0 md:flex-nowrap md:gap-2.5">
              <button
                type="button"
                onClick={() => setPreferencesOpen(true)}
                className="min-h-11 rounded-full border border-[var(--color-navy-950)]/15 px-1.5 text-xs font-semibold leading-tight text-[var(--color-navy-950)] transition-colors hover:border-[var(--color-navy-950)]/30 md:px-4 md:text-sm"
              >
                Manage Preferences
              </button>
              <button
                type="button"
                onClick={rejectNonEssential}
                className="min-h-11 rounded-full bg-[var(--color-navy-950)] px-1.5 text-xs font-semibold leading-tight text-white transition-colors hover:bg-[var(--color-gold-600)] md:px-5 md:text-sm"
              >
                Reject Non-Essential
              </button>
              {/* Same weight as Reject: declining must be as easy and as visible as accepting (no dark pattern). */}
              <button
                type="button"
                onClick={acceptAll}
                className="min-h-11 rounded-full bg-[var(--color-navy-950)] px-1.5 text-xs font-semibold leading-tight text-white transition-colors hover:bg-[var(--color-gold-600)] md:px-5 md:text-sm"
              >
                Accept All
              </button>
            </div>
          </div>
        </div>
      )}

      {preferencesOpen && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center bg-[var(--color-navy-950)]/40 p-0 sm:items-center sm:p-4">
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            onKeyDown={keepFocusInDialog}
            className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-6 shadow-2xl sm:rounded-2xl sm:p-7"
          >
            <div className="flex items-start justify-between gap-4">
              <h2 id={titleId} className="font-display text-xl font-semibold text-[var(--color-navy-950)]">
                Cookie Preferences
              </h2>
              <button
                type="button"
                data-autofocus
                onClick={() => setPreferencesOpen(false)}
                aria-label="Close cookie preferences"
                className="-m-1.5 shrink-0 rounded-full p-1.5 text-[var(--color-navy-950)]/50 hover:bg-[var(--color-cream-100)] hover:text-[var(--color-navy-950)]"
              >
                <X size={20} />
              </button>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-[var(--color-navy-950)]/70">
              {googleTag
                ? "Optional categories are off unless you turn them on. Nothing about using the site or submitting a request depends on them."
                : "This site currently sets no optional cookies. The choices below are saved for if and when that changes — nothing about using the site or submitting a request depends on them."}
            </p>

            <div className="mt-6 space-y-5">
              <div className="flex items-start justify-between gap-4 border-b border-[var(--color-navy-950)]/8 pb-5">
                <div>
                  <p className="text-sm font-semibold text-[var(--color-navy-950)]">Strictly Necessary</p>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--color-navy-950)]/60">
                    Required to operate the site — currently nothing beyond standard page delivery. Always on.
                  </p>
                </div>
                <Switch checked disabled label="Strictly necessary cookies (always on)" />
              </div>

              <div className="flex items-start justify-between gap-4 border-b border-[var(--color-navy-950)]/8 pb-5">
                <div>
                  <p className="text-sm font-semibold text-[var(--color-navy-950)]">Analytics</p>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--color-navy-950)]/60">
                    {googleTag
                      ? "Not currently used. Accepting Analytics alone does not load Google Tag Manager or any other Google tag."
                      : "Not currently used. If we add privacy-conscious, aggregate analytics in the future, this controls whether it loads for you."}
                  </p>
                </div>
                <Switch checked={draft.analytics} onChange={(v) => setDraft((d) => ({ ...d, analytics: v }))} label="Analytics cookies" />
              </div>

              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold text-[var(--color-navy-950)]">Marketing</p>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--color-navy-950)]/60">
                    {googleTag
                      ? "Loads Google Tag Manager and Google Ads conversion measurement, to see whether our Google advertising leads to a flight request. Google receives your IP address, browser details and the page you are on, and may set cookies. Your name, email, phone and request details are not sent."
                      : "Not currently used — we run no advertising or retargeting cookies, and have no current plans to."}
                  </p>
                </div>
                <Switch checked={draft.marketing} onChange={(v) => setDraft((d) => ({ ...d, marketing: v }))} label="Marketing cookies" />
              </div>
            </div>

            <div className="mt-7 flex flex-col gap-2.5 sm:flex-row-reverse">
              <button
                type="button"
                onClick={savePreferences}
                className="min-h-11 flex-1 rounded-full bg-[var(--color-navy-950)] px-5 text-sm font-semibold text-white transition-colors hover:bg-[var(--color-gold-600)]"
              >
                Save Preferences
              </button>
              <button
                type="button"
                onClick={acceptAll}
                className="min-h-11 flex-1 rounded-full border border-[var(--color-navy-950)]/15 px-5 text-sm font-semibold text-[var(--color-navy-950)] transition-colors hover:border-[var(--color-navy-950)]/30"
              >
                Accept All
              </button>
              <button
                type="button"
                onClick={rejectNonEssential}
                className="min-h-11 flex-1 rounded-full border border-[var(--color-navy-950)]/15 px-5 text-sm font-semibold text-[var(--color-navy-950)] transition-colors hover:border-[var(--color-navy-950)]/30"
              >
                Reject All
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

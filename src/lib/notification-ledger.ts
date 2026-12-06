import { createHash } from "node:crypto";

// What this process remembers about the team's notification e-mail for each VERSION of a flight request, so that it is sent once - and is not lost when the CRM stored a
// request but its answer never arrived. A version is identified only by a hash of the submission key and the exact request body; no name, address or text is kept.
//
// It is per process and in memory: after a restart the website falls back to its earlier behaviour (no e-mail for a repeat it cannot vouch for). It is bounded in size
// and age.

const TTL_MS = 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 5_000;
const HOUR_MS = 60 * 60 * 1000;
/** The most outage e-mails one process sends in an hour: enough for real visitors, and a ceiling if something repeats. */
export const MAX_OUTAGE_EMAILS_PER_HOUR = 20;

type Entry = { at: number; unanswered: boolean; notified: boolean; outageNotified: boolean; confirmed: boolean };

export function versionKey(submissionKey: string, body: string): string {
  return createHash("sha256").update(`${submissionKey}\n${body}`, "utf8").digest("hex");
}

export function createNotificationLedger(options: { now?: () => number; maxEntries?: number; outagePerHour?: number } = {}) {
  const now = options.now ?? Date.now;
  const maxEntries = options.maxEntries ?? MAX_ENTRIES;
  const outagePerHour = options.outagePerHour ?? MAX_OUTAGE_EMAILS_PER_HOUR;
  const entries = new Map<string, Entry>();
  let outageSends: number[] = [];

  function entry(key: string): Entry {
    const t = now();
    const found = entries.get(key);
    if (found && t - found.at < TTL_MS) return found;
    const fresh: Entry = { at: t, unanswered: false, notified: false, outageNotified: false, confirmed: false };
    entries.delete(key);
    entries.set(key, fresh);
    // Oldest first (insertion order).
    for (const [k, v] of entries) {
      if (entries.size <= maxEntries && t - v.at < TTL_MS) break;
      entries.delete(k);
    }
    return fresh;
  }

  return {
    /** The CRM was asked and no usable answer came back: it may or may not have stored this version. */
    markUnanswered(key: string): void {
      entry(key).unanswered = true;
    },
    wasUnanswered(key: string): boolean {
      return entry(key).unanswered;
    },
    /** True exactly once per version: the caller that gets true sends the notification. Synchronous, so two requests at once cannot both get it. */
    claimNotification(key: string): boolean {
      const e = entry(key);
      if (e.notified) return false;
      e.notified = true;
      return true;
    },
    /** The send failed: another attempt may try again. */
    releaseNotification(key: string): void {
      entry(key).notified = false;
    },
    /**
     * True at most once per version: the visitor is being shown this version's FIRST confirmation (the one a conversion may be counted for). Independent of the e-mail, so a
     * failed e-mail that is tried again cannot make a second one. Synchronous, so two answers at once cannot both get it.
     */
    claimConfirmation(key: string): boolean {
      const e = entry(key);
      if (e.confirmed) return false;
      e.confirmed = true;
      return true;
    },
    /** True at most once per version, and at most `outagePerHour` times in an hour. */
    claimOutageEmail(key: string): boolean {
      const e = entry(key);
      const t = now();
      outageSends = outageSends.filter((sent) => t - sent < HOUR_MS);
      if (e.outageNotified || outageSends.length >= outagePerHour) return false;
      e.outageNotified = true;
      outageSends.push(t);
      return true;
    },
    /** Whether this version's outage e-mail was already claimed. */
    outageEmailSent(key: string): boolean {
      return entry(key).outageNotified;
    },
    releaseOutageEmail(key: string): void {
      entry(key).outageNotified = false;
      outageSends.pop();
    },
    size: () => entries.size,
  };
}

const holder = globalThis as typeof globalThis & { __bftNotificationLedger?: ReturnType<typeof createNotificationLedger> };
export const notificationLedger = (holder.__bftNotificationLedger ??= createNotificationLedger());

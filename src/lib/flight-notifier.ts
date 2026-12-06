import type { notificationLedger } from "@/lib/notification-ledger";

// WHEN the team is e-mailed about a flight request, and only that: what the e-mail says is src/lib/email/flight-request-notification.ts, and sending is the caller's.
// One notifier per submitted version. The rules:
//   * a request the CRM has newly accepted: once;
//   * a repeat answered "duplicate": only if an earlier attempt at this version got no answer (its e-mail was never sent), otherwise nothing;
//   * a change the CRM accepted: once, saying whether the lead shows it or it was attached as a note; a repeat of it only if its answer had been lost;
//   * the CRM unreachable: nothing, unless the operator switched the outage e-mail on - then once per version, marked as not confirmed, and capped per hour.
// A send that fails gives its claim back, so a later repeat may try again.
//
// The same rules decide what is the visitor's FIRST CONFIRMATION of a version (accepted() and changed() return it), which is the only thing an advertising conversion may be
// counted for: a new request; a repeat only when an earlier answer was lost; a change the CRM applied or noted; an "unchanged" only when its answer was lost. It is true at most
// once per version (independently of whether the e-mail was sent), and it is false for a repeat of something already confirmed. The memory is per process: after a restart a
// repeat is false (it can only be undercounted, never counted twice).

export type NotificationKind = "updated" | "noted" | "changed" | "unconfirmed";
type Ledger = typeof notificationLedger;

export function createFlightNotifier(options: {
  ledger: Ledger;
  version: string;
  /** Sends one message; true only if it was accepted for delivery. */
  send: (kind?: NotificationKind) => Promise<boolean>;
  /** Runs work after the customer's response. */
  defer: (task: () => Promise<unknown>) => Promise<void>;
  outageEmailEnabled: boolean;
}) {
  const { ledger, version, send, defer, outageEmailEnabled } = options;
  const attempt = (kind?: NotificationKind) => send(kind).catch(() => false);
  const once = async (kind?: NotificationKind) => {
    if (!ledger.claimNotification(version)) return;
    await defer(async () => {
      if (!(await attempt(kind))) ledger.releaseNotification(version);
    });
  };
  const answerWasLost = (earlierUnknown: boolean) => earlierUnknown || ledger.wasUnanswered(version);

  return {
    async accepted(status: "created" | "duplicate", earlierUnknown: boolean): Promise<boolean> {
      if (status !== "created" && !answerWasLost(earlierUnknown)) return false;
      await once();
      return ledger.claimConfirmation(version);
    },
    async changed(outcome: "updated" | "noted" | "unchanged", earlierUnknown: boolean): Promise<boolean> {
      if (outcome !== "unchanged") await once(outcome);
      else if (answerWasLost(earlierUnknown)) await once("changed");
      else return false;
      return ledger.claimConfirmation(version);
    },
    /** True when an outage e-mail for this version has been accepted for delivery (now or earlier): only then may the visitor be told so. */
    async unavailable(mayBeStored: boolean): Promise<boolean> {
      if (mayBeStored) ledger.markUnanswered(version);
      if (!outageEmailEnabled) return false;
      if (ledger.outageEmailSent(version)) return true;
      if (!ledger.claimOutageEmail(version)) return false;
      if (await attempt("unconfirmed")) return true;
      ledger.releaseOutageEmail(version);
      return false;
    },
  };
}

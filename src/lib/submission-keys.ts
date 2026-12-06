import { createHash } from "node:crypto";

// A page reload gives the flight form a new submission key. Without this, a visitor whose answer was lost (or who simply could not tell whether it arrived) and who
// reloads and sends the same request again would create a second lead: the CRM recognises a repeat only by that key.
//
// So this server remembers, for a short while, which key each request it sent went under, and reuses that key for the SAME request arriving under another one. "Same"
// means every field the CRM receives is identical (route, dates, travellers, name, contact details, notes ...) - never a match on a name or an address alone - and a
// request that differs in anything is a new request. Nothing is stored in the visitor's browser (the Cookie Policy says the forms use no browser storage).
//
// Knowing a request's contents is not the same as having sent it. Recognising a repeat from anywhere only ever makes it "already received"; the right to CHANGE what is
// under that key goes with it only to the same visitor (the address the rate limits count by). A visitor whose network changed between the two sends still gets one
// lead, but a later change from that page is then a request of its own.
//
// Only SHA-256s (of the request and of the visitor's address) and the random keys are kept: in this process's memory, bounded in number, for SAME_REQUEST_WINDOW_MS from the first time it was
// seen. After a restart, or on another instance, a resend after a reload behaves as it did before (a second lead).

export const SAME_REQUEST_WINDOW_MS = 30 * 60 * 1000;
const MAX_ENTRIES = 5_000;

type Kept = { key: string; at: number; visitor?: string };

export function createSubmissionKeys(options: { now?: () => number; windowMs?: number; maxEntries?: number } = {}) {
  const now = options.now ?? Date.now;
  const windowMs = options.windowMs ?? SAME_REQUEST_WINDOW_MS;
  const maxEntries = options.maxEntries ?? MAX_ENTRIES;
  /** request hash -> the key it was sent under */
  const requests = new Map<string, Kept>();
  /** a form's own key -> the key its requests go under, when that differs */
  const aliases = new Map<string, Kept>();
  const digest = (request: string) => createHash("sha256").update(request, "utf8").digest("hex");

  function fresh<T extends Kept>(map: Map<string, T>, id: string): T | undefined {
    const found = map.get(id);
    return found && now() - found.at < windowMs ? found : undefined;
  }
  function keep(map: Map<string, Kept>, id: string, key: string, visitor?: string): void {
    map.delete(id);
    map.set(id, { key, at: now(), visitor });
    // Oldest first (insertion order).
    for (const [k, v] of map) {
      if (map.size <= maxEntries && now() - v.at < windowMs) break;
      map.delete(k);
    }
  }

  return {
    /**
     * The key to send this request under. `reused` is true when it is not the form's own key: the CRM may then already hold exactly this request. `sameVisitor` says
     * whether this caller may also change it: always under the form's own key; under a reused key only for the visitor who sent it first (no `visitor`: nobody).
     * Synchronous, so two identical requests arriving at once get the same key.
     */
    resolve(formKey: string, request: string, visitor?: string): { key: string; reused: boolean; sameVisitor: boolean } {
      const hash = digest(request);
      const who = visitor ? digest(visitor) : undefined;
      const aliased = fresh(aliases, formKey)?.key;
      const known = aliased ? undefined : fresh(requests, hash);
      const key = aliased ?? known?.key ?? formKey;
      // An alias is only ever made for the same visitor, so the form that holds one keeps it even if its address changes later.
      const sameVisitor = key === formKey || !!aliased || (!!who && known?.visitor === who);
      if (key !== formKey && !aliased && sameVisitor) keep(aliases, formKey, key);
      // The time counts from the first time this request was seen: repeating it does not extend it.
      if (!fresh(requests, hash)) keep(requests, hash, key, who);
      return { key, reused: key !== formKey, sameVisitor };
    },
    /**
     * The CRM accepted `request` as a change to the lead under `key`: the versions before it are no longer recognised under another key, so going back to one of them
     * is a request of its own, never silently answered with "already received" while the CRM holds the change.
     */
    changed(key: string, request: string): void {
      const hash = digest(request);
      for (const [k, v] of requests) if (v.key === key && k !== hash) requests.delete(k);
    },
    /**
     * The CRM refused `request` under its key and the visitor is asked to reload: forget it, or the reloaded page would be sent under the same key and refused again.
     * Only the visitor who holds the key (`sameVisitor` from `resolve`) may make the server forget it: somebody who merely knows every field of another visitor's request
     * must not be able to erase that visitor's repeat protection.
     */
    refused(request: string, sameVisitor = true): void {
      if (sameVisitor) requests.delete(digest(request));
    },
    size: () => ({ requests: requests.size, aliases: aliases.size }),
  };
}

const holder = globalThis as typeof globalThis & { __bftSubmissionKeys?: ReturnType<typeof createSubmissionKeys> };
export const submissionKeys = (holder.__bftSubmissionKeys ??= createSubmissionKeys());

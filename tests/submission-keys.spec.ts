import { test, expect } from "@playwright/test";
import { createSubmissionKeys, SAME_REQUEST_WINDOW_MS } from "../src/lib/submission-keys";

// Pure: under which key a flight request goes to the CRM, so that a reloaded page (a new key) does not turn one request into two leads.
const REQUEST = JSON.stringify({ firstName: "Synthetic", lastName: "Visitor", departureAirportIata: "JFK", arrivalAirportIata: "CDG", departureDate: "2027-03-10", adults: 1 });
const OTHER = REQUEST.replace('"adults":1', '"adults":2');
const ME = "198.51.100.7";
const SOMEONE_ELSE = "203.0.113.9";

const keys = (options: Parameters<typeof createSubmissionKeys>[0] = {}) => {
  let clock = 1_000_000;
  const store = createSubmissionKeys({ now: () => clock, ...options });
  return { store, advance: (ms: number) => (clock += ms) };
};

test.describe("submission keys", () => {
  test("a first request goes under the form's own key, and so does every repeat from that form", () => {
    const { store } = keys();
    expect(store.resolve("form-a", REQUEST, ME)).toEqual({ key: "form-a", reused: false, sameVisitor: true });
    expect(store.resolve("form-a", REQUEST, ME)).toEqual({ key: "form-a", reused: false, sameVisitor: true });
  });

  test("the same request under a new key (reload, second tab) goes under the first key, and so do that form's later changes", () => {
    const { store } = keys();
    store.resolve("form-a", REQUEST, ME);
    expect(store.resolve("form-b", REQUEST, ME)).toEqual({ key: "form-a", reused: true, sameVisitor: true });
    expect(store.resolve("form-b", OTHER, ME)).toEqual({ key: "form-a", reused: true, sameVisitor: true });
    expect(store.resolve("form-c", REQUEST, ME)).toEqual({ key: "form-a", reused: true, sameVisitor: true });
  });

  test("a request that differs in anything is a request of its own", () => {
    const { store } = keys();
    store.resolve("form-a", REQUEST, ME);
    expect(store.resolve("form-b", OTHER, ME)).toEqual({ key: "form-b", reused: false, sameVisitor: true });
    expect(store.resolve("form-c", REQUEST.replace("Visitor", "Visitora"))).toEqual({ key: "form-c", reused: false, sameVisitor: true });
  });

  test("it is forgotten after the window, counted from the first time: repeating does not extend it", () => {
    const { store, advance } = keys();
    store.resolve("form-a", REQUEST, ME);
    advance(SAME_REQUEST_WINDOW_MS - 1);
    expect(store.resolve("form-b", REQUEST, ME).key).toBe("form-a");
    advance(1);
    expect(store.resolve("form-c", REQUEST, ME)).toEqual({ key: "form-c", reused: false, sameVisitor: true });
  });

  test("after the CRM accepted a change, only the changed version is recognised: going back to the earlier one is a new request", () => {
    const { store } = keys();
    store.resolve("form-a", REQUEST, ME);
    store.resolve("form-a", OTHER, ME);
    store.changed("form-a", OTHER);
    expect(store.resolve("form-b", OTHER, ME)).toEqual({ key: "form-a", reused: true, sameVisitor: true });
    expect(store.resolve("form-c", REQUEST, ME)).toEqual({ key: "form-c", reused: false, sameVisitor: true });
  });

  test("a request the CRM refused under its key is forgotten, so a reload sends it as a new one", () => {
    const { store } = keys();
    store.resolve("form-a", REQUEST, ME);
    store.resolve("form-a", OTHER, ME);
    store.refused(OTHER);
    expect(store.resolve("form-b", OTHER, ME)).toEqual({ key: "form-b", reused: false, sameVisitor: true });
    expect(store.resolve("form-c", REQUEST, ME)).toEqual({ key: "form-a", reused: true, sameVisitor: true });
  });

  test("a refusal caused by SOMEONE ELSE who knows every field does not erase the first visitor's repeat protection (DUP-01a)", () => {
    const { store } = keys();
    store.resolve("form-a", REQUEST, ME);
    const stranger = store.resolve("form-x", REQUEST, SOMEONE_ELSE);
    expect(stranger).toEqual({ key: "form-a", reused: true, sameVisitor: false });
    store.refused(REQUEST, stranger.sameVisitor);
    expect(store.resolve("form-b", REQUEST, ME)).toEqual({ key: "form-a", reused: true, sameVisitor: true });
  });

  test("someone else who sends the identical request gets \"already received\" but never the right to change it", () => {
    const { store } = keys();
    store.resolve("form-a", REQUEST, ME);
    expect(store.resolve("form-x", REQUEST, SOMEONE_ELSE)).toEqual({ key: "form-a", reused: true, sameVisitor: false });
    // Their next, different request is their own: nothing of the first sender's is touched.
    expect(store.resolve("form-x", OTHER, SOMEONE_ELSE)).toEqual({ key: "form-x", reused: false, sameVisitor: true });
    // The first sender, after a reload, still may.
    expect(store.resolve("form-b", REQUEST, ME)).toEqual({ key: "form-a", reused: true, sameVisitor: true });
    // A caller whose address cannot be told apart never counts as the same visitor.
    expect(store.resolve("form-u", REQUEST)).toEqual({ key: "form-a", reused: true, sameVisitor: false });
    const anonymous = keys().store;
    anonymous.resolve("form-a", REQUEST);
    expect(anonymous.resolve("form-b", REQUEST)).toEqual({ key: "form-a", reused: true, sameVisitor: false });
    expect(JSON.stringify(store.size())).not.toContain(ME);
  });

  test("it is bounded, and holds hashes and keys only", () => {
    const { store } = keys({ maxEntries: 3 });
    for (let i = 0; i < 10; i++) store.resolve(`form-${i}`, REQUEST.replace("Visitor", `Visitor${i}`), ME);
    for (let i = 0; i < 10; i++) store.resolve(`again-${i}`, REQUEST.replace("Visitor", `Visitor${i}`), ME);
    const size = store.size();
    expect(size.requests).toBeLessThanOrEqual(3);
    expect(size.aliases).toBeLessThanOrEqual(3);
    expect(JSON.stringify(size)).not.toContain("Visitor");
  });
});

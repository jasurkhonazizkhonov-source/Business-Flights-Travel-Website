"use client";

import { useEffect, useId, useRef, useState } from "react";
import { m } from "framer-motion";
import { PlaneTakeoff, PlaneLanding, Loader2 } from "lucide-react";
import { useClickOutside } from "@/hooks/useClickOutside";
import { cn } from "@/lib/cn";
import { prefetchAirports, searchAirports } from "@/data/airports";
import type { AirportOption } from "@/lib/validations/flight-request";
import { FieldError } from "@/components/forms/FieldError";
import { closeOnFocusLeaving } from "@/lib/popover-focus";

function labelFor(airport: AirportOption | null): string {
  return airport ? `${airport.city} (${airport.iata})` : "";
}

export function AirportAutocomplete({
  label,
  value,
  onChange,
  icon = "from",
  error,
  placeholder = "City or airport code",
  onClear,
  labelAction,
  describedBy,
  onEdit,
}: {
  label: string;
  value: AirportOption | null;
  onChange: (airport: AirportOption) => void;
  icon?: "from" | "to";
  error?: string;
  placeholder?: string;
  /**
   * Called when the visitor edits the text so it no longer names the selected airport. The field would otherwise keep submitting the old airport
   * while showing something else (or nothing). If the text is later put back to exactly that airport's label, `onChange` re-selects it.
   */
  onClear?: () => void;
  /** Content for the right-hand end of the label row (the "Suggested" tag). It must not be taller than the label. */
  labelAction?: React.ReactNode;
  /** id of extra descriptive text (for example "departure airport set from your device's location"), joined to the input's aria-describedby. */
  describedBy?: string;
  /** Called whenever the visitor types in the field (not on focus alone): the signal that an automatic suggestion must leave this field alone. */
  onEdit?: () => void;
}) {
  const [query, setQuery] = useState(labelFor(value));
  const [results, setResults] = useState<AirportOption[]>([]);
  // The text the suggestions on screen were found for: for a moment after typing they still belong to the earlier text.
  const [resultsFor, setResultsFor] = useState("");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  // -1 = no option highlighted (plain typing). Set by ArrowUp/ArrowDown,
  // consumed by Enter — the keyboard half of this combobox, which previously
  // had none: the roles/aria attributes below described a combobox, but
  // there was no way to reach or choose an option without a mouse.
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  // The airport that was selected before the visitor started editing the text, and whether the current null value came from such an edit.
  const [lastSelected, setLastSelected] = useState<AirportOption | null>(value);
  const [edited, setEdited] = useState(false);
  const listboxId = useId();
  const labelId = useId();
  const errorId = useId();

  function selectOption(option: AirportOption) {
    onChange(option);
    setQuery(`${option.city} (${option.iata})`);
    setOpen(false);
    setHighlightedIndex(-1);
  }

  // The list scrolls (eight suggestions do not fit): the one the arrow keys reach is brought into view.
  function highlight(index: number) {
    setHighlightedIndex(index);
    document.getElementById(`${listboxId}-option-${index}`)?.scrollIntoView({ block: "nearest" });
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!showResults) return;
    // Arrow keys and Enter act only on suggestions for what is in the field now; while the new ones are on their way they do nothing (Escape still closes).
    if (resultsFor !== trimmedQuery && (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter")) {
      e.preventDefault();
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      highlight((highlightedIndex + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      highlight(highlightedIndex <= 0 ? results.length - 1 : highlightedIndex - 1);
    } else if (e.key === "Enter") {
      if (highlightedIndex < 0) return; // let the form submit normally when nothing is highlighted
      e.preventDefault();
      selectOption(results[highlightedIndex]);
    } else if (e.key === "Escape") {
      setOpen(false);
      setHighlightedIndex(-1);
    }
  }

  // Adjusting state during render (React's recommended alternative to an
  // effect for "sync local state when a prop changes") — a parent-driven
  // selection change updates the displayed text immediately, in the same
  // render, instead of one render behind via an effect.
  const [prevValue, setPrevValue] = useState(value);
  if (value !== prevValue) {
    setPrevValue(value);
    // A value that went null because the visitor is editing must not wipe what they are typing.
    if (value !== null || !edited) setQuery(labelFor(value));
    if (value !== null) {
      setLastSelected(value);
      setEdited(false);
    }
  }

  useClickOutside(containerRef, () => setOpen(false), open);

  // Warm the lazy-loaded airport dataset shortly after mount, well after
  // this field has had its chance to paint and become interactive, so it's
  // typically already cached by the time the user focuses the field and
  // starts typing. Both the "From" and "To" instances of this component
  // call this independently — harmless, since the underlying load is
  // memoized module-wide and only ever fetched once.
  useEffect(() => {
    // This form renders directly in the homepage hero (Hero.tsx), so this
    // effect runs on the site's single most-visited page. requestIdleCallback
    // alone isn't a strong enough guarantee that the ~770KB airports.json
    // fetch+parse (the largest single chunk in the app) stays out of the
    // window performance tools measure Total Blocking Time over: the browser
    // can report an idle gap between early paint frames well before other
    // startup work (image decode, hydration) has actually settled. Waiting
    // for the page's `load` event first, on top of requestIdleCallback,
    // keeps this speculative fetch from competing with that critical work —
    // it still typically completes well before a real user finishes reading
    // the hero and focuses the field, which is all this is for.
    let cancelled = false;
    let cancelIdle: (() => void) | undefined;

    function schedule() {
      if (cancelled) return;
      if (typeof requestIdleCallback === "function") {
        const idleId = requestIdleCallback(() => prefetchAirports(), { timeout: 4000 });
        cancelIdle = () => cancelIdleCallback(idleId);
      } else {
        const timeoutId = window.setTimeout(() => prefetchAirports(), 1500);
        cancelIdle = () => window.clearTimeout(timeoutId);
      }
    }

    if (document.readyState === "complete") {
      schedule();
    } else {
      window.addEventListener("load", schedule, { once: true });
    }

    return () => {
      cancelled = true;
      window.removeEventListener("load", schedule);
      cancelIdle?.();
    };
  }, []);

  const trimmedQuery = query.trim();
  const isSearchable = trimmedQuery.length >= 2 && query !== labelFor(value);

  // The ~9,000-airport dataset (src/data/airports.ts) is code-split out of
  // this page's initial bundle and only downloaded the first time a user
  // focuses an airport field — see the comment in that file. That first
  // search has a real (if small) async gap while the chunk loads and
  // parses; every search after that resolves against the same in-memory
  // index almost instantly. A short debounce avoids kicking off that work
  // on every keystroke while still typing, and the requestId guard below
  // discards a response that resolves out of order (a slower, older
  // request completing after a newer one) rather than flashing stale
  // results.
  const requestIdRef = useRef(0);
  useEffect(() => {
    if (!isSearchable) return;
    const requestId = ++requestIdRef.current;
    const timeoutId = setTimeout(() => {
      setLoading(true);
      searchAirports(trimmedQuery)
        .then((found) => {
          if (requestIdRef.current !== requestId) return; // superseded by a newer keystroke
          setResults(found);
          setResultsFor(trimmedQuery);
        })
        .catch(() => {
          if (requestIdRef.current !== requestId) return;
          setResults([]);
          setResultsFor(trimmedQuery);
        })
        .finally(() => {
          if (requestIdRef.current === requestId) setLoading(false);
        });
    }, 150);
    return () => clearTimeout(timeoutId);
  }, [trimmedQuery, isSearchable]);

  // A new result set invalidates whatever index was highlighted for the
  // previous one — without this, e.g. index 2 could stay "highlighted" into
  // a shorter new list (or point at a completely different airport) as the
  // user keeps typing. Same "adjust state during render" idiom already used
  // above for prevValue/query, rather than a useEffect (which would add an
  // extra cascading render for what's really a synchronous derivation).
  const [prevResults, setPrevResults] = useState(results);
  if (results !== prevResults) {
    setPrevResults(results);
    setHighlightedIndex(-1);
  }

  const showResults = open && isSearchable && results.length > 0;
  const Icon = icon === "from" ? PlaneTakeoff : PlaneLanding;

  return (
    <div className="relative" ref={containerRef} onBlur={closeOnFocusLeaving(() => setOpen(false))}>
      {labelAction === undefined ? (
        <label id={labelId} className="mb-1.5 block text-xs font-semibold tracking-wide text-[var(--color-navy-700)]">
          {label}
        </label>
      ) : (
        // Between 640 and about 670 px the From column is too narrow for the label AND the "Suggested" tag: the row would grow by a line the moment the tag
        // appears and push the form down 16 px. Reserving two lines for 640-689 px (margin included) keeps the form still; outside that band the tag fits on the
        // label's line (measured at 10 px steps from 300 to 1500 px: docs/DEVICE_LOCATION_DEPARTURE_AIRPORT.md, tests/layout-stability.spec.ts).
        <div className="mb-1.5 flex items-center justify-between gap-2 sm:max-[689px]:min-h-8">
          <label id={labelId} className="block text-xs font-semibold tracking-wide text-[var(--color-navy-700)]">
            {label}
          </label>
          {labelAction}
        </div>
      )}
      <div
        className={cn(
          // Vertical padding lives on the <input> (below), not on this box: with `py-3` here the
          // input was only 20px tall inside a 46px field, so a tap on the top/bottom of the visible
          // field did nothing. Same 46px height, but the whole field is now the focus target.
          "flex items-center gap-2.5 rounded-xl border bg-white px-3.5 transition-colors",
          error ? "border-red-500" : "border-[var(--color-navy-950)]/12 focus-within:border-[var(--color-navy-700)] focus-within:ring-2 focus-within:ring-[var(--color-gold-400)]/30",
        )}
      >
        <Icon size={17} className="shrink-0 text-[var(--color-navy-600)]" aria-hidden="true" />
        <input
          type="text"
          value={query}
          placeholder={placeholder}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            const next = e.target.value;
            onEdit?.();
            setQuery(next);
            setOpen(true);
            if (value && next !== labelFor(value)) {
              setEdited(true);
              onClear?.();
            } else if (!value && lastSelected && next === labelFor(lastSelected)) {
              onChange(lastSelected);
            }
          }}
          onKeyDown={handleKeyDown}
          className="w-full bg-transparent py-3 text-sm text-[var(--color-navy-950)] outline-none"
          autoComplete="off"
          role="combobox"
          aria-labelledby={labelId}
          aria-expanded={showResults}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={highlightedIndex >= 0 ? `${listboxId}-option-${highlightedIndex}` : undefined}
          // The error text was announced when it appeared but never tied to the field: the focused input said nothing about being invalid.
          aria-invalid={error ? true : undefined}
          aria-describedby={[error ? errorId : undefined, describedBy].filter(Boolean).join(" ") || undefined}
        />
        {loading && <Loader2 size={15} className="animate-spin text-[var(--color-navy-950)]/60" aria-hidden="true" />}
      </div>
      {error && <FieldError id={errorId}>{error}</FieldError>}

      {/* Mounted whenever there are results at all, independent of `open` —
          visibility/interactivity are driven reactively by `animate` and
          `inert` instead of by AnimatePresence mount/unmount. An
          AnimatePresence exit-clone freezes whatever props the element had
          on its last "wanted" render, so any prop computed from the same
          condition that gates presence (e.g. `!open` when presence already
          implies `open`) is a tautology that can never flip back once
          frozen — which is exactly how `inert` ended up permanently `false`
          on a lingering, invisible-but-still-clickable exit-clone here. A
          persistently-mounted element has no such freeze: every prop,
          `inert` included, re-evaluates on every real render. */}
      {results.length > 0 && (
          <m.ul
            id={listboxId}
            // Opacity-only — no `y` — for the same reason as the mega menu's
            // panel (see DestinationsMegaMenu.tsx): a transform on this
            // wrapper shifts every option's real rendered/hit-tested
            // position for the whole transition, so a click landing early
            // in that window can miss its target.
            animate={showResults ? { opacity: 1 } : { opacity: 0 }}
            initial={false}
            transition={{ duration: 0.14 }}
            inert={!showResults}
            className="absolute z-30 mt-2 max-h-72 w-full max-w-[calc(100vw-2.5rem)] overflow-auto rounded-xl border border-[var(--color-navy-950)]/10 bg-white py-1.5 shadow-xl"
            role="listbox"
            // Chrome makes a scrolling box with no Tab stop inside it a Tab stop itself; the list is driven from the input.
            tabIndex={-1}
          >
            {results.map((r, i) => (
              <li key={r.iata}>
                <button
                  id={`${listboxId}-option-${i}`}
                  type="button"
                  role="option"
                  // The combobox pattern: the suggestions are chosen with the arrow keys and Enter (or a click); Tab goes to the next field.
                  tabIndex={-1}
                  aria-selected={value?.iata === r.iata}
                  onClick={() => selectOption(r)}
                  onMouseEnter={() => setHighlightedIndex(i)}
                  className={cn(
                    "flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm hover:bg-[var(--color-cream-100)]",
                    highlightedIndex === i && "bg-[var(--color-cream-100)]",
                  )}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[var(--color-navy-950)]">
                      {r.city}, {r.country}
                    </span>
                    <span className="block truncate text-xs text-[var(--color-navy-950)]/65">{r.name}</span>
                  </span>
                  <span className="shrink-0 rounded bg-[var(--color-cream-100)] px-1.5 py-0.5 text-xs font-semibold text-[var(--color-navy-700)]">
                    {r.iata}
                  </span>
                </button>
              </li>
            ))}
          </m.ul>
      )}
    </div>
  );
}

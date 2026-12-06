# Seasonal and holiday decoration

Small moving details (leaves, snow, petals, hearts and so on) in two narrow strips at the left and right edges of the window. Decoration only: no page,
form or request depends on it.

## Files

| File | What it holds |
|---|---|
| `src/data/seasonal-calendar.ts` | **The calendar**: occasions with their date rules and windows, the seasons, the on/off switch and the time-zone setting |
| `src/lib/seasonal/calendar.ts` | Which effect a date gets (pure logic; Easter and floating dates are computed) |
| `src/lib/seasonal/astronomy.ts` | The moment of each year's equinoxes and solstices |
| `src/components/seasonal/effects.tsx` | Shapes, colours and movement of each effect |
| `src/components/seasonal/seasonal.css` | Placement and animation |
| `src/components/seasonal/SeasonalEffects.tsx` | Loads the rest after the page is idle; not at all under reduced motion |
| `src/components/seasonal/SeasonalEffectsToggle.tsx` | "Pause seasonal effects" in the footer |

## Rules

1. A major occasion, then a special one, then the season. Never two at once.
2. Same tier on the same day: the occasion whose own date is nearer wins, then the one listed first.
3. `treatment: "calm"` shows nothing (days of remembrance). `treatment: "season"` records that an occasion has no look of its own.
4. Seasons are astronomical (northern hemisphere): each begins on the day of its equinox or solstice, computed for every year
   (`src/lib/seasonal/astronomy.ts`), so the dates move a little from year to year and need no maintenance.
5. The day is the visitor's own calendar date (`timeZone: null`), including the day a season begins: the same equinox can fall on different dates in
   different time zones. Set an IANA name there to use one zone for everybody.
6. When the date moves on while a page is open, the old effect fades out and then the new one fades in.

## Changing it

* **Move or resize a window:** edit `daysBefore` / `daysAfter`.
* **Switch one occasion off:** add `enabled: false`.
* **Add an occasion:** add one entry with a `rule` (`fixed`, `nthWeekday`, `lastWeekday`, `easter`, `daysAfter`, `seasonStart`) and a `treatment`.
* **New kind of effect:** add its id to `EffectId`, then its shapes and movement in `effects.tsx`.
* **Switch everything off:** `enabled: false` in the calendar file, or at run time `SEASONAL_EFFECTS=off` (restart, no rebuild).

Years need no maintenance: every date is a rule or is computed.

## Preview (development only)

With `npm run dev`, add `?season-preview=2026-12-25` (a date) or `?season-preview=hearts` (an effect name) to any address. A production build ignores the
parameter.

## Guarantees, and the tests that hold them

* How many pieces there are depends on the window width (`src/components/seasonal/seasonal.css`): four a side from 1024 px, two a side from 640 px, one a side
  below that (phones, to cost less processor time).
* Pieces stay inside the edge strips, outside the content column: they cannot cover text, forms, buttons or menus.
* The layer ignores the pointer, is hidden from assistive technology and sits under the header, pop-ups, call button and cookie notice.
* Nothing is shown, and nothing extra is downloaded, with reduced motion. Nothing is shown in print or forced colours.
* Nothing is stored on the visitor's device: "pause" lasts until the page is reloaded. (Remembering it would add to what the Cookie Policy says the site
  stores, so it needs that text changed first.)

The occasions, their dates for the coming years and what a visitor sees through a year: `US_HOLIDAY_AND_SEASONAL_ANIMATION_CALENDAR.md`.

Tests: `tests/seasonal-calendar.spec.ts` (dates and priority), `tests/seasonal-effects.spec.ts` (browser behaviour).

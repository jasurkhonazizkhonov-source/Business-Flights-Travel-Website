# US holiday and seasonal animation calendar

Written 2026-11-29. Generated from the website's own calendar data (`src/data/seasonal-calendar.ts`) and date logic (`src/lib/seasonal/calendar.ts`), so the dates below are what the code computes.

## 1. Occasions

A date marked "federal" is one of the eleven US federal holidays; the others are not. Federal days that move to a Friday or Monday for office closures are shown on their actual date.

| Occasion | Date rule | Changes each year | Type | Animation | Shown | Overrides the season |
|---|---|---|---|---|---|---|
| New Year's Day | January 1 | No | US federal holiday | sparkles: small gold sparkles twinkling in place | 0 day(s) before to 1 day(s) after | Yes (major) |
| Martin Luther King Jr. Day | Third Monday of January | Yes | US federal holiday | No animation (day of remembrance) | The day only | Yes (major) |
| Groundhog Day | February 2 | No | Cultural celebration | None of its own: the season continues | - | No |
| Valentine's Day | February 14 | No | Cultural celebration | hearts: a few soft hearts floating up | 2 day(s) before to 0 day(s) after | Yes (major) |
| Washington's Birthday (Presidents' Day) | Third Monday of February | Yes | US federal holiday | None of its own: the season continues | - | No |
| St. Patrick's Day | March 17 | No | Cultural celebration | shamrocks: a few small shamrocks drifting down | 1 day(s) before to 0 day(s) after | Yes (major) |
| First day of spring (March equinox) | Computed: the date of the March equinox | Yes | Season marker | None of its own: the season continues | - | No |
| Easter Sunday | Computed (Gregorian Easter computus) | Yes | Cultural celebration | eggs: small pastel eggs drifting down | 2 day(s) before to 0 day(s) after | Yes (major) |
| Earth Day | April 22 | No | Observance | earth: green leaves with a touch of blue | The day only | Yes (special) |
| Cinco de Mayo | May 5 | No | Cultural celebration | None of its own: the season continues | - | No |
| Mother's Day | Second Sunday of May | Yes | Cultural celebration | blossoms: petals with a few small hearts | 1 day(s) before to 0 day(s) after | Yes (major) |
| Memorial Day | Last Monday of May | Yes | US federal holiday | No animation (day of remembrance) | The day only | Yes (major) |
| Juneteenth National Independence Day | June 19 | No | US federal holiday | None of its own: the season continues | - | No |
| Father's Day | Third Sunday of June | Yes | Cultural celebration | None of its own: the season continues | - | No |
| First day of summer (June solstice) | Computed: the date of the June solstice | Yes | Season marker | None of its own: the season continues | - | No |
| Independence Day | July 4 | No | US federal holiday | patriotic: small red, blue and pale sparkles twinkling (no fireworks bursts) | 2 day(s) before to 1 day(s) after | Yes (major) |
| National Aviation Day | August 19 | No | Observance | paper-planes: small paper planes rising | The day only | Yes (special) |
| Labor Day | First Monday of September | Yes | US federal holiday | None of its own: the season continues | - | No |
| First day of autumn (September equinox) | Computed: the date of the September equinox | Yes | Season marker | None of its own: the season continues | - | No |
| Columbus Day / Indigenous Peoples' Day | Second Monday of October | Yes | US federal holiday | None of its own: the season continues | - | No |
| Halloween | October 31 | No | Cultural celebration | halloween: small pumpkins and dusk-coloured leaves | 3 day(s) before to 0 day(s) after | Yes (major) |
| Veterans Day | November 11 | No | US federal holiday | No animation (day of remembrance) | The day only | Yes (major) |
| Thanksgiving Day | Fourth Thursday of November | Yes | US federal holiday | harvest: warm red, orange and olive leaves | 3 day(s) before to 0 day(s) after | Yes (major) |
| Black Friday | 1 day after Thanksgiving Day | Yes | Observance | None of its own: the season continues | - | No |
| First day of winter (December solstice) | Computed: the date of the December solstice | Yes | Season marker | None of its own: the season continues | - | No |
| Christmas Eve | December 24 | No | Cultural celebration | festive: gentle snow with small warm, red and green lights | The day only | Yes (major) |
| Christmas Day | December 25 | No | US federal holiday | festive: gentle snow with small warm, red and green lights | 7 day(s) before to 1 day(s) after | Yes (major) |
| New Year's Eve | December 31 | No | Cultural celebration | sparkles: small gold sparkles twinkling in place | 1 day(s) before to 0 day(s) after | Yes (major) |

## 2. Dates 2026 to 2030

Season days are shown as US Eastern dates (the next section shows where Pacific time differs).

| Occasion | 2026 | 2027 | 2028 | 2029 | 2030 |
|---|---|---|---|---|---|
| New Year's Day | Jan 1 | Jan 1 | Jan 1 | Jan 1 | Jan 1 |
| Martin Luther King Jr. Day | Jan 19 | Jan 18 | Jan 17 | Jan 15 | Jan 21 |
| Groundhog Day | Feb 2 | Feb 2 | Feb 2 | Feb 2 | Feb 2 |
| Valentine's Day | Feb 14 | Feb 14 | Feb 14 | Feb 14 | Feb 14 |
| Washington's Birthday (Presidents' Day) | Feb 16 | Feb 15 | Feb 21 | Feb 19 | Feb 18 |
| St. Patrick's Day | Mar 17 | Mar 17 | Mar 17 | Mar 17 | Mar 17 |
| First day of spring (March equinox) | Mar 20 | Mar 20 | Mar 19 | Mar 20 | Mar 20 |
| Easter Sunday | Apr 5 | Mar 28 | Apr 16 | Apr 1 | Apr 21 |
| Earth Day | Apr 22 | Apr 22 | Apr 22 | Apr 22 | Apr 22 |
| Cinco de Mayo | May 5 | May 5 | May 5 | May 5 | May 5 |
| Mother's Day | May 10 | May 9 | May 14 | May 13 | May 12 |
| Memorial Day | May 25 | May 31 | May 29 | May 28 | May 27 |
| Juneteenth National Independence Day | Jun 19 | Jun 19 | Jun 19 | Jun 19 | Jun 19 |
| Father's Day | Jun 21 | Jun 20 | Jun 18 | Jun 17 | Jun 16 |
| First day of summer (June solstice) | Jun 21 | Jun 21 | Jun 20 | Jun 20 | Jun 21 |
| Independence Day | Jul 4 | Jul 4 | Jul 4 | Jul 4 | Jul 4 |
| National Aviation Day | Aug 19 | Aug 19 | Aug 19 | Aug 19 | Aug 19 |
| Labor Day | Sep 7 | Sep 6 | Sep 4 | Sep 3 | Sep 2 |
| First day of autumn (September equinox) | Sep 22 | Sep 23 | Sep 22 | Sep 22 | Sep 22 |
| Columbus Day / Indigenous Peoples' Day | Oct 12 | Oct 11 | Oct 9 | Oct 8 | Oct 14 |
| Halloween | Oct 31 | Oct 31 | Oct 31 | Oct 31 | Oct 31 |
| Veterans Day | Nov 11 | Nov 11 | Nov 11 | Nov 11 | Nov 11 |
| Thanksgiving Day | Nov 26 | Nov 25 | Nov 23 | Nov 22 | Nov 28 |
| Black Friday | Nov 27 | Nov 26 | Nov 24 | Nov 23 | Nov 29 |
| First day of winter (December solstice) | Dec 21 | Dec 21 | Dec 21 | Dec 21 | Dec 21 |
| Christmas Eve | Dec 24 | Dec 24 | Dec 24 | Dec 24 | Dec 24 |
| Christmas Day | Dec 25 | Dec 25 | Dec 25 | Dec 25 | Dec 25 |
| New Year's Eve | Dec 31 | Dec 31 | Dec 31 | Dec 31 | Dec 31 |

## 3. Seasons (the fallback)

Astronomical seasons of the northern hemisphere, approved 2026-11-29: each begins on the day of its equinox or solstice. The moment is computed for every year (within about a minute of published times), then turned into the visitor's own date, so one equinox can fall on different dates in different places. Nothing has to be updated or deployed for a new year. Visitors south of the equator see the northern season.

| Season | Begins | Animation |
|---|---|---|
| Spring | March equinox | petals: a few pink petals drifting down |
| Summer | June solstice | sunlight: small warm motes of light rising slowly |
| Autumn | September equinox | leaves: falling autumn leaves with sideways drift and rotation |
| Winter | December solstice | snow: light snow, mixed sizes and speeds |

### First day of each season, 2026 to 2030

| Season | Zone | 2026 | 2027 | 2028 | 2029 | 2030 |
|---|---|---|---|---|---|---|
| Spring | US Eastern | Mar 20 | Mar 20 | Mar 19 | Mar 20 | Mar 20 |
| Spring | US Pacific | Mar 20 | Mar 20 | Mar 19 | Mar 20 | Mar 20 |
| Summer | US Eastern | Jun 21 | Jun 21 | Jun 20 | Jun 20 | Jun 21 |
| Summer | US Pacific | Jun 21 | Jun 21 | Jun 20 | Jun 20 | Jun 21 |
| Autumn | US Eastern | Sep 22 | Sep 23 | Sep 22 | Sep 22 | Sep 22 |
| Autumn | US Pacific | Sep 22 | Sep 22 | Sep 22 | Sep 22 | Sep 22 |
| Winter | US Eastern | Dec 21 | Dec 21 | Dec 21 | Dec 21 | Dec 21 |
| Winter | US Pacific | Dec 21 | Dec 21 | Dec 21 | Dec 21 | Dec 21 |

## 4. What a visitor in US Eastern time would see, 2027

| From | To | Animation | Because of |
|---|---|---|---|
| Jan 1 | Jan 2 | sparkles | New Year's Day |
| Jan 3 | Jan 17 | snow | Winter |
| Jan 18 | Jan 18 | none | Martin Luther King Jr. Day |
| Jan 19 | Feb 11 | snow | Winter |
| Feb 12 | Feb 14 | hearts | Valentine's Day |
| Feb 15 | Mar 15 | snow | Winter |
| Mar 16 | Mar 17 | shamrocks | St. Patrick's Day |
| Mar 18 | Mar 19 | snow | Winter |
| Mar 20 | Mar 25 | petals | Spring |
| Mar 26 | Mar 28 | eggs | Easter Sunday |
| Mar 29 | Apr 21 | petals | Spring |
| Apr 22 | Apr 22 | earth | Earth Day |
| Apr 23 | May 7 | petals | Spring |
| May 8 | May 9 | blossoms | Mother's Day |
| May 10 | May 30 | petals | Spring |
| May 31 | May 31 | none | Memorial Day |
| Jun 1 | Jun 20 | petals | Spring |
| Jun 21 | Jul 1 | sunlight | Summer |
| Jul 2 | Jul 5 | patriotic | Independence Day |
| Jul 6 | Aug 18 | sunlight | Summer |
| Aug 19 | Aug 19 | paper-planes | National Aviation Day |
| Aug 20 | Sep 22 | sunlight | Summer |
| Sep 23 | Oct 27 | leaves | Autumn |
| Oct 28 | Oct 31 | halloween | Halloween |
| Nov 1 | Nov 10 | leaves | Autumn |
| Nov 11 | Nov 11 | none | Veterans Day |
| Nov 12 | Nov 21 | leaves | Autumn |
| Nov 22 | Nov 25 | harvest | Thanksgiving Day |
| Nov 26 | Dec 17 | leaves | Autumn |
| Dec 18 | Dec 23 | festive | Christmas Day |
| Dec 24 | Dec 24 | festive | Christmas Eve |
| Dec 25 | Dec 26 | festive | Christmas Day |
| Dec 27 | Dec 29 | snow | Winter |
| Dec 30 | Dec 31 | sparkles | New Year's Eve |

## 5. Priority

1. A major occasion.
2. A special occasion.
3. The season.
4. Nothing (a day of remembrance, or the decoration switched off).

Only one animation is ever shown. Two occasions of the same level on one day: the one whose own date is nearer wins, then the one listed first. Occasions with no look of their own never compete.

## 6. Which day it is (approved 2026-11-29)

Setting: `timeZone: null`. **Each visitor's own calendar date**, as their device shows it, wherever they are; no single US time zone is imposed. This matches the flight form's calendar, nobody sees a holiday a day early or late, and no time-zone or daylight-saving conversion is involved. The date is read again on a change of page, when a tab is shown again and every 15 minutes, so a page left open over midnight changes within a quarter of an hour: the old effect fades out, then the new one fades in.

## 7. The audience

Most visitors are in the United States. The animated occasions are traditional and widely recognised US ones; dates and rules are the US ones (for example Mother's Day on the second Sunday in May and Thanksgiving on the fourth Thursday in November). The few other entries are on record without a look of their own, except Earth Day and National Aviation Day.

## 8. Design choices

* Martin Luther King Jr. Day, Memorial Day and Veterans Day show no animation at all.
* Juneteenth, Presidents' Day, Labor Day, Columbus Day / Indigenous Peoples' Day, Father's Day, Groundhog Day, Cinco de Mayo, Black Friday and the first days of the seasons keep the seasonal animation; none has an invented look.
* Christmas is shown from December 18 to 26; New Year from December 30 to January 2.
* Because winter begins at the December solstice, early December still shows autumn leaves until the Christmas decoration starts on December 18.

## 9. Maintenance

Edit `src/data/seasonal-calendar.ts` only. Years need no maintenance, because every date is a rule. A change to the file takes effect with the next deployment.

| To | Do |
|---|---|
| Resize a window | change `daysBefore` / `daysAfter` |
| Switch one occasion off | add `enabled: false` |
| Add an occasion | add one entry (`rule`, `tier`, `treatment`, window) |
| Add a new look | add an `EffectId`, then its shapes and movement in `src/components/seasonal/effects.tsx` |
| Switch everything off without a deployment | set `SEASONAL_EFFECTS=off` on the server and restart the container |
| Preview (development server only) | `?season-preview=2027-12-24` or `?season-preview=hearts` |

Run `tests/seasonal-calendar.spec.ts` after any change.

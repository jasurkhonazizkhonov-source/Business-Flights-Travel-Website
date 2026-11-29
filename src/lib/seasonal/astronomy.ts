// The moment of each equinox and solstice, computed (Jean Meeus, "Astronomical Algorithms", chapter 27: the mean instant and 24 periodic terms). Within about a
// minute of the published times for the years this site will see, so nothing has to be entered or deployed year by year. tests/seasonal-calendar.spec.ts
// compares it with published times. Pure arithmetic.

/** 0 = March equinox, 1 = June solstice, 2 = September equinox, 3 = December solstice. */
export type SeasonEvent = 0 | 1 | 2 | 3;

// Mean instant (Julian Ephemeris Day) as a polynomial in thousands of years from 2000; valid for the years 1000 to 3000.
const MEAN: Record<SeasonEvent, [number, number, number, number, number]> = {
  0: [2451623.80984, 365242.37404, 0.05169, -0.00411, -0.00057],
  1: [2451716.56767, 365241.62603, 0.00325, 0.00888, -0.0003],
  2: [2451810.21715, 365242.01767, -0.11575, 0.00337, 0.00078],
  3: [2451900.05952, 365242.74049, -0.06223, -0.00823, 0.00032],
};

// Periodic terms: amplitude, phase (degrees), rate (degrees per Julian century).
const TERMS: Array<[number, number, number]> = [
  [485, 324.96, 1934.136], [203, 337.23, 32964.467], [199, 342.08, 20.186], [182, 27.85, 445267.112], [156, 73.14, 45036.886], [136, 171.52, 22518.443],
  [77, 222.54, 65928.934], [74, 296.72, 3034.906], [70, 243.58, 9037.513], [58, 119.81, 33718.147], [52, 297.17, 150.678], [50, 21.02, 2281.226],
  [45, 247.54, 29929.562], [44, 325.15, 31555.956], [29, 60.93, 4443.417], [18, 155.12, 67555.328], [17, 288.79, 4562.452], [16, 198.04, 62894.029],
  [14, 199.76, 31436.921], [12, 95.39, 14577.848], [12, 287.11, 31931.756], [12, 320.81, 34777.259], [9, 227.73, 1222.114], [8, 15.45, 16859.074],
];

/** Difference between the astronomers' uniform time scale and clock time (UTC), in seconds, around the 2020s. Its slow drift moves no instant by more than a minute for decades. */
const DELTA_T_SECONDS = 70;
const UNIX_EPOCH_JULIAN_DAY = 2440587.5;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** The instant (UTC) of the given equinox or solstice in `year`. */
export function seasonInstant(year: number, event: SeasonEvent): Date {
  const y = (year - 2000) / 1000;
  const [a, b, c, d, e] = MEAN[event];
  const mean = a + b * y + c * y ** 2 + d * y ** 3 + e * y ** 4;
  const t = (mean - 2451545.0) / 36525;
  const w = radians(35999.373 * t - 2.47);
  const spread = 1 + 0.0334 * Math.cos(w) + 0.0007 * Math.cos(2 * w);
  const sum = TERMS.reduce((total, [amplitude, phase, rate]) => total + amplitude * Math.cos(radians(phase + rate * t)), 0);
  const julianDay = mean + (0.00001 * sum) / spread;
  return new Date(Math.round((julianDay - UNIX_EPOCH_JULIAN_DAY) * 86_400_000 - DELTA_T_SECONDS * 1000));
}

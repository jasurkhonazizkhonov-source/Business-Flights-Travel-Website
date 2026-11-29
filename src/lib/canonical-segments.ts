import type { AirportOption } from "@/lib/validations/flight-request";

/**
 * Every leg of a request with its airports REPLACED by the application's own records for those IATA codes, or null when any code is not one this site knows.
 *
 * The city, airport and country text a client sends is never used: it is whatever the sender typed. It used to be replaced for the FIRST leg only, so a crafted request could
 * put any wording (links included) into the "airport" rows of legs 2-6 of the internal notification e-mail the staff read. (It was HTML-escaped, so it could not run, but it
 * could mislead.) The CRM receives IATA codes only and resolves them itself.
 */
export async function canonicalSegments<T extends { from: { iata: string }; to: { iata: string } }>(
  segments: readonly T[],
  findAirport: (iata: string) => Promise<AirportOption | null>,
): Promise<Array<Omit<T, "from" | "to"> & { from: AirportOption; to: AirportOption }> | null> {
  const resolved = await Promise.all(
    segments.map(async (segment) => {
      const [from, to] = await Promise.all([findAirport(segment.from.iata), findAirport(segment.to.iata)]);
      return from && to ? { ...segment, from, to } : null;
    }),
  );
  return resolved.every((segment) => segment !== null) ? (resolved as Array<Omit<T, "from" | "to"> & { from: AirportOption; to: AirportOption }>) : null;
}

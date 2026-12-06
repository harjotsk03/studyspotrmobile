/**
 * Search-as-you-type for places and addresses, used by the create-a-spot flow.
 *
 * Uses Photon (photon.komoot.io), a free OpenStreetMap search built for
 * autocomplete. No API key needed. Results are limited to roughly 60 km
 * around `near` (the pin, or the user's location), so typing "Breka" never
 * brings up a Breka in Sarajevo.
 *
 * expo-location's geocodeAsync only takes full addresses, which is why typing
 * "UBC" or "Breka" used to find nothing.
 */

export type PlaceSuggestion = {
  id: string;
  /** "Breka Bakery & Café", or the street line when the result is an address. */
  title: string;
  /** "4554 Main Street, Vancouver" */
  subtitle: string;
  /** Full address to put in the Address field. */
  address: string;
  /** True when this is a named place (café, library), not just a street address. */
  isPlace: boolean;
  latitude: number;
  longitude: number;
  /** Straight-line distance from `near`, in km. */
  distanceKm: number | null;
};

/** How far from `near` results may be. About an hour's drive around Metro Vancouver. */
const MAX_DISTANCE_KM = 60;

function distanceKm(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** "850 m" or "3.2 km" */
export function formatDistance(km: number) {
  if (km < 1) return `${Math.max(50, Math.round((km * 1000) / 50) * 50)} m`;
  return km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`;
}

type PhotonFeature = {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    osm_id?: number;
    osm_type?: string;
    osm_key?: string;
    osm_value?: string;
    type?: string;
    name?: string;
    housenumber?: string;
    street?: string;
    district?: string;
    city?: string;
    county?: string;
    state?: string;
    postcode?: string;
    country?: string;
  };
};

const ENDPOINT = "https://photon.komoot.io/api/";

const STATE_SHORT: Record<string, string> = {
  "British Columbia": "BC",
  Alberta: "AB",
  Ontario: "ON",
  Quebec: "QC",
  Manitoba: "MB",
  Saskatchewan: "SK",
  "Nova Scotia": "NS",
  "New Brunswick": "NB",
  "Newfoundland and Labrador": "NL",
  "Prince Edward Island": "PE",
};

function toSuggestion(f: PhotonFeature, near: { latitude: number; longitude: number } | null): PlaceSuggestion | null {
  const p = f.properties ?? {};
  const coords = f.geometry?.coordinates;
  if (!coords || coords.length < 2) return null;
  const [longitude, latitude] = coords;

  const streetLine = [p.housenumber, p.street].filter(Boolean).join(" ");
  const city = p.city || p.district || p.county || "";
  const state = p.state ? STATE_SHORT[p.state] ?? p.state : "";
  const name = (p.name ?? "").trim();
  const isPlace = Boolean(name) && name !== streetLine && p.osm_key !== "highway" && p.type !== "street";

  const title = name || streetLine || city;
  if (!title) return null;

  const subtitleParts = isPlace ? [streetLine, city] : [city, state];
  const subtitle = subtitleParts.filter(Boolean).join(", ") || [state, p.country].filter(Boolean).join(", ");

  const addressLine = streetLine || (isPlace ? name : title);
  const address = [addressLine, city, [state, p.postcode].filter(Boolean).join(" "), p.country]
    .filter(Boolean)
    .join(", ");

  return {
    id: `${p.osm_type ?? "x"}${p.osm_id ?? `${latitude},${longitude}`}`,
    title,
    subtitle,
    address,
    isPlace,
    latitude,
    longitude,
    distanceKm: near ? distanceKm(near, { latitude, longitude }) : null,
  };
}

export async function searchPlaces(
  query: string,
  near: { latitude: number; longitude: number } | null,
  signal?: AbortSignal,
): Promise<PlaceSuggestion[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const params = new URLSearchParams({ q, limit: "12", lang: "en" });
  if (near) {
    params.set("lat", String(near.latitude));
    params.set("lon", String(near.longitude));
    params.set("zoom", "12");
    // Hard box around the user so nothing from another country shows up.
    const dLat = MAX_DISTANCE_KM / 111;
    const dLon = MAX_DISTANCE_KM / (111 * Math.max(0.2, Math.cos((near.latitude * Math.PI) / 180)));
    params.set(
      "bbox",
      [near.longitude - dLon, near.latitude - dLat, near.longitude + dLon, near.latitude + dLat]
        .map((n) => n.toFixed(4))
        .join(","),
    );
  }
  const res = await fetch(`${ENDPOINT}?${params.toString()}`, { signal });
  if (!res.ok) throw new Error(`Place search failed (${res.status})`);
  const json = (await res.json()) as { features?: PhotonFeature[] };

  const seen = new Set<string>();
  const out: PlaceSuggestion[] = [];
  for (const f of json.features ?? []) {
    const s = toSuggestion(f, near);
    if (!s) continue;
    if (s.distanceKm != null && s.distanceKm > MAX_DISTANCE_KM) continue;
    // OSM often has the same thing twice (e.g. a path and a cycleway with one name).
    const key = `${s.title}|${s.subtitle}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
    if (out.length === 6) break;
  }
  return out;
}

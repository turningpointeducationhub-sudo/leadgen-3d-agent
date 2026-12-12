// OpenStreetMap lead source – completely free, no key, no card.
// 1) Nominatim turns "Pune" / "Baner, Pune" into a map area.
// 2) Overpass returns the businesses of that type inside the area.
// Both are free community services: we send at most one request per search,
// identify ourselves with a User-Agent, and cache place lookups.
import fs from "node:fs";
import path from "node:path";
import { config, ROOT } from "./config.js";
import { blankLead } from "./leads.js";
import type { Lead } from "./types.js";

const UA = "leadgen-3d-agent/0.2 (open-source lead finder)";
const NOMINATIM = process.env.NOMINATIM_URL || "https://nominatim.openstreetmap.org/search";
const OVERPASS = process.env.OVERPASS_URL || "https://overpass-api.de/api/interpreter";
const CACHE = path.join(ROOT, ".cache/geocode.json");

// What people type → OpenStreetMap tags. Add your own lines here.
export const CATEGORY_TAGS: [RegExp, string[]][] = [
  [/dent/i, ['"amenity"="dentist"', '"healthcare"="dentist"']],
  [/hospital/i, ['"amenity"="hospital"']],
  [/clinic|doctor|physician|skin|derma|ortho|pediatric|gyn/i, ['"amenity"="clinic"', '"amenity"="doctors"', '"healthcare"="clinic"', '"healthcare"="doctor"']],
  [/physio/i, ['"healthcare"="physiotherapist"']],
  [/pharma|chemist|medical store/i, ['"amenity"="pharmacy"']],
  [/\bvet|pet clinic/i, ['"amenity"="veterinary"']],
  [/pet shop|pet store/i, ['"shop"="pet"']],
  [/optic|\beye\b/i, ['"shop"="optician"']],
  [/restaurant|dhaba|biryani|food/i, ['"amenity"="restaurant"']],
  [/cafe|coffee/i, ['"amenity"="cafe"']],
  [/bakery|cake/i, ['"shop"="bakery"', '"shop"="pastry"']],
  [/sweet|mithai/i, ['"shop"="confectionery"']],
  [/hotel|resort|lodge/i, ['"tourism"="hotel"', '"tourism"="guest_house"']],
  [/gym|fitness/i, ['"leisure"="fitness_centre"']],
  [/yoga/i, ['"leisure"="fitness_centre"]["sport"="yoga"', '"sport"="yoga"']],
  [/\bspas?\b|massage/i, ['"leisure"="spa"', '"shop"="massage"']],
  [/salon|parlou?r|beauty|hair|barber/i, ['"shop"="beauty"', '"shop"="hairdresser"']],
  [/interior|decor/i, ['"craft"="interior_decorator"', '"office"="interior_design"', '"shop"="interior_decoration"']],
  [/architect/i, ['"office"="architect"']],
  [/real estate|property|builder|estate agent/i, ['"office"="estate_agent"', '"office"="property_management"']],
  [/lawyer|advocate|legal/i, ['"office"="lawyer"']],
  [/accountant|chartered|\bca\b|tax/i, ['"office"="accountant"', '"office"="tax_advisor"']],
  [/school/i, ['"amenity"="school"']],
  [/coaching|tuition|classes|academy|institute|training/i, ['"amenity"="prep_school"', '"amenity"="training"', '"office"="educational_institution"']],
  [/college/i, ['"amenity"="college"']],
  [/jewel/i, ['"shop"="jewelry"']],
  [/boutique|cloth|fashion|garment|saree/i, ['"shop"="clothes"', '"shop"="boutique"', '"shop"="fashion"']],
  [/shoe|footwear/i, ['"shop"="shoes"']],
  [/furniture/i, ['"shop"="furniture"']],
  [/electronic|mobile shop|phone shop/i, ['"shop"="electronics"', '"shop"="mobile_phone"']],
  [/hardware/i, ['"shop"="hardware"', '"shop"="doityourself"']],
  [/car dealer|car showroom/i, ['"shop"="car"']],
  [/bike|motorcycle/i, ['"shop"="motorcycle"', '"shop"="bicycle"']],
  [/garage|car repair|service center|mechanic/i, ['"shop"="car_repair"']],
  [/photo/i, ['"craft"="photographer"', '"shop"="photo"']],
  [/travel|tour/i, ['"shop"="travel_agency"', '"office"="travel_agent"']],
  [/wedding|event|banquet|caterer/i, ['"amenity"="events_venue"', '"shop"="wedding"', '"craft"="caterer"']],
  [/florist|flower/i, ['"shop"="florist"']],
  [/supermarket|grocery|kirana/i, ['"shop"="supermarket"', '"shop"="convenience"']],
];

/** "dental clinic in Baner, Pune" → { what: "dental clinic", where: "Baner, Pune" } */
export function splitQuery(q: string): { what: string; where: string } {
  const i = q.toLowerCase().lastIndexOf(" in ");
  if (i < 0) return { what: q.trim(), where: "" };
  return { what: q.slice(0, i).trim(), where: q.slice(i + 4).trim() };
}

function tagFilters(what: string): string[] {
  const hit = CATEGORY_TAGS.find(([re]) => re.test(what));
  if (hit) return hit[1];
  // Unknown category: look for the words in business names instead
  const word = what.replace(/[^a-z0-9 ]/gi, "").trim().split(/\s+/).sort((a, b) => b.length - a.length)[0] || what;
  return [`"name"~"${word}",i`];
}

interface Place { osm_type: string; osm_id: number; lat: string; lon: string; display_name: string; type?: string; addresstype?: string }

async function geocode(where: string): Promise<Place> {
  const cache: Record<string, Place> = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, "utf8")) : {};
  const key = where.toLowerCase();
  if (cache[key]) return cache[key];
  const url = `${NOMINATIM}?format=json&limit=1&q=${encodeURIComponent(where)}`;
  const res = await fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "en" }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`OpenStreetMap place lookup failed (${res.status})`);
  const [place] = (await res.json()) as Place[];
  if (!place) throw new Error(`OpenStreetMap does not know the place "${where}". Try the city name, e.g. "Pune".`);
  cache[key] = place;
  fs.mkdirSync(path.dirname(CACHE), { recursive: true });
  fs.writeFileSync(CACHE, JSON.stringify(cache, null, 2));
  await new Promise((r) => setTimeout(r, 1100)); // Nominatim allows 1 request per second
  return place;
}

export function buildOverpassQuery(place: Place, filters: string[]): string {
  const kind = place.addresstype || place.type || "";
  const radiusKm = kind === "city" ? 12 : kind === "town" ? 6 : 3;
  // Cities and suburbs are areas; a single point (e.g. a street) gets a radius around it
  const areaId = place.osm_type === "relation" ? 3600000000 + place.osm_id : place.osm_type === "way" ? 2400000000 + place.osm_id : 0;
  const scope = areaId ? "(area.a)" : `(around:${radiusKm * 1000},${place.lat},${place.lon})`;
  return `[out:json][timeout:90];
${areaId ? `area(id:${areaId})->.a;` : ""}
(
${filters.map((f) => `  nwr[${f}]${scope};`).join("\n")}
);
out center tags 500;`;
}

interface Element { type: string; id: number; tags?: Record<string, string>; lat?: number; lon?: number; center?: { lat: number; lon: number } }

export function elementToLead(e: Element, query: string, fallbackCity: string): Lead | null {
  const t = e.tags ?? {};
  const name = t.name || t["name:en"];
  if (!name) return null;
  if (t.disused === "yes" || t["disused:shop"] || t["disused:amenity"]) return null;
  const address = [t["addr:housenumber"], t["addr:street"], t["addr:suburb"], t["addr:city"] || fallbackCity, t["addr:postcode"]].filter(Boolean).join(", ");
  const kind = t.amenity || t.shop || t.office || t.craft || t.healthcare || t.leisure || t.tourism || "";
  const website = t.website || t["contact:website"] || t.url || t["contact:facebook"] || t["contact:instagram"] || "";
  return {
    ...blankLead(),
    id: `osm-${e.type}-${e.id}`,
    source: "osm",
    name,
    category: kind.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()),
    address,
    phone: (t.phone || t["contact:phone"] || t["contact:mobile"] || t.mobile || "").split(";")[0].trim(),
    website: website && !/^https?:\/\//i.test(website) ? `https://${website}` : website,
    email: (t.email || t["contact:email"] || "").split(";")[0].trim().toLowerCase(),
    mapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${name} ${address}`)}`,
    query,
  };
}

export async function searchOsm(query: string): Promise<Lead[]> {
  const { what, where } = splitQuery(query);
  if (!where) throw new Error(`Write searches as "<business type> in <place>", e.g. "dentist in Pune" (got "${query}")`);
  const place = await geocode(where);
  const ql = buildOverpassQuery(place, tagFilters(what));
  const res = await fetch(OVERPASS, {
    method: "POST",
    headers: { "User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded" },
    body: "data=" + encodeURIComponent(ql),
    signal: AbortSignal.timeout(120000),
  });
  if (res.status === 429 || res.status === 504) throw new Error("OpenStreetMap server is busy right now – try again in a few minutes");
  if (!res.ok) throw new Error(`OpenStreetMap search failed (${res.status})`);
  const data = (await res.json()) as { elements: Element[] };
  const city = where.split(",").pop()!.trim();
  const leads = data.elements.map((e) => elementToLead(e, query, city)).filter((l): l is Lead => l !== null);
  // Most useful first: has email, then website, then phone
  const rank = (l: Lead) => (l.email ? 4 : 0) + (l.website ? 2 : 0) + (l.phone ? 1 : 0);
  return leads.sort((a, b) => rank(b) - rank(a)).slice(0, config.maxResultsPerQuery);
}

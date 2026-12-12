// Google Places API (New) – Text Search. Official API, no scraping.
// Docs: https://developers.google.com/maps/documentation/places/web-service/text-search
import fs from "node:fs";
import path from "node:path";
import { config, ROOT } from "./config.js";
import type { Lead } from "./types.js";
import { blankLead } from "./leads.js";
import { searchOsm } from "./osm.js";

const FIELDS = [
  "places.id", "places.displayName", "places.formattedAddress", "places.nationalPhoneNumber",
  "places.internationalPhoneNumber", "places.websiteUri", "places.rating", "places.userRatingCount",
  "places.primaryTypeDisplayName", "places.googleMapsUri", "places.businessStatus", "nextPageToken",
].join(",");

interface Place {
  id: string;
  displayName?: { text: string };
  formattedAddress?: string;
  nationalPhoneNumber?: string;
  internationalPhoneNumber?: string;
  websiteUri?: string;
  rating?: number;
  userRatingCount?: number;
  primaryTypeDisplayName?: { text: string };
  googleMapsUri?: string;
  businessStatus?: string;
  _mockEmail?: string; // only in sample data
}

/** Which source the agent searches: google (needs key), osm (free) or sample (practice data). */
export function leadSource(): "google" | "osm" | "sample" {
  if (config.leadSource === "google" || config.leadSource === "osm" || config.leadSource === "sample") return config.leadSource;
  return config.placesKey ? "google" : "osm"; // auto
}

export async function searchPlaces(query: string): Promise<Lead[]> {
  const source = leadSource();
  if (source === "osm") return searchOsm(query);
  if (source === "google" && !config.placesKey) throw new Error("LEAD_SOURCE=google but GOOGLE_PLACES_API_KEY is empty");
  const places = source === "google" ? await liveSearch(query) : sampleSearch(query);
  return places
    .filter((p) => !p.businessStatus || p.businessStatus === "OPERATIONAL")
    .map((p) => ({
      ...blankLead(),
      source,
      id: p.id,
      name: p.displayName?.text ?? "Unknown",
      category: p.primaryTypeDisplayName?.text ?? "",
      address: p.formattedAddress ?? "",
      phone: p.internationalPhoneNumber ?? p.nationalPhoneNumber ?? "",
      website: p.websiteUri ?? "",
      mapsUrl: p.googleMapsUri ?? "",
      rating: p.rating ?? 0,
      reviews: p.userRatingCount ?? 0,
      query,
      email: p._mockEmail ?? "",
      websiteStatus: "",
      auditNotes: "",
      score: 0,
      stage: "new",
      demoUrl: "",
      lastEmailAt: "",
      emailsSent: 0,
      lastMessageId: "",
      lastReply: "",
      notes: "",
      foundAt: new Date().toISOString(),
    }));
}

async function liveSearch(query: string): Promise<Place[]> {
  const out: Place[] = [];
  let pageToken: string | undefined;
  do {
    const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": config.placesKey,
        "X-Goog-FieldMask": FIELDS,
      },
      body: JSON.stringify({ textQuery: query, pageSize: 20, ...(pageToken ? { pageToken } : {}) }),
    });
    if (!res.ok) throw new Error(`Google Places error ${res.status}: ${await res.text()}`);
    const data = (await res.json()) as { places?: Place[]; nextPageToken?: string };
    out.push(...(data.places ?? []));
    pageToken = data.nextPageToken;
    if (pageToken) await new Promise((r) => setTimeout(r, 2000)); // token needs a moment to become valid
  } while (pageToken && out.length < config.maxResultsPerQuery);
  return out.slice(0, config.maxResultsPerQuery);
}

function sampleSearch(query: string): Place[] {
  const all = JSON.parse(fs.readFileSync(path.join(ROOT, "data/sample-places.json"), "utf8")) as Place[];
  console.log(`  (practice mode – using ${all.length} sample businesses for "${query}")`);
  return all;
}

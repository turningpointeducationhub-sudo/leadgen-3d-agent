import type { Lead } from "./types.js";

export function blankLead(): Lead {
  return {
    id: "", name: "", category: "", address: "", phone: "", website: "", mapsUrl: "",
    rating: 0, reviews: 0, query: "", email: "", websiteStatus: "", auditNotes: "", score: 0,
    stage: "new", demoUrl: "", lastEmailAt: "", emailsSent: 0, lastMessageId: "", lastReply: "",
    notes: "", foundAt: new Date().toISOString(), source: "",
  };
}

const EMAIL_RE = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i;

/** First valid address in a messy field ("a@b.com; c@d.com", ",", " Info@X.in "), else "". */
export function cleanEmail(raw: string): string {
  for (const part of raw.split(/[;,\s]+/)) {
    const e = part.trim().replace(/^mailto:/i, "").toLowerCase();
    if (EMAIL_RE.test(e)) return e;
  }
  return "";
}

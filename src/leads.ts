import type { Lead } from "./types.js";

export function blankLead(): Lead {
  return {
    id: "", name: "", category: "", address: "", phone: "", website: "", mapsUrl: "",
    rating: 0, reviews: 0, query: "", email: "", websiteStatus: "", auditNotes: "", score: 0,
    stage: "new", demoUrl: "", lastEmailAt: "", emailsSent: 0, lastMessageId: "", lastReply: "",
    notes: "", foundAt: new Date().toISOString(), source: "",
  };
}

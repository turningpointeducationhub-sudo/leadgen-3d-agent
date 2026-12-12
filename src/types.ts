export const STAGES = [
  "new",            // just found on Google
  "skipped",        // website already good / low score
  "no_email",       // good prospect but no email found → call or WhatsApp manually
  "qualified",      // ready for a demo
  "demo_ready",     // demo built, proposal not sent yet
  "contacted",      // proposal sent
  "followup_1",
  "followup_2",
  "interested",     // replied positively → booking + pricing sent, you were alerted
  "question",       // asked something → answered, you were alerted
  "not_now",
  "unsubscribed",
  "bounced",
  "no_reply",       // all follow-ups sent, no answer
  "won",            // set by you in Excel
  "lost",           // set by you in Excel
] as const;
export type Stage = (typeof STAGES)[number];

export interface Lead {
  id: string;            // Google place id
  name: string;
  category: string;
  address: string;
  phone: string;
  website: string;
  mapsUrl: string;
  rating: number;
  reviews: number;
  query: string;
  email: string;
  websiteStatus: string; // none | social_only | unreachable | weak | ok
  auditNotes: string;
  score: number;
  stage: Stage;
  demoUrl: string;
  lastEmailAt: string;   // ISO
  emailsSent: number;
  lastMessageId: string;
  lastReply: string;
  notes: string;
  foundAt: string;
  source: string;        // google | osm | import | sample
}

export interface Activity {
  at: string;
  leadId: string;
  leadName: string;
  action: string;   // sent_proposal | sent_followup_1 | ... | reply_in | alert
  detail: string;
}

import "dotenv/config";
import fs from "node:fs";
import path from "node:path";

const env = (k: string, d = "") => (process.env[k] ?? d).trim();
const num = (k: string, d: number) => {
  const v = Number(env(k));
  return Number.isFinite(v) && env(k) !== "" ? v : d;
};

export const ROOT = process.cwd();

export interface Package { name: string; price: string; includes: string; timeline: string }
export interface Offer {
  agencyName: string; senderName: string; senderTitle: string; phone: string; website: string;
  postalAddress: string; bookingLink: string; paymentLink: string; packages: Package[];
  advancePercent: number; guarantees: string; rules: string;
}

export const offer: Offer = JSON.parse(fs.readFileSync(path.join(ROOT, "config/offer.json"), "utf8"));

const [workStart, workEnd] = env("WORK_HOURS", "10-18").split("-").map(Number);

export const config = {
  searchQueries: env("SEARCH_QUERIES").split(";").map((s) => s.trim()).filter(Boolean),
  maxResultsPerQuery: num("MAX_RESULTS_PER_QUERY", 40),
  minScore: num("MIN_SCORE", 40),

  leadSource: env("LEAD_SOURCE", "auto").toLowerCase(),
  placesKey: env("GOOGLE_PLACES_API_KEY"),
  importsDir: path.join(ROOT, "imports"),
  useClaude: env("ANTHROPIC_API_KEY") !== "" || env("USE_CLAUDE") === "true",
  // Default: Claude Haiku 5.5 (cheapest). For best writing use claude-opus-5-5, or claude-sonnet-5-5 in between.
  model: env("CLAUDE_MODEL", "claude-haiku-5-5"),

  sendMode: (env("SEND_MODE", "dry") === "live" ? "live" : "dry") as "live" | "dry",
  dailySendLimit: num("DAILY_SEND_LIMIT", 25),
  sendDelayMin: num("SEND_DELAY_MIN", 60),
  sendDelayMax: num("SEND_DELAY_MAX", 180),
  smtp: { host: env("SMTP_HOST", "smtp.gmail.com"), port: num("SMTP_PORT", 465), user: env("SMTP_USER"), pass: env("SMTP_PASS") },
  fromName: env("FROM_NAME", offer.senderName),
  fromEmail: env("FROM_EMAIL", env("SMTP_USER")),
  ownerEmail: env("OWNER_EMAIL"),
  imap: { host: env("IMAP_HOST", "imap.gmail.com"), port: num("IMAP_PORT", 993), user: env("IMAP_USER", env("SMTP_USER")), pass: env("IMAP_PASS", env("SMTP_PASS")) },

  demoBaseUrl: env("DEMO_BASE_URL", "https://example.github.io/demos").replace(/\/+$/, ""),
  demoPublishDir: env("DEMO_PUBLISH_DIR"),

  followup1Days: num("FOLLOWUP_1_DAYS", 3),
  followup2Days: num("FOLLOWUP_2_DAYS", 4),
  giveUpDays: num("GIVE_UP_DAYS", 7),

  loopEveryHours: num("LOOP_EVERY_HOURS", 3),
  workStart: Number.isFinite(workStart) ? workStart : 10,
  workEnd: Number.isFinite(workEnd) ? workEnd : 18,

  leadsFile: path.join(ROOT, env("LEADS_FILE", "leads.xlsx")),
  demosDir: path.join(ROOT, "demos"),
  outboxDir: path.join(ROOT, "outbox"),
};

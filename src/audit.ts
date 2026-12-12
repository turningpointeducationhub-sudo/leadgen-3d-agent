// Looks at a lead's current web presence, finds a contact email and scores the lead.
import { config } from "./config.js";
import type { Lead } from "./types.js";

const SOCIAL = /(facebook\.com|instagram\.com|justdial\.com|indiamart\.com|sulekha\.com|linktr\.ee|wa\.me|business\.site|google\.com|g\.page|youtube\.com|twitter\.com|x\.com)/i;
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const BAD_EMAIL = /(\.png|\.jpe?g|\.gif|\.webp|\.svg|sentry|wixpress|example\.com|domain\.com|yourname|email@|godaddy|\.wix)/i;

interface PageResult { ok: boolean; status: number; ms: number; html: string; finalUrl: string }

async function getPage(url: string, timeoutMs = 12000): Promise<PageResult> {
  const t0 = Date.now();
  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "User-Agent": "Mozilla/5.0 (compatible; SiteAudit/1.0)" },
    });
    const html = (await res.text()).slice(0, 1_500_000);
    return { ok: res.ok, status: res.status, ms: Date.now() - t0, html, finalUrl: res.url || url };
  } catch {
    return { ok: false, status: 0, ms: Date.now() - t0, html: "", finalUrl: url };
  }
}

function findEmails(html: string, siteHost: string): string[] {
  const found = new Set<string>();
  for (const m of html.matchAll(/mailto:([^"'?>\s]+)/gi)) found.add(decodeURIComponent(m[1]).toLowerCase());
  for (const m of html.matchAll(EMAIL_RE)) found.add(m[0].toLowerCase());
  const list = [...found].filter((e) => !BAD_EMAIL.test(e));
  // Prefer an address on the business's own domain, then info@/contact@ style
  const host = siteHost.replace(/^www\./, "");
  return list.sort((a, b) => rank(b) - rank(a));
  function rank(e: string) {
    return (host && e.endsWith("@" + host) ? 10 : 0) + (/^(info|contact|hello|enquir|office|admin|sales)/.test(e) ? 3 : 0);
  }
}

export async function auditLead(lead: Lead): Promise<void> {
  const notes: string[] = [];
  let score = 0;

  // Popularity: a busy business with a poor site is the best prospect
  if (lead.reviews >= 100) { score += 20; notes.push(`${lead.reviews} Google reviews – busy business`); }
  else if (lead.reviews >= 30) score += 12;
  else if (lead.reviews >= 10) score += 5;
  if (lead.rating >= 4.3) score += 10;
  else if (lead.rating >= 4.0) score += 5;
  // OpenStreetMap and most imported lists have no review data: score neutrally instead of as "unpopular"
  if (lead.source !== "google" && lead.source !== "sample" && !lead.reviews && !lead.rating) score += 12;

  if (!lead.website) {
    lead.websiteStatus = "none";
    score += 45;
    notes.push("No website – customers only find the Google listing");
  } else if (SOCIAL.test(lead.website)) {
    lead.websiteStatus = "social_only";
    score += 40;
    notes.push(`Only a social/listing page (${new URL(lead.website).hostname})`);
  } else {
    const home = await getPage(lead.website);
    if (!home.ok) {
      lead.websiteStatus = "unreachable";
      score += 40;
      notes.push(`Website does not load (${home.status || "no response"})`);
    } else {
      let weak = 0;
      const html = home.html;
      if (!home.finalUrl.startsWith("https://")) { weak += 12; notes.push("No HTTPS – browsers show 'Not secure'"); }
      if (!/<meta[^>]+name=["']viewport["']/i.test(html)) { weak += 15; notes.push("Not mobile-friendly (no viewport tag)"); }
      if (home.ms > 4000) { weak += 10; notes.push(`Slow: homepage took ${(home.ms / 1000).toFixed(1)}s`); }
      const years = [...html.matchAll(/(?:©|&copy;|copyright)\s*(?:\d{4}\s*[-–]\s*)?(20\d{2})/gi)].map((m) => Number(m[1]));
      const year = years.length ? Math.max(...years) : 0;
      if (year && year <= new Date().getFullYear() - 3) { weak += 10; notes.push(`Copyright ${year} – looks outdated`); }
      if (/<table[^>]+(width|bgcolor)=/i.test(html) || /<font\b/i.test(html)) { weak += 8; notes.push("Old table/font based layout"); }
      if (/(wix|blogspot|weebly|site123)/i.test(home.finalUrl + html.slice(0, 5000))) { weak += 6; notes.push("Built on a basic site builder"); }
      if (/three(\.module)?(\.min)?\.js|webgl|spline/i.test(html)) { weak -= 25; notes.push("Already uses 3D/WebGL"); }
      lead.websiteStatus = weak >= 15 ? "weak" : "ok";
      score += weak;
      if (lead.websiteStatus === "ok") notes.push("Website looks modern – harder sell");

      if (!lead.email) {
        const host = new URL(home.finalUrl).hostname;
        let emails = findEmails(html, host);
        if (!emails.length) {
          for (const p of ["/contact", "/contact-us", "/contactus", "/about"]) {
            const page = await getPage(new URL(p, home.finalUrl).toString(), 8000);
            if (page.ok) emails = findEmails(page.html, host);
            if (emails.length) break;
          }
        }
        if (emails[0]) lead.email = emails[0];
      }
    }
  }

  lead.score = Math.max(0, Math.min(100, score));
  lead.auditNotes = notes.join("; ");
  if (lead.score < config.minScore) lead.stage = "skipped";
  else if (!lead.email) lead.stage = "no_email";
  else lead.stage = "qualified";
}

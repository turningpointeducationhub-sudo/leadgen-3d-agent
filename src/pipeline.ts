import { config } from "./config.js";
import { auditLead } from "./audit.js";
import { answerReply, classifyReply, writeEmail } from "./ai.js";
import { buildDemo, publishDemos, slugFor } from "./demo.js";
import { alertOwner, humanDelay, sendEmail } from "./mailer.js";
import { fetchReplies, type Incoming } from "./inbox.js";
import { leadSource, searchPlaces } from "./places.js";
import { importFolder } from "./importer.js";
import type { Store } from "./store.js";
import type { Lead, Stage } from "./types.js";

const daysSince = (iso: string) => (iso ? (Date.now() - new Date(iso).getTime()) / 864e5 : Infinity);

// 1. FIND ────────────────────────────────────────────────────────────────────
export async function find(store: Store) {
  await importFolder(store); // your own lists dropped into ./imports
  if (!config.searchQueries.length) return console.log("  No SEARCH_QUERIES in .env");
  console.log(`  searching ${leadSource() === "osm" ? "OpenStreetMap (free)" : leadSource() === "google" ? "Google Places" : "sample data"}`);
  for (const q of config.searchQueries) {
    try {
      const results = await searchPlaces(q);
      const added = results.filter((l) => store.upsert(l)).length;
      console.log(`  "${q}": ${results.length} found, ${added} new`);
    } catch (e) {
      console.warn(`  "${q}": ${(e as Error).message}`);
    }
  }
  await store.save();
}

// 2. AUDIT + SCORE ───────────────────────────────────────────────────────────
export async function audit(store: Store) {
  const todo = store.byStage("new");
  for (const l of todo) {
    await auditLead(l);
    // Don't contact the same email twice under two listings
    if (l.stage === "qualified" && [...store.leads.values()].some((o) => o !== l && o.email === l.email && o.stage !== "new")) {
      l.stage = "skipped";
      l.notes = "Duplicate email of another lead";
    }
    console.log(`  ${l.name}: score ${l.score} → ${l.stage}${l.email ? ` (${l.email})` : ""}`);
    await store.save();
  }
}

// 3. DEMOS ───────────────────────────────────────────────────────────────────
export async function demos(store: Store) {
  const todo = store.byStage("qualified");
  const built: string[] = [];
  for (const l of todo) {
    l.demoUrl = await buildDemo(l);
    l.stage = "demo_ready";
    built.push(slugFor(l));
    console.log(`  demo for ${l.name}: ${l.demoUrl}`);
    await store.save();
  }
  try {
    if (publishDemos(built) && config.sendMode === "live") {
      console.log("  waiting 90s for GitHub Pages to put the new demos online…");
      await new Promise((r) => setTimeout(r, 90_000));
    }
  } catch (e) {
    console.warn(`  Could not publish demos: ${(e as Error).message}`);
  }
}

// 4. SEND PROPOSALS ──────────────────────────────────────────────────────────
export async function send(store: Store) {
  let budget = config.dailySendLimit - store.sentToday();
  const todo = store.byStage("demo_ready").sort((a, b) => b.score - a.score);
  if (budget <= 0 && todo.length) return console.log(`  Daily limit (${config.dailySendLimit}) reached; ${todo.length} waiting for tomorrow`);
  for (const l of todo) {
    if (budget-- <= 0) { console.log("  Daily limit reached"); break; }
    await emailLead(store, l, "proposal", "contacted");
  }
}

// 5. FOLLOW-UPS ──────────────────────────────────────────────────────────────
export async function followups(store: Store) {
  let budget = config.dailySendLimit - store.sentToday();
  for (const l of store.byStage("contacted", "followup_1", "followup_2")) {
    const d = daysSince(l.lastEmailAt);
    if (l.stage === "followup_2" && d >= config.giveUpDays) {
      l.stage = "no_reply";
      store.log(l, "gave_up", "No reply after 2 follow-ups");
      continue;
    }
    const next = l.stage === "contacted" && d >= config.followup1Days ? "followup_1"
      : l.stage === "followup_1" && d >= config.followup2Days ? "followup_2" : null;
    if (!next) continue;
    if (budget-- <= 0) { console.log("  Daily limit reached"); break; }
    await emailLead(store, l, next, next);
  }
  await store.save();
}

async function emailLead(store: Store, l: Lead, kind: "proposal" | "followup_1" | "followup_2", stage: Stage) {
  const email = await writeEmail(l, kind);
  try {
    const id = await sendEmail({ to: l.email, email, inReplyTo: kind === "proposal" ? undefined : l.lastMessageId || undefined });
    l.lastMessageId = id;
    l.lastEmailAt = new Date().toISOString();
    l.emailsSent += 1;
    l.stage = stage;
    store.log(l, `sent_${kind}`, `${email.subject}\n\n${email.body}`);
    console.log(`  ${config.sendMode === "live" ? "sent" : "wrote (dry)"} ${kind} → ${l.name} <${l.email}>`);
  } catch (e) {
    store.log(l, "send_error", (e as Error).message);
    console.warn(`  could not email ${l.name}: ${(e as Error).message}`);
  }
  await store.save();
  await humanDelay();
}

// 6. REPLIES → classify, answer the first reply, hand over to you ────────────
export async function inbox(store: Store) {
  const replies = await fetchReplies(store);
  for (const r of replies) await handleReply(store, r);
  if (!replies.length) console.log("  no new replies from leads");
}

export async function handleReply(store: Store, r: Incoming) {
  {
    const l = r.lead;
    const firstReply = ["contacted", "followup_1", "followup_2", "no_reply"].includes(l.stage);
    const c = await classifyReply(l, r.text);
    l.lastReply = `${c.intent}: ${c.summary}`;
    store.log(l, "reply_in", `[${c.intent}] ${r.text}`);
    console.log(`  reply from ${l.name}: ${c.intent} – ${c.summary}`);

    switch (c.intent) {
      case "auto_reply":
        break;
      case "bounce":
        l.stage = "bounced";
        break;
      case "unsubscribe":
        l.stage = "unsubscribed";
        break;
      case "not_now":
        l.stage = "not_now";
        break;
      case "interested":
      case "question":
      case "other": {
        // The agent answers the first reply automatically. After that the
        // conversation is yours, so it never haggles on its own.
        if (firstReply && c.intent !== "other") {
          const answer = await answerReply(l, r.text, c.intent);
          const id = await sendEmail({ to: l.email, email: answer, inReplyTo: r.messageId || l.lastMessageId, marketing: false });
          l.lastMessageId = id;
          l.lastEmailAt = new Date().toISOString();
          store.log(l, "sent_reply", `${answer.subject}\n\n${answer.body}`);
        }
        l.stage = c.intent === "interested" || l.stage === "interested" ? "interested" : "question";
        await alertOwner(
          `${c.intent.toUpperCase()}: ${l.name}`,
          `${l.name} replied (${c.intent}).\n\nSummary: ${c.summary}\n\nTheir message:\n${r.text}\n\n` +
          `${firstReply && c.intent !== "other" ? "The agent already sent them pricing + your booking link. " : ""}Please take it from here.\n\n` +
          `Email: ${l.email}\nPhone: ${l.phone}\nDemo: ${l.demoUrl}\nMaps: ${l.mapsUrl}`,
        );
        store.log(l, "alert", `Owner alerted (${c.intent})`);
        break;
      }
    }
    await store.save();
  }
}

export function status(store: Store) {
  const counts: Record<string, number> = {};
  for (const l of store.leads.values()) counts[l.stage] = (counts[l.stage] ?? 0) + 1;
  console.log(`  ${store.leads.size} leads in ${config.leadsFile}`);
  for (const [k, v] of Object.entries(counts).sort((a, b) => b[1] - a[1])) console.log(`   ${k.padEnd(13)} ${v}`);
  console.log(`  emails sent today: ${store.sentToday()} / ${config.dailySendLimit}   mode: ${config.sendMode}`);
}

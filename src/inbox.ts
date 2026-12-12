// Reads new replies over IMAP and returns the ones that come from known leads.
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { config } from "./config.js";
import type { Store } from "./store.js";
import type { Lead } from "./types.js";

export interface Incoming { lead: Lead; text: string; messageId: string; subject: string }

/** Keep only the new part of a reply (drop quoted history). */
export function stripQuoted(text: string): string {
  const lines = text.split(/\r?\n/);
  const out: string[] = [];
  for (const line of lines) {
    if (/^On .+wrote:\s*$/i.test(line) || /^-{2,}\s*Original Message/i.test(line) || /^From: /i.test(line)) break;
    if (line.startsWith(">")) continue;
    out.push(line);
  }
  return out.join("\n").trim() || text.trim();
}

export async function fetchReplies(store: Store): Promise<Incoming[]> {
  if (!config.imap.user || !config.imap.pass) {
    console.log("  (IMAP not configured – skipping reply check)");
    return [];
  }
  const client = new ImapFlow({ host: config.imap.host, port: config.imap.port, secure: true, auth: { user: config.imap.user, pass: config.imap.pass }, logger: false });
  await client.connect();
  const found: Incoming[] = [];
  const lock = await client.getMailboxLock("INBOX");
  try {
    const since = new Date(Date.now() - 21 * 864e5);
    const uids = (await client.search({ seen: false, since }, { uid: true })) || [];
    for (const uid of uids) {
      const msg = await client.fetchOne(String(uid), { source: true }, { uid: true });
      if (!msg || !msg.source) continue;
      const mail = await simpleParser(msg.source);
      const from = mail.from?.value[0]?.address?.toLowerCase() ?? "";
      const raw = mail.text ?? "";
      let lead = store.findByEmail(from);
      // Bounces come from mailer-daemon and mention the original address in the body
      if (!lead && /mailer-daemon|postmaster/i.test(from)) {
        lead = [...store.leads.values()].find((l) => l.email && raw.toLowerCase().includes(l.email.toLowerCase()));
      }
      if (!lead) continue; // not a lead → leave it unread for you
      found.push({ lead, text: /mailer-daemon|postmaster/i.test(from) ? "DELIVERY FAILURE: " + raw.slice(0, 500) : stripQuoted(raw), messageId: mail.messageId ?? "", subject: mail.subject ?? "" });
      await client.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true });
    }
  } finally {
    lock.release();
    await client.logout();
  }
  return found;
}

import fs from "node:fs";
import path from "node:path";
import nodemailer from "nodemailer";
import { config, offer } from "./config.js";
import type { Email } from "./ai.js";

const live = config.sendMode === "live";
const transport = live
  ? nodemailer.createTransport({ host: config.smtp.host, port: config.smtp.port, secure: config.smtp.port === 465, auth: { user: config.smtp.user, pass: config.smtp.pass } })
  : nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "unix" });

const footer = () =>
  `\n\n--\n${offer.agencyName} · ${offer.postalAddress}\nIf you'd rather not hear from me, just reply "stop" and I won't email again.`;

export interface SendOpts { to: string; email: Email; inReplyTo?: string; marketing?: boolean }

/** Sends (or in dry mode writes to ./outbox) and returns the Message-ID. */
export async function sendEmail({ to, email, inReplyTo, marketing = true }: SendOpts): Promise<string> {
  const text = email.body.trim() + (marketing ? footer() : "");
  const info = await transport.sendMail({
    from: { name: config.fromName, address: config.fromEmail },
    to,
    subject: email.subject,
    text,
    ...(inReplyTo ? { inReplyTo, references: [inReplyTo] } : {}),
    headers: marketing ? { "List-Unsubscribe": `<mailto:${config.fromEmail}?subject=unsubscribe>` } : {},
  });
  if (!live) {
    fs.mkdirSync(config.outboxDir, { recursive: true });
    const file = path.join(config.outboxDir, `${new Date().toISOString().replace(/[:.]/g, "-")}_${to.replace(/[^a-z0-9@.]/gi, "_")}.eml`);
    fs.writeFileSync(file, (info as unknown as { message: Buffer }).message);
  }
  return info.messageId;
}

export async function alertOwner(subject: string, body: string) {
  if (!config.ownerEmail) return;
  await sendEmail({ to: config.ownerEmail, email: { subject: `[Lead agent] ${subject}`, body }, marketing: false });
}

export const pause = (sec: number) => new Promise((r) => setTimeout(r, sec * 1000));
export function humanDelay() {
  if (!live) return Promise.resolve();
  const s = config.sendDelayMin + Math.random() * Math.max(0, config.sendDelayMax - config.sendDelayMin);
  return pause(s);
}

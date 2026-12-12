// Builds a personalised 3D demo page per lead and (optionally) publishes it.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { config, offer, ROOT } from "./config.js";
import { demoContent } from "./ai.js";
import type { Lead } from "./types.js";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const hex = (s: string, d: string) => (/^#[0-9a-f]{3,8}$/i.test(s.trim()) ? s.trim() : d);

export function slugFor(l: Lead) {
  const base = l.name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "business";
  const suffix = l.id.replace(/[^a-zA-Z0-9]/g, "").slice(-5).toLowerCase();
  return `${base}-${suffix}`;
}

export async function buildDemo(l: Lead): Promise<string> {
  const c = await demoContent(l);
  const tpl = fs.readFileSync(path.join(ROOT, "templates/demo.html"), "utf8");
  const contact = [
    l.address && `<div>📍 ${esc(l.address)}</div>`,
    l.phone && `<div>📞 <a href="tel:${esc(l.phone.replace(/\s+/g, ""))}">${esc(l.phone)}</a></div>`,
  ].filter(Boolean).join("\n");
  const html = tpl
    .replaceAll("{{name}}", esc(l.name))
    .replaceAll("{{agency}}", esc(offer.agencyName))
    .replaceAll("{{agencySite}}", esc(offer.website))
    .replaceAll("{{tagline}}", esc(c.tagline))
    .replaceAll("{{heroSubtitle}}", esc(c.heroSubtitle))
    .replaceAll("{{about}}", esc(c.about))
    .replaceAll("{{cta}}", esc(c.cta))
    .replaceAll("{{bg}}", hex(c.palette.bg, "#0b1020"))
    .replaceAll("{{primary}}", hex(c.palette.primary, "#6c8cff"))
    .replaceAll("{{accent}}", hex(c.palette.accent, "#ff7ab6"))
    .replaceAll("{{shape}}", c.shape)
    .replaceAll("{{mapsUrl}}", esc(l.mapsUrl || "#"))
    .replaceAll("{{contact}}", contact)
    .replaceAll("{{highlights}}", c.highlights.map((h) => `<span>${esc(h)}</span>`).join(""))
    .replaceAll("{{services}}", c.services.map((s, i) =>
      `<div class="glass card reveal"><div class="n">0${i + 1}</div><h3>${esc(s.title)}</h3><p>${esc(s.desc)}</p></div>`).join(""));

  const slug = slugFor(l);
  const dir = path.join(config.demosDir, slug);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "index.html"), html);
  return `${config.demoBaseUrl}/${slug}/`;
}

// Copies new demos into a local clone of your public demo site repo and pushes.
/** Returns true if something new was pushed. */
export function publishDemos(slugs: string[]): boolean {
  if (!config.demoPublishDir || slugs.length === 0) return false;
  const dest = config.demoPublishDir;
  for (const s of slugs) fs.cpSync(path.join(config.demosDir, s), path.join(dest, s), { recursive: true });
  const git = (...args: string[]) => execFileSync("git", args, { cwd: dest, stdio: "pipe" }).toString();
  git("add", "-A");
  if (!git("status", "--porcelain").trim()) return false;
  git("commit", "-m", `Add ${slugs.length} demo(s)`);
  git("push");
  console.log(`  published ${slugs.length} demo(s) from ${dest}`);
  return true;
}

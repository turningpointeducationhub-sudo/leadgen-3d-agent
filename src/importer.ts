// Import your own lead list from a CSV or Excel (.xlsx) file.
// Column names are matched loosely, so "Business Name", "name" or "Company" all work.
// Only a name is required; everything else is optional.
import ExcelJS from "exceljs";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { config } from "./config.js";
import { blankLead, cleanEmail } from "./leads.js";
import type { Store } from "./store.js";
import type { Lead } from "./types.js";

const FIELDS: [keyof Lead, RegExp][] = [
  ["name", /^(business|business name|name|company|company name|shop|shop name|title)$/i],
  ["phone", /^(phone|phone number|mobile|mobile number|contact|contact number|whatsapp|tel|telephone)$/i],
  ["email", /^(e-?mail|email address|e-?mail id|mail)$/i],
  ["website", /^(website|web|site|url|website url|link)$/i],
  ["address", /^(address|full address|location|area)$/i],
  ["category", /^(category|type|business type|industry|niche)$/i],
  ["mapsUrl", /^(maps|google maps|maps link|google maps link|maps url)$/i],
  ["rating", /^(rating|stars|google rating)$/i],
  ["reviews", /^(reviews|review count|no of reviews|number of reviews|ratings count)$/i],
  ["notes", /^(notes?|comments?|remarks?)$/i],
];

/** Small CSV parser: handles quotes, commas and new lines inside quotes, ; or , separators. */
export function parseCsv(text: string): string[][] {
  text = text.replace(/^﻿/, "");
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

async function readRows(file: string): Promise<string[][]> {
  if (/\.xlsx$/i.test(file)) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(file);
    const ws = wb.worksheets[0];
    const rows: string[][] = [];
    ws?.eachRow((r) => {
      const vals = (r.values as ExcelJS.CellValue[]).slice(1);
      rows.push(vals.map((v) => (v == null ? "" : typeof v === "object" ? ("text" in v ? String(v.text) : "hyperlink" in v ? String(v.hyperlink) : "result" in v ? String(v.result) : String(v)) : String(v))));
    });
    return rows;
  }
  return parseCsv(fs.readFileSync(file, "utf8"));
}

export function rowsToLeads(rows: string[][], fileName: string): Lead[] {
  const [header, ...data] = rows;
  if (!header) return [];
  const colOf = new Map<keyof Lead, number>();
  header.forEach((h, i) => {
    const f = FIELDS.find(([, re]) => re.test(h.trim()));
    if (f && !colOf.has(f[0])) colOf.set(f[0], i);
  });
  if (!colOf.has("name")) throw new Error(`${fileName}: no "Name" / "Business" column found. Columns seen: ${header.join(", ")}`);
  return data.flatMap((r) => {
    const get = (k: keyof Lead) => (colOf.has(k) ? (r[colOf.get(k)!] ?? "").trim() : "");
    const name = get("name");
    if (!name) return [];
    let website = get("website");
    if (website && !/^https?:\/\//i.test(website)) website = "https://" + website;
    const lead: Lead = {
      ...blankLead(),
      source: "import",
      name,
      phone: get("phone"),
      email: cleanEmail(get("email")),
      website,
      address: get("address").replace(/\s*\n\s*/g, ", ").replace(/\s+/g, " "),
      category: get("category"),
      mapsUrl: get("mapsUrl") || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${name} ${get("address")}`)}`,
      rating: Number(get("rating").replace(",", ".")) || 0,
      reviews: Number(get("reviews").replace(/\D/g, "")) || 0,
      notes: get("notes"),
      query: `import: ${fileName}`,
    };
    lead.id = "import-" + crypto.createHash("sha1").update(`${name}|${lead.phone}|${lead.address}`.toLowerCase()).digest("hex").slice(0, 12);
    return [lead];
  });
}

export async function importFile(store: Store, file: string): Promise<{ added: number; total: number }> {
  const leads = rowsToLeads(await readRows(file), path.basename(file));
  const added = leads.filter((l) => store.upsert(l)).length;
  return { added, total: leads.length };
}

/** Imports every CSV/XLSX in ./imports, then moves it to ./imports/done. */
export async function importFolder(store: Store) {
  const dir = config.importsDir;
  if (!fs.existsSync(dir)) return;
  const files = fs.readdirSync(dir).filter((f) => /\.(csv|xlsx)$/i.test(f) && !f.startsWith("~$"));
  for (const f of files) {
    const full = path.join(dir, f);
    try {
      const { added, total } = await importFile(store, full);
      console.log(`  imported ${f}: ${total} rows, ${added} new`);
      fs.mkdirSync(path.join(dir, "done"), { recursive: true });
      fs.renameSync(full, path.join(dir, "done", `${new Date().toISOString().slice(0, 10)}_${f}`));
    } catch (e) {
      console.warn(`  could not import ${f}: ${(e as Error).message}`);
    }
  }
  await store.save();
}

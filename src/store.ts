// Excel workbook = the agent's database. Sheet "Leads" (one row per business)
// and sheet "Activity" (every email in/out). You can edit Stage/Notes by hand
// (e.g. mark "won" / "lost"); the agent re-reads the file on every run.
import ExcelJS from "exceljs";
import fs from "node:fs";
import { config } from "./config.js";
import { STAGES, type Activity, type Lead, type Stage } from "./types.js";

const LEAD_COLUMNS: { key: keyof Lead; header: string; width: number }[] = [
  { key: "name", header: "Business", width: 30 },
  { key: "category", header: "Category", width: 18 },
  { key: "stage", header: "Stage", width: 13 },
  { key: "score", header: "Score", width: 7 },
  { key: "email", header: "Email", width: 28 },
  { key: "phone", header: "Phone", width: 16 },
  { key: "website", header: "Website", width: 30 },
  { key: "websiteStatus", header: "Website status", width: 14 },
  { key: "auditNotes", header: "Audit notes", width: 45 },
  { key: "rating", header: "Rating", width: 7 },
  { key: "reviews", header: "Reviews", width: 8 },
  { key: "demoUrl", header: "Demo URL", width: 40 },
  { key: "emailsSent", header: "Emails sent", width: 8 },
  { key: "lastEmailAt", header: "Last email", width: 20 },
  { key: "lastReply", header: "Last reply", width: 45 },
  { key: "notes", header: "Notes", width: 30 },
  { key: "address", header: "Address", width: 40 },
  { key: "mapsUrl", header: "Google Maps", width: 30 },
  { key: "query", header: "Found by search", width: 25 },
  { key: "foundAt", header: "Found at", width: 20 },
  { key: "lastMessageId", header: "Last message id", width: 20 },
  { key: "id", header: "Place id", width: 20 },
];
const NUMERIC: (keyof Lead)[] = ["score", "rating", "reviews", "emailsSent"];

export class Store {
  leads = new Map<string, Lead>();
  activity: Activity[] = [];

  static async load(): Promise<Store> {
    const s = new Store();
    if (!fs.existsSync(config.leadsFile)) return s;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(config.leadsFile);
    const ls = wb.getWorksheet("Leads");
    ls?.eachRow((row, i) => {
      if (i === 1) return;
      const lead = {} as Record<string, unknown>;
      LEAD_COLUMNS.forEach((c, idx) => {
        const v = cellText(row.getCell(idx + 1).value);
        lead[c.key] = NUMERIC.includes(c.key) ? Number(v) || 0 : v;
      });
      const l = lead as unknown as Lead;
      if (!STAGES.includes(l.stage)) l.stage = "new";
      if (l.id) s.leads.set(l.id, l);
    });
    wb.getWorksheet("Activity")?.eachRow((row, i) => {
      if (i === 1) return;
      const [at, leadId, leadName, action, detail] = [1, 2, 3, 4, 5].map((n) => cellText(row.getCell(n).value));
      s.activity.push({ at, leadId, leadName, action, detail });
    });
    return s;
  }

  upsert(lead: Lead): boolean {
    const existing = this.leads.get(lead.id);
    if (existing) return false;
    // Same email already known under another place → skip duplicates
    this.leads.set(lead.id, lead);
    return true;
  }

  byStage(...stages: Stage[]): Lead[] {
    return [...this.leads.values()].filter((l) => stages.includes(l.stage));
  }

  findByEmail(email: string): Lead | undefined {
    const e = email.toLowerCase();
    return [...this.leads.values()].find((l) => l.email.toLowerCase() === e);
  }

  log(lead: Lead, action: string, detail = "") {
    this.activity.push({ at: new Date().toISOString(), leadId: lead.id, leadName: lead.name, action, detail: detail.slice(0, 2000) });
  }

  sentToday(): number {
    const today = new Date().toDateString();
    return this.activity.filter((a) => /^sent_(proposal|followup)/.test(a.action) && new Date(a.at).toDateString() === today).length;
  }

  async save() {
    const wb = new ExcelJS.Workbook();
    const ls = wb.addWorksheet("Leads", { views: [{ state: "frozen", ySplit: 1, xSplit: 1 }] });
    ls.columns = LEAD_COLUMNS.map((c) => ({ header: c.header, key: c.key, width: c.width }));
    const sorted = [...this.leads.values()].sort((a, b) => b.score - a.score);
    for (const l of sorted) ls.addRow(l);
    styleHeader(ls);
    ls.autoFilter = { from: "A1", to: { row: 1, column: LEAD_COLUMNS.length } };
    const stageCol = LEAD_COLUMNS.findIndex((c) => c.key === "stage") + 1;
    ls.getColumn(stageCol).eachCell((cell, i) => {
      if (i === 1) return;
      const color = STAGE_COLORS[String(cell.value)];
      if (color) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: color } };
    });
    // Drop-down so you can change stage by hand without typos
    for (let r = 2; r <= sorted.length + 1; r++) {
      ls.getCell(r, stageCol).dataValidation = { type: "list", allowBlank: false, formulae: [`"${STAGES.join(",")}"`] };
    }

    const as = wb.addWorksheet("Activity", { views: [{ state: "frozen", ySplit: 1 }] });
    as.columns = [
      { header: "When", key: "at", width: 22 },
      { header: "Place id", key: "leadId", width: 20 },
      { header: "Business", key: "leadName", width: 30 },
      { header: "Action", key: "action", width: 18 },
      { header: "Detail", key: "detail", width: 90 },
    ];
    for (const a of this.activity) as.addRow(a);
    styleHeader(as);

    const tmp = config.leadsFile + ".tmp";
    await wb.xlsx.writeFile(tmp);
    try {
      fs.renameSync(tmp, config.leadsFile);
    } catch (e) {
      throw new Error(`Could not write ${config.leadsFile}. Is it open in Excel? Close it and run again. (${(e as Error).message})`);
    }
  }
}

const STAGE_COLORS: Record<string, string> = {
  interested: "FFB7E1A1", question: "FFFFE699", won: "FF70AD47", contacted: "FFDDEBF7",
  followup_1: "FFDDEBF7", followup_2: "FFDDEBF7", demo_ready: "FFFCE4D6", qualified: "FFFCE4D6",
  unsubscribed: "FFD9D9D9", bounced: "FFD9D9D9", lost: "FFD9D9D9", no_reply: "FFEDEDED", no_email: "FFFFF2CC",
};

function styleHeader(ws: ExcelJS.Worksheet) {
  const h = ws.getRow(1);
  h.font = { bold: true, color: { argb: "FFFFFFFF" } };
  h.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F2937" } };
}

function cellText(v: ExcelJS.CellValue): string {
  if (v == null) return "";
  if (typeof v === "object") {
    if ("text" in v && typeof v.text === "string") return v.text;
    if ("hyperlink" in v) return String((v as { hyperlink: string }).hyperlink);
    if ("result" in v) return String((v as { result: unknown }).result ?? "");
    if ("richText" in v) return (v as ExcelJS.CellRichTextValue).richText.map((r) => r.text).join("");
    if (v instanceof Date) return v.toISOString();
  }
  return String(v);
}

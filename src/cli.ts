import { config } from "./config.js";
import { Store } from "./store.js";
import * as p from "./pipeline.js";

const steps = { find: p.find, audit: p.audit, demos: p.demos, send: p.send, followup: p.followups, inbox: p.inbox } as const;
type Step = keyof typeof steps;

async function runAll() {
  // Replies first, so nobody who just answered gets a follow-up
  for (const name of ["inbox", "find", "audit", "demos", "send", "followup"] as Step[]) {
    console.log(`\n▶ ${name}`);
    const store = await Store.load(); // re-read: you may have edited the sheet
    try {
      await steps[name](store);
    } catch (e) {
      console.error(`  ${name} failed: ${(e as Error).message}`);
    }
  }
  p.status(await Store.load());
}

async function main() {
  const cmd = process.argv[2] ?? "run";
  console.log(`Lead agent · mode: ${config.sendMode.toUpperCase()} · Claude: ${config.useClaude ? config.model : "off (templates)"} · Google: ${config.placesKey ? "live" : "sample data"}`);
  if (cmd === "run") return runAll();
  if (cmd === "status") return p.status(await Store.load());
  if (cmd === "loop") {
    for (;;) {
      const h = new Date().getHours();
      if (h >= config.workStart && h < config.workEnd) await runAll();
      else console.log(`\n${new Date().toLocaleString()} – outside working hours (${config.workStart}-${config.workEnd}), sleeping`);
      await new Promise((r) => setTimeout(r, config.loopEveryHours * 3600e3));
    }
  }
  if (cmd in steps) {
    const store = await Store.load();
    await steps[cmd as Step](store);
    return;
  }
  console.log("Commands: run | loop | status | find | audit | demos | send | followup | inbox");
  process.exitCode = 1;
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});

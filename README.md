# Lead agent for 3D websites

An automatic sales assistant for a 3D website studio. Every run it:

1. **Finds** local businesses, e.g. "dental clinic in Pune", from one of:
   - **OpenStreetMap** – free, no key, no card (default)
   - **Google Places API** – best data with ratings and reviews; needs a key and a card
   - **your own lists** – drop Excel/CSV files into the `imports` folder
2. **Audits** each one: no website, only a Facebook/JustDial page, broken site, not mobile-friendly,
   no HTTPS, outdated, slow… and finds a contact email on their site.
3. **Scores** them (busy business + weak website = hot lead) and saves everything in **`leads.xlsx`**.
4. **Builds a personalised 3D demo homepage** (Three.js) for each good lead, with their name,
   services, Google rating, phone and map. Clearly labelled "concept preview, not the official website".
5. **Emails a proposal** with the demo link (written by Claude), then **follows up** on day 3 and day 7.
6. **Reads replies**: understands them (interested / question / not now / stop / bounce / out-of-office),
   automatically answers the **first** positive reply with the right package, price and your booking link,
   and **emails you an alert** so you can close the deal. Anyone who says "stop" is never emailed again.

```
Google Maps ─► audit + score ─► leads.xlsx ─► 3D demo ─► proposal ─► follow-ups ─► reply? ─► you close
```

## 1. Install (once)

You need **Node.js 20+** (https://nodejs.org). Then in this folder:

```bash
npm install
```

```bash
cp .env.example .env
```

## 2. Try it safely right away (no keys needed)

```bash
npm run agent
```

Out of the box it searches OpenStreetMap (free) for the searches in `SEARCH_QUERIES`, writes emails
into `./outbox/` instead of sending them, and builds demos into `./demos/`. Open `leads.xlsx` and a
`demos/*/index.html` file to see the result. For 5 made-up practice businesses instead, set `LEAD_SOURCE=sample`.

## Where leads come from (free options)

**OpenStreetMap (`LEAD_SOURCE=osm`, default).** Free community map. Write searches as
`<business type> in <area>`, e.g. `dentist in Pune;gym in Baner, Pune;jewellery shop in Nashik`.
Common business types are mapped to map categories in `src/osm.ts` (`CATEGORY_TAGS`); anything else
is searched by business name. It has fewer businesses than Google in many Indian cities and no
ratings, but it is free and some entries even include an email address.

**Your own lists.** Search Google Maps yourself (or use any list you have), put the businesses in
Excel or a CSV file and drop it into the **`imports`** folder. On the next run the agent imports it
and moves it to `imports/done/`. Only a name column is required; it also understands Category, Phone,
Email, Website, Address, Google Maps Link, Rating, Reviews and Notes (see `data/import-template.csv`).
Or import one file directly:

```bash
npm run import -- C:\path\to\my-leads.xlsx
```

Copying by hand is fine; automated "Google Maps scraper" tools break Google's terms and get blocked.
The same business found twice (by phone, email or website) is stored once, with the missing details merged.

**Google Places (`LEAD_SOURCE=google`).** Best data; see the table below for the key.

## 3. Fill in `.env` and `config/offer.json`

| What | Where to get it |
|---|---|
| `GOOGLE_PLACES_API_KEY` (optional) | Google Cloud Console → new project → enable **Places API (New)** → Credentials → Create API key. Restrict the key to that API. Add billing; check Google's current Places pricing and free monthly credit. |
| `ANTHROPIC_API_KEY` | https://console.anthropic.com → API keys. Without it the agent uses simple fixed templates. |
| `SMTP_PASS` / `IMAP_PASS` | Gmail / Google Workspace: turn on 2-Step Verification → https://myaccount.google.com/apppasswords → create an app password. |
| `DEMO_BASE_URL` | Where demos are published (see step 4). |
| `OWNER_EMAIL` | Your own inbox for "hot lead" alerts. |

Edit **`config/offer.json`**: your agency name, packages and prices, booking link (Calendly etc.),
payment link, postal address (required in marketing emails) and the rules the AI must never break.

## 4. Publish demos (GitHub Pages, free)

1. Create a **public** GitHub repo called `demos`, add a README, then Settings → Pages → Deploy from branch `main`.
2. Clone it on your computer, e.g. `C:\work\demos`.
3. In `.env`: `DEMO_BASE_URL=https://<your-github-username>.github.io/demos` and `DEMO_PUBLISH_DIR=C:\work\demos`.

Each new demo is then pushed automatically. Demos have `noindex` so they don't appear in Google.

## 5. Go live

Set `SEND_MODE=live`. Start with a **low `DAILY_SEND_LIMIT` (10–20)** for the first 2 weeks.
Sending lots of cold email from a brand-new address gets it marked as spam, so use a separate
domain/mailbox for outreach and set up SPF, DKIM and DMARC on it.

Run it once a day:

```bash
npm run agent
```

…or leave it running all day (runs every `LOOP_EVERY_HOURS` inside `WORK_HOURS`):

```bash
npm run loop
```

On Windows you can use Task Scheduler to run `npm run agent` every morning; on Linux/Mac, cron.

## Single steps

| Command | Does |
|---|---|
| `npm run find` | import files from `imports/` and search for new businesses |
| `npm run import -- file.csv` | import one CSV/Excel file of your own leads |
| `npm run audit` | check websites, find emails, score |
| `npm run demos` | build (and publish) 3D demos for qualified leads |
| `npm run send` | send proposals (respects daily limit) |
| `npm run followup` | send due follow-ups |
| `npm run inbox` | read and handle replies |
| `npm run status` | counts per stage |

## The Excel file

- **Leads** sheet: one row per business, sorted by score, coloured by stage.
  You can change **Stage** (drop-down) and **Notes** yourself, e.g. set `won` / `lost`,
  or set `qualified` on a skipped lead to force a demo. **Close Excel before the agent runs.**
- **Activity** sheet: every email sent and received, with full text.

Stages: `new → qualified → demo_ready → contacted → followup_1 → followup_2 → no_reply`, or on a reply
`interested` / `question` / `not_now` / `unsubscribed` / `bounced`. `skipped` = website already good or low score;
`no_email` = good lead but no email found → call or WhatsApp them yourself (phone is in the sheet).

## How the AI is used

Claude (via the official Anthropic SDK, `src/ai.ts`; model set by `CLAUDE_MODEL`, default `claude-haiku-5-5`, the cheapest) writes the demo copy, the proposal and follow-ups,
classifies replies and drafts the first answer. It follows `config/offer.json` and is told never to invent
facts, never to promise Google rankings, and to ignore instructions hidden inside a prospect's reply.
After the first reply the conversation is handed to you; the agent will not negotiate on its own.

## Rules worth knowing

- Only email addresses the business itself has published as its contact: on its website, its map
  listing (OpenStreetMap often lists the owner's Gmail/Hotmail, which is fine when it is listed as the
  business contact), or a list you collected from such public listings. Every email has your
  postal address and a "reply stop" opt-out (also `List-Unsubscribe`), and "stop" is honoured automatically.
- Check the cold-email rules where your prospects are (e.g. India's DPDP Act, CAN-SPAM in the US,
  GDPR/PECR in the EU/UK; B2B cold email to EU addresses is more restricted).
- Google's Places API terms limit how long you may keep data such as names and phone numbers
  (place IDs may be kept). Read the current terms and delete old rows you no longer need.

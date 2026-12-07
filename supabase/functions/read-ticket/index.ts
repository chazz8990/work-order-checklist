// Reads a blacked-out work-order photo. The image is not logged or stored.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const WINDOW_MS = 60 * 60 * 1000;
const LIMIT = 30;
const hits = new Map<string, number[]>();

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

// Gemini only transcribes. Hours are computed on the phone from the raw
// article strings (logic.js laborFromSections), never from a number Gemini states.
const PROMPT = [
  "You read one page of a Firestone retail work order and transcribe its job lines exactly as printed. You do not compute or return hours.",
  "The customer name, address, phone, email, shop address, VIN, license plate, and mileage are blacked out. Never invent or return any of those. vehicle is only the year, make, model, and trim, such as 2019 Kia Sportage EX.",
  "METHOD, in order:",
  "1. Find the Description / Customer Request table header row (Description, Article Number, T#, Qty, Part, Labor, Ext). Ignore everything above it: the store line and store phone, store#, REG#, customer details, vehicle details, VIN, mileage. Stop at the shop supplies footnote \"[1] - This charge represents...\", or at OE, PSI, Torque, Pay Type, Parts Return, or Flat rate lines, and at page footers such as the form name or Page X of Y.",
  "2. Inside that table, each job starts at a bold, all-caps section header, such as ALIGNMENTS, OIL CHANGE, or COMPLETE VEHICLE INSPECTION. The lines under it belong to it until the next bold header. header is that bold header text exactly as printed, without its dollar total.",
  "3. In the Article Number column, on that job's own lines, find the labor article: 9 digits starting with 0 or 1, longer than the 7-digit part numbers. Its hours are its first two digits divided by 10 (037003355 = 0.3, 187042455 = 1.8, 127004578 = 1.2, 087022837 = 0.8, 057028789 = 0.5, 077006635 = 0.7), but do not return hours. An article starting with 00 means no labor, so skip that line (discounts, no-charge rotation, battery check, TPMS or pressure check). Qty, Labor $, Ext $, Job Total, quarts, phone numbers, ZIP+4, dates, and 7-digit part numbers are NEVER hours and NEVER a labor article.",
  "4. WO REVISION format (7-digit articles plus an FRH Hours column): frh is the FRH Hours printed on a labor line marked TS, such as 35TS or 75TS. Lines marked TN are parts and have empty frh. ORDER NOTES, suggested services, and codes go in their own section with header ORDER NOTES. Never use the FRH format when 9-digit articles are present on the page.",
  "5. Return each job section with its exact header text and, on each line, the exact article digits as printed. Copy every digit including leading zeros. Do not pad, shorten, fix, or join numbers. If a digit of an article is unreadable, put ? in its place instead of guessing.",
  "The T# column and the tech number are not a filter. Read every line no matter which tech number is printed.",
  "lines are every printed line under the header, in paper order: labor lines, parts, fees, discounts, N/C lines, and notes. A part line never starts a new section. text is the description as printed, without dollar amounts. id is the ID or T# column as printed, such as 35, 35TS, or 35TN, else empty.",
  "Never add a line or section that is not printed. Do not add Courtesy check, CVI, or any other default job. Do not make a job from a tire size, PSI, Torque, or OE line.",
  "articles is every article number printed in the Article Number column of the table, in paper order, including parts and lines that start with 00.",
  "Read the table all the way down to the footnote. A ticket often has many sections.",
  "pageInfo is the printed page number and page count, such as Page 1 of 2. Use null when they are not visible.",
  "VERIFIED EXAMPLES:",
  "A 2025 Subaru Crosstrek page gives Oil change 0.3, Spark plugs 1.8 (187042455), Coolant flush 0.8 (087003302), CVT fluid exchange 0.8 (087003251), Front diff service 0.7, Rear diff service 0.7 (077006635), Brake fluid exchange 0.7 (077086967), Vehicle inspection 0.5 (057028789), total 6.3.",
  "A 2021 Kia Telluride page with 7-digit part lines, quarts, and discounts gives Oil change 0.3 (037003355), Tire rotation w/ lifetime balance recheck 0.5 (057072354), Alignments 0.8 (087022837), Vehicle inspection 0.5 (057028789), total 2.1.",
  "A 2016 Ford F-150 page gives Complete vehicle inspection 0.5 only (057028789).",
  "A 2010 Toyota Corolla page with one bold header ALIGNMENTS and the line LIFETIME WHEEL ALIGNMENT RECHECK 087022837 gives Alignment recheck 0.8 only. The store ZIP+4 and store phone at the top, and the OE tire size, PSI, and Torque lines at the bottom, are not jobs.",
  'Return JSON only: {"vehicle":"","articles":[""],"sections":[{"header":"","lines":[{"text":"","article":"","id":"","frh":""}]}],"pageInfo":{"page":null,"pages":null}}'
].join(" ");

const CHECK = [
  "Self-check. Read the same page again.",
  "The first read left out lines whose article numbers are listed below. Put each one on its own line under the bold section header it is printed under.",
  "Copy article numbers exactly as printed. Do not compute hours. Do not use Qty or dollar columns.",
  "Keep paper order and include every section and line already found.",
  "Return the same JSON shape."
].join(" ");

type Line = { text: string; article: string; id: string; frh: string };
type Section = { header: string; lines: Line[] };
type Reading = { vehicle?: unknown; articles?: unknown; sections?: unknown; pageInfo?: unknown };

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: cors });
}

function userId(req: Request): string {
  const header = req.headers.get("Authorization") || "";
  const token = header.replace(/^Bearer\s+/i, "");
  const part = token.split(".")[1] || "";
  try {
    const padded = part.replace(/-/g, "+").replace(/_/g, "/");
    const parsed = JSON.parse(atob(padded));
    return String(parsed.sub || "");
  } catch (_error) {
    return "";
  }
}

function limited(id: string): boolean {
  const now = Date.now();
  const recent = (hits.get(id) || []).filter((stamp) => now - stamp < WINDOW_MS);
  if (recent.length >= LIMIT) {
    hits.set(id, recent);
    return true;
  }
  recent.push(now);
  hits.set(id, recent);
  return false;
}

function cleanVehicle(value: string): string {
  return String(value || "")
    .replace(/\b[A-HJ-NPR-Z0-9]{17}\b/g, "")
    .replace(/\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b/g, "")
    .replace(/\S+@\S+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

function scrub(value: unknown, max: number): string {
  return String(value == null ? "" : value)
    .replace(/\b[A-HJ-NPR-Z0-9]{17}\b/g, "")
    .replace(/\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b/g, "")
    .replace(/\S+@\S+/g, "")
    .replace(/\$?\d+\.\d{2}\b/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function cleanSections(value: unknown): Section[] {
  const rows = Array.isArray(value) ? value.slice(0, 40) : [];
  const sections: Section[] = [];
  rows.forEach((row) => {
    const item = row && typeof row === "object" ? row as { header?: unknown; lines?: unknown } : {};
    const header = scrub(item.header, 120);
    if (!header) return;
    const lines = (Array.isArray(item.lines) ? item.lines.slice(0, 40) : []).map((entry) => {
      const line = entry && typeof entry === "object" ? entry as { text?: unknown; article?: unknown; id?: unknown; frh?: unknown } : {};
      return {
        text: scrub(line.text, 120),
        article: String(line.article == null ? "" : line.article).replace(/[^0-9A-Za-z?]/g, "").slice(0, 16),
        id: String(line.id == null ? "" : line.id).replace(/[^0-9A-Za-z]/g, "").slice(0, 8),
        frh: String(line.frh == null ? "" : line.frh).replace(/[^0-9.]/g, "").slice(0, 6)
      };
    });
    sections.push({ header, lines });
  });
  return sections;
}

function sectionArticles(sections: Section[]): Set<string> {
  const found = new Set<string>();
  sections.forEach((section) => section.lines.forEach((line) => {
    if (line.article) found.add(line.article);
  }));
  return found;
}

function articleList(value: unknown): string[] {
  const rows = Array.isArray(value) ? value : [];
  const found: string[] = [];
  rows.forEach((item) => {
    const digits = String(item || "").replace(/\D/g, "");
    if (!/^\d{7}$/.test(digits) && !/^\d{9}$/.test(digits)) return;
    if (!found.includes(digits)) found.push(digits);
  });
  return found;
}

function missingLabor(articles: string[], sections: Section[]): string[] {
  const have = sectionArticles(sections);
  return articles.filter((article) => /^\d{9}$/.test(article) && !article.startsWith("00") && !have.has(article));
}

function pageInfo(value: unknown): { page: number | null; pages: number | null } {
  const info = value && typeof value === "object" ? value as { page?: unknown; pages?: unknown } : {};
  const page = Number(info.page);
  const pages = Number(info.pages);
  return {
    page: Number.isInteger(page) && page > 0 ? page : null,
    pages: Number.isInteger(pages) && pages > 0 ? pages : null
  };
}

function readModelText(payload: { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> }): string {
  const parts = payload && payload.candidates && payload.candidates[0] && payload.candidates[0].content
    ? payload.candidates[0].content.parts
    : [];
  return (parts || []).map((part) => part && part.text || "").join("");
}

function parseModelJson(text: string): Reading | null {
  try {
    return JSON.parse(text.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim());
  } catch (_error) {
    return null;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json(405, { error: "method" });
  const id = userId(req);
  if (!id) return json(401, { error: "unauthorized" });
  if (limited(id)) return json(429, { error: "rate_limit" });
  const key = String(Deno.env.get("VISION_API_KEY") || "").trim();
  if (!key) return json(503, { error: "vision_unconfigured" });

  let image = "";
  try {
    const body = await req.json();
    image = String(body && body.image || "");
  } catch (_error) {
    return json(400, { error: "bad_request" });
  }
  if (!image || image.length > 6000000) return json(413, { error: "image_size" });

  // Strongest vision model first. If it errors, is not available to this key,
  // or is slow, fall back to the fast model.
  const MODELS = [
    { name: "gemini-3.1-pro-preview", timeoutMs: 25000, thinking: false },
    { name: "gemini-3.5-flash-lite", timeoutMs: 20000, thinking: true }
  ];
  let modelIndex = 0;
  async function askModel(model: { name: string; timeoutMs: number; thinking: boolean }, text: string): Promise<Reading | null> {
    const endpoint = "https://generativelanguage.googleapis.com/v1beta/models/" + model.name + ":generateContent?key=" + encodeURIComponent(key);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), model.timeoutMs);
    let response: Response;
    try {
      response = await fetch(endpoint, {
        signal: controller.signal,
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{
            role: "user",
            parts: [
              { text: text },
              { inlineData: { mimeType: "image/jpeg", data: image } }
            ]
          }],
          generationConfig: model.thinking
            ? { responseMimeType: "application/json", thinkingConfig: { thinkingLevel: "MINIMAL" } }
            : { responseMimeType: "application/json" }
        })
      });
    } catch (_error) {
      return null;
    } finally {
      clearTimeout(timer);
    }
    if (!response.ok) return null;
    try {
      const payload = await response.json();
      return parseModelJson(readModelText(payload));
    } catch (_error) {
      return null;
    }
  }

  async function ask(text: string): Promise<Reading | null> {
    for (let i = modelIndex; i < MODELS.length; i += 1) {
      const result = await askModel(MODELS[i], text);
      if (result) {
        modelIndex = i;
        return result;
      }
    }
    return null;
  }

  let parsed = await ask(PROMPT);
  if (!parsed) parsed = await ask(PROMPT);
  if (!parsed) return json(502, { error: "vision_failed" });

  let sections = cleanSections(parsed.sections);
  const articles = articleList(parsed.articles);
  const missing = missingLabor(articles, sections);
  if (missing.length) {
    const again = await ask(CHECK + " Missing articles: " + missing.join(", ") + ".");
    const recovered = again ? cleanSections(again.sections) : [];
    if (recovered.length && missingLabor(articles, recovered).length < missing.length) {
      sections = recovered;
      if (again && again.vehicle) parsed.vehicle = again.vehicle;
      if (again && again.pageInfo) parsed.pageInfo = again.pageInfo;
    }
  }

  // jobs stays empty: hours are computed only from these raw lines on the phone.
  return json(200, {
    vehicle: cleanVehicle(String(parsed.vehicle || "")),
    sections: sections,
    jobs: [],
    pageInfo: pageInfo(parsed.pageInfo)
  });
});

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
  "You read one page of a Firestone retail work order and transcribe its lines. You do not compute hours.",
  "The customer name, address, phone, email, shop address, VIN, license plate, and mileage are blacked out.",
  "Never invent or return any of those. vehicle is only the year, make, model, and trim, such as 2019 Kia Sportage EX.",
  "The T# column, the tech number, and an ID such as 35TS, 75TS, 35TN, or 75 are not a filter. Ignore them when deciding what to read. Read every line no matter which tech number is printed.",
  "sections are the bold uppercase section headers in paper order, such as FULL SYNTHETIC (NON-DEXOS) OIL CHANGE, ALIGNMENTS, or VEHICLE INSPECTION. header is that bold header text exactly as printed, without its dollar total.",
  "Only bold section headers printed below the Description / Article Number table header row are sections. Never make a section or a line from the store address or phone at the top, the customer or vehicle details, the table header row, the shop supplies footnote, OE, PSI, Torque, Pay Type, the flat rate note, a web address, the form name, or the page footer.",
  "article is only a number printed in the Article Number column. A phone number, a date such as 04.17.2026, a tire size, PSI, Torque, or a price is never an article. Leave article empty for those.",
  "lines are every printed line under that header, in paper order, until the next bold header: labor lines, parts, fees, discounts, N/C lines, and notes. A part line never starts a new section.",
  "For each line: text is the description as printed, without dollar amounts. article is the Article Number exactly as printed, digits only, with every digit including leading zeros, and an empty string when the line has none. Do not pad, shorten, or fix an article. If a digit is unreadable, put ? in its place.",
  "Labor articles look like 037003355, 067015016, 127004578, 017046930, or 187042455 (9 digits). Parts are often 7 digits, such as 7034628. Copy whichever is printed.",
  "id is the ID or T# column as printed, such as 35, 35TS, 75TS, or 35TN, else an empty string.",
  "frh is the FRH Hours column value as printed on a WO REVISION page, for example 7024546 35TS 1.5 has frh 1.5. Use an empty string when the page has no FRH Hours column or the line has no FRH value.",
  "Never copy the Qty column, the Part, Labor, or Ext dollar columns, or quart amounts such as 1.9 QTS into article or frh.",
  "Never add a line or section that is not printed. Do not add Courtesy check, CVI, or any other default job.",
  "ORDER NOTES, suggested services, and codes go in their own section with header ORDER NOTES.",
  "articles is every article number printed on the page, in paper order, including parts and lines that start with 00.",
  "Read the page all the way to the bottom. A ticket often has many sections. Do not stop after the first ones.",
  "pageInfo is the printed page number and page count, such as Page 1 of 2. Use null when they are not visible.",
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

  const endpoint = "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=" + encodeURIComponent(key);
  async function ask(text: string): Promise<Reading | null> {
    let response: Response;
    try {
      response = await fetch(endpoint, {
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
          generationConfig: {
            responseMimeType: "application/json",
            thinkingConfig: { thinkingLevel: "MINIMAL" }
          }
        })
      });
    } catch (_error) {
      return null;
    }
    if (!response.ok) return null;
    try {
      const payload = await response.json();
      return parseModelJson(readModelText(payload));
    } catch (_error) {
      return null;
    }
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

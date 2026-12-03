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

const PROMPT = [
  "You read one page of a Firestone retail work order.",
  "The customer name, address, phone, email, shop address, VIN, license plate, and mileage are blacked out.",
  "Never invent or return any of those. vehicle is only the year, make, model, and trim, such as 2019 Kia Sportage EX.",
  "The T# column, the tech number, and an ID such as 35TS, 75TS, 35TN, or 75 are not a filter. Ignore them. Read every labor line no matter which tech number is printed.",
  "There are two labor formats. Use the one printed on the page.",
  "Format A: a labor article is 9 digits whose first two digits are not 00. Hours are those two digits divided by 10. 037008190 is 0.3, 067015016 is 0.6, 127004578 is 1.2, 017046930 is 0.1, and 187042455 is 1.8. Set frh to that same number. An article starting with 00 is not labor.",
  "Format B, WO REVISION: article numbers are 7 digits. Hours are printed in the FRH Hours column, after the ID such as 35TS or 75TS and before Qty. Sum the FRH Hours on the labor lines under one bold section header. Example: 7024546 35TS 1.5 means article 7024546 and frh 1.5. 75TS is labor the same way.",
  "TS after a tech number marks a labor line. TN marks a part and has no hours. A line with no labor article and no FRH Hours, including N/C, a discount, a fee, or a part, is not labor.",
  "Never use the Qty column, the Part dollar column, the Labor dollar column, or the tech number as hours. Never invent a fluid quantity.",
  "Never add a job that is not printed. Do not add Courtesy check, CVI, or any other default job. If the page has no labor lines, return an empty jobs array.",
  "ORDER NOTES, suggested services, and codes are not jobs.",
  "The job name comes from the bold section header or from the labor line. Keep a specific line name such as TPMS valve service kit labor, Tire installation, or Standard wheel alignment. Use these names when they match: Diagnostic service (engine analysis) for computerized engine analysis, Courtesy check, Engine sensors for an oil-pressure sender or switch, Belts for a drive belt, Battery replacement, Dexos oil change for a premium or dexos oil change, Tire rotation w/ lifetime balance recheck, Alignment recheck, Alignment check, Alignment, Tire rotation, CVI, Car care package w/ rotate.",
  "hours and frh must be the same number, taken only from the 9-digit article prefix or from the FRH Hours column. If you cannot see that number, omit the job.",
  "articles is every article number printed on the page, in paper order, including parts and lines that start with 00. Every 9-digit article whose first two digits are not 00 must also appear as its own job. Do not skip one because the line above it was read.",
  "Read the page all the way to the bottom. A ticket often has many sections. Do not stop after the first jobs.",
  "Keep the jobs in paper order, top to bottom.",
  "pageInfo is the printed page number and page count, such as Page 1 of 2. Use null when they are not visible.",
  'Return JSON only: {"vehicle":"","articles":[""],"jobs":[{"name":"","hours":0,"frh":0,"article":""}],"pageInfo":{"page":null,"pages":null}}'
].join(" ");

const CHECK = [
  "Self-check. Read the same page again.",
  "The first read missed labor articles. Each missing article below is its own job.",
  "For a 9-digit article that does not start with 00, hours are the first two digits divided by 10.",
  "For a 7-digit WO REVISION article, hours are the FRH Hours number on that line, and only when the line is labor (TS), not a part (TN).",
  "Do not use Qty or dollar columns as hours. Do not drop a labor article. Keep paper order and include the jobs already found.",
  "Return the same JSON shape, with every labor article present in jobs."
].join(" ");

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

function mapName(name: string): string {
  const upper = name.toUpperCase();
  if (/COMPUTERIZED\s+ENGINE\s+ANALYSIS|\bENGINE\s+ANALYSIS\b|DIAGNOSTIC\s+SERVICE/.test(upper)) return "Diagnostic service (engine analysis)";
  if (/OIL\s+PRESSURE|SENDER\s+OR\s+SWITCH|\bENGINE\s+SENSORS\b/.test(upper)) return "Engine sensors";
  if (/\bDRIVE\s+BELT\b|\bBELTS\b/.test(upper)) return "Belts";
  if (/BATTERY\s+REPLACEMENT|(?:\bREMOVE\b|\bREPLACE\b)[\s\S]{0,40}\bBATTERY\b/.test(upper)) return "Battery replacement";
  if (!/NON[-\s]*DEXOS/.test(upper) && (/DEXOS/.test(upper) || /PREMIUM\s+OIL\s+CHANGE/.test(upper))) return "Dexos oil change";
  if (/STANDARD\s+WHEEL\s+ALIGNMENT/.test(upper) && !/RECHECK|\bCHECK\b|\bCHK\b/.test(upper)) return "Standard wheel alignment";
  if (/\bTIRE\s+INSTALLATION\b/.test(upper) && !/LOW\s*PROFILE/.test(upper)) return "Tire installation";
  if (/\bTPMS\b/.test(upper) && /\bLABOR\b/.test(upper) && /VALVE|SERVICE\s+KIT/.test(upper)) return "TPMS valve service kit labor";
  if (/ALIGN/.test(upper) && /RECHECK/.test(upper)) return "Alignment recheck";
  if (/ALIGN/.test(upper) && /\b(?:CHECK|CHK)\b/.test(upper)) return "Alignment check";
  if (/ALIGN/.test(upper)) return "Alignment";
  if (/LIFETIME/.test(upper) && /ROTAT/.test(upper) && /BALANCE/.test(upper)) return "Tire rotation w/ lifetime balance recheck";
  if (/ROTAT/.test(upper) && /BALANCE/.test(upper)) return "Tire rotation w/ balance";
  if (/ROTAT/.test(upper)) return "Tire rotation";
  if (/\bCVI\b/.test(upper) || /COMPLETE\s+VEHICLE\s+INSPECTION/.test(upper)) return "CVI";
  if (/CAR\s+CARE/.test(upper)) return "Car care package w/ rotate";
  if (/COURTESY/.test(upper)) return "Courtesy check";
  return name;
}

function jobHours(job: { hours?: unknown; frh?: unknown }, article: string): number | null {
  const rawHours = job.hours;
  const numeric = typeof rawHours === "number" ? rawHours : Number(String(rawHours == null ? "" : rawHours).replace(/[^0-9.]/g, ""));
  const rawFrh = job.frh;
  const frh = typeof rawFrh === "number" ? rawFrh : Number(String(rawFrh == null ? "" : rawFrh).replace(/[^0-9.]/g, ""));
  if (/^\d{9}$/.test(article) && !article.startsWith("00")) {
    const expected = Number(article.slice(0, 2)) / 10;
    if (!(expected > 0)) return null;
    return expected;
  }
  if (/^\d{7}$/.test(article)) {
    if (!Number.isFinite(frh) || frh <= 0 || frh > 6) return null;
    if (Number.isFinite(numeric) && numeric > 0 && Math.abs(numeric - frh) > 0.05) return null;
    return frh;
  }
  return null;
}

function validateJobs(list: unknown): Array<{ name: string; hours: number; frh: number; article: string }> {
  const jobs: Array<{ name: string; hours: number; frh: number; article: string }> = [];
  const rows = Array.isArray(list) ? list : [];
  rows.forEach((row) => {
    const job = row && typeof row === "object" ? row as { name?: unknown; hours?: unknown; frh?: unknown; article?: unknown } : {};
    const article = String(job.article || "").replace(/\D/g, "");
    const hours = jobHours(job, article);
    if (hours == null) return;
    const name = mapName(String(job.name || "").trim().replace(/\s+/g, " "));
    if (!name) return;
    if (jobs.some((item) => item.article === article && item.name === name)) return;
    jobs.push({ name, hours, frh: hours, article });
  });
  return jobs;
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

function missingLabor(articles: string[], jobs: Array<{ article: string }>): string[] {
  const have = new Set(jobs.map((job) => job.article));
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

function parseModelJson(text: string): { vehicle?: unknown; articles?: unknown; jobs?: unknown; pageInfo?: unknown } | null {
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
  async function ask(text: string): Promise<{ vehicle?: unknown; articles?: unknown; jobs?: unknown; pageInfo?: unknown } | null> {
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

  let jobs = validateJobs(parsed.jobs);
  const articles = articleList(parsed.articles);
  const missing = missingLabor(articles, jobs);
  if (missing.length) {
    const again = await ask(CHECK + " Missing labor articles: " + missing.join(", ") + ".");
    const recovered = again ? validateJobs(again.jobs) : [];
    if (recovered.length) {
      const have = new Set(jobs.map((job) => job.article));
      recovered.forEach((job) => {
        if (have.has(job.article)) return;
        jobs.push(job);
        have.add(job.article);
      });
      if (again && again.vehicle) parsed.vehicle = again.vehicle;
      if (again && again.pageInfo) parsed.pageInfo = again.pageInfo;
    }
  }

  return json(200, {
    vehicle: cleanVehicle(String(parsed.vehicle || "")),
    jobs: jobs,
    pageInfo: pageInfo(parsed.pageInfo)
  });
});

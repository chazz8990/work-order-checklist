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
  "Never invent or return any of those. vehicle is only the year, make, model, and trim.",
  "Labor rules:",
  "A labor article is 9 digits, starts with 0, and does not start with 00. Hours are the first two digits divided by 10. 087022837 is 0.8. 057028789 is 0.5.",
  "An article starting with 00 is not labor. Omit it.",
  "A 7-digit number is a part. Omit it.",
  "Ignore the Qty column and every dollar column. Never use a price or a quantity as hours.",
  "N/C still counts when the article is a labor article. Set hours from the article digits.",
  "The job name comes from the bold ALL-CAPS header plus the description under it.",
  "Use these names when the header and description match: Alignment recheck (0.8), Alignment check (0.6, or Alignment at 1.2 when it was sold), Alignment (1.2), Tire rotation (0.4), CVI (0.5), Car care package w/ rotate (0.5), Courtesy check (0.1).",
  "On a WO Revision page, add the FRH hours for each job. The article's first two digits must equal that sum in tenths.",
  "Omit a line you cannot tie to a labor article.",
  "pageInfo is the printed page number and page count. Use null when they are not visible.",
  'Return JSON only: {"vehicle":"","jobs":[{"name":"","hours":0,"article":""}],"pageInfo":{"page":null,"pages":null}}'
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
  if (/ALIGN/.test(upper) && /RECHECK/.test(upper)) return "Alignment recheck";
  if (/ALIGN/.test(upper) && /\b(?:CHECK|CHK)\b/.test(upper)) return "Alignment check";
  if (/ALIGN/.test(upper)) return "Alignment";
  if (/ROTAT/.test(upper)) return "Tire rotation";
  if (/\bCVI\b/.test(upper) || /COMPLETE\s+VEHICLE\s+INSPECTION/.test(upper)) return "CVI";
  if (/CAR\s+CARE/.test(upper)) return "Car care package w/ rotate";
  if (/COURTESY/.test(upper)) return "Courtesy check";
  return name;
}

function validateJobs(list: unknown): Array<{ name: string; hours: number; article: string }> {
  const jobs: Array<{ name: string; hours: number; article: string }> = [];
  const rows = Array.isArray(list) ? list : [];
  rows.forEach((row) => {
    const job = row && typeof row === "object" ? row as { name?: unknown; hours?: unknown; article?: unknown } : {};
    const article = String(job.article || "").replace(/\D/g, "");
    if (!/^0\d{8}$/.test(article) || article.startsWith("00")) return;
    const hours = Number(article.slice(0, 2)) / 10;
    const raw = job.hours;
    const numeric = typeof raw === "number" ? raw : Number(String(raw == null ? "" : raw).replace(/[^0-9.]/g, ""));
    if (Number.isFinite(numeric) && numeric > 0 && Math.abs(numeric - hours) > 0.05) return;
    const name = mapName(String(job.name || "").trim().replace(/\s+/g, " "));
    if (!name) return;
    if (jobs.some((item) => item.article === article && item.name === name)) return;
    jobs.push({ name, hours, article });
  });
  return jobs;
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
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{
          role: "user",
          parts: [
            { text: PROMPT },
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
    return json(502, { error: "vision_failed" });
  }
  if (!response.ok) return json(502, { error: "vision_failed" });

  let text = "";
  try {
    const payload = await response.json();
    const parts = payload && payload.candidates && payload.candidates[0] && payload.candidates[0].content
      ? payload.candidates[0].content.parts
      : [];
    text = (parts || []).map((part: { text?: string }) => part && part.text || "").join("");
  } catch (_error) {
    return json(502, { error: "vision_failed" });
  }

  let parsed: { vehicle?: unknown; jobs?: unknown; pageInfo?: unknown };
  try {
    parsed = JSON.parse(text.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim());
  } catch (_error) {
    return json(502, { error: "vision_failed" });
  }

  return json(200, {
    vehicle: cleanVehicle(String(parsed.vehicle || "")),
    jobs: validateJobs(parsed.jobs),
    pageInfo: pageInfo(parsed.pageInfo)
  });
});

// Pay weeks, hour totals, and ticket link ids.
// A ticket date is a calendar day (YYYY-MM-DD) in America/Chicago.
// Date-only strings are never passed to Date.parse: that treats them as
// UTC midnight and shifts the day backward in US time zones.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  root.ChecklistLogic = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const CHICAGO = "America/Chicago";
  const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const WEEKDAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const MONTHS = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];
  const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function parseCivilDate(iso) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const utc = new Date(Date.UTC(year, month - 1, day));
    if (utc.getUTCFullYear() !== year || utc.getUTCMonth() !== month - 1 || utc.getUTCDate() !== day) {
      return null;
    }
    return { year, month, day, weekday: utc.getUTCDay() };
  }

  function isoFromUTC(date) {
    const year = date.getUTCFullYear();
    const month = String(date.getUTCMonth() + 1).padStart(2, "0");
    const day = String(date.getUTCDate()).padStart(2, "0");
    return year + "-" + month + "-" + day;
  }

  function addDays(iso, days) {
    const parsed = parseCivilDate(iso);
    if (!parsed) throw new Error("Invalid date");
    return isoFromUTC(new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day + days)));
  }

  function chicagoParts(instant) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: CHICAGO,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    }).formatToParts(instant);
    const value = (type) => parts.find((part) => part.type === type).value;
    return {
      date: value("year") + "-" + value("month") + "-" + value("day"),
      hour: Number(value("hour")),
      minute: Number(value("minute"))
    };
  }

  function chicagoDate(instant) {
    return chicagoParts(instant).date;
  }

  // Noon on a calendar day in America/Chicago, as a UTC instant.
  // Noon is outside the daylight-saving jump, so the day does not shift.
  function chicagoNoon(iso) {
    const parsed = parseCivilDate(iso);
    if (!parsed) throw new Error("Enter a valid date.");
    const start = Date.UTC(parsed.year, parsed.month - 1, parsed.day, 16);
    for (let t = start; t <= start + 4 * 3600 * 1000; t += 60 * 1000) {
      const instant = new Date(t);
      const parts = chicagoParts(instant);
      if (parts.date === iso && parts.hour === 12 && parts.minute === 0) {
        return instant.toISOString();
      }
    }
    throw new Error("Could not place noon in Chicago.");
  }

  function isFutureCivilDate(iso, now) {
    if (!parseCivilDate(iso)) throw new Error("Enter a valid date.");
    return iso > chicagoDate(now || new Date());
  }

  function formatShortDate(iso) {
    const date = parseCivilDate(iso);
    if (!date) throw new Error("Invalid date");
    return MONTHS_SHORT[date.month - 1] + " " + date.day + ", " + date.year;
  }

  function formatLongDate(iso) {
    const date = parseCivilDate(iso);
    if (!date) throw new Error("Invalid date");
    return WEEKDAYS[date.weekday] + ", " + MONTHS[date.month - 1] + " " + date.day + ", " + date.year;
  }

  function formatDayHeading(iso) {
    const date = parseCivilDate(iso);
    if (!date) throw new Error("Invalid date");
    return WEEKDAYS_SHORT[date.weekday] + ", " + MONTHS_SHORT[date.month - 1] + " " + date.day;
  }

  // Sunday that opens the pay week containing this calendar date.
  function payWeekSunday(iso) {
    const date = parseCivilDate(iso);
    if (!date) throw new Error("Invalid date");
    return addDays(iso, -date.weekday);
  }

  // Label the week by its Monday and Saturday. A Sunday ticket still
  // belongs to the week that starts that Sunday.
  function formatPayWeekLabel(sundayIso) {
    const monday = parseCivilDate(addDays(sundayIso, 1));
    const saturday = parseCivilDate(addDays(sundayIso, 6));
    const start = MONTHS_SHORT[monday.month - 1] + " " + monday.day;
    const endMonth = MONTHS_SHORT[saturday.month - 1];
    if (monday.year !== saturday.year) {
      return "Week of " + start + ", " + monday.year + " \u2013 " + endMonth + " " + saturday.day + ", " + saturday.year;
    }
    const end = monday.month === saturday.month ? String(saturday.day) : endMonth + " " + saturday.day;
    return "Week of " + start + " \u2013 " + end + ", " + saturday.year;
  }

  function toTenths(value) {
    if (typeof value === "number") {
      if (!Number.isFinite(value)) throw new Error("Invalid hours");
      return Math.round(value * 10);
    }
    const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(value).trim());
    if (!match) throw new Error("Invalid hours");
    const sign = match[1] === "-" ? -1 : 1;
    const whole = Number(match[2]);
    const frac = match[3] || "";
    let tenths = whole * 10 + Number(frac[0] || "0");
    if (Number(frac[1] || "0") >= 5) tenths += 1;
    return sign * tenths;
  }

  function formatHours(tenths) {
    const sign = tenths < 0 ? "-" : "";
    const abs = Math.abs(tenths);
    return sign + Math.floor(abs / 10) + "." + (abs % 10);
  }

  function jobTenths(job) {
    if (job && Number.isInteger(job.tenths)) return job.tenths;
    return toTenths(job.hours);
  }

  function ticketTenths(ticket) {
    return ticket.jobs.reduce((sum, job) => sum + jobTenths(job), 0);
  }

  function doneTenths(ticket) {
    return ticket.jobs.reduce((sum, job) => sum + (job.checked ? jobTenths(job) : 0), 0);
  }

  function progressLabel(ticket) {
    const done = ticket.jobs.filter((job) => job.checked).length;
    return done + " of " + ticket.jobs.length + " checked";
  }

  function cleanText(value) {
    return String(value || "").trim().replace(/\s+/g, " ");
  }

  function slugifyVehicle(vehicle) {
    return cleanText(vehicle)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  }

  function ticketId(date, vehicle) {
    if (!parseCivilDate(date)) throw new Error("Enter a valid date.");
    const slug = slugifyVehicle(vehicle);
    if (!slug) throw new Error("Enter a vehicle.");
    return date + "-" + slug;
  }

  function payWeekForInstant(instant) {
    const date = instant instanceof Date ? instant : new Date(instant);
    if (Number.isNaN(date.getTime())) return null;
    const day = chicagoDate(date);
    const sunday = payWeekSunday(day);
    return { date: day, sunday, label: formatPayWeekLabel(sunday) };
  }

  function creditOf(ticket) {
    if (ticket && ticket.rtiAt) {
      const week = payWeekForInstant(ticket.rtiAt);
      if (!week) return null;
      return { kind: "rti", at: ticket.rtiAt, week };
    }
    if (ticket && ticket.completedAt) {
      const week = payWeekForInstant(ticket.completedAt);
      if (!week) return null;
      return { kind: "completed", at: ticket.completedAt, week };
    }
    return null;
  }

  function ticketList(ticket) {
    if (ticket && ticket.rtiAt) return "rti";
    if (ticket && ticket.completedAt) return "completed";
    if (ticket && ticket.pausedAt) return "waiting";
    return "open";
  }

  function statusLabel(ticket) {
    const list = ticketList(ticket);
    if (list === "rti") return "RTI";
    if (list === "completed") return "Completed";
    if (list === "waiting") return "Waiting for pickup";
    return "Open";
  }

  function isTicketOpen(ticket) {
    return ticketList(ticket) === "open";
  }

  function ticketsIn(tickets, list) {
    return (tickets || []).filter((ticket) => ticketList(ticket) === list).slice().sort((a, b) => {
      return b.date.localeCompare(a.date) || a.vehicle.localeCompare(b.vehicle);
    });
  }

  function tenthsIn(tickets, list) {
    return ticketsIn(tickets, list).reduce((sum, ticket) => sum + ticketTenths(ticket), 0);
  }

  function openTenths(tickets) {
    return tenthsIn(tickets, "open");
  }

  function openTickets(tickets) {
    return ticketsIn(tickets, "open");
  }

  function waitingTickets(tickets) {
    return ticketsIn(tickets, "waiting");
  }

  function waitingTenths(tickets) {
    return tenthsIn(tickets, "waiting");
  }

  function paidWeeks(tickets) {
    const bySunday = new Map();
    (tickets || []).forEach((ticket) => {
      const credit = creditOf(ticket);
      if (!credit) return;
      if (!bySunday.has(credit.week.sunday)) {
        bySunday.set(credit.week.sunday, {
          sunday: credit.week.sunday,
          label: credit.week.label,
          completedTenths: 0,
          rtiTenths: 0,
          paidTenths: 0
        });
      }
      const row = bySunday.get(credit.week.sunday);
      const tenths = ticketTenths(ticket);
      row.paidTenths += tenths;
      if (credit.kind === "rti") row.rtiTenths += tenths;
      else row.completedTenths += tenths;
    });
    return [...bySunday.values()].sort((a, b) => b.sunday.localeCompare(a.sunday));
  }

  function groupCreditedByPayWeek(tickets, kind) {
    const bySunday = new Map();
    (tickets || []).forEach((ticket) => {
      const credit = creditOf(ticket);
      if (!credit || credit.kind !== kind) return;
      const week = credit.week;
      if (!bySunday.has(week.sunday)) {
        bySunday.set(week.sunday, {
          sunday: week.sunday,
          label: week.label,
          totalTenths: 0,
          tickets: []
        });
      }
      const bucket = bySunday.get(week.sunday);
      bucket.totalTenths += ticketTenths(ticket);
      bucket.tickets.push(ticket);
    });
    const weeks = [...bySunday.values()];
    weeks.forEach((week) => {
      week.tickets.sort((a, b) => b.date.localeCompare(a.date) || a.vehicle.localeCompare(b.vehicle));
    });
    weeks.sort((a, b) => b.sunday.localeCompare(a.sunday));
    return weeks;
  }

  function groupCompletedByPayWeek(tickets) {
    return groupCreditedByPayWeek(tickets, "completed");
  }

  function groupRtiByPayWeek(tickets) {
    return groupCreditedByPayWeek(tickets, "rti");
  }

  function groupByPayWeek(tickets) {
    const bySunday = new Map();
    for (const ticket of tickets) {
      const sunday = payWeekSunday(ticket.date);
      if (!bySunday.has(sunday)) bySunday.set(sunday, []);
      bySunday.get(sunday).push(ticket);
    }
    const weeks = [];
    for (const [sunday, weekTickets] of bySunday) {
      const byDate = new Map();
      for (const ticket of weekTickets) {
        if (!byDate.has(ticket.date)) byDate.set(ticket.date, []);
        byDate.get(ticket.date).push(ticket);
      }
      const days = [...byDate.entries()]
        .sort((a, b) => b[0].localeCompare(a[0]))
        .map(([date, dayTickets]) => {
          const sorted = dayTickets.slice().sort((a, b) => a.vehicle.localeCompare(b.vehicle));
          return {
            date,
            label: formatDayHeading(date),
            totalTenths: sorted.reduce((sum, ticket) => sum + ticketTenths(ticket), 0),
            tickets: sorted
          };
        });
      weeks.push({
        sunday,
        label: formatPayWeekLabel(sunday),
        totalTenths: days.reduce((sum, day) => sum + day.totalTenths, 0),
        days
      });
    }
    weeks.sort((a, b) => b.sunday.localeCompare(a.sunday));
    return weeks;
  }

  function configProblem(cfg) {
    if (!cfg || typeof cfg !== "object") return "missing";
    const url = String(cfg.SUPABASE_URL || "").trim();
    const key = String(cfg.SUPABASE_ANON_KEY || "").trim();
    if (!url || !key) return "missing";
    if (/YOUR_SUPABASE/i.test(url) || /YOUR_SUPABASE/i.test(key)) return "placeholder";
    if (/service_role/i.test(key)) return "service_role";
    let parsed;
    try {
      parsed = new URL(url);
    } catch (error) {
      return "url";
    }
    const local = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
    if (parsed.protocol === "https:") return null;
    if (parsed.protocol === "http:" && local) return null;
    return "url";
  }

  function isConfigured(cfg) {
    return configProblem(cfg) === null;
  }

  const SITE_URL = "https://chazz8990.github.io/work-order-checklist/";
  const LOW_CONFIDENCE = 75;

  function parseLaborHours(value) {
    const raw = String(value == null ? "" : value).trim().replace(",", ".");
    if (!/^\d{1,2}(\.\d)?$/.test(raw)) {
      throw new Error("Enter hours with one decimal, like 1.2.");
    }
    const tenths = toTenths(raw);
    if (tenths < 0 || tenths > 999) {
      throw new Error("Hours must be between 0 and 99.9.");
    }
    return tenths;
  }

  function pageUrl(href) {
    return new URL(href, SITE_URL);
  }

  // Ticket links are a hash with no auth parameters. Invite links use ?invite=.
  // Supabase session links put access_token, a code, or token_hash in the URL.
  function readAuthCallback(href) {
    let url;
    try {
      url = pageUrl(href);
    } catch (error) {
      return null;
    }
    if (url.searchParams.get("code") || url.searchParams.get("token_hash")) {
      return { type: url.searchParams.get("type") || "", source: "query" };
    }
    const hash = url.hash.replace(/^#/, "");
    if (!hash || hash.indexOf("=") === -1) return null;
    let params;
    try {
      params = new URLSearchParams(hash);
    } catch (error) {
      return null;
    }
    const hasAuth = params.has("access_token") || params.has("error") || params.has("error_description") || params.has("token_hash");
    if (!hasAuth) return null;
    return { type: params.get("type") || "", source: "hash" };
  }

  function needsPasswordSetup(callback, event) {
    if (event === "PASSWORD_RECOVERY") return true;
    if (!callback) return false;
    return callback.type === "invite" || callback.type === "recovery";
  }

  function readInviteCode(href) {
    let url;
    try {
      url = pageUrl(href);
    } catch (error) {
      return "";
    }
    const code = url.searchParams.get("invite") || "";
    if (!/^[A-Za-z0-9_-]{32,128}$/.test(code)) return "";
    return code;
  }

  function createInviteCode() {
    const cryptoApi = globalThis.crypto;
    if (!cryptoApi || typeof cryptoApi.getRandomValues !== "function") {
      throw new Error("Secure random numbers are unavailable.");
    }
    const bytes = new Uint8Array(32);
    cryptoApi.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  function inviteLink(code) {
    return SITE_URL + "?invite=" + code;
  }

  // Which signed-out screen an invite URL should show.
  // A used, missing, or expired code opens sign-in. The status words carry no account details.
  function inviteScreen(code, status, choice) {
    if (!code) return "signin";
    if (choice === "signin") return "signin";
    if (choice === "signup") return "signup";
    if (status === "unknown") return "checking";
    if (status === "open" || status === "unavailable") return "signup";
    return "signin";
  }

  function titleCaseWords(value) {
    return cleanText(value).split(" ").filter(Boolean).map((word) => {
      if (word.toUpperCase() === "CVT") return "CVT";
      const lower = word.toLowerCase();
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    }).join(" ");
  }

  function foldToken(token) {
    const lower = String(token || "").toLowerCase();
    if (!/[a-z]/.test(lower)) return lower;
    return lower.replace(/0/g, "o").replace(/1/g, "l").replace(/5/g, "s").replace(/[^a-z]/g, "");
  }

  function foldOcr(text) {
    return String(text || "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean)
      .map(foldToken)
      .filter(Boolean)
      .join(" ");
  }

  function editDistance(left, right) {
    const a = String(left);
    const b = String(right);
    const rows = Array.from({ length: a.length + 1 }, function () { return []; });
    for (let i = 0; i <= a.length; i += 1) rows[i][0] = i;
    for (let j = 0; j <= b.length; j += 1) rows[0][j] = j;
    for (let i = 1; i <= a.length; i += 1) {
      for (let j = 1; j <= b.length; j += 1) {
        const cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
        rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + cost);
      }
    }
    return rows[a.length][b.length];
  }

  function tokenAllowance(word) {
    if (word.length <= 3) return 0;
    if (word.length <= 6) return 1;
    return 2;
  }

  function phraseInTokens(tokens, phrase) {
    const words = foldOcr(phrase).split(" ").filter(Boolean);
    if (!words.length || tokens.length < words.length) return false;
    for (let start = 0; start <= tokens.length - words.length; start += 1) {
      let ok = true;
      for (let i = 0; i < words.length; i += 1) {
        if (editDistance(tokens[start + i], words[i]) > tokenAllowance(words[i])) {
          ok = false;
          break;
        }
      }
      if (ok) return true;
    }
    return false;
  }

  const JOB_RULES = [
    { name: "Brake fluid exchange", phrases: ["brake fluid"] },
    { name: "Brakes", phrases: ["brake pad", "brake rotor", "pads and rotors", "rotors", "brake job"] },
    { name: "Oil change", phrases: ["oil change", "oil", "lof"] },
    { name: "Spark plugs", phrases: ["spark plug", "spark plugs"] },
    { name: "Coolant flush", phrases: ["coolant", "antifreeze"] },
    { name: "Transmission/CVT fluid exchange", phrases: ["cvt", "transmission"] },
    { name: "Front diff service", phrases: ["front diff", "front differential"] },
    { name: "Rear diff service", phrases: ["rear diff", "rear differential"] },
    { name: "Diff service", phrases: ["differential", "diff service", "diff"] },
    { name: "Vehicle inspection", phrases: ["vehicle inspection", "inspection", "multi point"] },
    { name: "Courtesy check", phrases: ["courtesy check", "courtesy"] },
    { name: "Battery", phrases: ["battery"] },
    { name: "Alignment recheck", phrases: ["alignment recheck", "align recheck", "wheel alignment recheck"] },
    { name: "Alignment check", phrases: ["alignment check", "align check", "check alignment", "alignment chk", "align chk"] },
    { name: "Alignment", phrases: ["alignment", "align"] },
    { name: "Wiper blades", phrases: ["wiper"] },
    { name: "Cabin air filter", phrases: ["cabin air", "cabin filter"] },
    { name: "Engine air filter", phrases: ["engine air", "air filter"] },
    { name: "Tires", phrases: ["low profile", "low pro", "tpms", "mount and balance", "mount", "balance", "tire", "tires", "lp"] }
  ];

  function tireQtyAfterArticle(line, article) {
    if (!line || !article) return null;
    const match = String(line).match(new RegExp("(?:^|\\D)" + article + "\\s+(\\d{2})\\s+(\\d{1,2})(?![\\d])"));
    if (!match) return null;
    const qty = Number(match[2]);
    if (!Number.isInteger(qty) || qty < 1 || qty > 12) return null;
    return String(qty);
  }

  function tireDisplayName(tokens, laborLine, article) {
    const qty = tireQtyAfterArticle(laborLine, article);
    const low = phraseInTokens(tokens, "low profile") || phraseInTokens(tokens, "low pro") || phraseInTokens(tokens, "lp");
    const tire = phraseInTokens(tokens, "tire") || phraseInTokens(tokens, "tires");
    if (qty && low) return qty + " low profile tires";
    if (qty && tire) return qty + " tires";
    if (low) return "Low profile tires";
    return "Tires";
  }

  function alignmentFromTokens(tokens) {
    const align = tokens.some((token) => {
      if (token === "align") return true;
      return editDistance(token, "alignment") <= tokenAllowance("alignment");
    });
    if (!align) return null;
    const recheck = tokens.some((token) => editDistance(token, "recheck") <= 1);
    if (recheck) return "Alignment recheck";
    const check = tokens.some((token) => token === "chk" || editDistance(token, "check") <= 1);
    if (check) return "Alignment check";
    return "Alignment";
  }

  function normalizeJobName(blockText, fallbackName, laborLine, article) {
    const tokens = foldOcr(blockText).split(" ").filter(Boolean);
    const alignment = alignmentFromTokens(tokens);
    if (alignment) return { name: alignment, confident: true };
    let best = null;
    JOB_RULES.forEach((rule) => {
      rule.phrases.forEach((phrase) => {
        if (!phraseInTokens(tokens, phrase)) return;
        const score = foldOcr(phrase).length;
        if (!best || score > best.score) best = { name: rule.name, score: score };
      });
    });
    if (!best) {
      const kept = cleanText(fallbackName) || cleanText(blockText);
      return { name: kept, confident: false };
    }
    if (best.name === "Tires") return { name: tireDisplayName(tokens, laborLine, article), confident: true };
    return { name: best.name, confident: true };
  }

  const ALIGNMENT_CHECK_NAME = "Alignment check";
  const ALIGNMENT_SOLD_NAME = "Alignment (sold)";
  const ALIGNMENT_CHECK_TENTHS = 6;
  const ALIGNMENT_SOLD_TENTHS = 12;

  function alignmentAction(job) {
    const name = cleanText(job && job.name);
    const tenths = jobTenths(job);
    if (name === ALIGNMENT_SOLD_NAME) return "undo";
    if (name === ALIGNMENT_CHECK_NAME && tenths === ALIGNMENT_CHECK_TENTHS) return "sell";
    return "";
  }

  function soldAlignmentPatch(job) {
    const action = alignmentAction(job);
    if (action === "sell") return { name: ALIGNMENT_SOLD_NAME, tenths: ALIGNMENT_SOLD_TENTHS };
    if (action === "undo") return { name: ALIGNMENT_CHECK_NAME, tenths: ALIGNMENT_CHECK_TENTHS };
    return null;
  }

  function friendlyJobName(heading, laborLine) {
    const fallback = String(laborLine || "").replace(/\d[\d\s-]{5,}\d/g, " ");
    const source = cleanText(heading) || cleanText(fallback);
    const upper = source.toUpperCase();
    if (!upper) return "";
    if (/OIL\s*CHANGE/.test(upper)) return "Oil change";
    if (/SPARK\s*PLUG/.test(upper)) return "Spark plugs";
    if (/COOLANT/.test(upper)) return "Coolant flush";
    if (/CVT/.test(upper) || (/TRANSMISSION/.test(upper) && /FLUID|EXCHANGE/.test(upper))) return "CVT fluid exchange";
    if (/FRONT/.test(upper) && /DIFF/.test(upper)) return "Front diff";
    if (/REAR/.test(upper) && /DIFF/.test(upper)) return "Rear diff";
    if (/BRAKE\s*FLUID/.test(upper)) return "Brake fluid exchange";
    if (/INSPECTION/.test(upper)) return "Vehicle inspection";
    if (/ALIGN/.test(upper) && /RECHECK/.test(upper)) return "Alignment recheck";
    if (/ALIGN/.test(upper) && /\b(?:CHECK|CHK)\b/.test(upper)) return "Alignment check";
    if (/COURTESY/.test(upper)) return "Courtesy check";
    if (/ALIGN/.test(upper)) return "Alignment";
    return titleCaseWords(source.replace(/\([^)]*\)/g, " "));
  }

  function laborNumbersFromLine(line) {
    const found = [];
    function add(digits) {
      if (!/^\d{9}$/.test(digits) || digits.startsWith("00")) return;
      if (found.some((item) => item.digits === digits)) return;
      found.push({ digits, tenths: Number(digits.slice(0, 2)) });
    }
    const compact = line.match(/\d{9}/g) || [];
    compact.forEach(add);
    const spaced = line.match(/\d{3}[\s-]\d{3}[\s-]\d{3}/g) || [];
    spaced.forEach((token) => add(token.replace(/\D/g, "")));
    return found;
  }

  function isSectionHeading(line) {
    if (line.length < 3 || line.length > 90) return false;
    if ((line.match(/[A-Za-z]/g) || []).length < 3) return false;
    if (/[@$]/.test(line) || /\d{5,}/.test(line)) return false;
    if (/\b\d{3}[-.)\s]\d{3}\b/.test(line)) return false;
    const upper = line.toUpperCase();
    if (/^(QTY|QUANTITY|PRICE|AMOUNT|TOTAL|SUBTOTAL|TAX|LABOR|PART|PARTS|DESCRIPTION|PAGE|PHONE|DATE)\b/.test(upper)) return false;
    if (/OIL\s*CHANGE|SPARK\s*PLUG|COOLANT|CVT|TRANSMISSION|DIFF|BRAKE\s*FLUID|INSPECTION|TIRE\s*ROTATION|BATTERY|TIRE\s*PRESSURE|ALIGNMENT/.test(upper)) {
      return true;
    }
    const words = line.replace(/\([^)]*\)/g, " ").trim().split(/\s+/).filter(Boolean);
    const letters = line.match(/[A-Za-z]/g) || [];
    const uppers = letters.filter((ch) => ch === ch.toUpperCase() && ch !== ch.toLowerCase());
    return words.length >= 3 && letters.length > 0 && uppers.length / letters.length >= 0.8 && !/\d/.test(line);
  }

  function vehicleFromLine(line) {
    const match = line.match(/\b((?:19|20)\d{2})\s+([A-Za-z][A-Za-z.+-]*(?:\s+[A-Za-z][A-Za-z.+-]*){1,6})\b/);
    if (!match || /\d/.test(match[2])) return "";
    return match[1] + " " + titleCaseWords(match[2]);
  }

  function labeledDate(line) {
    if (!/\b(date|invoiced|promised|opened)\b/i.test(line)) return null;
    const iso = line.match(/\b(\d{4}-\d{2}-\d{2})\b/);
    if (iso && parseCivilDate(iso[1])) return iso[1];
    const us = line.match(/\b(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})\b/);
    if (!us) return null;
    let year = Number(us[3]);
    if (year < 100) year += year >= 70 ? 1900 : 2000;
    const text = String(year) + "-" + String(us[1]).padStart(2, "0") + "-" + String(us[2]).padStart(2, "0");
    return parseCivilDate(text) ? text : null;
  }

  function confidenceForDigits(tokens, digits) {
    if (!tokens || !tokens.length) return null;
    for (let i = 0; i < tokens.length; i += 1) {
      let acc = "";
      let min = 100;
      let used = false;
      for (let j = i; j < tokens.length && acc.length < digits.length; j += 1) {
        const only = String(tokens[j].text || "").replace(/\D/g, "");
        if (!only) {
          if (used) break;
          continue;
        }
        acc += only;
        const confidence = Number(tokens[j].confidence);
        if (Number.isFinite(confidence)) min = Math.min(min, confidence);
        used = true;
        if (acc === digits) return min;
        if (digits.indexOf(acc) !== 0) break;
      }
    }
    return null;
  }

  function parseWorkOrderText(text, options) {
    const tokens = (options && options.tokens) || [];
    const lines = String(text || "").replace(/\r/g, "").split("\n");
    let heading = "";
    let block = [];
    let vehicle = "";
    let year = "";
    let make = "";
    let model = "";
    let date = null;
    const jobs = [];
    lines.forEach((raw) => {
      const line = raw.trim();
      if (!line) return;
      if (!date) {
        const foundDate = labeledDate(line);
        if (foundDate) date = foundDate;
      }
      const yearMatch = line.match(/^year\b[:\s]*(.*)$/i);
      if (yearMatch) {
        const foundYear = yearMatch[1].match(/\b((?:19|20)\d{2})\b/);
        if (foundYear) year = foundYear[1];
      }
      const makeMatch = line.match(/^make\b[:\s]*(.+)$/i);
      if (makeMatch) make = cleanText(makeMatch[1]);
      const modelMatch = line.match(/^model\b[:\s]*(.+)$/i);
      if (modelMatch) model = cleanText(modelMatch[1]);
      const inlineVehicle = vehicleFromLine(line);
      if (inlineVehicle && !vehicle) vehicle = inlineVehicle;
      const labor = laborNumbersFromLine(line);
      if (labor.length) {
        labor.forEach((item) => {
          const named = normalizeJobName(block.concat(line).join(" "), friendlyJobName(heading, line), line, item.digits);
          if (!named.name) return;
          const confidence = confidenceForDigits(tokens, item.digits);
          const courtesy = named.name === "Courtesy check";
          jobs.push({
            name: named.name,
            tenths: item.tenths,
            lowConfidence: !named.confident || (item.tenths === 1 && !courtesy) || (confidence != null && confidence < LOW_CONFIDENCE)
          });
        });
        return;
      }
      if (isSectionHeading(line)) {
        const strong = /OIL\s*CHANGE|SPARK|COOLANT|CVT|TRANSMISSION|DIFF|BRAKE|INSPECTION|TIRE|BATTERY|ALIGNMENT|WIPER|FILTER/.test(line.toUpperCase());
        if (strong || block.length === 0) {
          heading = line;
          block = [line];
        } else {
          block.push(line);
        }
        return;
      }
      block.push(line);
    });
    if (!vehicle && year && make && model) {
      vehicle = year + " " + titleCaseWords(make + " " + model);
    }
    return { vehicle, date, jobs };
  }

  function ocrImageSize(width, height, maxEdge) {
    const edge = Math.max(Number(width) || 0, Number(height) || 0);
    const limit = Number(maxEdge) || 0;
    if (!edge || !limit || edge <= limit) {
      return { width: Math.max(1, Math.round(width) || 1), height: Math.max(1, Math.round(height) || 1) };
    }
    const scale = limit / edge;
    return {
      width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(height * scale))
    };
  }

  function mergeWorkOrders(parts) {
    let vehicle = "";
    let date = null;
    const jobs = [];
    (parts || []).forEach((part) => {
      if (!vehicle && part.vehicle) vehicle = part.vehicle;
      if (!date && part.date) date = part.date;
      (part.jobs || []).forEach((job) => jobs.push(job));
    });
    return { vehicle, date, jobs };
  }

  return {
    parseCivilDate,
    addDays,
    chicagoDate,
    chicagoNoon,
    isFutureCivilDate,
    formatShortDate,
    formatLongDate,
    formatDayHeading,
    payWeekSunday,
    formatPayWeekLabel,
    toTenths,
    formatHours,
    jobTenths,
    ticketTenths,
    doneTenths,
    progressLabel,
    cleanText,
    slugifyVehicle,
    ticketId,
    groupByPayWeek,
    payWeekForInstant,
    isTicketOpen,
    openTenths,
    openTickets,
    waitingTickets,
    waitingTenths,
    creditOf,
    ticketList,
    statusLabel,
    paidWeeks,
    groupCompletedByPayWeek,
    groupRtiByPayWeek,
    configProblem,
    isConfigured,
    SITE_URL,
    LOW_CONFIDENCE,
    parseLaborHours,
    readAuthCallback,
    needsPasswordSetup,
    readInviteCode,
    createInviteCode,
    inviteLink,
    inviteScreen,
    parseWorkOrderText,
    normalizeJobName,
    tireQtyAfterArticle,
    alignmentAction,
    soldAlignmentPatch,
    ALIGNMENT_CHECK_NAME,
    ALIGNMENT_SOLD_NAME,
    mergeWorkOrders,
    ocrImageSize,
    friendlyJobName
  };
});

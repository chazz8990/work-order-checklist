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

  function chicagoDate(instant) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: CHICAGO,
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(instant);
    const value = (type) => parts.find((part) => part.type === type).value;
    return value("year") + "-" + value("month") + "-" + value("day");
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

  return {
    parseCivilDate,
    addDays,
    chicagoDate,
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
    configProblem,
    isConfigured
  };
});

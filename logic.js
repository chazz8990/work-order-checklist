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
    return (tickets || []).filter((ticket) => ticketList(ticket) === list).slice().sort(compareOpenTickets);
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

  function ticketFinished(ticket) {
    const jobs = ticket && ticket.jobs;
    return Array.isArray(jobs) && jobs.length > 0 && jobs.every((job) => job && job.checked);
  }

  function dailyWeek(tickets, sundayIso) {
    const sunday = payWeekSunday(sundayIso);
    const days = [];
    let finishedTenths = 0;
    let finished = 0;
    let progress = 0;
    for (let offset = 0; offset < 7; offset += 1) {
      const date = addDays(sunday, offset);
      const civil = parseCivilDate(date);
      const list = (tickets || []).filter((ticket) => ticket && ticket.date === date)
        .slice()
        .sort((a, b) => String(a.vehicle || "").localeCompare(String(b.vehicle || "")));
      const doneCars = list.filter(ticketFinished);
      const openCars = list.filter((ticket) => !ticketFinished(ticket));
      const labor = doneCars.reduce((sum, ticket) => sum + ticketTenths(ticket), 0);
      finishedTenths += labor;
      finished += doneCars.length;
      progress += openCars.length;
      const show = civil.weekday !== 0 || list.length > 0;
      if (!show) continue;
      days.push({
        date: date,
        weekday: civil.weekday,
        label: WEEKDAYS[civil.weekday],
        heading: formatDayHeading(date),
        finished: doneCars.length,
        progress: openCars.length,
        finishedTenths: labor,
        list: list
      });
    }
    return {
      sunday: sunday,
      label: formatPayWeekLabel(sunday),
      days: days,
      finishedTenths: finishedTenths,
      finished: finished,
      progress: progress
    };
  }

  function weekHours(tickets, now) {
    const week = payWeekForInstant(now || new Date());
    let paidTenths = 0;
    (tickets || []).forEach((ticket) => {
      const credit = creditOf(ticket);
      if (!credit || !week || credit.week.sunday !== week.sunday) return;
      paidTenths += ticketTenths(ticket);
    });
    return {
      sunday: week ? week.sunday : "",
      label: week ? week.label : "",
      paidTenths: paidTenths,
      openTenths: openTenths(tickets)
    };
  }

  // Today's hours by each ticket's own date (Chicago day). Flagged counts
  // tickets marked Completed or RTI, the same as the weekly tracker. Open
  // counts tickets still open.
  function dayHours(tickets, now) {
    const today = chicagoDate(now || new Date());
    let flaggedTenths = 0;
    let openTodayTenths = 0;
    (tickets || []).forEach((ticket) => {
      if (!ticket || ticket.date !== today) return;
      const list = ticketList(ticket);
      if (list === "rti" || list === "completed") flaggedTenths += ticketTenths(ticket);
      else if (list === "open") openTodayTenths += ticketTenths(ticket);
    });
    return { date: today, flaggedTenths: flaggedTenths, openTenths: openTodayTenths };
  }

  // Daily goal is the weekly goal split over five work days (40 -> 8.0).
  // Goal numbers in "X / 8 hrs": whole numbers drop the ".0" (8, not 8.0).
  function formatGoalNumber(hours) {
    const value = Math.round(Number(hours) * 10) / 10;
    if (!Number.isFinite(value)) return "0";
    return Number.isInteger(value) ? String(value) : value.toFixed(1);
  }

  function dailyGoalHours(weeklyGoalHours) {
    const weekly = Number(weeklyGoalHours);
    if (!Number.isFinite(weekly) || weekly <= 0) return 8;
    return Math.round((weekly / 5) * 10) / 10;
  }

  function goalTiers(goalTenths) {
    return [
      { id: "boost", name: "Boosted", short: "Boost", tenths: goalTenths },
      { id: "super", name: "Supercharged", short: "Supercharged", tenths: goalTenths + 50 },
      { id: "over", name: "Overdrive", short: "Overdrive", tenths: goalTenths + 100 }
    ];
  }

  function goalStatus(paidTenths, goalHours) {
    const goalTenths = toTenths(goalHours);
    const tiers = goalTiers(goalTenths);
    let tier = null;
    tiers.forEach((item) => {
      if (paidTenths >= item.tenths) tier = item;
    });
    const next = tiers.find((item) => paidTenths < item.tenths) || null;
    const remainTenths = next ? next.tenths - paidTenths : 0;
    const overTenths = paidTenths - goalTenths;
    return {
      goalTenths: goalTenths,
      paidTenths: paidTenths,
      overTenths: overTenths > 0 ? overTenths : 0,
      boosted: Boolean(tier),
      tier: tier,
      next: next,
      remainTenths: remainTenths,
      fill: goalTenths > 0 ? Math.max(0, Math.min(1, paidTenths / goalTenths)) : 0
    };
  }

  function goalStreak(tickets, goalHours, now) {
    const hours = weekHours(tickets, now);
    if (!hours.sunday) return 0;
    const goalTenths = toTenths(goalHours);
    const bySunday = new Map(paidWeeks(tickets).map((week) => [week.sunday, week.paidTenths]));
    let streak = 0;
    let cursor = hours.sunday;
    if ((bySunday.get(cursor) || 0) >= goalTenths) {
      streak = 1;
      cursor = addDays(cursor, -7);
    } else {
      cursor = addDays(cursor, -7);
    }
    let guard = 0;
    while (cursor && guard < 104) {
      if ((bySunday.get(cursor) || 0) < goalTenths) break;
      streak += 1;
      cursor = addDays(cursor, -7);
      guard += 1;
    }
    return streak;
  }

  function goalRecord(tickets, now) {
    const hours = weekHours(tickets, now);
    const weeks = paidWeeks(tickets);
    let bestTenths = hours.paidTenths;
    let earlier = 0;
    let hadEarlier = false;
    weeks.forEach((week) => {
      if (week.paidTenths > bestTenths) bestTenths = week.paidTenths;
      if (week.sunday !== hours.sunday) {
        hadEarlier = true;
        if (week.paidTenths > earlier) earlier = week.paidTenths;
      }
    });
    return {
      bestTenths: bestTenths,
      newRecord: hadEarlier && hours.paidTenths > earlier
    };
  }

  function goalReport(tickets, goalHours, now) {
    const hours = weekHours(tickets, now);
    const status = goalStatus(hours.paidTenths, goalHours);
    const record = goalRecord(tickets, now);
    return {
      sunday: hours.sunday,
      label: hours.label,
      paidTenths: hours.paidTenths,
      openTenths: hours.openTenths,
      goalTenths: status.goalTenths,
      overTenths: status.overTenths,
      tier: status.tier,
      next: status.next,
      remainTenths: status.remainTenths,
      fill: status.fill,
      streak: goalStreak(tickets, goalHours, now),
      bestTenths: record.bestTenths,
      newRecord: record.newRecord
    };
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

  // Short week range for the Past weeks list: "Nov 30 \u2013 Dec 5".
  function instantMs(value) {
    if (!value) return null;
    const ms = new Date(value).getTime();
    return Number.isFinite(ms) ? ms : null;
  }

  // "9:05 AM" in Chicago, with the date ("Dec 9, 9:05 AM") only when the
  // Chicago day is not the ticket's own date.
  function formatStamp(instant, ticketDate) {
    const ms = instantMs(instant);
    if (ms == null) return "";
    const when = new Date(ms);
    const parts = chicagoParts(when);
    let hour = parts.hour % 12;
    if (hour === 0) hour = 12;
    const time = hour + ":" + String(parts.minute).padStart(2, "0") + " " + (parts.hour < 12 ? "AM" : "PM");
    if (ticketDate && parts.date !== ticketDate) {
      const civil = parseCivilDate(parts.date);
      if (civil) return MONTHS_SHORT[civil.month - 1] + " " + civil.day + ", " + time;
    }
    return time;
  }

  // When the ticket was closed: RTI time, else Completed time.
  function ticketClosedAt(ticket) {
    if (!ticket) return null;
    if (instantMs(ticket.rtiAt) != null) return ticket.rtiAt;
    if (instantMs(ticket.completedAt) != null) return ticket.completedAt;
    return null;
  }

  // Card line: "Started 9:05 AM \u00b7 Closed 11:20 AM". Open or waiting
  // tickets show only "Started ...". Missing times are left out, never made up.
  function ticketTimeLine(ticket) {
    if (!ticket) return "";
    const parts = [];
    const started = formatStamp(ticket.createdAt, ticket.date);
    if (started) parts.push("Started " + started);
    const list = ticketList(ticket);
    if (list === "rti" || list === "completed") {
      const closed = formatStamp(ticketClosedAt(ticket), ticket.date);
      if (closed) parts.push("Closed " + closed);
    }
    return parts.join(" \u00b7 ");
  }

  // Small grey check time beside a checked job. Unchecked jobs show nothing.
  function jobCheckTime(job, ticketDate) {
    if (!job || !job.checked) return "";
    return formatStamp(job.checkedAt, ticketDate);
  }

  function compareCreated(a, b) {
    const ca = instantMs(a && a.createdAt);
    const cb = instantMs(b && b.createdAt);
    if (ca != null && cb != null && ca !== cb) return ca - cb;
    if (ca != null && cb == null) return -1;
    if (ca == null && cb != null) return 1;
    return 0;
  }

  // Open tickets: newest ticket date first, then created time (earliest first).
  function compareOpenTickets(a, b) {
    return String(b.date).localeCompare(String(a.date)) || compareCreated(a, b);
  }

  // Completed / RTI cards: close time newest first. Tickets with no close time
  // follow, by ticket date (newest first), keeping their earlier order on ties.
  function sortClosedTickets(list) {
    return (list || []).map((ticket, index) => ({ ticket: ticket, index: index })).sort((a, b) => {
      const ca = instantMs(ticketClosedAt(a.ticket));
      const cb = instantMs(ticketClosedAt(b.ticket));
      if (ca != null && cb != null && ca !== cb) return cb - ca;
      if (ca != null && cb == null) return -1;
      if (ca == null && cb != null) return 1;
      return String(b.ticket.date).localeCompare(String(a.ticket.date)) || (a.index - b.index);
    }).map((item) => item.ticket);
  }

  function payWeekRangeShort(sundayIso) {
    const monday = parseCivilDate(addDays(sundayIso, 1));
    const saturday = parseCivilDate(addDays(sundayIso, 6));
    if (!monday || !saturday) return "";
    const start = MONTHS_SHORT[monday.month - 1] + " " + monday.day;
    const endMonth = MONTHS_SHORT[saturday.month - 1];
    if (monday.year !== saturday.year) {
      return start + ", " + monday.year + " \u2013 " + endMonth + " " + saturday.day + ", " + saturday.year;
    }
    const end = monday.month === saturday.month ? String(saturday.day) : endMonth + " " + saturday.day;
    return start + " \u2013 " + end;
  }

  // Home shows the week we are in now; earlier credited weeks go under
  // Past weeks. The current week is the pay week of "now" (Chicago).
  function currentPayWeekSunday(now) {
    const week = payWeekForInstant(now || new Date());
    return week ? week.sunday : "";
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


  // Hours typed by hand: ".8", "0.8", ",8", "0,8", "8." and "8" are all fine.
  // A leading dot or comma means tenths (.8 = 0.8). A bare integer stays whole
  // hours (8 = 8.0). Returns tenths, or null when the text is not hours.
  function parseHoursInput(value) {
    let raw = String(value == null ? "" : value).trim().replace(/\s+/g, "").replace(/,/g, ".");
    if (!raw) return null;
    if (/^\.\d{1,2}$/.test(raw)) raw = "0" + raw;
    else if (/^\d{1,2}\.$/.test(raw)) raw = raw.slice(0, -1);
    if (!/^\d{1,2}(\.\d{1,2})?$/.test(raw)) return null;
    return toTenths(raw);
  }

  function parseLaborHours(value) {
    const tenths = parseHoursInput(value);
    if (tenths == null) {
      throw new Error("Enter hours like .8, 0.8, or 1.");
    }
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

  const INVITE_STORAGE_KEY = "work-order-checklist-invite";

  function inviteCodePattern(code) {
    return /^[A-Za-z0-9_-]{32,128}$/.test(String(code || ""));
  }

  function rememberInviteCode(code) {
    if (!inviteCodePattern(code)) return;
    try {
      if (globalThis.sessionStorage) globalThis.sessionStorage.setItem(INVITE_STORAGE_KEY, code);
    } catch (error) { /* storage can be blocked */ }
  }

  function storedInviteCode() {
    try {
      const code = globalThis.sessionStorage ? globalThis.sessionStorage.getItem(INVITE_STORAGE_KEY) : "";
      return inviteCodePattern(code) ? code : "";
    } catch (error) {
      return "";
    }
  }

  function forgetInviteCode() {
    try {
      if (globalThis.sessionStorage) globalThis.sessionStorage.removeItem(INVITE_STORAGE_KEY);
    } catch (error) { /* storage can be blocked */ }
  }

  function inviteCodeFromText(text) {
    const raw = String(text || "").trim();
    if (inviteCodePattern(raw)) return raw;
    const match = raw.match(/(?:\?|#|&)invite=([A-Za-z0-9_-]{32,128})/);
    return match ? match[1] : "";
  }

  function readInviteCode(href) {
    let url;
    try {
      url = pageUrl(href);
    } catch (error) {
      return storedInviteCode();
    }
    const fromQuery = inviteCodeFromText(url.search || "");
    const fromHash = inviteCodeFromText(url.hash || "");
    const code = fromQuery || fromHash;
    if (code) {
      rememberInviteCode(code);
      return code;
    }
    return storedInviteCode();
  }

  function extractInviteCode(text) {
    return inviteCodeFromText(text);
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

  // Release numbers count merged updates on main, oldest first.
  // The first shipped checklist is 1, shown as Version 0.01.
  function releaseLabel(count) {
    const n = Number(count);
    if (!Number.isInteger(n) || n < 1) throw new Error("Bad release count");
    return "Version " + (n / 100).toFixed(2);
  }

  function inviteLink(code) {
    return SITE_URL + "?invite=" + code;
  }

  // Which signed-out screen an invite URL should show.
  // A used, missing, or expired code opens sign-in. The status words carry no account details.
  function inviteScreen(code, status, choice) {
    if (choice === "signin") return "signin";
    if (choice === "signup") return "signup";
    if (!code) return "signin";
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
    { name: "Tires", phrases: ["low profile", "low pro", "mount and balance", "mount", "balance", "tire", "tires", "lp"] }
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

  function mentionsWord(tokens, word) {
    return phraseInTokens(tokens, word);
  }

  function isTireInstall(tokens) {
    return mentionsWord(tokens, "mount")
      || mentionsWord(tokens, "install")
      || mentionsWord(tokens, "installation")
      || mentionsWord(tokens, "package")
      || phraseInTokens(tokens, "low profile")
      || phraseInTokens(tokens, "low pro");
  }

  // The bold header names the job. Rotation wins over a tire install.
  // Balance on the header or any line under it changes the rotation name.
  function tireServiceName(headerText, blockText) {
    const headerTokens = foldOcr(headerText).split(" ").filter(Boolean);
    const blockTokens = foldOcr(blockText).split(" ").filter(Boolean);
    const rotation = mentionsWord(headerTokens, "rotation") || mentionsWord(blockTokens, "rotation");
    const balance = mentionsWord(headerTokens, "balance") || mentionsWord(blockTokens, "balance");
    if (rotation && balance) return "Tire rotation w/ balance";
    if (rotation) return "Tire rotation";
    if (balance && !isTireInstall(headerTokens) && !isTireInstall(blockTokens)) return "Tire balance";
    return "";
  }

  function normalizeJobName(blockText, fallbackName, laborLine, article, headerText) {
    const specific = specificLaborName(laborLine) || specificLaborName(blockText);
    if (specific) return { name: specific, confident: true };
    const lineTokens = foldOcr(laborLine).split(" ").filter(Boolean);
    if (phraseInTokens(lineTokens, "courtesy")) {
      return { name: "Courtesy check", confident: true };
    }
    const tireName = tireServiceName(headerText || "", blockText);
    if (tireName) return { name: tireName, confident: true };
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

  const HEADER_ACRONYMS = { TPMS: "TPMS", CVT: "CVT", ABS: "ABS", "A/C": "A/C", AC: "A/C" };

  function isIgnoredHeader(line) {
    const upper = String(line || "").toUpperCase().trim();
    if (/^(?:SIGNATURE|CUSTOMER|THANK|INVOICE|PAYMENT|CASHIER|ADVISOR|TECHNICIAN|SUBTOTAL|WORK ORDER|PAGE)\b/.test(upper)) return true;
    if (/\b(?:BALANCE DUE|AMOUNT DUE|THANK YOU)\b/.test(upper)) return true;
    if (/VEHICLE\s+(?:NOTES|DETAILS)/.test(upper)) return true;
    return false;
  }

  // A left-flush all-caps line, or a bold line from the reader, starts a job.
  // Known names are only a rename layer on top of that header.
  function isFlushJobHeader(line) {
    if (!line || line.length < 3 || line.length > 90) return false;
    if (isIgnoredHeader(line)) return false;
    if (/^\*/.test(line)) return false;
    if (/\d{5,}/.test(line) || /^\d{4}\b/.test(line)) return false;
    if (/\b\d+(?:\.\d+)?\s*(?:qt|qts|gal|gals|oz|ml|l)\b/i.test(line)) return false;
    if (/\d\s*W\s*-?\s*\d/i.test(line)) return false;
    if (/^(?:QTY|QUANTITY|PRICE|AMOUNT|TOTAL|SUBTOTAL|TAX|LABOR|PART|PARTS|DESCRIPTION|PAGE|PHONE|DATE|VIN|LIC|MILEAGE|FRH|HOURS|ARTICLE|ID)\b/i.test(line)) return false;
    if (/^(?:LBR|PRT)[\s-]*DISC\b/i.test(line)) return false;
    const letters = line.match(/[A-Za-z]/g) || [];
    if (letters.length < 3) return false;
    const uppers = letters.filter((ch) => ch === ch.toUpperCase() && ch !== ch.toLowerCase());
    return uppers.length / letters.length >= 0.8;
  }

  function titleFromHeader(header) {
    const words = String(header || "").replace(/[()]/g, " ").split(/\s+/).filter(Boolean);
    let capped = false;
    const out = [];
    words.forEach((word) => {
      const stripped = word.replace(/^[^A-Za-z0-9/]+|[^A-Za-z0-9/]+$/g, "");
      if (!stripped || /^n\/?c$/i.test(stripped)) return;
      const upper = stripped.toUpperCase();
      if (HEADER_ACRONYMS[upper]) {
        out.push(HEADER_ACRONYMS[upper]);
        capped = true;
        return;
      }
      if (/[A-Za-z]/.test(stripped) && /\d/.test(stripped)) {
        out.push(upper);
        return;
      }
      const lower = stripped.toLowerCase();
      if (!/[a-z]/.test(lower)) return;
      if (!capped) {
        capped = true;
        out.push(lower.charAt(0).toUpperCase() + lower.slice(1));
      } else {
        out.push(lower);
      }
    });
    return out.join(" ");
  }

  function isCompleteInspectionHeader(header) {
    const upper = String(header || "").toUpperCase();
    return /\bCVI\b/.test(upper) || /COMPLETE\s+VEHICLE\s+INSPECTION/.test(upper);
  }

  // A bold header can carry a "W/ ..." qualifier, as in
  // "COMPLETE VEHICLE INSPECTION W/ TIRE ROTATION". The short name keeps it.
  function headerWithQualifier(header) {
    const text = String(header || "").replace(/\s+/g, " ").trim();
    const match = text.match(/^(.+?)\s+(?:W\s*\/(?!\s*O\b)|\bWITH\b)\s*(\S.*)$/i);
    if (!match) return null;
    const main = match[1].trim();
    const qualifier = match[2].trim();
    if (!main || !/[A-Za-z]/.test(qualifier)) return null;
    return { main: main, qualifier: qualifier };
  }

  function qualifierWords(text) {
    return foldOcr(text).split(" ").filter((word) => word && word !== "w" && word !== "with");
  }

  function withHeaderQualifier(named, header) {
    if (!named || !named.name || named.name === UNREADABLE_JOB) return named;
    const split = headerWithQualifier(header);
    if (!split) return named;
    const qualifier = titleFromHeader(split.qualifier).toLowerCase();
    if (!qualifier) return named;
    const nameWords = qualifierWords(named.name);
    const qualWords = qualifierWords(split.qualifier);
    // Already says it ("Tire rotation w/ balance"): leave the name alone.
    if (qualWords.every((word) => nameWords.includes(word))) return named;
    if (/\bw\//i.test(named.name)) return named;
    return { name: named.name + " w/ " + qualifier, confident: named.confident };
  }


  // A header with its package price printed at the end, such as
  // "FULL SYNTHETIC (NON-DEXOS) OIL CHANGE 140.00", is not a locked header, but
  // it still names the job. Only the name is polished here, never the hours.
  function headerWithoutPrice(header) {
    return String(header || "").replace(/\s+\$?\d{1,4}\.\d{2}\s*$/, "").trim();
  }

  function polishUnlockedName(named, heading) {
    const header = headerWithoutPrice(heading);
    if (!named || !header || header === String(heading || "").trim()) return named;
    if (!isFlushJobHeader(header)) return named;
    let next = named;
    if (isFullSyntheticOilHeader(header) && /^oil change$/i.test(cleanText(next.name))) {
      next = { name: "Full synthetic oil change", confident: true };
    }
    if (isCompleteInspectionHeader(header) && !/^CVI\b/i.test(cleanText(next.name))) {
      next = { name: "CVI", confident: true };
    }
    return withHeaderQualifier(next, header);
  }

  function isCarCareHeader(header) {
    return /CAR\s+CARE\s+PACKAGE/i.test(header || "");
  }

  function isRotationNote(line) {
    const text = String(line || "").trim();
    return /\bROTAT/i.test(text) && !/^TIRE\s+ROTATION\b/i.test(text);
  }

  function isSymptomSheet(line) {
    return /symptoms?\s+sheet/i.test(line);
  }

  function headerKey(header) {
    return String(header || "")
      .toLowerCase()
      .replace(/[^a-z0-9/]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function applyJobNameRule(rules, header, article) {
    const key = headerKey(header);
    const articleText = article ? String(article) : "";
    const list = rules || [];
    if (articleText) {
      const byArticle = list.find((rule) => rule && rule.articleNumber === articleText && cleanText(rule.name));
      if (byArticle) return cleanText(byArticle.name);
    }
    if (key) {
      const byHeader = list.find((rule) => {
        return rule && rule.headerKey === key && !rule.articleNumber && cleanText(rule.name);
      });
      if (byHeader) return cleanText(byHeader.name);
    }
    return "";
  }

  function specificLaborName(text) {
    const raw = String(text || "");
    const lead = leadBeforeLabor(raw) || raw;
    const upper = lead.toUpperCase();
    if (!upper) return "";
    if (/STANDARD\s+WHEEL\s+ALIGNMENT/.test(upper) && !/RECHECK|\bCHECK\b|\bCHK\b/.test(upper)) {
      return "Standard wheel alignment";
    }
    if (/\bTIRE\s+INSTALLATION\b/.test(upper) && !/LOW\s*PROFILE/.test(upper)) return "Tire installation";
    if (/\bTPMS\b/.test(upper) && /\bLABOR\b/.test(upper) && /VALVE|SERVICE\s+KIT/.test(upper)) {
      return titleFromHeader(lead);
    }
    return "";
  }

  function nameFromHeader(header, flushLines, laborLine, article, rules) {
    const named = nameFromHeaderBase(header, flushLines, laborLine, article, rules);
    // A saved rename for this exact header is used as written.
    if (applyJobNameRule(rules, header, article)) return named;
    return withHeaderQualifier(named, header);
  }

  // Only the bold header decides "Full synthetic oil change"; an oil part line
  // under a plain OIL CHANGE header does not.
  function isFullSyntheticOilHeader(header) {
    const upper = String(header || "").toUpperCase();
    if (!/FULL\s+SYNTHETIC/.test(upper) || !/OIL\s*CHANGE/.test(upper)) return false;
    if (/PRT-?DISC|LBR-?DISC|\$/.test(upper)) return false;
    if (/DEXOS/.test(upper) && !/NON[-\s]*DEXOS/.test(upper)) return false;
    return true;
  }

  function nameFromHeaderBase(header, flushLines, laborLine, article, rules) {
    const ruled = applyJobNameRule(rules, header, article);
    if (ruled) return { name: ruled, confident: true };
    if (isFullSyntheticOilHeader(header)) return { name: "Full synthetic oil change", confident: true };
    if (isCarCareHeader(header)) return { name: "Car care package w/ rotate", confident: true };
    if (isCompleteInspectionHeader(header)) return { name: "CVI", confident: true };
    const specific = specificLaborName(laborLine) || specificLaborName(header);
    if (specific) return { name: specific, confident: true };
    const alignTokens = foldOcr([header].concat(flushLines || [], laborLine || "").join(" ")).split(" ").filter(Boolean);
    const aligned = alignmentFromTokens(alignTokens);
    if (aligned) return { name: aligned, confident: true };
    const known = knownShopName([header].concat(flushLines || [], laborLine || "").join(" "));
    if (known) return { name: known, confident: true };
    const upper = String(header || "").toUpperCase();
    if (/ROTATION/.test(upper) || (/BALANCE/.test(upper) && !/MOUNT/.test(upper))) {
      const tire = tireServiceName(header, [header].concat(flushLines || []).join("\n"));
      if (tire) return { name: tire, confident: true };
    }
    const parenName = headerWithParenthetical(header);
    if (parenName) return { name: parenName, confident: true };
    const named = normalizeJobName(header, friendlyJobName(header, ""), header, "", header);
    const tireName = named.name === "Tires" || /tires$/i.test(named.name || "");
    if (named.confident && named.name && !tireName) return named;
    const wider = normalizeJobName(
      [header].concat(flushLines || [], laborLine || "").join("\n"),
      friendlyJobName(header, laborLine || ""),
      laborLine || "",
      article || "",
      header
    );
    if (wider.confident && wider.name) return wider;
    const titled = titleFromHeader(header);
    return { name: titled, confident: false };
  }

  function knownShopName(text) {
    const upper = String(text || "").toUpperCase();
    if (!upper) return "";
    if (/COMPUTERIZED\s+ENGINE\s+ANALYSIS|\bENGINE\s+ANALYSIS\b|DIAGNOSTIC\s+SERVICE/.test(upper)) return "Diagnostic service (engine analysis)";
    if (/OIL\s+PRESSURE|SENDER\s+OR\s+SWITCH|\bENGINE\s+SENSORS\b/.test(upper)) return "Engine sensors";
    if (/\bDRIVE\s+BELT\b|\bBELTS\b/.test(upper)) return "Belts";
    if (/BATTERY\s+REPLACEMENT|(?:\bREMOVE\b|\bREPLACE\b)[\s\S]{0,40}\bBATTERY\b/.test(upper)) return "Battery replacement";
    if (!/NON[-\s]*DEXOS/.test(upper) && (/DEXOS/.test(upper) || /PREMIUM\s+OIL\s+CHANGE/.test(upper))) return "Dexos oil change";
    return "";
  }

  function friendlyJobName(heading, laborLine) {
    const fallback = String(laborLine || "").replace(/\d[\d\s-]{5,}\d/g, " ");
    const source = cleanText(heading) || cleanText(fallback);
    const upper = source.toUpperCase();
    if (!upper) return "";
    const known = knownShopName(source);
    if (known) return known;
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
    if (/STANDARD\s+WHEEL\s+ALIGNMENT/.test(upper) && !/RECHECK|\bCHECK\b|\bCHK\b/.test(upper)) return "Standard wheel alignment";
    if (/ALIGN/.test(upper)) return "Alignment";
    return titleCaseWords(source.replace(/\([^)]*\)/g, " "));
  }

  function normalizeOcrDigits(line) {
    return String(line || "").replace(/[OoIl|Ss]/g, function (ch, index, source) {
      const prevDigit = /\d/.test(source.charAt(index - 1));
      const nextDigit = /\d/.test(source.charAt(index + 1));
      if (ch === "S" || ch === "s") return prevDigit ? "5" : ch;
      if (!prevDigit && !nextDigit) return ch;
      if (ch === "O" || ch === "o") return "0";
      return "1";
    });
  }

  // O/0, l/1, and S/5 inside a token that is trying to be a labor article.
  function repairArticleToken(token) {
    const digits = String(token || "")
      .replace(/[Oo]/g, "0")
      .replace(/[Il|]/g, "1")
      .replace(/[Ss]/g, "5")
      .replace(/[Bb]/g, "8")
      .replace(/\D/g, "");
    if (!isLaborArticle(digits)) return "";
    // ZIP+4 (32548-4025) and dot/dash phone numbers join into 9 or 10 digits
    // when punctuation is stripped. A printed article has no punctuation inside.
    if (/\d[.\-]\d/.test(String(token || ""))) return "";
    return digits;
  }

  function articlesFromDigitPass(digitText) {
    const cleaned = String(digitText || "")
      .replace(/[Oo]/g, "0")
      .replace(/[Il|]/g, "1")
      .replace(/[Ss]/g, "5")
      .replace(/[Bb]/g, "8");
    const found = [];
    const matches = cleaned.match(/(?:^|\D)(\d{9})(?!\d)/g) || [];
    matches.forEach((token) => {
      const digits = token.replace(/\D/g, "");
      if (isLaborArticle(digits) && found.indexOf(digits) < 0) found.push(digits);
    });
    return found;
  }

  // The digit-only OCR pass is trusted on a LABOR line and on a token that
  // already looks like a misread article. Qty and prices are left alone.
  function applyDigitPass(text, digitText) {
    const articles = articlesFromDigitPass(digitText);
    if (!articles.length) return String(text || "");
    let cursor = 0;
    return String(text || "").split("\n").map((line) => {
      if (cursor >= articles.length) return line;
      const parts = line.split(/(\s+)/);
      for (let i = 0; i < parts.length; i += 1) {
        const repaired = repairArticleToken(parts[i]);
        const broken = /[OoIl|Ss]/.test(parts[i]) && /\d/.test(parts[i]);
        if (!repaired && !(broken && /\bLABOR\b/i.test(line))) continue;
        const next = articles[cursor];
        if (repaired && repaired !== next && !/\bLABOR\b/i.test(line)) continue;
        parts[i] = next;
        cursor += 1;
        return parts.join("");
      }
      if (/\bLABOR\b/i.test(line) && !/\d{9}/.test(normalizeOcrDigits(line))) {
        const next = articles[cursor];
        cursor += 1;
        return line + " " + next;
      }
      return line;
    }).join("\n");
  }

  function glueSplitArticle(line) {
    if (/TN/i.test(line || "")) return String(line || "");
    return String(line || "").replace(/(^|[^\d])([01]\d{6})\s+(\d{2})(?!\d)/g, function (match, pre, seven, two) {
      return pre + seven + two;
    });
  }

  function isPriceAmount(token) {
    return /^\d+\.\d{2}$/.test(String(token || "")) && (Number(token) >= 10 || !/0$/.test(String(token)));
  }

  function isDetailLine(line) {
    const upper = String(line || "").toUpperCase();
    if (/\b(?:LABOR|BULB)\b/.test(upper)) return true;
    if (/\b[A-Z]?\d{2,3}-\d{2,3}W\b/.test(upper)) return true;
    return false;
  }

  function isBoldJobHeader(line) {
    if (!line || isDetailLine(line) || isIgnoredHeader(line)) return false;
    if (laborNumbersFromLine(line).length) return false;
    if (/\d{5,}/.test(line) || /^\d{4}\b/.test(line) || /\$/.test(line) || /\d+\.\d{2}\b/.test(line)) return false;
    if (/\b\d+(?:\.\d+)?\s*(?:qt|qts|gal|gals|oz|ml|l)\b/i.test(line)) return false;
    const letters = line.match(/[A-Za-z]/g) || [];
    return letters.length >= 3;
  }

  function isStandaloneHeader(line) {
    if (!line || isDetailLine(line)) return false;
    if (laborNumbersFromLine(line).length) return false;
    if (sevenDigitArticle(normalizeOcrDigits(line))) return false;
    if (/\d+\.\d{2}\b/.test(line)) return false;
    const core = String(line).replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
    return Boolean(core) && isFlushJobHeader(core);
  }

  function headerWithParenthetical(header) {
    const match = String(header || "").trim().match(/^([^(]+?)\s*(\([^)]+\))\s*$/);
    if (!match) return "";
    const main = titleFromHeader(match[1]);
    return main ? main + " " + match[2] : "";
  }

  function frhRotationName(named, lines) {
    if (!named || named.name !== "Tire rotation w/ balance") return named;
    const blob = [named.sourceHeader || ""].concat(lines || []).join(" ");
    if (/\d{2}\s*TS\b/i.test(blob) && /LIFETIME/i.test(blob)) {
      return { name: "Tire rotation w/ lifetime balance recheck", confident: true };
    }
    return named;
  }

  // A job over 4.0 hrs or a page over 12.0 hrs gets a yellow flag.
  const JOB_HOURS_LIMIT = 40;
  const TICKET_HOURS_LIMIT = 120;

  function hoursLookWrong(jobs) {
    const list = jobs || [];
    const total = list.reduce(function (sum, job) { return sum + (Number(job && job.tenths) || 0); }, 0);
    return total > TICKET_HOURS_LIMIT || list.some(function (job) { return (Number(job && job.tenths) || 0) > JOB_HOURS_LIMIT; });
  }

  function leadBeforeLabor(line) {
    const source = glueSplitArticle(normalizeOcrDigits(line));
    const match = source.match(/^(.*?)(?:^|\s)\d{9}\b/);
    return match ? match[1].trim() : "";
  }

  function sameNineSection(header, lead) {
    const current = String(header || "").toUpperCase();
    const next = String(lead || "").toUpperCase();
    if (!current || !next) return false;
    if (current === next) return true;
    const keys = ["OIL", "SPARK", "COOLANT", "CVT", "TRANSMISSION", "DIFF", "BRAKE", "INSPECTION", "ALIGN", "ROTAT", "BALANCE", "BATTERY", "COURTESY", "TPMS"];
    return keys.some((key) => current.includes(key) && next.includes(key));
  }

  function laborNumbersFromLine(line) {
    const found = [];
    function add(digits) {
      if (!isLaborArticle(digits)) return;
      if (found.some((item) => item.digits === digits)) return;
      found.push({ digits, tenths: Number(digits.slice(0, 2)) });
    }
    const source = glueSplitArticle(normalizeOcrDigits(line));
    const bounded = [];
    const boundedRe = /(?:^|\D)(\d{9})(?!\d)/g;
    let boundedMatch;
    while ((boundedMatch = boundedRe.exec(source))) bounded.push(boundedMatch[1]);
    bounded.forEach(add);
    String(source).split(/\s+/).forEach((token) => {
      const repaired = repairArticleToken(token);
      if (repaired) add(repaired);
    });
    // Three groups of three digits split by spaces or dashes are never read as
    // an article: that is the shape of a store or customer phone number.
    return found;
  }

  function isSectionHeading(line) {
    if (line.length < 3 || line.length > 90) return false;
    if ((line.match(/[A-Za-z]/g) || []).length < 3) return false;
    if (/[@$]/.test(line) || /\d{5,}/.test(line)) return false;
    if (/\b\d{3}[-.)\s]\d{3}\b/.test(line)) return false;
    const upper = line.toUpperCase();
    if (/^(QTY|QUANTITY|PRICE|AMOUNT|TOTAL|SUBTOTAL|TAX|LABOR|PART|PARTS|DESCRIPTION|PAGE|PHONE|DATE)\b/.test(upper)) return false;
    if (/OIL\s*CHANGE|SPARK\s*PLUG|COOLANT|CVT|TRANSMISSION|DIFF|BRAKE\s*FLUID|INSPECTION|TIRE\s*ROTATION|TIRE\s*BALANCE|BALANCE\s*RECHECK|COURTESY|BATTERY|TIRE\s*PRESSURE|ALIGNMENT/.test(upper)) {
      return true;
    }
    const words = line.replace(/\([^)]*\)/g, " ").trim().split(/\s+/).filter(Boolean);
    const letters = line.match(/[A-Za-z]/g) || [];
    const uppers = letters.filter((ch) => ch === ch.toUpperCase() && ch !== ch.toLowerCase());
    return words.length >= 3 && letters.length > 0 && uppers.length / letters.length >= 0.8 && !/\d/.test(line);
  }

  function vehicleFromLine(line) {
    const match = String(line || "").match(/\b((?:19|20)\d{2})\b\s+(.+)$/);
    if (!match) return "";
    const tokens = [];
    for (const token of match[2].split(/\s+/)) {
      if (!token) continue;
      if (tokens.length >= 6) break;
      if (/^\d{5,}$/.test(token) || /^\d+\.\d+/.test(token)) break;
      if (/^(?:description|article|technician|tech|page|vin|lic|mileage|frh|hours|qty)$/i.test(token)) break;
      tokens.push(token);
    }
    const words = tokens.map(titleModel).filter(Boolean);
    if (!matchMake(words)) return "";
    return match[1] + " " + words.join(" ");
  }

  const VEHICLE_MAKES = [
    { name: "Land Rover", aliases: ["land rover"] },
    { name: "Chevrolet", aliases: ["chevrolet", "chevy"] },
    { name: "Mercedes", aliases: ["mercedes", "mercedes benz"] },
    { name: "VW", aliases: ["vw", "volkswagen"] },
    { name: "Subaru", aliases: ["subaru"] },
    { name: "Toyota", aliases: ["toyota"] },
    { name: "Honda", aliases: ["honda"] },
    { name: "Ford", aliases: ["ford"] },
    { name: "GMC", aliases: ["gmc"] },
    { name: "Nissan", aliases: ["nissan"] },
    { name: "Hyundai", aliases: ["hyundai"] },
    { name: "Kia", aliases: ["kia"] },
    { name: "Mitsubishi", aliases: ["mitsubishi"] },
    { name: "Mazda", aliases: ["mazda"] },
    { name: "Jeep", aliases: ["jeep"] },
    { name: "Dodge", aliases: ["dodge"] },
    { name: "Ram", aliases: ["ram"] },
    { name: "Chrysler", aliases: ["chrysler"] },
    { name: "BMW", aliases: ["bmw"] },
    { name: "Audi", aliases: ["audi"] },
    { name: "Lexus", aliases: ["lexus"] },
    { name: "Acura", aliases: ["acura"] },
    { name: "Infiniti", aliases: ["infiniti"] },
    { name: "Buick", aliases: ["buick"] },
    { name: "Cadillac", aliases: ["cadillac"] },
    { name: "Lincoln", aliases: ["lincoln"] },
    { name: "Tesla", aliases: ["tesla"] },
    { name: "Volvo", aliases: ["volvo"] },
    { name: "Mini", aliases: ["mini"] },
    { name: "Porsche", aliases: ["porsche"] }
  ];

  const MODEL_UPPER = {
    gt: "GT", gti: "GTI", gts: "GTS", awd: "AWD", fwd: "FWD", rwd: "RWD",
    "4wd": "4WD", se: "SE", le: "LE", lx: "LX", ex: "EX", si: "SI", st: "ST",
    rs: "RS", srt: "SRT", rt: "RT", xle: "XLE", lt: "LT", ls: "LS", ltz: "LTZ", z71: "Z71",
    sx: "SX", sxl: "SXL", xse: "XSE", sel: "SEL", ses: "SES", slt: "SLT", sle: "SLE", gls: "GLS"
  };

  function repairYearToken(token) {
    const digits = String(token || "")
      .replace(/[Oo]/g, "0")
      .replace(/[Iil|]/g, "1")
      .replace(/[Ss]/g, "5")
      .replace(/[Zz]/g, "2")
      .replace(/\D/g, "");
    if (/^(?:19|20)\d{2}$/.test(digits)) return digits;
    return "";
  }

  function takeYear(tokens) {
    const limit = Math.min(tokens.length, 6);
    for (let i = 0; i < limit; i += 1) {
      const single = repairYearToken(tokens[i]);
      if (single) return { year: single, rest: tokens.slice(i + 1) };
      if (i + 1 < tokens.length && String(tokens[i]).length <= 2 && String(tokens[i + 1]).length <= 2) {
        const joined = repairYearToken(String(tokens[i]) + String(tokens[i + 1]));
        if (joined) return { year: joined, rest: tokens.slice(i + 2) };
      }
    }
    return { year: "", rest: tokens };
  }

  function matchMake(words) {
    const folded = words.map((word) => foldToken(word));
    for (let i = 0; i < folded.length; i += 1) {
      for (let m = 0; m < VEHICLE_MAKES.length; m += 1) {
        const make = VEHICLE_MAKES[m];
        for (let a = 0; a < make.aliases.length; a += 1) {
          const aliasTokens = foldOcr(make.aliases[a]).split(" ").filter(Boolean);
          if (!aliasTokens.length || i + aliasTokens.length > folded.length) continue;
          let ok = true;
          for (let k = 0; k < aliasTokens.length; k += 1) {
            if (editDistance(folded[i + k], aliasTokens[k]) > tokenAllowance(aliasTokens[k])) {
              ok = false;
              break;
            }
          }
          if (ok) return { name: make.name, index: i, used: aliasTokens.length };
        }
      }
    }
    return null;
  }

  function titleModel(word) {
    const repaired = String(word || "")
      .replace(/([A-Za-z])0(?=[A-Za-z])/g, function (match, letter) { return letter + "O"; })
      .replace(/([A-Za-z])1(?=[A-Za-z])/g, function (match, letter) { return letter + "I"; })
      .replace(/^1(?=[A-Za-z])/, "I")
      .replace(/[Oo]/g, function (ch, index, source) {
        if (/\d/.test(source.charAt(index - 1)) || /\d/.test(source.charAt(index + 1))) return "0";
        return ch;
      });
    word = repaired;
    if (/[a-z]/i.test(word) && /\d/.test(word)) return String(word).toUpperCase();
    const key = String(word || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    if (/^\d{2,4}$/.test(key)) return key;
    if (!key || !/[a-z]/.test(key)) return "";
    if (MODEL_UPPER[key]) return MODEL_UPPER[key];
    return key.charAt(0).toUpperCase() + key.slice(1);
  }

  function isVehicleDetailsLabel(line) {
    const compact = foldOcr(line).replace(/[^a-z]/g, "");
    const target = "vehicledetails";
    if (!compact) return false;
    if (compact.includes(target)) return true;
    if (Math.abs(compact.length - target.length) > 3) return false;
    return editDistance(compact, target) <= 2;
  }

  function isEngineLine(line) {
    const upper = String(line || "").toUpperCase();
    if (/\b\d(?:[.,]\d+)?\s*L\b/.test(upper)) return true;
    if (/\b(?:V|I|L)\d\b/.test(upper) && /\b(?:FI|GAS|DIESEL|HYBRID|FHEV|ENGINE|EV)\b/.test(upper)) return true;
    if (/\b(?:FHEV|EV-GAS|FULL HYBRID)\b/.test(upper) && /\d/.test(upper)) return true;
    return false;
  }

  function isVehicleStop(line) {
    const upper = String(line || "").toUpperCase();
    if (/\bVIN\b/.test(upper)) return true;
    if (/\bLIC\b|\bLICENSE\b|\bPLATE\b/.test(upper)) return true;
    if (/\bMILEAGE\b|\bODOMETER\b|\bMILES\b/.test(upper)) return true;
    if (isEngineLine(upper)) return true;
    return false;
  }

  function isCustomerDetailsLabel(line) {
    const compact = foldOcr(line).replace(/[^a-z]/g, "");
    return compact.includes("customerdetails") || compact.includes("customerinformation");
  }

  function isDetailsWord(line) {
    const compact = foldOcr(line).replace(/[^a-z]/g, "");
    return compact === "details" || compact.startsWith("details");
  }

  function isVehicleWord(line) {
    const compact = foldOcr(line).replace(/[^a-z]/g, "");
    if (!compact || compact.length > 10) return false;
    return compact === "vehicle" || editDistance(compact, "vehicle") <= 1;
  }

  function isJobHeaderLine(line) {
    return /OIL|SPARK|COOLANT|CVT|TRANSMISSION|DIFF|BRAKE|INSPECTION|TIRE|BATTERY|ALIGNMENT|WIPER|FILTER|COURTESY|ROTATION|BALANCE|FLUSH/i.test(line);
  }

  function vehicleRemainder(line) {
    const compact = foldOcr(line).replace(/[^a-z]/g, "");
    const target = "vehicledetails";
    if (Math.abs(compact.length - target.length) <= 3 && editDistance(compact, target) <= 2) return "";
    const match = String(line || "").match(/detai\w*\s*:?\s*(.*)$/i);
    return match ? cleanText(match[1]) : "";
  }

  function vehicleFromDetailText(text) {
    const raw = String(text || "").replace(/[,:#]/g, " ").split(/\s+/).filter(Boolean);
    const tokens = [];
    for (let i = 0; i < raw.length; i += 1) {
      if (isVehicleStop(raw[i])) break;
      if (/^(?:vin|lic|license|plate|mileage|odometer)$/i.test(raw[i])) break;
      if (/^tech(?:nician)?$/i.test(raw[i]) || /^t#$/i.test(raw[i])) break;
      if (/^\d{5,}$/.test(raw[i])) break;
      if (raw[i] === "[" || /^\[/.test(raw[i])) {
        if (!/\]$/.test(raw[i])) {
          while (i + 1 < raw.length && raw[i + 1] !== "]") i += 1;
          if (raw[i + 1] === "]") i += 1;
        }
        continue;
      }
      if (/^(?:description|article|frh|hours|qty|id)$/i.test(raw[i].replace(/[^A-Za-z]/g, ""))) break;
      tokens.push(raw[i]);
    }
    const taken = takeYear(tokens);
    if (!taken.year) return { vehicle: "", confident: false };
    const make = matchMake(taken.rest);
    let modelWords = taken.rest;
    let makeName = "";
    if (make) {
      makeName = make.name;
      modelWords = taken.rest.slice(make.index + make.used);
    }
    const model = modelWords.map(titleModel).filter((word) => {
      const letters = String(word || "").replace(/[^A-Za-z]/g, "");
      return letters.length >= 2 || /\d/.test(word || "");
    }).join(" ");
    if (!makeName && model.replace(/[^A-Za-z]/g, "").length < 3) {
      return { vehicle: "", confident: false };
    }
    const vehicle = [taken.year, makeName, model].filter(Boolean).join(" ");
    if (/\b(?:vin|lic|plate|mileage)\b/i.test(vehicle)) return { vehicle: "", confident: false };
    return { vehicle: vehicle, confident: Boolean(makeName) };
  }

  function parseVehicleDetails(text) {
    const lines = String(text || "").replace(/\r/g, "").split("\n").map((line) => line.trim()).filter(Boolean);
    let start = -1;
    for (let i = 0; i < lines.length; i += 1) {
      if (isCustomerDetailsLabel(lines[i])) continue;
      if (isVehicleDetailsLabel(lines[i])) {
        start = i;
        break;
      }
      if (isVehicleWord(lines[i]) && lines[i + 1] && isDetailsWord(lines[i + 1])) {
        start = i + 1;
        break;
      }
    }
    if (start < 0) return { vehicle: "", confident: false };
    const collected = [];
    const inline = vehicleRemainder(lines[start]);
    if (inline && !isVehicleStop(inline) && !isEngineLine(inline) && !isJobHeaderLine(inline)) collected.push(inline);
    for (let i = start + 1; i < lines.length && collected.length < 4; i += 1) {
      if (isVehicleStop(lines[i]) || isEngineLine(lines[i]) || isJobHeaderLine(lines[i]) || /\b(?:DESCRIPTION|ARTICLE|FRH)\b/i.test(lines[i])) break;
      if (/^TECH(?:NICIAN)?\b/i.test(lines[i]) || /^T#\b/i.test(lines[i])) break;
      collected.push(lines[i]);
    }
    const parsed = vehicleFromDetailText(collected.join(" "));
    if (/\b(?:vin|lic|license|plate|mileage|odometer)\b/i.test(parsed.vehicle)) {
      return { vehicle: "", confident: false };
    }
    return parsed;
  }

  function articleColumnCrop(width, height) {
    const w = Math.max(1, Math.round(Number(width) || 0));
    const h = Math.max(1, Math.round(Number(height) || 0));
    const x = Math.round(w * 0.28);
    const y = Math.round(h * 0.18);
    return {
      x: x,
      y: y,
      width: Math.max(1, Math.min(w - x, Math.round(w * 0.42))),
      height: Math.max(1, Math.min(h - y, Math.round(h * 0.62)))
    };
  }

  function vehicleDetailCrop(width, height) {
    const w = Math.max(1, Math.round(Number(width) || 0));
    const h = Math.max(1, Math.round(Number(height) || 0));
    const cropWidth = Math.max(1, Math.round(w * 0.5));
    const cropHeight = Math.max(1, Math.round(h * 0.25));
    return {
      x: Math.max(0, w - cropWidth),
      y: 0,
      width: cropWidth,
      height: cropHeight,
      scale: 2
    };
  }

  function isFluidService(name) {
    const text = " " + foldOcr(name) + " ";
    if (!text.trim()) return false;
    const phrases = [
      "oil change", " lof ", " oil ", "coolant", "antifreeze", "cvt", "transmission",
      "transfer case", "brake fluid", "power steering", "front diff", "rear diff",
      "front differential", "rear differential", "diff service", "differential"
    ];
    return phrases.some((phrase) => text.includes(phrase));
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

  function normalizeFluidUnit(unit) {
    const value = String(unit || "").toLowerCase();
    if (/^qts?$|^quarts?$/.test(value)) return "qt";
    if (/^gals?$|^gallons?$/.test(value)) return "gal";
    if (value === "ml") return "ml";
    if (value === "oz") return "oz";
    if (value === "l" || /^liters?$/.test(value)) return "L";
    return "";
  }

  function fluidViscosity(line) {
    const match = String(line || "").match(/\b(\d{1,2})\s*W\s*-?\s*(\d{2,3})\b/i);
    if (!match) return "";
    return match[1] + "W-" + match[2];
  }

  function fluidAmount(line) {
    const source = String(line || "");
    const unitRe = /(\d+(?:\.\d+)?)\s*(qt|qts|quart|quarts|gal|gals|gallon|gallons|ml|oz|liter|liters)\b/ig;
    let match;
    while ((match = unitRe.exec(source))) {
      const before = source.slice(Math.max(0, match.index - 4), match.index);
      if (/w-?\s*$/i.test(before)) continue;
      return { qty: match[1], unit: normalizeFluidUnit(match[2]) };
    }
    const column = source.match(/\b\d{6,9}\s+\d{2}\s+(\d+(?:\.\d+)?)(?!\d)\s*(qt|qts|quart|quarts|gal|gals|gallon|gallons|ml|oz|liter|liters)?\b/i);
    if (!column) return null;
    return { qty: column[1], unit: normalizeFluidUnit(column[2] || "") };
  }

  function parseFluidLine(line) {
    const raw = cleanText(line);
    if (!raw || raw.length > 160) return null;
    if (/\$/.test(raw)) {
      // Prices are ignored. A fluid can still be read from the rest of the line.
    }
    if (/\bfilters?\b/i.test(raw)) return null;
    if (/\b(wipers?|washers?|plugs?|gaskets?|bolts?|hoses?|clamps?|tires?|batter(?:y|ies)|pads?|rotors?|blades?)\b/i.test(raw)) return null;
    const viscosity = fluidViscosity(raw);
    const dot = raw.match(/\bDOT\s*([34])\s*(?:\/\s*([34]))?\b/i);
    const gearViscosity = viscosity && Number(viscosity.split("W")[0]) >= 70;
    const coolant = /\b(coolant|antifreeze)\b/i.test(raw);
    const cvt = /\bcvt\b/i.test(raw) || (/\btransmission\b/i.test(raw) && /\bfluid\b/i.test(raw));
    const brake = (/\bbrake\b/i.test(raw) && /\bfluid\b/i.test(raw)) || Boolean(dot);
    const gear = /\bgear\b/i.test(raw) || (gearViscosity && /\b(oil|diff|fluid)\b/i.test(raw));
    const oil = /\boil\b/i.test(raw) && !gear && !brake;
    if (!viscosity && !dot && !coolant && !cvt && !brake && !gear && !oil) return null;
    const amount = fluidAmount(raw);
    if (!amount || !amount.qty) return null;
    let name = "";
    if (brake) {
      if (dot && dot[2]) name = "DOT " + dot[1] + "/" + dot[2] + " brake fluid";
      else if (dot) name = "DOT " + dot[1] + " brake fluid";
      else name = "Brake fluid";
    } else if (cvt) {
      name = "CVT fluid";
    } else if (coolant) {
      name = "Coolant";
    } else if (gear) {
      name = viscosity ? viscosity + " gear oil" : "Gear oil";
    } else if (viscosity && (oil || /synthetic/i.test(raw))) {
      name = /synthetic/i.test(raw) ? viscosity + " synthetic" : viscosity + " oil";
    } else if (oil) {
      name = "Oil";
    } else {
      return null;
    }
    if (/\$|article|vin|phone/i.test(name)) return null;
    return { name: name, qty: String(amount.qty), unit: amount.unit || "" };
  }

  function fluidsFromLines(lines) {
    const fluids = [];
    (lines || []).forEach((line) => {
      const fluid = parseFluidLine(line);
      if (!fluid) return;
      const key = fluid.name + "|" + fluid.qty + "|" + fluid.unit;
      if (fluids.some((item) => item.name + "|" + item.qty + "|" + item.unit === key)) return;
      fluids.push(fluid);
    });
    return fluids;
  }

  function parseFluidAmount(text) {
    const match = cleanText(text).match(/^(\d+(?:\.\d+)?)\s*([a-zA-Z]+)?$/);
    if (!match) return null;
    const unit = match[2] ? normalizeFluidUnit(match[2]) : "";
    if (match[2] && !unit) return null;
    return { qty: match[1], unit: unit };
  }

  function cleanFluids(value) {
    if (!Array.isArray(value)) return [];
    const fluids = [];
    value.forEach((item) => {
      if (!item || typeof item !== "object") return;
      const name = cleanText(item.name);
      const qty = String(item.qty == null ? "" : item.qty).trim();
      const unit = normalizeFluidUnit(item.unit);
      if (!name || name.length > 80 || /\$/.test(name) || /\d{6,}/.test(name)) return;
      if (!/^\d+(?:\.\d+)?$/.test(qty)) return;
      fluids.push({ name: name, qty: qty, unit: unit });
    });
    return fluids.slice(0, 8);
  }

  function checklistOrder(jobs) {
    return (jobs || []).slice().sort((a, b) => {
      const checked = Number(Boolean(a && a.checked)) - Number(Boolean(b && b.checked));
      if (checked) return checked;
      return (Number(a && a.position) || 0) - (Number(b && b.position) || 0);
    });
  }

  function dropSlot(centers, origin, mid) {
    let slot = 0;
    const list = centers || [];
    for (let index = 0; index < list.length; index += 1) {
      if (index === origin) continue;
      if (mid > list[index]) slot += 1;
    }
    return slot;
  }

  function scrollVelocity(pointerY, topEdge, bottomEdge) {
    const y = Number(pointerY);
    if (y < topEdge) return -Math.max(2, Math.round((topEdge - y) / 3));
    if (y > bottomEdge) return Math.max(2, Math.round((y - bottomEdge) / 3));
    return 0;
  }

  function positionWrites(jobs, orderedIds) {
    const pos = new Map((jobs || []).map((job) => [job.id, job.position]));
    const at = new Map((jobs || []).map((job) => [job.position, job.id]));
    const occupied = new Set(pos.values());
    let spare = null;
    for (let slot = 49; slot >= 0; slot -= 1) {
      if (!occupied.has(slot)) {
        spare = slot;
        break;
      }
    }
    if (spare == null) throw new Error("Could not save the order.");
    const writes = [];
    function place(id, position) {
      const old = pos.get(id);
      if (old === position) return old;
      writes.push({ id: id, position: position });
      at.delete(old);
      pos.set(id, position);
      at.set(position, id);
      return old;
    }
    (orderedIds || []).forEach((id, target) => {
      if (pos.get(id) === target) return;
      const occupant = at.get(target);
      if (occupant && occupant !== id) place(occupant, spare);
      const freed = place(id, target);
      spare = freed;
    });
    return writes;
  }

  function formatFluid(fluid) {
    if (!fluid || !fluid.name) return "";
    const amount = [fluid.qty, fluid.unit].filter(Boolean).join(" ");
    return amount ? fluid.name + ": " + amount : fluid.name;
  }

  function mergeParsedFluids(existing, parsed) {
    const jobs = existing || [];
    const used = new Set();
    const updates = [];
    (parsed || []).forEach((incoming) => {
      if (!incoming) return;
      const fluids = cleanFluids(incoming.fluids);
      if (!fluids.length) return;
      const wanted = foldOcr(incoming.name);
      const candidates = [];
      jobs.forEach((job, index) => {
        if (used.has(index) || !job) return;
        if (foldOcr(job.name) !== wanted) return;
        candidates.push(index);
      });
      if (!candidates.length) return;
      let index = candidates[0];
      if (incoming.tenths != null) {
        const exact = candidates.find((item) => jobs[item].tenths === incoming.tenths);
        if (exact != null) index = exact;
      }
      used.add(index);
      const current = cleanFluids(jobs[index].fluids);
      const merged = current.slice();
      fluids.forEach((fluid) => {
        const key = fluid.name.toLowerCase() + "|" + fluid.qty + "|" + fluid.unit;
        if (merged.some((item) => item.name.toLowerCase() + "|" + item.qty + "|" + item.unit === key)) return;
        merged.push(fluid);
      });
      const capped = merged.slice(0, 8);
      if (capped.length === current.length) return;
      updates.push({ id: jobs[index].id, fluids: capped });
    });
    return updates;
  }

  function mergeParsedJobs(existing, parsed) {
    const jobs = existing || [];
    const used = new Set();
    const added = [];
    (parsed || []).forEach((incoming) => {
      if (!incoming || !cleanText(incoming.name)) return;
      const wanted = foldOcr(incoming.name);
      let match = -1;
      jobs.forEach((job, index) => {
        if (used.has(index) || match >= 0 || !job) return;
        if (foldOcr(job.name) === wanted) match = index;
      });
      if (match >= 0) {
        used.add(match);
        return;
      }
      added.push({
        name: cleanText(incoming.name),
        tenths: incoming.tenths,
        fluids: cleanFluids(incoming.fluids),
        uncertainHours: Boolean(incoming.lowConfidence || incoming.uncertainHours),
        sourceHeader: incoming.sourceHeader || "",
        sourceArticle: incoming.sourceArticle || "",
        sourceTenths: incoming.sourceTenths
      });
    });
    return {
      fluidUpdates: mergeParsedFluids(existing, parsed),
      added: added
    };
  }

  function isMissingFluidsColumn(message) {
    const text = String(message || "");
    return /fluids/i.test(text) && /column|schema|does not exist/i.test(text);
  }

  function isMissingRulesTable(message) {
    const text = String(message || "");
    return /job_name_rules/i.test(text) && /relation|table|schema|does not exist|column/i.test(text);
  }

  // A page that prints any 9-digit labor article is the old format, so its
  // 7-digit part lines never carry hours, whatever numbers follow them.
  function hasNineDigitLabor(text) {
    return String(text || "").split(/\n/).some((line) => laborNumbersFromLine(line).length > 0);
  }

  function isFrhLayout(text) {
    const source = String(text || "");
    if (hasNineDigitLabor(source)) return false;
    if (/FRH[\s\S]{0,80}Hours/i.test(source)) return true;
    if (/\d{7}\s+\d{2}\s*TS\b/i.test(source)) return true;
    const lines = source.split(/\n/).map((line) => line.trim()).filter(Boolean);
    if (lines.some((line) => frhFromLine(line))) return true;
    for (let i = 0; i < lines.length; i += 1) {
      const article = sevenDigitArticle(lines[i]);
      if (!article || /\b(?:qt|qts|gal|gals|oz)\b/i.test(lines[i])) continue;
      for (let j = i + 1; j <= i + 2 && j < lines.length; j += 1) {
        if (hoursOnlyTenths(lines[j]) != null) {
          const barePair = /^\d{2}$/.test(normalizeOcrHours(lines[j]).trim());
          if (!(barePair && /^[01]/.test(article) && !/TN/i.test(lines[i]))) return true;
        }
        if (sevenDigitArticle(lines[j]) || /\d{9}/.test(lines[j])) break;
      }
    }
    return false;
  }

  function normalizeOcrHours(line) {
    return String(line || "")
      .replace(/[Oo](?=\s*\.\s*\d)/g, "0")
      .replace(/(\d)\s*\.\s*(\d{1,2})/g, function (match, whole, frac) { return whole + "." + frac; });
  }

  function repairHoursToken(token) {
    const map = { o: "0", O: "0", i: "1", I: "1", l: "1", "|": "1", z: "2", Z: "2", s: "5", S: "5" };
    return String(token || "").replace(/[oOiIl|zZsS]/g, function (ch) { return map[ch]; }).replace(/\s+/g, "");
  }

  function tenthsFromHoursToken(token) {
    const repaired = repairHoursToken(token);
    if (/^\d+\.\d{1,2}$/.test(repaired)) {
      const tenths = toTenths(repaired);
      return tenths > 0 && tenths <= 999 ? tenths : null;
    }
    if (/^\d{2}$/.test(repaired)) {
      const tenths = Number(repaired);
      return tenths > 0 && tenths <= 99 ? tenths : null;
    }
    return null;
  }

  function hoursTokenFromTail(after) {
    const source = String(after || "").replace(/\b\d+\.\d{2}\b/g, function (token) {
      return isPriceAmount(token) ? " " : token;
    });
    const decimals = source.match(/\b[\doOiIl|zZsS]+\s*\.\s*[\doOiIl|zZsS]{1,2}\b/g) || [];
    for (let i = 0; i < decimals.length; i += 1) {
      const repaired = repairHoursToken(decimals[i]);
      if (/^\d+\.\d{1,2}$/.test(repaired) && !isPriceAmount(repaired) && toTenths(repaired) < 100) return repaired;
    }
    const compact = source.match(/\b\d{2}\b|\b[\doOiIl|zZsS]{2}\b/g) || [];
    for (let i = 0; i < compact.length; i += 1) {
      const repaired = repairHoursToken(compact[i]);
      if (/^\d{2}$/.test(repaired)) return repaired;
    }
    return "";
  }

  function sevenDigitArticle(line) {
    if (/\d{9}/.test(line || "")) return "";
    const match = String(line || "").match(/(?:^|\D)(\d{7})(?!\d)/);
    return match ? match[1] : "";
  }

  function frhFromLine(line) {
    const normalized = normalizeOcrHours(normalizeOcrDigits(line));
    if (/\b(?:qt|qts|gal|gals|oz|ml)\b/i.test(normalized) || /\d\s*W\s*-?\s*\d/i.test(normalized)) return null;
    const article = sevenDigitArticle(normalized);
    if (!article) return null;
    const at = normalized.match(/(?:^|\D)\d{7}(?!\d)/);
    let after = normalized.slice(at.index + at[0].length);
    const hadMarkedTech = /^\s*\d{2}\s*T[SN]\b/i.test(after);
    after = after.replace(/^\s*\d{2}\s*T[SN]\b/i, " ");
    const bareTech = after.match(/^\s*\d{2}\b(\s+(?:\d+\.\d{1,2}|\d{2})\b[\s\S]*)$/);
    if (bareTech) after = bareTech[1];
    const token = hoursTokenFromTail(after);
    if (!token) return null;
    if (/^[01]/.test(article) && !hadMarkedTech && !bareTech && /^\d{2}$/.test(token) && !/\d+\.\d/.test(after)) return null;
    const tenths = tenthsFromHoursToken(token);
    if (tenths == null || tenths <= 0 || tenths > 60) return null;
    return { article: article, tenths: tenths };
  }

  function textBeforeArticle(line) {
    const match = String(line || "").match(/^(.*?)(?:^|\s)\d{7}(?!\d)/);
    return match ? match[1].trim() : "";
  }

  function sameFrhSection(header, lead) {
    const current = String(header || "").toUpperCase();
    const next = String(lead || "").toUpperCase();
    if (!current || !next) return false;
    if (/\b(?:LABOR|RESET|DISC|CHARGE)\b/.test(next)) return true;
    if (/INSPECTION/.test(current) && /INSPECTION/.test(next)) return true;
    if (/ALIGN/.test(current) && /ALIGN/.test(next)) return true;
    if (/(?:ROTAT|BALANCE)/.test(current) && /(?:ROTAT|BALANCE|TIRE)/.test(next)) return true;
    if (/TPMS/.test(current) && /TPMS/.test(next)) return true;
    return false;
  }

  function hoursOnlyTenths(line) {
    const normalized = repairHoursToken(normalizeOcrHours(line).trim());
    if (!/^\d+\.\d{1,2}$/.test(normalized) && !/^\d{2}$/.test(normalized)) return null;
    return tenthsFromHoursToken(normalized);
  }

  function isTicketFooter(line) {
    const text = String(line || "").trim();
    if (!text) return false;
    if (/^\[\d+\]\s*-/.test(text)) return true;
    if (/this charge represents/i.test(text)) return true;
    if (/flat rate charged/i.test(text)) return true;
    if (/mitchell labor/i.test(text)) return true;
    if (/^PSI\b/i.test(text)) return true;
    if (/^Torque\b/i.test(text)) return true;
    if (/^OE\s*:/i.test(text)) return true;
    if (/parts\s+return/i.test(text)) return true;
    if (/^page\s+\d+\s+of\s+\d+/i.test(text)) return true;
    return false;
  }

  function isGibberishText(text) {
    const words = String(text || "").toLowerCase().match(/[a-z]{2,}/g) || [];
    if (words.length < 4) return false;
    const solid = words.filter((word) => word.length >= 4 && /[aeiou]/.test(word));
    return solid.length / words.length <= 0.34;
  }

  const UNREADABLE_JOB = "Unreadable job — check this line";

  function settleJobName(named) {
    if (!named || !named.name) return named;
    if (named.confident) return named;
    if (!isGibberishText(named.name)) return named;
    return { name: UNREADABLE_JOB, confident: false };
  }

  function alignmentRank(name) {
    if (name === "Alignment recheck") return 3;
    if (name === "Alignment check") return 2;
    if (name === "Alignment") return 1;
    return 0;
  }

  function dedupeJobs(list) {
    const kept = [];
    (list || []).forEach((job) => {
      const article = job && job.sourceArticle ? String(job.sourceArticle) : "";
      if (!article) {
        kept.push(job);
        return;
      }
      const sameName = kept.findIndex((item) => item.sourceArticle === article && item.name === job.name);
      if (sameName >= 0) return;
      const family = kept.findIndex((item) => {
        return item.sourceArticle === article && alignmentRank(item.name) && alignmentRank(job.name);
      });
      if (family >= 0) {
        if (alignmentRank(job.name) > alignmentRank(kept[family].name)) kept[family] = job;
        return;
      }
      kept.push(job);
    });
    return kept;
  }

  function readingLines(text, options) {
    const marked = options && Array.isArray(options.lines) ? options.lines : null;
    if (marked && marked.length) {
      return marked.map((line) => ({
        raw: String(line && line.text != null ? line.text : line || ""),
        bold: Boolean(line && line.bold),
        confidence: line && line.confidence != null && line.confidence !== "" ? Number(line.confidence) : null
      }));
    }
    return String(text || "").replace(/\r/g, "").split("\n").map((raw) => ({
      raw: raw,
      bold: false,
      confidence: null
    }));
  }

  function lowerScore(left, right) {
    const a = Number.isFinite(left) ? left : null;
    const b = Number.isFinite(right) ? right : null;
    if (a == null) return b;
    if (b == null) return a;
    return Math.min(a, b);
  }


  // The table header row: "Description  Article Number  T#  Qty  Part  Labor".
  // Jobs only live below it.
  function isTableHeaderLine(line) {
    const words = String(line || "").split(/\s+/).filter(Boolean);
    if (!words.length) return false;
    const first = privacyWordKey(words[0]);
    if (!first || Math.abs(first.length - 11) > 2 || editDistance(first.toLowerCase(), "description") > 2) return false;
    if (words.length === 1) return true;
    const rest = words.slice(1).map(privacyWordKey).filter(Boolean);
    const columns = ["ARTICLE", "NUMBER", "CUSTOMER", "REQUEST", "QTY", "PART", "LABOR", "EXT", "FRH", "HOURS", "ID"];
    return rest.some((word) => columns.some((column) => word === column || (word.length >= 4 && editDistance(word.toLowerCase(), column.toLowerCase()) <= 1)));
  }

  // Store header, customer block, footer, and footnote text. Never a job name
  // and never a section header.
  function isNonJobText(line) {
    const text = String(line || "").trim();
    if (!text) return false;
    if (isTicketFooter(text)) return true;
    if (/(?:^|\D)\d{3}[\s.-]\d{3}[\s.-]\d{4}(?!\d)/.test(text)) return true;
    // A partial phone number next to a state, such as "Sample Beach, Zz. .010.0199".
    if (/(?:^|\D)\d{3}[\s.-]\d{4}(?!\d)/.test(text) && /,\s*[A-Za-z]{2}\b\.?(?:\s|$)/.test(text)) return true;
    if (/\S+@\S+\.\S+/.test(text) || /\bwww\.|\.com\b|\.net\b/i.test(text)) return true;
    if (/\bpay\s*type\b/i.test(text)) return true;
    if (/\bworkorder\d*\s*_\s*\w+/i.test(text)) return true;
    if (/^\W*\d\W{0,3}-?\s*this charge/i.test(text)) return true;
    if (/\b\d{1,2}\/\d{1,2}\s*R\s*\d{2}\b/i.test(text)) return true;
    if (/\b\d{1,6}\s+[A-Za-z]+\s+(?:st|street|rd|road|ave|avenue|blvd|boulevard|dr|drive|hwy|highway|ln|lane|pkwy|way|ct|court)\b\.?/i.test(text)) return true;
    if (/^(?:customer|vehicle)\s+details\b/i.test(text)) return true;
    if (/\bretail\s+work\s+order\b/i.test(text)) return true;
    return false;
  }

  // A line that names a job: it has real words and is not store, customer,
  // footer, or footnote text.
  function isJobTextLine(line) {
    const text = String(line || "").trim();
    if (!text || isNonJobText(text)) return false;
    const letters = text.replace(/\d[\d\s-]{5,}\d/g, " ").match(/[A-Za-z]/g) || [];
    return letters.length >= 3;
  }


  // Whitelist: a labor article is 9 digits printed in a row, first digit 0 or 1,
  // not 00. Store ZIPs (32548-4025 -> 3...), phone pieces (850...), and other
  // header or footer numbers are never labor articles.
  function isLaborArticle(digits) {
    return /^[01]\d{8}$/.test(String(digits || "")) && !/^00/.test(String(digits || ""));
  }

  // Footer and footnote rows that never name or carry a job.
  function isFooterRow(line) {
    const text = String(line || "").trim();
    if (!text) return false;
    if (isTicketFooter(text)) return true;
    return /^\W*(?:OE|PSI|Torque|Pay\s*Type|Parts\s+Return)\b/i.test(text)
      || /this charge represents|flat rate charged|mitchell labor|\bworkorder\d*\s*_|\bwww\./i.test(text);
  }

  function parseWorkOrderText(text, options) {
    const tokens = (options && options.tokens) || [];
    const nameRules = (options && options.rules) || [];
    const records = readingLines(text, options);
    const sourceText = String(text || "") || records.map((record) => record.raw).join("\n");
    const frhMode = isFrhLayout(sourceText);
    let heading = "";
    let block = [];
    let headerLocked = false;
    let flushLines = [];
    let vehicle = "";
    let year = "";
    let make = "";
    let model = "";
    let date = null;
    const jobs = [];
    let openJob = null;
    let partLines = [];
    let partsForNextJob = false;
    let sectionTenths = 0;
    let sectionArticle = "";
    let pendingArticle = "";
    let standaloneHeader = false;
    let sectionConfidence = null;
    let pastFooter = false;
    let inCustomer = false;
    let inOrderNotes = false;
    let page = null;
    let pages = null;
    const tableHeaderAt = records.findIndex((record) => isTableHeaderLine(String(record.raw || "").trim()));
    let recordIndex = -1;
    function uncertain(named, tenths, digitsConfidence, lineScore) {
      const courtesy = named.name === "Courtesy check";
      const readScore = lowerScore(sectionConfidence, lineScore);
      return !named.confident || (tenths === 1 && !courtesy) || (digitsConfidence != null && digitsConfidence < LOW_CONFIDENCE) || (readScore != null && readScore < LOW_CONFIDENCE);
    }
    function addFluids(target, linesToRead) {
      if (!target) return;
      const found = fluidsFromLines(linesToRead);
      if (!found.length) return;
      target.fluids = (target.fluids || []).concat(found);
    }
    records.forEach((record) => {
      recordIndex += 1;
      const raw = record.raw;
      const lineScore = Number.isFinite(record.confidence) ? record.confidence : null;
      const indent = (String(raw).match(/^[ \t]*/) || [""])[0].length;
      const line = String(raw).trim();
      if (!line) return;
      const labeledPage = String(line).match(/\bpage\s+(\d+)\s+of\s+(\d+)\b/i);
      if (labeledPage && !page) {
        const foundPage = Number(labeledPage[1]);
        const foundPages = Number(labeledPage[2]);
        if (foundPage > 0 && foundPages > 0 && foundPage <= foundPages) {
          page = foundPage;
          pages = foundPages;
        }
      }
      if (!frhMode && tableHeaderAt >= 0 && recordIndex <= tableHeaderAt) return;
      if (pastFooter || isTicketFooter(line)) {
        pastFooter = true;
        return;
      }
      const lineLabor = frhMode ? [] : laborNumbersFromLine(line);
      if (!frhMode && !lineLabor.length && !headerLocked && isNonJobText(line)) {
        const shopSupplyFooter = /this charge|flat rate|mitchell|pay\s*type|workorder\d*\s*_|\bwww\.|\.com\b/i.test(line);
        if (shopSupplyFooter && (tableHeaderAt < 0 || recordIndex > tableHeaderAt)) pastFooter = true;
        return;
      }
      const note = indent > 0 || /^\*/.test(line);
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
      if (isCustomerDetailsLabel(line)) inCustomer = true;
      if (isVehicleDetailsLabel(line) || isVehicleWord(line)) inCustomer = false;
      const inlineVehicle = inCustomer ? "" : vehicleFromLine(line);
      if (inlineVehicle && !vehicle) vehicle = inlineVehicle;
      if (frhMode) {
        if (/^ORDER\s+NOTES\b/i.test(line)) {
          if (heading && sectionTenths > 0) {
            const named = frhRotationName(nameFromHeader(heading, [], heading, sectionArticle, nameRules), partLines.concat(heading));
            if (named.name) {
              jobs.push({
                name: named.name,
                tenths: sectionTenths,
                fluids: [],
                lowConfidence: uncertain(named, sectionTenths, null, lineScore),
                sourceHeader: heading,
                sourceArticle: sectionArticle,
                sourceTenths: sectionTenths
              });
            }
          }
          heading = "";
          headerLocked = false;
          sectionTenths = 0;
          inOrderNotes = true;
          return;
        }
        if (inOrderNotes) return;
        if (isSymptomSheet(line)) {
          partLines.push(line);
          return;
        }
        const frh = frhFromLine(line);
        const lead = frh ? textBeforeArticle(line) : "";
        if (frh && lead && isFlushJobHeader(lead) && (!headerLocked || !sameFrhSection(heading, lead)) && !(headerLocked && isCarCareHeader(heading) && isRotationNote(lead))) {
          if (heading && sectionTenths > 0) {
            const named = frhRotationName(nameFromHeader(heading, [], heading, sectionArticle, nameRules), partLines.concat(heading));
            if (named.name) {
              const courtesy = named.name === "Courtesy check";
              jobs.push({
                name: named.name,
                tenths: sectionTenths,
                fluids: [],
                lowConfidence: uncertain(named, sectionTenths, null, lineScore),
                sourceHeader: heading,
                sourceArticle: sectionArticle,
                sourceTenths: sectionTenths
              });
              openJob = jobs[jobs.length - 1];
            }
          }
          heading = lead;
          sectionConfidence = lineScore;
          headerLocked = true;
          sectionTenths = 0;
          sectionArticle = "";
          pendingArticle = "";
          partLines = [];
        }
        const orphanHours = !frh ? hoursOnlyTenths(line) : null;
        if ((frh || orphanHours) && headerLocked && !(isCarCareHeader(heading) && isRotationNote(line))) {
          sectionTenths += frh ? frh.tenths : orphanHours;
          if (frh && !sectionArticle) sectionArticle = frh.article;
          else if (pendingArticle && !sectionArticle) sectionArticle = pendingArticle;
          pendingArticle = "";
          partLines.push(line);
          return;
        }
        const bareArticle = !frh && sevenDigitArticle(line);
        if (bareArticle && headerLocked) {
          pendingArticle = bareArticle;
          partLines.push(line);
          return;
        }
        if (!note && isFlushJobHeader(line) && !/FRH[\s\S]{0,12}HOURS/i.test(line) && !(headerLocked && sameFrhSection(heading, line)) && !(headerLocked && isCarCareHeader(heading) && isRotationNote(line))) {
          if (heading && sectionTenths > 0) {
            const named = frhRotationName(nameFromHeader(heading, [], heading, sectionArticle, nameRules), partLines.concat(heading));
            if (named.name) {
              const courtesy = named.name === "Courtesy check";
              jobs.push({
                name: named.name,
                tenths: sectionTenths,
                fluids: [],
                lowConfidence: uncertain(named, sectionTenths, null, lineScore),
                sourceHeader: heading,
                sourceArticle: sectionArticle,
                sourceTenths: sectionTenths
              });
              openJob = jobs[jobs.length - 1];
            }
          }
          heading = line;
          sectionConfidence = lineScore;
          headerLocked = true;
          sectionTenths = 0;
          sectionArticle = "";
          pendingArticle = "";
          partLines = [];
          return;
        }
        partLines.push(line);
        return;
      }
      const labor = lineLabor;
      const laborLead = labor.length ? leadBeforeLabor(line) : "";
      const earlierText = records.slice(Math.max(tableHeaderAt + 1, 0), recordIndex).some((item) => {
        const text = String(item.raw || "").trim();
        return text && !laborNumbersFromLine(text).length && isJobTextLine(text) && !isGibberishText(text);
      });
      const sectionAbove = (headerLocked && isJobTextLine(heading)) || earlierText;
      if (labor.length && ((!laborLead && !sectionAbove) || isGibberishText(laborLead) || (laborLead && isNonJobText(laborLead)))) {
        // The number is not on a readable job line: a header-area or footer
        // bleed-through. It never becomes a job and never adds hours.
        return;
      }
      if (labor.length) {
        const lead = leadBeforeLabor(line);
        const leadIsHeader = lead && (isFlushJobHeader(lead) || (record.bold && isBoldJobHeader(lead)));
        if (!standaloneHeader && !note && leadIsHeader && !isDetailLine(lead) && (!headerLocked || !sameNineSection(heading, lead))) {
          if (!partsForNextJob) addFluids(openJob, partLines);
          heading = lead;
          sectionConfidence = lineScore;
          block = [lead];
          partLines = [];
          flushLines = [];
          partsForNextJob = true;
          headerLocked = true;
          standaloneHeader = false;
        }
        const before = partsForNextJob ? partLines : [];
        if (!partsForNextJob) addFluids(openJob, partLines);
        let first = null;
        labor.forEach((item) => {
          let named;
          if (headerLocked) {
            named = nameFromHeader(heading, flushLines, line, item.digits, nameRules);
          } else {
            named = normalizeJobName(block.concat(line).join(" "), friendlyJobName(heading, line), line, item.digits, heading);
            const ruled = applyJobNameRule(nameRules, heading || line, item.digits);
            if (ruled) named = { name: ruled, confident: true };
            else named = polishUnlockedName(named, heading);
          }
          named = settleJobName(named);
          if (!named.name || named.name === UNREADABLE_JOB) return;
          const confidence = confidenceForDigits(tokens, item.digits);
          const job = {
            name: named.name,
            tenths: item.tenths,
            fluids: [],
            lowConfidence: uncertain(named, item.tenths, confidence, lineScore),
            sourceHeader: heading || "",
            sourceArticle: item.digits,
            sourceTenths: item.tenths
          };
          jobs.push(job);
          if (!first) first = job;
        });
        if (first) {
          first.fluids = fluidsFromLines(before);
          openJob = first;
        }
        partLines = [];
        flushLines = [];
        partsForNextJob = false;
        return;
      }
      if (isSymptomSheet(line)) {
        partLines.push(line);
        return;
      }
      if (!note && headerLocked && isCarCareHeader(heading) && isRotationNote(line)) {
        partLines.push(line);
        return;
      }
      if (!note && (isStandaloneHeader(line) || (record.bold && isBoldJobHeader(line)))) {
        if (!partsForNextJob) addFluids(openJob, partLines);
        const carried = headerLocked && heading && partsForNextJob ? flushLines.concat(heading) : [];
        heading = line;
        sectionConfidence = lineScore;
        block = [line];
        partLines = [];
        flushLines = carried;
        partsForNextJob = true;
        headerLocked = true;
        standaloneHeader = true;
        return;
      }
      if (note) {
        partLines.push(line);
        return;
      }
      if (headerLocked) {
        flushLines.push(line);
        partLines.push(line);
        return;
      }
      if (isSectionHeading(line)) {
        const strong = /OIL\s*CHANGE|SPARK|COOLANT|CVT|TRANSMISSION|DIFF|BRAKE|INSPECTION|TIRE|BATTERY|ALIGNMENT|WIPER|FILTER|COURTESY/.test(line.toUpperCase());
        if (strong || block.length === 0) {
          if (!partsForNextJob) addFluids(openJob, partLines);
          heading = line;
          sectionConfidence = lineScore;
          block = [line];
          partLines = [];
          partsForNextJob = true;
        } else {
          block.push(line);
          partLines.push(line);
        }
        return;
      }
      block.push(line);
      partLines.push(line);
    });
    if (frhMode) {
      if (heading && sectionTenths > 0) {
        const named = frhRotationName(nameFromHeader(heading, [], heading, sectionArticle, nameRules), partLines.concat(heading));
        if (named.name) {
          const courtesy = named.name === "Courtesy check";
          jobs.push({
            name: named.name,
            tenths: sectionTenths,
            fluids: [],
            lowConfidence: uncertain(named, sectionTenths, null, null),
            sourceHeader: heading,
            sourceArticle: sectionArticle,
            sourceTenths: sectionTenths
          });
        }
      }
    } else if (!partsForNextJob) addFluids(openJob, partLines);
    const details = parseVehicleDetails(sourceText);
    let vehicleConfident = false;
    if (details.vehicle) {
      vehicle = details.vehicle;
      vehicleConfident = details.confident;
    } else if (vehicle && !(/\b(?:19|20)\d{2}\b/.test(vehicle) && /[A-Za-z]{2,}/.test(vehicle))) {
      vehicle = "";
    } else if (vehicle) {
      vehicleConfident = true;
    }
    if (!vehicle && year && make && model) {
      vehicle = year + " " + titleCaseWords(make + " " + model);
      vehicleConfident = true;
    }
    return { vehicle, vehicleConfident, date, page, pages, readText: sourceText, jobs: dedupeJobs(jobs) };
  }

  function missingPagesWarning(sheets) {
    // Page counts are not used: Firestone tickets print "Page 1 of 2" even when
    // only one page has jobs. No page-count warning is shown.
    return "";
    const list = (sheets || []).filter((sheet) => sheet && sheet.page && sheet.pages);
    if (!list.length) return "";
    const total = list.reduce((max, sheet) => Math.max(max, sheet.pages), 0);
    if (total < 2) return "";
    const have = new Set(list.map((sheet) => sheet.page));
    const missing = [];
    for (let number = 1; number <= total; number += 1) {
      if (!have.has(number)) missing.push(number);
    }
    if (!missing.length) return "";
    if (list.length === 1) {
      return "This is page " + list[0].page + " of " + list[0].pages + ". Another page was not included.";
    }
    return "Missing page " + missing.join(" and ") + " of " + total + ".";
  }

  function redactionBoxes(words, width, height) {
    const w = Math.max(1, Math.round(Number(width) || 1));
    const h = Math.max(1, Math.round(Number(height) || 1));
    const boxes = [];
    const sorted = (words || []).slice().sort((a, b) => (a.y0 - b.y0) || (a.x0 - b.x0));
    const lines = [];
    sorted.forEach((word) => {
      if (!word || !word.text) return;
      const mid = (Number(word.y0) + Number(word.y1)) / 2;
      const height = Math.max(8, Number(word.y1) - Number(word.y0));
      let line = null;
      for (let i = lines.length - 1; i >= 0; i -= 1) {
        const item = lines[i];
        const itemMid = (item.y0 + item.y1) / 2;
        if (Math.abs(itemMid - mid) <= Math.max(height, item.y1 - item.y0) * 0.65) {
          line = item;
          break;
        }
      }
      if (!line) {
        line = { text: "", x0: Number(word.x0), y0: Number(word.y0), x1: Number(word.x1), y1: Number(word.y1), parts: [] };
        lines.push(line);
      }
      line.parts.push(word);
      line.x0 = Math.min(line.x0, Number(word.x0));
      line.y0 = Math.min(line.y0, Number(word.y0));
      line.x1 = Math.max(line.x1, Number(word.x1));
      line.y1 = Math.max(line.y1, Number(word.y1));
      line.text = line.parts.slice().sort((a, b) => a.x0 - b.x0).map((part) => part.text).join(" ");
    });
    let customer = false;
    let shop = false;
    let vin = false;
    let lic = false;
    let mileage = false;
    function addBox(x, y, bw, bh, label) {
      const left = Math.max(0, Math.round(x));
      const top = Math.max(0, Math.round(y));
      boxes.push({
        x: left,
        y: top,
        w: Math.max(8, Math.min(w - left, Math.round(bw))),
        h: Math.max(8, Math.min(h - top, Math.round(bh))),
        label: label
      });
    }
    function blackLine(line, label, toEdge) {
      const top = line.y0 - 6;
      const left = Math.max(0, line.x0 - 8);
      addBox(left, top, (toEdge ? w : Math.min(w, line.x1 + 24)) - left, line.y1 - line.y0 + 14, label);
    }
    lines.forEach((line) => {
      const compact = foldOcr(line.text).replace(/[^a-z]/g, "");
      if (compact.includes("customerdetails")) {
        customer = true;
        addBox(0, line.y0 - 8, w * 0.48, h * 0.24, "customer");
      }
      if (compact.includes("emailed")) {
        blackLine(line, "emailed", false);
      }
      if (compact.includes("retailworkorder") || compact.includes("workorder")) {
        blackLine(line, "retail", false);
      }
      if (/\bvin\b/i.test(line.text)) {
        vin = true;
        blackLine(line, "vin", true);
      }
      if (/\blic\b/i.test(line.text)) {
        lic = true;
        blackLine(line, "lic", true);
      }
      if (/\bmileage\b/i.test(line.text)) {
        mileage = true;
        blackLine(line, "mileage", true);
      }
      if (!shop && line.y0 < h * 0.22 && line.x0 < w * 0.62 && /\d/.test(line.text) && /\b(?:st|street|ave|avenue|rd|road|blvd|dr|drive|lane|ln)\b/i.test(line.text) && !/\bvin\b/i.test(line.text)) {
        shop = true;
        blackLine(line, "shop", false);
      }
    });
    if (!customer) addBox(0, h * 0.08, w * 0.46, h * 0.32, "customer");
    if (!shop) addBox(w * 0.02, h * 0.045, w * 0.5, h * 0.055, "shop");
    if (!vin) addBox(w * 0.5, h * 0.22, w * 0.48, h * 0.04, "vin");
    if (!lic) addBox(w * 0.5, h * 0.26, w * 0.48, h * 0.04, "lic");
    if (!mileage) addBox(w * 0.5, h * 0.3, w * 0.48, h * 0.04, "mileage");
    return boxes;
  }

  // Hours never come from a number the reader states. They come only from a
  // 9-digit labor article (first two digits / 10) or, on a WO REVISION page
  // with no 9-digit articles, from the FRH Hours on a TS labor line.
  const FRH_LINE_LIMIT = 60;

  function articleKind(raw) {
    const text = String(raw == null ? "" : raw).trim();
    const compact = text.replace(/[\s]/g, "");
    if (!compact) return { kind: "none", digits: "" };
    // A dot or dash between digits means a ZIP+4, a phone, a date, or a price,
    // never an article.
    if (/\d[.\-]\d/.test(compact)) return { kind: "none", digits: "" };
    if (/^\d{9}$/.test(compact) && !isLaborArticle(compact)) return { kind: "none", digits: "" };
    if (/^\d{9}$/.test(compact)) return { kind: "nine", digits: compact, ambiguous: false };
    if (/^\d{7}$/.test(compact)) return { kind: "seven", digits: compact, ambiguous: false };
    const repaired = repairArticleToken(compact);
    if (repaired) return { kind: "nine", digits: repaired, ambiguous: true };
    const digitish = compact.replace(/[OoIl|SsBb?]/g, "0");
    if (/^\d{8,10}$/.test(digitish) || (/\?/.test(compact) && /^\d{7,10}$/.test(digitish))) return { kind: "unclear", digits: "" };
    return { kind: "none", digits: "" };
  }

  function frhTenthsFromValue(value) {
    if (value == null || value === "") return null;
    const text = typeof value === "number" ? String(value) : String(value).trim();
    if (!/^\d{1,2}(?:\.\d{1,2})?$/.test(text)) return null;
    const tenths = Math.round(Number(text) * 10);
    if (!(tenths > 0) || tenths > FRH_LINE_LIMIT) return null;
    if (Math.abs(Number(text) * 10 - tenths) > 0.01) return null;
    return tenths;
  }

  function isLaborTech(id) {
    return /^\s*\d{0,3}\s*TS\s*$/i.test(String(id == null ? "" : id));
  }

  function isPartTech(id) {
    return /^\s*\d{0,3}\s*TN\s*$/i.test(String(id == null ? "" : id));
  }

  function isNotesHeader(header) {
    return /^\s*(?:ORDER\s+NOTES|SUGGESTED\s+SERVICES?|NOTES)\b/i.test(String(header || ""));
  }

  function sectionLines(section) {
    const lines = section && Array.isArray(section.lines) ? section.lines : [];
    return lines.map((line) => {
      const row = line && typeof line === "object" ? line : {};
      return {
        text: cleanText(row.text || row.description || ""),
        article: articleKind(row.article),
        id: String(row.id == null ? (row.tech == null ? "" : row.tech) : row.id),
        frh: row.frh
      };
    });
  }

  // Shared by the Google reader and tests: raw sections in, jobs out.
  function laborFromSections(sections) {
    const list = (Array.isArray(sections) ? sections : []).map((section) => ({
      header: cleanText(section && section.header),
      lines: sectionLines(section)
    }));
    const nineFormat = list.some((section) => section.lines.some((line) => line.article.kind === "nine"));
    const jobs = [];
    const warnings = [];
    list.forEach((section) => {
      if (!section.header || isNotesHeader(section.header)) return;
      if (isNonJobText(section.header) || isTableHeaderLine(section.header)) return;
      let tenths = 0;
      let flagged = false;
      const articles = [];
      let laborLine = "";
      section.lines.forEach((line) => {
        if (nineFormat) {
          if (line.article.kind === "unclear") {
            flagged = true;
            return;
          }
          if (line.article.kind !== "nine") return;
          if (isNonJobText(line.text)) return;
          const digits = line.article.digits;
          if (digits.startsWith("00")) return;
          if (articles.includes(digits)) return;
          articles.push(digits);
          tenths += Number(digits.slice(0, 2));
          if (line.article.ambiguous) flagged = true;
          if (!laborLine) laborLine = line.text;
          return;
        }
        if (line.article.kind === "unclear") {
          flagged = true;
          return;
        }
        if (line.article.kind !== "seven" || isPartTech(line.id) || !isLaborTech(line.id)) return;
        const frh = frhTenthsFromValue(line.frh);
        if (frh == null) {
          flagged = true;
          return;
        }
        if (articles.includes(line.article.digits)) return;
        articles.push(line.article.digits);
        tenths += frh;
        if (!laborLine) laborLine = line.text;
      });
      if (!(tenths > 0)) {
        if (flagged) warnings.push("Check " + titleFromHeader(section.header) + ": an article number was hard to read.");
        return;
      }
      const flush = section.lines.map((line) => line.text).filter(Boolean);
      let named = nameFromHeader(section.header, flush, laborLine, articles[0], []);
      if (!nineFormat) named = frhRotationName(named, flush.concat(section.lines.map((line) => line.id)));
      if (named && named.name === "Tire rotation w/ balance" && /LIFETIME/i.test(section.header) && /RECHECK/i.test(section.header)) {
        named = { name: "Tire rotation w/ lifetime balance recheck", confident: true };
      }
      named = settleJobName(named);
      if (!named || !named.name || named.name === UNREADABLE_JOB) return;
      jobs.push({
        name: named.name,
        tenths: tenths,
        fluids: [],
        lowConfidence: flagged || !named.confident || tenths > JOB_HOURS_LIMIT,
        sourceHeader: section.header,
        sourceArticle: articles[0],
        sourceArticles: articles.slice(),
        sourceTenths: tenths
      });
    });
    return { jobs: jobs, warnings: warnings, format: nineFormat ? "article" : "frh" };
  }

  function visionHours(job, article) {
    const rawHours = job && job.hours;
    const numeric = typeof rawHours === "number" ? rawHours : Number(String(rawHours == null ? "" : rawHours).replace(/[^0-9.]/g, ""));
    const rawFrh = job && job.frh;
    const frh = typeof rawFrh === "number" ? rawFrh : Number(String(rawFrh == null ? "" : rawFrh).replace(/[^0-9.]/g, ""));
    if (/^\d{9}$/.test(article) && isLaborArticle(article)) {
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

  function visionPage(payload, jobs, warnings) {
    const vehicle = cleanText(payload && payload.vehicle);
    const info = payload && payload.pageInfo;
    const page = Number(info && info.page);
    const pages = Number(info && info.pages);
    return {
      vehicle: vehicle,
      vehicleConfident: Boolean(vehicle),
      date: null,
      page: Number.isInteger(page) && page > 0 ? page : null,
      pages: Number.isInteger(pages) && pages > 0 ? pages : null,
      readWarnings: warnings || [],
      readText: visionReadText(payload),
      jobs: jobs
    };
  }

  // The lines Google transcribed, one per line, so the merge can check that an
  // article really sits on a job line inside the Description table.
  function visionReadText(payload) {
    if (!payload || !Array.isArray(payload.sections)) return "";
    const out = [];
    payload.sections.forEach((section) => {
      if (!section || typeof section !== "object") return;
      if (section.header) out.push(String(section.header));
      (Array.isArray(section.lines) ? section.lines : []).forEach((line) => {
        if (!line || typeof line !== "object") return;
        out.push([line.text || "", line.article || "", line.id || "", line.frh || ""].join(" ").trim());
      });
    });
    return out.join("\n");
  }

  function visionToParsed(payload) {
    if (payload && Array.isArray(payload.sections)) {
      const read = laborFromSections(payload.sections);
      return visionPage(payload, read.jobs, read.warnings);
    }
    const jobs = [];
    const list = payload && payload.jobs ? payload.jobs : [];
    const printed = list.map((job) => String(job && job.article || "").replace(/\D/g, ""))
      .concat((payload && Array.isArray(payload.articles) ? payload.articles : []).map((item) => String(item || "").replace(/\D/g, "")));
    const nineFormat = printed.some((article) => /^\d{9}$/.test(article));
    list.forEach((job) => {
      const article = String(job && job.article || "").replace(/\D/g, "");
      if (nineFormat && !/^\d{9}$/.test(article)) return;
      if (isNonJobText(job && job.name)) return;
      const hours = visionHours(job, article);
      if (hours == null) return;
      const name = cleanText(job && job.name);
      if (!name) return;
      const known = isFullSyntheticOilHeader(name) ? "Full synthetic oil change" : knownShopName(name);
      const upper = name.toUpperCase();
      let mapped = known || name;
      if (!known && /STANDARD\s+WHEEL\s+ALIGNMENT/.test(upper) && !/RECHECK|\bCHECK\b|\bCHK\b/.test(upper)) mapped = "Standard wheel alignment";
      else if (!known && /\bTIRE\s+INSTALLATION\b/.test(upper) && !/LOW\s*PROFILE/.test(upper)) mapped = "Tire installation";
      else if (!known && /\bTPMS\b/.test(upper) && /\bLABOR\b/.test(upper) && /VALVE|SERVICE\s+KIT/.test(upper)) mapped = "TPMS valve service kit labor";
      else if (!known && /ALIGN/.test(upper) && /RECHECK/.test(upper)) mapped = "Alignment recheck";
      else if (!known && /ALIGN/.test(upper) && /\b(?:CHECK|CHK)\b/.test(upper)) mapped = "Alignment check";
      else if (!known && /ALIGN/.test(upper)) mapped = "Alignment";
      else if (!known && (/\bCVI\b/.test(upper) || /COMPLETE\s+VEHICLE\s+INSPECTION/.test(upper))) mapped = "CVI";
      else if (!known && /LIFETIME/.test(upper) && /ROTAT/.test(upper) && /BALANCE/.test(upper)) mapped = "Tire rotation w/ lifetime balance recheck";
      else if (!known && /ROTAT/.test(upper) && /BALANCE/.test(upper)) mapped = "Tire rotation w/ balance";
      else if (!known && /ROTAT/.test(upper)) mapped = "Tire rotation";
      else if (!known && /CAR\s+CARE/.test(upper)) mapped = "Car care package w/ rotate";
      else if (!known && /COURTESY/.test(upper)) mapped = "Courtesy check";
      if (mapped === name) {
        const letters = name.replace(/[^A-Za-z]/g, "");
        const uppers = letters.split("").filter((ch) => ch === ch.toUpperCase() && ch !== ch.toLowerCase()).length;
        if (letters.length >= 3 && uppers / letters.length >= 0.7) {
          const shop = normalizeJobName(name, friendlyJobName(name, ""), name, article, name);
          if (shop && shop.name) mapped = shop.name;
        }
      }
      if (mapped === UNREADABLE_JOB || /^unreadable job/i.test(mapped) || isGibberishText(mapped)) return;
      mapped = withHeaderQualifier({ name: mapped, confident: true }, name).name;
      const tenths = Math.round(hours * 10);
      jobs.push({
        name: mapped,
        tenths: tenths,
        fluids: [],
        lowConfidence: false,
        sourceHeader: name,
        sourceArticle: article,
        sourceTenths: tenths
      });
    });
    return visionPage(payload, dedupeJobs(jobs), []);
  }

  function privacyClamp(value, fallback, min, max) {
    const number = Number(value);
    const raw = Number.isFinite(number) ? number : fallback;
    const clamped = Math.min(max, Math.max(min, raw));
    return Math.round(clamped * 100) / 100;
  }

  function privacyFractions(saved) {
    const source = saved && typeof saved === "object" ? saved : {};
    return {
      width: privacyClamp(source.width, 0.55, 0.45, 0.66),
      height: privacyClamp(source.height, 0.28, 0.22, 0.46)
    };
  }

  function privacyStep(saved, direction) {
    const current = privacyFractions(saved);
    const sign = Number(direction) < 0 ? -1 : 1;
    return privacyFractions({
      width: current.width + sign * 0.02,
      height: current.height + sign * 0.02
    });
  }

  function privacyWordKey(text) {
    return String(text || "").toUpperCase().replace(/[^A-Z]/g, "");
  }

  function privacyWordClose(text, target) {
    const word = privacyWordKey(text);
    if (!word || !target) return false;
    if (word === target || word.indexOf(target) >= 0) return true;
    if (Math.abs(word.length - target.length) > 1) return false;
    return editDistance(word.toLowerCase(), target.toLowerCase()) <= 1;
  }

  function privacyLines(words) {
    const items = (words || []).map((word) => ({
      text: word && word.text,
      x0: Number(word && word.x0) || 0,
      y0: Number(word && word.y0) || 0,
      x1: Number(word && word.x1) || 0,
      y1: Number(word && word.y1) || 0
    })).filter((word) => word.text && word.y1 > word.y0);
    items.sort((a, b) => ((a.y0 + a.y1) / 2) - ((b.y0 + b.y1) / 2) || a.x0 - b.x0);
    const lines = [];
    items.forEach((word) => {
      const mid = (word.y0 + word.y1) / 2;
      const heightWord = Math.max(8, word.y1 - word.y0);
      const line = lines.length ? lines[lines.length - 1] : null;
      const lineMid = line ? (line.y0 + line.y1) / 2 : 0;
      if (!line || Math.abs(lineMid - mid) > Math.max(heightWord, line.y1 - line.y0) * 0.75) {
        lines.push({ y0: word.y0, y1: word.y1, words: [word] });
        return;
      }
      line.words.push(word);
      line.y0 = Math.min(line.y0, word.y0);
      line.y1 = Math.max(line.y1, word.y1);
    });
    lines.forEach((line) => line.words.sort((a, b) => a.x0 - b.x0));
    return lines;
  }

  function privacyBeach(lines) {
    const items = [];
    lines.forEach((line) => line.words.forEach((word) => items.push(word)));
    let beach = null;
    items.forEach((word) => {
      if (!privacyWordClose(word.text, "WALTON")) return;
      const mid = (word.y0 + word.y1) / 2;
      const beachWord = items.find((other) => {
        if (!privacyWordClose(other.text, "BEACH")) return false;
        const otherMid = (other.y0 + other.y1) / 2;
        return other.x0 >= word.x0 - 12 && other.x0 < word.x1 + 340 && Math.abs(otherMid - mid) < Math.max(36, (word.y1 - word.y0) * 2);
      });
      if (!beachWord) return;
      const ft = items.find((other) => {
        if (!privacyWordClose(other.text, "FT")) return false;
        const otherMid = (other.y0 + other.y1) / 2;
        return other.x1 <= word.x0 + 12 && word.x0 - other.x0 < 90 && Math.abs(otherMid - mid) < 40;
      });
      const startX = ft ? ft.x0 : word.x0;
      if (!beach || startX > beach.x0) beach = { x0: startX, y0: Math.min(word.y0, beachWord.y0), y1: Math.max(word.y1, beachWord.y1) };
    });
    return beach;
  }

  function privacyHeaderTop(lines, height) {
    let top = null;
    lines.forEach((line) => {
      line.words.forEach((word) => {
        if (!privacyWordClose(word.text, "DESCRIPTION") && !privacyWordClose(word.text, "ARTICLE")) return;
        if (word.y0 > height * 0.85) return;
        if (top == null || word.y0 < top) top = word.y0;
      });
    });
    return top;
  }

  function privacyDetailsBottom(lines, height, headerTop) {
    let bottom = 0;
    lines.forEach((line) => {
      if (headerTop != null && line.y0 >= headerTop) return;
      const text = line.words.map((word) => word.text).join(" ");
      const digits = text.replace(/\D/g, "");
      const phone = digits.length >= 10 && digits.length <= 11;
      const marked = line.words.some((word) => {
        return privacyWordClose(word.text, "MILEAGE") || privacyWordClose(word.text, "CUSTOMER") || privacyWordClose(word.text, "VEHICLE");
      });
      if (!phone && !marked) return;
      if (line.y0 > height * 0.8) return;
      if (line.y1 > bottom) bottom = line.y1;
    });
    return bottom;
  }

  function privacyRule(rules, height, headerTop, detailsBottom, ticket) {
    const cap = headerTop == null ? height * 0.55 : headerTop;
    const minSpan = ticket ? 0.18 : 0.55;
    let candidates = (rules || []).filter((rule) => {
      const span = Number(rule && rule.span);
      const y = Number(rule && rule.y);
      const y1 = rule && rule.y1 != null ? Number(rule.y1) : y;
      if (!(span >= minSpan) || !Number.isFinite(y)) return false;
      if (y >= cap) return false;
      if (!ticket && y < height * 0.04) return false;
      if (ticket && rule.x0 != null && rule.x1 != null) {
        const overlap = Math.min(Number(rule.x1), ticket.x1) - Math.max(Number(rule.x0), ticket.x0);
        const need = Math.max(8, (ticket.x1 - ticket.x0) * 0.55);
        if (overlap < need && span < 0.55) return false;
      }
      return true;
    });
    if (detailsBottom) {
      const below = candidates.filter((rule) => {
        const edge = rule.y1 != null ? Number(rule.y1) : Number(rule.y);
        return edge >= detailsBottom - height * 0.01;
      });
      if (below.length) candidates = below;
    }
    if (!candidates.length) return null;
    candidates.sort((a, b) => a.y - b.y);
    if (headerTop != null) return candidates[candidates.length - 1];
    return candidates[0];
  }

  function privacyStop(lines, height) {
    let header = null;
    let job = null;
    lines.forEach((line) => {
      const text = line.words.map((word) => word.text).join(" ");
      const digits = text.replace(/\D/g, "");
      const finePrint = /\b(charge|represents)\b/i.test(text);
      line.words.forEach((word) => {
        const headerWord = privacyWordClose(word.text, "DESCRIPTION") || privacyWordClose(word.text, "ARTICLE");
        const jobWord = privacyWordClose(word.text, "ALIGNMENT") || privacyWordClose(word.text, "LIFETIME") || privacyWordClose(word.text, "RECHECK");
        if (headerWord && word.y0 < height * 0.85 && (header == null || word.y0 < header)) header = word.y0;
        if (jobWord && word.y0 < height * 0.92 && (job == null || word.y0 < job)) job = word.y0;
      });
      if (digits.length === 9 && digits.slice(0, 2) !== "00" && line.y0 < height * 0.92 && (job == null || line.y0 < job)) job = line.y0;
      if (finePrint && line.y0 < height * 0.96 && (job == null || line.y0 < job)) job = line.y0;
    });
    return { header: header, job: job };
  }

  function privacyFit(width, height, words, rules, remembered) {
    const w = Math.max(1, Number(width) || 1);
    const h = Math.max(1, Number(height) || 1);
    const saved = privacyFractions(remembered);
    const lines = privacyLines(words);
    const beach = privacyBeach(lines);
    const headerTop = privacyHeaderTop(lines, h);
    const detailsBottom = privacyDetailsBottom(lines, h, headerTop);
    const corner = privacyCorner(lines, beach, headerTop);
    const ticket = beach ? {
      x0: corner.left,
      x1: Math.max(beach.x0 + w * 0.08, corner.left + 8)
    } : null;
    const rule = privacyRule(rules, h, headerTop, detailsBottom, ticket);
    const padX = w * 0.012;
    const rulePad = Math.max(12, Math.round(h * 0.012));
    const textPad = Math.max(20, Math.round(h * 0.02));
    const capMargin = Math.max(4, Math.round(h * 0.004));
    let right = null;
    let bottom = null;
    let detected = "none";
    const ruleEdge = rule ? (rule.y1 != null ? Number(rule.y1) : Number(rule.y)) : 0;
    if (beach && rule) {
      detected = "both";
      right = beach.x0 + padX;
      bottom = ruleEdge + rulePad;
    } else if (beach) {
      detected = "beach";
      right = beach.x0 + padX;
      bottom = Math.max(beach.y1 + h * 0.2, saved.height * h);
    } else if (rule) {
      detected = "rule";
      right = Math.max(saved.width, 0.55) * w;
      bottom = ruleEdge + rulePad;
    } else {
      detected = "fallback";
      right = saved.width * w;
      bottom = saved.height * h;
    }
    const stop = privacyStop(lines, h);
    const yLimit = headerTop != null ? headerTop : (rule ? Number(rule.y) : h * 0.45);
    const customerBottom = privacyCustomerBottom(lines, beach ? beach.x0 : right, yLimit);
    if (customerBottom) {
      bottom = Math.max(bottom, customerBottom + (rule ? Math.max(8, Math.round(h * 0.008)) : textPad));
    }
    const capY = stop.header != null ? stop.header : stop.job;
    if (detected === "fallback" && stop.header != null) bottom = stop.header - capMargin;
    if (capY != null) bottom = Math.min(bottom, capY - capMargin);
    else if (detected === "fallback") bottom = Math.min(bottom, h * 0.22);
    const uncertain = stop.header == null;
    let fractions = privacyFractions({ width: right / w, height: bottom / h });
    while (fractions.height * h < bottom - 0.5 && fractions.height < 0.46) {
      const next = privacyFractions({ width: fractions.width, height: fractions.height + 0.01 });
      if (headerTop != null && next.height * h >= headerTop - 0.5) break;
      fractions = next;
    }
    if (capY != null && fractions.height * h >= capY - 0.5) {
      fractions = {
        width: fractions.width,
        height: Math.max(0.04, Math.floor(((capY - 1) / h) * 100) / 100)
      };
    }
    if (uncertain && capY == null && fractions.height > 0.22) {
      fractions = { width: fractions.width, height: 0.22 };
    }
    let originX = Math.max(0, corner.left - w * 0.015);
    let originY = Math.max(0, corner.top - h * 0.02);
    const inset = originX > w * 0.12 || originY > h * 0.12;
    if (!inset) {
      return { x: 0, y: 0, width: fractions.width, height: fractions.height, detected: detected, uncertain: uncertain };
    }
    const boxBottom = Math.min(bottom, capY != null ? capY - capMargin : bottom);
    const boxRight = right;
    return {
      x: Math.round((originX / w) * 1000) / 1000,
      y: Math.round((originY / h) * 1000) / 1000,
      width: Math.max(0.04, Math.round(((boxRight - originX) / w) * 1000) / 1000),
      height: Math.max(0.04, Math.round(((boxBottom - originY) / h) * 1000) / 1000),
      detected: detected,
      uncertain: uncertain
    };
  }

  function privacyCorner(lines, beach, limitY) {
    let left = null;
    let top = null;
    lines.forEach((line) => {
      line.words.forEach((word) => {
        if (privacyWordClose(word.text, "DESCRIPTION") || privacyWordClose(word.text, "ARTICLE")) return;
        if (beach && word.x0 >= beach.x0 - 4) return;
        if (limitY && word.y0 >= limitY) return;
        if (left == null || word.x0 < left) left = word.x0;
        if (top == null || word.y0 < top) top = word.y0;
      });
    });
    return { left: left || 0, top: top || 0 };
  }

  function privacyRulesFromPixels(pixels, width, height) {
    const srcW = width | 0;
    const srcH = height | 0;
    if (!srcW || !srcH || !pixels || !pixels.length) return [];
    const sampleW = Math.min(srcW, 320);
    const sampleH = Math.max(1, Math.round(srcH * sampleW / srcW));
    const tone = new Uint8Array(sampleW * sampleH);
    for (let y = 0; y < sampleH; y += 1) {
      const sy = Math.min(srcH - 1, Math.round(y * srcH / sampleH));
      for (let x = 0; x < sampleW; x += 1) {
        const sx = Math.min(srcW - 1, Math.round(x * srcW / sampleW));
        const i = (sy * srcW + sx) * 4;
        tone[y * sampleW + x] = (pixels[i] * 0.299 + pixels[i + 1] * 0.587 + pixels[i + 2] * 0.114) | 0;
      }
    }
    const colLight = new Float32Array(sampleW);
    for (let x = 0; x < sampleW; x += 1) {
      let light = 0;
      for (let y = 0; y < sampleH; y += 1) if (tone[y * sampleW + x] >= 168) light += 1;
      colLight[x] = light / sampleH;
    }
    let pageLeft = 0;
    let pageRight = sampleW - 1;
    let bestLen = 0;
    let bestL = 0;
    let bestR = sampleW - 1;
    let runL = -1;
    for (let x = 0; x <= sampleW; x += 1) {
      const paper = x < sampleW && colLight[x] > 0.22;
      if (paper && runL < 0) runL = x;
      if (!paper && runL >= 0) {
        if (x - runL > bestLen) {
          bestLen = x - runL;
          bestL = runL;
          bestR = x - 1;
        }
        runL = -1;
      }
    }
    if (bestLen >= sampleW * 0.35) {
      pageLeft = bestL;
      pageRight = bestR;
    }
    const pageWidth = Math.max(1, pageRight - pageLeft + 1);
    const gapAllow = Math.max(1, Math.round(pageWidth * 0.012));
    const offset = Math.max(3, Math.round(sampleW * 0.012));
    const hits = [];
    for (let deg = -10; deg <= 10; deg += 1) {
      const slope = Math.tan(deg * Math.PI / 180);
      for (let y = 1; y < sampleH - 1; y += 1) {
        let run = 0;
        let longest = 0;
        let gap = 0;
        let seen = 0;
        let runStart = pageLeft;
        let bestX0 = pageLeft;
        let bestX1 = pageLeft;
        for (let x = pageLeft; x <= pageRight; x += 1) {
          const sy = Math.round(y + (x - pageLeft) * slope);
          seen += 1;
          if (sy < 0 || sy >= sampleH || tone[sy * sampleW + x] >= 145) {
            gap += 1;
            if (gap > gapAllow) run = 0;
            continue;
          }
          if (run === 0) runStart = x;
          run += 1;
          if (run > longest) {
            longest = run;
            bestX0 = runStart;
            bestX1 = x;
          }
          gap = 0;
        }
        if (seen < pageWidth * 0.75) continue;
        const span = longest / pageWidth;
        if (span < 0.2) continue;
        const sideDark = (delta) => {
          let dark = 0;
          let count = 0;
          for (let x = pageLeft; x <= pageRight; x += 2) {
            const sy = Math.round(y + (x - pageLeft) * slope + delta);
            if (sy < 0 || sy >= sampleH) continue;
            count += 1;
            if (tone[sy * sampleW + x] < 145) dark += 1;
          }
          return count ? dark / count : 1;
        };
        if (sideDark(offset) > 0.4 || sideDark(-offset) > 0.4) continue;
        const y0 = Math.min(y, y + slope * (pageRight - pageLeft));
        const y1 = Math.max(y, y + slope * (pageRight - pageLeft)) + 1;
        hits.push({
          y: y0,
          y1: y1,
          span: Math.round(span * 100) / 100,
          x0: bestX0,
          x1: bestX1
        });
      }
    }
    const scaleY = srcH / sampleH;
    const scaleX = srcW / sampleW;
    hits.sort((a, b) => a.y - b.y);
    const groups = [];
    const join = Math.max(2, srcH * 0.015);
    hits.forEach((hit) => {
      const y = hit.y * scaleY;
      const y1 = hit.y1 * scaleY;
      const x0 = hit.x0 * scaleX;
      const x1 = hit.x1 * scaleX;
      const prev = groups[groups.length - 1];
      if (prev && y - prev.y1 <= join && Math.min(prev.x1, x1) - Math.max(prev.x0, x0) > 0) {
        prev.y1 = Math.max(prev.y1, y1);
        prev.y = Math.min(prev.y, y);
        prev.x0 = Math.min(prev.x0, x0);
        prev.x1 = Math.max(prev.x1, x1);
        prev.span = Math.max(prev.span, hit.span);
        return;
      }
      groups.push({ y: y, y1: y1, x0: x0, x1: x1, span: hit.span });
    });
    return groups.map((group) => ({
      y: Math.round(group.y),
      y1: Math.round(group.y1),
      x0: Math.round(group.x0),
      x1: Math.round(group.x1),
      span: group.span
    }));
  }

  function privacyCustomerBottom(lines, rightLimit, yLimit) {
    let bottom = 0;
    lines.forEach((line) => {
      const digits = line.words.map((word) => word.text).join(" ").replace(/\D/g, "");
      const phone = digits.length >= 10 && digits.length <= 11;
      line.words.forEach((word) => {
        if (privacyWordClose(word.text, "DESCRIPTION") || privacyWordClose(word.text, "ARTICLE")) return;
        if (rightLimit && word.x0 >= rightLimit - 4) return;
        if (yLimit && word.y0 >= yLimit) return;
        if (word.y1 > bottom) bottom = word.y1;
        if (phone && word.y1 > bottom) bottom = word.y1;
      });
    });
    return bottom;
  }

  function privacyPlace(saved) {
    const source = saved && typeof saved === "object" ? saved : {};
    if (source.detected) {
      const x = Number(source.x) > 0.02 && Number(source.x) < 1 ? Number(source.x) : 0;
      const y = Number(source.y) > 0.02 && Number(source.y) < 1 ? Number(source.y) : 0;
      return {
        x: x,
        y: y,
        width: Math.min(1 - x, Math.max(0.04, Number(source.width) || 0.22)),
        height: Math.min(1 - y, Math.max(0.04, Number(source.height) || 0.12))
      };
    }
    const x = Number(source.x) || 0;
    const y = Number(source.y) || 0;
    const fractionX = x > 0.02 && x < 1;
    const fractionY = y > 0.02 && y < 1;
    if (fractionX || fractionY) {
      const left = fractionX ? Math.min(0.92, x) : 0;
      const top = fractionY ? Math.min(0.92, y) : 0;
      return {
        x: Math.round(left * 1000) / 1000,
        y: Math.round(top * 1000) / 1000,
        width: Math.min(1 - left, Math.max(0.04, Number(source.width) || 0.2)),
        height: Math.min(1 - top, Math.max(0.04, Number(source.height) || 0.12))
      };
    }
    const fractions = privacyFractions(source);
    return { x: 0, y: 0, width: fractions.width, height: fractions.height };
  }

  function privacyBlock(width, height, saved) {
    const place = privacyPlace(saved);
    const w = Math.max(1, Math.round(Number(width) || 1));
    const h = Math.max(1, Math.round(Number(height) || 1));
    return {
      x: Math.max(0, Math.round(w * place.x)),
      y: Math.max(0, Math.round(h * place.y)),
      w: Math.max(1, Math.round(w * place.width)),
      h: Math.max(1, Math.round(h * place.height)),
      width: place.width,
      height: place.height,
      placeX: place.x,
      placeY: place.y
    };
  }

  function imageSizeFromBytes(bytes) {
    const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    if (data.length >= 24 && data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) {
      const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
      return { width: view.getUint32(16), height: view.getUint32(20) };
    }
    if (data.length > 4 && data[0] === 0xff && data[1] === 0xd8) {
      let i = 2;
      while (i + 9 < data.length) {
        if (data[i] !== 0xff) {
          i += 1;
          continue;
        }
        const marker = data[i + 1];
        if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
          i += 2;
          continue;
        }
        const size = (data[i + 2] << 8) + data[i + 3];
        if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7)) {
          return {
            height: (data[i + 5] << 8) + data[i + 6],
            width: (data[i + 7] << 8) + data[i + 8]
          };
        }
        if (size < 2) break;
        i += 2 + size;
      }
    }
    return null;
  }

  function ocrReaderSize(width, height, targetWidth) {
    const w = Math.max(1, Math.round(Number(width) || 0) || 1);
    const h = Math.max(1, Math.round(Number(height) || 0) || 1);
    const target = Math.max(1, Math.round(Number(targetWidth) || 0) || 1);
    const scale = target / w;
    return {
      width: Math.max(1, Math.round(w * scale)),
      height: Math.max(1, Math.round(h * scale))
    };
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

  function ticketDraftFromReading(parsed, today) {
    const jobs = ((parsed && parsed.jobs) || []).filter((job) => job && job.tenths > 0 && cleanText(job.name));
    const checkHours = hoursLookWrong(jobs);
    let date = parsed && parsed.date;
    if (!parseCivilDate(date) || isFutureCivilDate(date)) date = today;
    if (!parseCivilDate(date)) return null;
    let vehicle = cleanText(parsed && parsed.vehicle);
    let vehicleUncertain = !parsed || parsed.vehicleConfident === false;
    if (!vehicle) {
      vehicle = "Unknown vehicle";
      vehicleUncertain = true;
    }
    const banners = [];
    ((parsed && parsed.readWarnings) || []).forEach((text) => {
      const line = cleanText(text);
      if (line && !banners.includes(line)) banners.push(line);
    });
    if (!jobs.length) banners.push("No jobs were read.");
    const total = jobs.reduce((sum, job) => sum + job.tenths, 0);
    const bigTicket = total > TICKET_HOURS_LIMIT;
    if (checkHours) banners.push(bigTicket ? "Check the hours. This ticket reads over 12 hours." : "Check the hours.");
    return {
      date: date,
      vehicle: vehicle,
      vehicleUncertain: vehicleUncertain,
      checkHours: checkHours,
      pageWarning: cleanText(parsed && parsed.pageWarning),
      banners: banners,
      jobs: jobs.slice(0, 50).map((job) => ({
        name: job.name,
        tenths: job.tenths,
        fluids: cleanFluids(job.fluids),
        uncertainHours: Boolean(job.lowConfidence) || job.tenths > JOB_HOURS_LIMIT || bigTicket,
        sourceHeader: job.sourceHeader || "",
        sourceArticle: job.sourceArticle || "",
        sourceTenths: job.sourceTenths
      }))
    };
  }

  function mergeWorkOrders(parts) {
    let vehicle = "";
    let vehicleConfident = false;
    let date = null;
    const jobs = [];
    const sheets = [];
    const readWarnings = [];
    (parts || []).forEach((part) => {
      ((part && part.readWarnings) || []).forEach((text) => {
        if (text && !readWarnings.includes(text)) readWarnings.push(text);
      });
      if (part && part.vehicle && (!vehicle || (part.vehicleConfident && !vehicleConfident))) {
        vehicle = part.vehicle;
        vehicleConfident = Boolean(part.vehicleConfident);
      }
      if (!date && part && part.date) date = part.date;
      if (part && part.page && part.pages) sheets.push({ page: part.page, pages: part.pages });
      ((part && part.jobs) || []).forEach((job) => jobs.push(job));
    });
    return { vehicle, vehicleConfident, date, jobs, readWarnings, pageWarning: missingPagesWarning(sheets) };
  }

  // Keep the phone's paper order. Use the Google job when it read the same
  // article, and keep a phone job the Google read skipped.

  // Is this article printed on a job line inside the Description table of this
  // text? Lines above the Description row, footer and footnote rows, and
  // header or store text do not count.
  function articleOnJobLine(text, article) {
    const digits = String(article || "");
    if (!/^\d{7,9}$/.test(digits)) return false;
    const lines = String(text || "").replace(/\r/g, "").split("\n").map((line) => line.trim());
    const tableAt = lines.findIndex((line) => isTableHeaderLine(line));
    let pastFooter = false;
    let jobTextAbove = false;
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (!line) continue;
      if (tableAt >= 0 && i <= tableAt) continue;
      if (pastFooter || isFooterRow(line)) {
        pastFooter = true;
        continue;
      }
      const tokens = line.split(/\s+/).map((token) => token.replace(/^[^\dA-Za-z]+|[^\dA-Za-z]+$/g, ""));
      const hit = tokens.some((token) => token === digits || repairArticleToken(token) === digits);
      if (hit) {
        const lead = line.slice(0, line.indexOf(tokens.find((token) => token === digits || repairArticleToken(token) === digits))).trim();
        if (isNonJobText(line) && !lead) return false;
        if ((lead && isJobTextLine(lead) && !isGibberishText(lead)) || (!lead && jobTextAbove)) return true;
        if (lead && isJobTextLine(lead)) return true;
        continue;
      }
      if (isJobTextLine(line) && !isGibberishText(line) && !laborNumbersFromLine(line).length) jobTextAbove = true;
    }
    return false;
  }

  // When both readers ran, keep only jobs whose article is printed on a job
  // line in at least one reader's text. With no text from either reader, keep
  // the whitelist result.
  function confirmJobsAgainstText(jobs, texts) {
    const known = (texts || []).filter((text) => String(text || "").trim());
    if (!known.length) return jobs;
    return (jobs || []).filter((job) => {
      const article = job && job.sourceArticle ? String(job.sourceArticle) : "";
      if (!article) return false;
      if (/^\d{7}$/.test(article)) return true;
      return known.some((text) => articleOnJobLine(text, article));
    });
  }

  function mergeReaderResults(vision, local) {
    const seen = vision && Array.isArray(vision.jobs) ? vision : null;
    const phone = local && Array.isArray(local.jobs) ? local : null;
    if (!seen) return phone || { jobs: [] };
    if (!phone) return seen;
    const texts = [seen.readText, phone.readText];
    // An old-format page (any 9-digit labor article) never gets hours from a
    // 7-digit part line, and a phone line Google already summed is not added twice.
    const nineFormat = seen.jobs.concat(phone.jobs).some((job) => job && /^\d{9}$/.test(String(job.sourceArticle || "")));
    const counted = new Set();
    seen.jobs.forEach((job) => {
      ((job && job.sourceArticles) || []).slice(1).forEach((article) => counted.add(String(article)));
    });
    const taken = new Set();
    const byArticle = new Map();
    seen.jobs.forEach((job) => {
      if (!job || !job.sourceArticle) return;
      const key = String(job.sourceArticle);
      if (!byArticle.has(key)) byArticle.set(key, []);
      byArticle.get(key).push(job);
    });
    const jobs = [];
    // A job with no article behind it has no hours source, and store, footer,
    // or unreadable text is never a job.
    function usable(job) {
      if (!job || !job.sourceArticle) return false;
      if (!(Number(job.tenths) > 0)) return false;
      if (job.name === UNREADABLE_JOB || isNonJobText(job.name)) return false;
      return true;
    }
    phone.jobs.filter(usable).forEach((job) => {
      if (!job) return;
      const article = job.sourceArticle ? String(job.sourceArticle) : "";
      if (nineFormat && /^\d{7}$/.test(article)) return;
      const pool = article ? byArticle.get(article) : null;
      if (!pool && article && counted.has(article)) return;
      const match = pool && pool.find((item) => !taken.has(item));
      if (match) taken.add(match);
      jobs.push(match || job);
    });
    seen.jobs.filter(usable).forEach((job) => {
      if (taken.has(job)) return;
      jobs.push(job);
    });
    return {
      vehicle: seen.vehicle || phone.vehicle || "",
      vehicleConfident: seen.vehicle ? seen.vehicleConfident : phone.vehicleConfident,
      date: seen.date || phone.date || null,
      page: seen.page || phone.page || null,
      pages: seen.pages || phone.pages || null,
      pageWarning: seen.pageWarning || phone.pageWarning || "",
      readWarnings: (seen.readWarnings || []).concat((phone.readWarnings || []).filter((text) => !(seen.readWarnings || []).includes(text))),
      reader: seen.jobs.length && phone.jobs.length ? "Google and this phone" : (seen.jobs.length ? "Google" : "This phone"),
      readText: [seen.readText, phone.readText].filter(Boolean).join("\n"),
      jobs: confirmJobsAgainstText(jobs, texts)
    };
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
    payWeekRangeShort,
    formatStamp,
    ticketClosedAt,
    ticketTimeLine,
    jobCheckTime,
    sortClosedTickets,
    currentPayWeekSunday,
    weekHours,
    dayHours,
    dailyGoalHours,
    formatGoalNumber,
    dailyWeek,
    ticketFinished,
    goalStatus,
    goalStreak,
    goalRecord,
    goalReport,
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
    extractInviteCode,
    forgetInviteCode,
    createInviteCode,
    inviteLink,
    releaseLabel,
    inviteScreen,
    parseWorkOrderText,
    parseFluidLine,
    parseFluidAmount,
    cleanFluids,
    formatFluid,
    mergeParsedFluids,
    mergeParsedJobs,
    isFluidService,
    parseVehicleDetails,
    vehicleDetailCrop,
    articleColumnCrop,
    checklistOrder,
    dropSlot,
    scrollVelocity,
    positionWrites,
    isMissingFluidsColumn,
    normalizeJobName,
    applyJobNameRule,
    tireQtyAfterArticle,
    alignmentAction,
    soldAlignmentPatch,
    ALIGNMENT_CHECK_NAME,
    ALIGNMENT_SOLD_NAME,
    mergeWorkOrders,
    mergeReaderResults,
    ticketDraftFromReading,
    headerKey,
    applyJobNameRule,
    isMissingRulesTable,
    ocrImageSize,
    ocrReaderSize,
    repairArticleToken,
    articlesFromDigitPass,
    applyDigitPass,
    imageSizeFromBytes,
    friendlyJobName,
    redactionBoxes,
    visionToParsed,
    laborFromSections,
    articleKind,
    hoursLookWrong,
    JOB_HOURS_LIMIT,
    TICKET_HOURS_LIMIT,
    privacyFractions,
    privacyPlace,
    privacyStep,
    privacyFit,
    privacyRulesFromPixels,
    privacyBlock,
    parseHoursInput,
    isLaborArticle,
    articleOnJobLine
  };
});

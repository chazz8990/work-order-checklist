const assert = require("assert");
const fs = require("fs");
const path = require("path");
const logic = require("./logic.js");

const root = __dirname;
const dash = "\u2013";

function weekdayFromEpoch(year, month, day) {
  const utc = Date.UTC(year, month - 1, day);
  const days = Math.round((utc - Date.UTC(1970, 0, 1)) / 86400000);
  return ((4 + days) % 7 + 7) % 7;
}

function ticket(date, vehicle, hours, checked) {
  return {
    date,
    vehicle,
    jobs: hours.map((value, index) => ({
      hours: value,
      checked: Boolean(checked && checked[index])
    }))
  };
}

assert.strictEqual(weekdayFromEpoch(2026, 12, 1), 2);
assert.strictEqual(logic.parseCivilDate("2026-12-01").weekday, 2);
assert.strictEqual(logic.parseCivilDate("2026-02-31"), null);
assert.strictEqual(logic.parseCivilDate("2026-13-01"), null);
assert.strictEqual(logic.addDays("2026-12-01", -1), "2026-11-30");
assert.strictEqual(logic.addDays("2026-11-29", 6), "2026-12-05");

assert.strictEqual(logic.formatShortDate("2026-12-01"), "Dec 1, 2026");
assert.strictEqual(logic.formatLongDate("2026-12-01"), "Tuesday, December 1, 2026");
assert.strictEqual(logic.formatDayHeading("2026-12-01"), "Tue, Dec 1");
assert.strictEqual(logic.formatDayHeading("2026-11-29"), "Sun, Nov 29");

assert.strictEqual(logic.payWeekSunday("2026-12-01"), "2026-11-29");
assert.strictEqual(logic.payWeekSunday("2026-11-29"), "2026-11-29");
assert.strictEqual(logic.payWeekSunday("2026-12-05"), "2026-11-29");
assert.strictEqual(logic.payWeekSunday("2026-12-06"), "2026-12-06");
assert.strictEqual(logic.payWeekSunday("2027-01-02"), "2026-12-27");

assert.strictEqual(
  logic.formatPayWeekLabel("2026-11-29"),
  "Week of Nov 30 " + dash + " Dec 5, 2026"
);
assert.strictEqual(
  logic.formatPayWeekLabel("2026-12-06"),
  "Week of Dec 7 " + dash + " 12, 2026"
);
assert.strictEqual(
  logic.formatPayWeekLabel("2026-12-27"),
  "Week of Dec 28, 2026 " + dash + " Jan 2, 2027"
);

assert.strictEqual(logic.chicagoDate(new Date("2026-12-02T04:30:00Z")), "2026-12-01");
assert.strictEqual(logic.chicagoDate(new Date("2026-12-02T06:30:00Z")), "2026-12-02");
assert.strictEqual(logic.chicagoDate(new Date("2026-07-15T04:30:00Z")), "2026-07-14");
assert.strictEqual(logic.chicagoDate(new Date("2026-07-15T05:30:00Z")), "2026-07-15");

assert.strictEqual(logic.toTenths(0.3), 3);
assert.strictEqual(logic.toTenths("0.3"), 3);
assert.strictEqual(logic.toTenths("0.30"), 3);
assert.strictEqual(logic.toTenths("0.70"), 7);
assert.strictEqual(logic.toTenths(0.7), 7);
assert.strictEqual(logic.toTenths("1.8"), 18);
assert.strictEqual(logic.toTenths("1.25"), 13);
assert.strictEqual(logic.formatHours(63), "6.3");
assert.strictEqual(logic.formatHours(0), "0.0");
assert.strictEqual(logic.formatHours(60), "6.0");
assert.strictEqual(logic.formatHours(logic.toTenths(0.3) + logic.toTenths(1.8)), "2.1");

const seedHours = [0.3, 1.8, 0.8, 0.8, 0.7, 0.7, 0.7, 0.5];
assert.strictEqual(seedHours.reduce((sum, value) => sum + logic.toTenths(value), 0), 63);
assert.strictEqual(logic.formatHours(63), "6.3");

const seedTicket = ticket("2026-12-01", "2025 Subaru Crosstrek Wilderness", seedHours, [true]);
assert.strictEqual(logic.ticketTenths(seedTicket), 63);
assert.strictEqual(logic.doneTenths(seedTicket), 3);
assert.strictEqual(logic.formatHours(logic.ticketTenths(seedTicket) - logic.doneTenths(seedTicket)), "6.0");
assert.strictEqual(logic.progressLabel(seedTicket), "1 of 8 checked");

assert.strictEqual(
  logic.ticketId("2026-12-01", "  2025   Subaru Crosstrek Wilderness "),
  "2026-12-01-2025-subaru-crosstrek-wilderness"
);
assert.throws(() => logic.ticketId("2026-02-31", "2025 Subaru Crosstrek Wilderness"));

const weeks = logic.groupByPayWeek([
  seedTicket,
  ticket("2026-11-29", "2018 Toyota Camry", [0.4]),
  ticket("2026-12-06", "2024 Honda Civic", [1])
]);
assert.strictEqual(weeks.length, 2);
assert.strictEqual(weeks[0].label, "Week of Dec 7 " + dash + " 12, 2026");
assert.strictEqual(weeks[0].totalTenths, 10);
assert.strictEqual(weeks[1].label, "Week of Nov 30 " + dash + " Dec 5, 2026");
assert.strictEqual(weeks[1].totalTenths, 67);
assert.deepStrictEqual(weeks[1].days.map((day) => day.date), ["2026-12-01", "2026-11-29"]);
assert.strictEqual(weeks[1].days[0].label, "Tue, Dec 1");
assert.strictEqual(weeks[1].days[0].totalTenths, 63);
assert.strictEqual(weeks[1].days[1].totalTenths, 4);

assert.strictEqual(logic.configProblem({ SUPABASE_URL: "YOUR_SUPABASE_URL", SUPABASE_ANON_KEY: "YOUR_SUPABASE_ANON_KEY" }), "placeholder");
assert.strictEqual(logic.configProblem({}), "missing");
assert.strictEqual(logic.configProblem({ SUPABASE_URL: "https://example.supabase.co", SUPABASE_ANON_KEY: "service_role-secret" }), "service_role");
assert.strictEqual(logic.configProblem({ SUPABASE_URL: "http://example.com", SUPABASE_ANON_KEY: "anon" }), "url");
assert.strictEqual(logic.configProblem({ SUPABASE_URL: "https://example.supabase.co", SUPABASE_ANON_KEY: "anon-public" }), null);
assert.strictEqual(logic.isConfigured({ SUPABASE_URL: "http://127.0.0.1:54321", SUPABASE_ANON_KEY: "local-anon" }), true);

const tickets = JSON.parse(fs.readFileSync(path.join(root, "seed/tickets.json"), "utf8"));
assert.strictEqual(tickets.length, 1);
assert.strictEqual(tickets[0].id, "2026-12-01-2025-subaru-crosstrek-wilderness");
assert.strictEqual(tickets[0].date, "2026-12-01");
assert.strictEqual(tickets[0].vehicle, "2025 Subaru Crosstrek Wilderness");
assert.deepStrictEqual(tickets[0].jobs.map((job) => job.name), [
  "Oil change",
  "Spark plugs",
  "Coolant flush",
  "CVT fluid exchange",
  "Front diff service",
  "Rear diff service",
  "Brake fluid exchange",
  "Vehicle inspection"
]);
assert.strictEqual(tickets[0].jobs.reduce((sum, job) => sum + logic.toTenths(job.hours), 0), 63);
assert.strictEqual(logic.ticketId(tickets[0].date, tickets[0].vehicle), tickets[0].id);

const seedSql = fs.readFileSync(path.join(root, "supabase/seed.sql"), "utf8");
const seedMatch = seedSql.match(/\$json\$([\s\S]*?)\$json\$/);
assert.ok(seedMatch, "seed.sql keeps a JSON payload");
assert.deepStrictEqual(JSON.parse(seedMatch[1]), tickets);

const schema = fs.readFileSync(path.join(root, "supabase/schema.sql"), "utf8");
assert.match(schema, /enable row level security/);
assert.match(schema, /force row level security/);
assert.match(schema, /user_id = auth\.uid\(\)/);
assert.match(schema, /private\.import_tickets/);
assert.match(schema, /revoke all on function private\.import_tickets/);

const config = fs.readFileSync(path.join(root, "config.js"), "utf8");
assert.match(config, /YOUR_SUPABASE_URL/);
assert.match(config, /YOUR_SUPABASE_ANON_KEY/);
assert.doesNotMatch(config, /eyJ/);
assert.match(config, /SUPABASE_ANON_KEY:\s*"YOUR_SUPABASE_ANON_KEY"/);

const app = fs.readFileSync(path.join(root, "app.js"), "utf8");
assert.match(app, /detectSessionInUrl:\s*false/);
assert.match(app, /@supabase\/supabase-js@2\.120\.0/);

const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
assert.match(index, /config\.js/);
assert.match(index, /logic\.js/);
assert.match(index, /app\.js/);
assert.match(index, /styles\.css/);

const emailPattern = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
for (const file of ["logic.js", "app.js", "config.js", "index.html", "README.md", "styles.css", "supabase/schema.sql", "supabase/seed.sql", "seed/tickets.json"]) {
  const text = fs.readFileSync(path.join(root, file), "utf8");
  assert.doesNotMatch(text, emailPattern, file + " contains an email address");
  assert.doesNotMatch(text, /\$\d/, file + " contains a price");
}
const ticketText = fs.readFileSync(path.join(root, "seed/tickets.json"), "utf8");
assert.doesNotMatch(ticketText, /\bVIN\b/i);
assert.doesNotMatch(ticketText, /plate/i);

console.log("All logic tests passed");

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
if (/SUPABASE_ANON_KEY:\s*"[^"]*service_role/.test(config)) {
  throw new Error("config.js anon field mentions service_role");
}

const app = fs.readFileSync(path.join(root, "app.js"), "utf8");
assert.match(app, /persistSession:\s*true/);
assert.match(app, /autoRefreshToken:\s*true/);
assert.match(app, /detectSessionInUrl:\s*true/);
assert.match(app, /storage:\s*window\.localStorage/);
assert.match(app, /storageKey:\s*"work-order-checklist-auth"/);
assert.doesNotMatch(app, /localStorage\.(clear|removeItem)/);
assert.match(app, /method:\s*"post"/);
assert.match(app, /autocomplete:\s*"username"/);
assert.match(app, /autocomplete:\s*"current-password"/);
assert.match(app, /autocomplete:\s*"new-password"/);
assert.match(app, /class: "top-link top-home"/);
assert.match(app, /@supabase\/supabase-js@2\.120\.0/);
assert.match(app, /tesseract\.js@7\.0\.0/);
assert.match(app, /mod\.default/);
assert.match(app, /tesseract\.js-core@7\.0\.0/);
assert.match(app, /accept: "image\/\*"/);
assert.match(app, /multiple: true/);
assert.match(app, /capture: "environment"/);
assert.deepStrictEqual(logic.ocrImageSize(4032, 3024, 2000), { width: 2000, height: 1500 });
assert.deepStrictEqual(logic.ocrImageSize(8192, 6144, 2000), { width: 2000, height: 1500 });
const pngSize = new Uint8Array(24);
pngSize.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
pngSize[16] = 0; pngSize[17] = 0; pngSize[18] = 0x20; pngSize[19] = 0;
pngSize[20] = 0; pngSize[21] = 0; pngSize[22] = 0x18; pngSize[23] = 0;
assert.deepStrictEqual(logic.imageSizeFromBytes(pngSize), { width: 8192, height: 6144 });
const photoDecl = app.slice(app.indexOf("photoInput = el"), app.indexOf("cameraInput = el"));
assert.match(photoDecl, /accept: "image\/\*"/);
assert.match(photoDecl, /multiple: true/);
assert.doesNotMatch(photoDecl, /capture/);
assert.deepStrictEqual(logic.ocrImageSize(800, 600, 2000), { width: 800, height: 600 });
assert.match(app, /resetPasswordForEmail/);
assert.match(app, /emailRedirectTo: Logic\.SITE_URL/);
assert.match(app, /invite_code: inviteCode/);

const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
assert.match(index, /config\.js\?v=20261217a/);
assert.match(index, /logic\.js\?v=20261217a/);
assert.match(index, /app\.js\?v=20261217a/);
assert.match(index, /styles\.css\?v=20261217a/);
assert.match(index, /sw-register\.js\?v=20261217a/);
const sw = fs.readFileSync(path.join(root, "sw.js"), "utf8");
const swRegister = fs.readFileSync(path.join(root, "sw-register.js"), "utf8");
assert.match(sw, /work-order-20261217a/);
assert.match(sw, /skipWaiting/);
assert.match(sw, /clients\.claim/);
assert.match(swRegister, /controllerchange/);
assert.match(swRegister, /location\.reload/);
const { execSync } = require("child_process");
const releaseSubjects = execSync("git log --first-parent --pretty=%s", { encoding: "utf8" }).trim().split("\n");
const markedReleases = releaseSubjects.filter((subject) => /\(#\d+\)\s*$/.test(subject)).length;
const headIsMarked = /\(#\d+\)\s*$/.test(releaseSubjects[0] || "");
const releaseCount = headIsMarked ? markedReleases : markedReleases + 1;
const versionFile = Number(fs.readFileSync(path.join(root, "VERSION"), "utf8").trim());
assert.strictEqual(versionFile, releaseCount);
assert.strictEqual(logic.releaseLabel(1), "Version 0.01");
assert.strictEqual(logic.releaseLabel(versionFile), "Version " + (versionFile / 100).toFixed(2));
assert.match(app, new RegExp("Logic\\.releaseLabel\\(" + versionFile + "\\)"));
assert.match(app, /function goHome\(\)/);
assert.match(app, /function askUncheck\(name\)/);
assert.match(app, /text: "Uncheck"/);
assert.match(app, /text: "Cancel"/);
assert.match(app, /if \(event\.target === dialog\) finish\(false\)/);
assert.match(app, /if \(!box\.checked && job\.checked\)/);
assert.doesNotMatch(app, /window\.confirm\("Uncheck/);
assert.match(app, /let goalView = "daily"/);
assert.match(app, /Flagged this week/);
assert.match(app, /aria-pressed/);
assert.doesNotMatch(app, /to Boost/);
assert.match(app, /class: "brand-mark"/);
assert.match(app, /class: "brand-name", text: "Flagged time"/);
assert.match(app, /if \(finished\) goHome\(\)/);
assert.match(index, /Content-Security-Policy/);
assert.match(index, /cdn\.jsdelivr\.net/);
assert.doesNotMatch(app, /innerHTML/);
assert.match(app, /Personal tool, not affiliated with Firestone/);
assert.match(app, /Only a blocked copy may be sent to the reader, and it is not stored/);
assert.match(app, /The customer area is blocked on this phone before the photo is read/);
assert.match(app, /Blocked for privacy/);
assert.match(app, /work-order-privacy-block/);
assert.doesNotMatch(app, /redactionBoxes/);
assert.doesNotMatch(app, /Cover private details/);
assert.match(app, /functions\/v1\/read-ticket/);
assert.match(app, /Read by Google/);
assert.match(app, /Read on this phone/);
assert.doesNotMatch(app, /Looks good, read it/);
assert.match(app, /Could not save that ticket\. Open the list if it is already there\./);
const styles = fs.readFileSync(path.join(root, "styles.css"), "utf8");
assert.match(styles, /\.brand-mark \{\s*width: 28px;/);
assert.match(styles, /\.brand-name \{[^}]*white-space:\s*nowrap;/);
assert.match(styles, /\.brand-name \{[^}]*text-overflow:\s*ellipsis;/);
assert.match(styles, /\.topbar \.week-goal-compact \{[^}]*min-width:\s*64px;/);
assert.match(styles, /@media \(max-width: 719px\) \{[^}]*\.brand-name \{ display: none; \}/);
assert.match(styles, /@media \(min-width: 560px\) and \(max-width: 760px\) \{\s*html \{ --edge-right: max\(120px, var\(--safe-right\)\); \}/);
assert.match(styles, /\.topbar \{\s*position: fixed;/);
assert.match(styles, /clamp\(12px, var\(--safe-top\), 16px\)/);
assert.match(styles, /--topbar-height:\s*calc\(var\(--topbar-pad\) \+ var\(--topbar-row\)\)/);
assert.doesNotMatch(app, /syncTopbarHeight/);
assert.match(app, /pageshow/);
assert.match(app, /orientationchange/);
assert.match(app, /visibilityState === "visible"/);
assert.match(styles, /\.top-link,\s*\.top-button \{[^}]*min-height:\s*40px/);
assert.match(styles, /overscroll-behavior-y:\s*none/);
assert.match(styles, /html \{ background: var\(--bar\); \}/);
assert.match(styles, /margin-left: var\(--edge-left\)/);
assert.match(styles, /--safe-left: env\(safe-area-inset-left, 0px\)/);
assert.match(styles, /\.top-actions \{\s*display: flex;\s*flex: 0 0 auto;\s*flex-wrap: nowrap;\s*gap: 0\.35rem;\s*align-items: center;\s*\}/);
assert.doesNotMatch(styles, /\.top-actions \{[^}]*justify-content:\s*flex-end/);
assert.match(styles, /\.top-link\.is-active,\s*\.top-button\.is-active \{[^}]*background:\s*#fff/);
assert.doesNotMatch(styles, /\.top-home \{[^}]*background:\s*#fff/);
assert.match(styles, /@media \(hover: hover\) and \(pointer: fine\)/);
assert.match(styles, /:focus-visible/);
assert.match(app, /route\.name === "history"/);
assert.match(app, /aria-current/);
assert.match(app, /HOLD_MS = 500/);
assert.match(styles, /@property --glow-angle/);
assert.match(styles, /conic-gradient\(\s*from var\(--glow-angle\)/);
assert.match(styles, /@keyframes siri-edge/);
assert.match(app, /SLOP_PX = 10/);
assert.match(app, /setPointerCapture/);
assert.match(app, /lostpointercapture/);
assert.match(app, /visibilityState === "hidden"/);
assert.match(app, /navigator\.vibrate\(18\)/);
assert.match(app, /sideBandWidth/);
assert.match(styles, /grip-warm/);
assert.match(styles, /touch-action:\s*none/);
assert.doesNotMatch(styles, /border-radius:\s*0 12px 12px 0/);
assert.doesNotMatch(app, /Best week/);
assert.doesNotMatch(app, /New record!/);
assert.match(app, /Camera smiley/);
assert.match(styles, /\.camera-smiley/);
assert.match(app, /Logic\.dropSlot/);
assert.match(app, /Logic\.scrollVelocity/);
assert.match(styles, /#1F6FEB/);
assert.match(styles, /html\[data-theme="navy"\]/);
assert.match(styles, /html\[data-theme="charcoal"\]/);
assert.match(styles, /html\[data-theme="black"\]/);
assert.match(styles, /html\[data-theme="purple"\]/);
assert.match(styles, /html\[data-theme="green"\]/);
assert.match(styles, /--bar:\s*#3B2A5A/);
assert.match(styles, /--accent:\s*#7C3AED/);
assert.match(styles, /--bar:\s*#0f3d2e/);
assert.match(styles, /--accent:\s*#0f3d2e/);
assert.match(styles, /\.confirm-layer\.is-pop/);
assert.match(styles, /--bar:\s*#0E2744/);
assert.match(styles, /--accent:\s*#E36A12/);
assert.match(styles, /--accent:\s*#D01212/);
assert.match(app, /aria-label": "Color scheme"/);
assert.match(app, /text: "Appearance"/);
assert.match(app, /text: "Weekly goal"/);
assert.match(app, /name: "Slate & blue"/);
assert.match(app, /name: "Purple"/);
assert.match(app, /name: "Original green"/);
assert.match(index, /purple: "#3B2A5A"/);
assert.match(index, /sha256-Zj7krquOVaStwFsuucvmlp\/pvBQ1rPE5qPz\+ivhytFQ=/);
assert.match(index, /green: "#0f3d2e"/);
assert.match(app, /name: "Charcoal & orange"/);
assert.match(app, /name: "Black & red"/);
assert.match(app, /name: "Navy"/);
assert.match(app, /work-order-theme/);
assert.match(index, /localStorage\.getItem\("work-order-theme"\)/);
assert.match(index, /data-theme/);
assert.match(index, /apple-touch-icon\.png/);
assert.match(index, /favicon\.svg/);
function iconPngSize(name) {
  const buf = fs.readFileSync(path.join(root, name));
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}
assert.deepStrictEqual(iconPngSize("apple-touch-icon.png"), { width: 180, height: 180 });
assert.deepStrictEqual(iconPngSize("icon-192.png"), { width: 192, height: 192 });
assert.deepStrictEqual(iconPngSize("icon-512.png"), { width: 512, height: 512 });
assert.deepStrictEqual(iconPngSize("icon-maskable-512.png"), { width: 512, height: 512 });
assert.match(styles, /-webkit-touch-callout:\s*none/);
assert.match(styles, /\.drag-handle \{[^}]*background:\s*transparent/);
assert.doesNotMatch(styles, /horizontal-viewport-segments/);
assert.doesNotMatch(app, /horizontal-viewport-segments/);
assert.match(styles, /--bar:\s*#3A4654/);
assert.match(styles, /--accent:\s*#1F6FEB/);
assert.match(styles, /--page:\s*#E6EBF1/);
assert.match(styles, /--ink:\s*#1C2430/);
assert.match(styles, /--summary:\s*#3A4654/);
assert.match(index, /name="theme-color" content="#3A4654"/);
assert.doesNotMatch(index, /content="#0f3d2e"/i);
assert.match(app, /text: "Add ticket",\s*\n\s*"data-nav": "add",/);
assert.match(app, /onclick: \(\) => openPhotoChoices\(null\)/);
assert.match(app, /text: "Enter manually"/);
assert.doesNotMatch(app, /class: "job-hours-input",\s*type: "number"/);
assert.doesNotMatch(app, /Add another page\?/);
assert.match(app, /text: "Check the hours"/);
assert.doesNotMatch(app, /Take another page/);
assert.doesNotMatch(app, /text: "Camera",\s*onclick: \(\) => startCamera\(null\)/);
assert.match(index, /apple-mobile-web-app-capable/);
assert.match(index, /manifest\.webmanifest/);
assert.match(app, /Already have an account\? Log in/);
assert.doesNotMatch(app, /Paid hours count once/);
assert.match(app, /clearInviteFromUrl/);
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.webmanifest"), "utf8"));
assert.strictEqual(manifest.name, "Flagged time");
assert.strictEqual(manifest.short_name, "Flagged time");
assert.strictEqual(manifest.display, "standalone");
assert.strictEqual(manifest.theme_color, "#3A4654");
assert.ok(manifest.icons.some((icon) => icon.sizes === "192x192"));
assert.ok(manifest.icons.some((icon) => icon.sizes === "512x512"));
assert.ok(manifest.icons.some((icon) => icon.purpose === "maskable" && icon.src === "icon-maskable-512.png?v=20261203g"));
assert.match(index, /rel="apple-touch-icon" href="https:\/\/chazz8990\.github\.io\/work-order-checklist\/apple-touch-icon\.png\?v=20261203g" sizes="180x180"/);
assert.doesNotMatch(index, /data:image\/png/);
assert.doesNotMatch(index, /apple-touch-icon-precomposed/);
assert.match(index, /viewport-fit=cover/);
assert.match(index, /apple-mobile-web-app-status-bar-style" content="black-translucent"/);
assert.match(index, /apple-mobile-web-app-title" content="Flagged time"/);
assert.match(index, /<title>Flagged time<\/title>/);
assert.ok(fs.existsSync(path.join(root, "apple-touch-icon.png")));
assert.strictEqual(manifest.start_url, "./");
assert.strictEqual(manifest.scope, "./");
assert.ok(!/[?]/.test(manifest.start_url));
const inviteStatusSql = fs.readFileSync(path.join(root, "supabase/migrations/20261201210000_invite_status.sql"), "utf8");
assert.match(inviteStatusSql, /create or replace function public\.invite_status/);
assert.match(inviteStatusSql, /return 'used'/);
assert.match(inviteStatusSql, /return 'open'/);
assert.doesNotMatch(inviteStatusSql, /return invite_row/);
assert.match(inviteStatusSql, /grant execute on function public\.invite_status\(text\) to anon, authenticated/);
assert.match(fs.readFileSync(path.join(root, "manifest.webmanifest"), "utf8"), /"display": "standalone"/);
assert.match(app, /armPicker\(photoInput\)/);
assert.match(app, /armPicker\(cameraInput\)/);
assert.doesNotMatch(fs.readFileSync(path.join(root, "styles.css"), "utf8"), /clip:\s*rect/);

const emailPattern = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
for (const file of ["logic.js", "app.js", "config.js", "index.html", "README.md", "styles.css", "supabase/schema.sql", "supabase/seed.sql", "seed/tickets.json"]) {
  const text = fs.readFileSync(path.join(root, file), "utf8");
  assert.doesNotMatch(text, emailPattern, file + " contains an email address");
  assert.doesNotMatch(text, /\$\d/, file + " contains a price");
}
const ticketText = fs.readFileSync(path.join(root, "seed/tickets.json"), "utf8");
assert.doesNotMatch(ticketText, /\bVIN\b/i);
assert.doesNotMatch(ticketText, /plate/i);

assert.strictEqual(logic.parseLaborHours("0.6"), 6);
assert.strictEqual(logic.parseLaborHours("1.2"), 12);
assert.strictEqual(logic.parseLaborHours("1"), 10);
assert.strictEqual(logic.parseLaborHours("1.25"), 13);
assert.throws(() => logic.parseLaborHours("1.234"));
assert.throws(() => logic.parseLaborHours("-1"));

const ticketHash = "https://chazz8990.github.io/work-order-checklist/#2026-12-01-2025-subaru-crosstrek-wilderness";
assert.strictEqual(logic.readAuthCallback(ticketHash), null);
assert.strictEqual(logic.readAuthCallback("https://chazz8990.github.io/work-order-checklist/#new"), null);
assert.strictEqual(logic.readAuthCallback("https://chazz8990.github.io/work-order-checklist/#invites"), null);
const inviteAuth = logic.readAuthCallback("https://chazz8990.github.io/work-order-checklist/#access_token=abc&refresh_token=def&type=invite");
assert.strictEqual(inviteAuth.type, "invite");
assert.strictEqual(logic.needsPasswordSetup(inviteAuth, ""), true);
const recoveryAuth = logic.readAuthCallback("https://chazz8990.github.io/work-order-checklist/#access_token=abc&type=recovery");
assert.strictEqual(recoveryAuth.type, "recovery");
assert.strictEqual(logic.needsPasswordSetup(recoveryAuth, ""), true);
assert.strictEqual(logic.needsPasswordSetup(null, "PASSWORD_RECOVERY"), true);
const signupAuth = logic.readAuthCallback("https://chazz8990.github.io/work-order-checklist/#access_token=abc&type=signup");
assert.strictEqual(logic.needsPasswordSetup(signupAuth, "SIGNED_IN"), false);
assert.strictEqual(logic.readAuthCallback("https://chazz8990.github.io/work-order-checklist/?code=abc&type=recovery").type, "recovery");
assert.strictEqual(logic.readInviteCode("https://chazz8990.github.io/work-order-checklist/?invite=" + "a".repeat(64)).length, 64);
assert.strictEqual(logic.readInviteCode("https://chazz8990.github.io/work-order-checklist/?invite=short"), "");
assert.strictEqual(logic.readInviteCode(ticketHash), "");
const madeCode = logic.createInviteCode();
assert.match(madeCode, /^[a-f0-9]{64}$/);
assert.strictEqual(logic.inviteLink(madeCode), "https://chazz8990.github.io/work-order-checklist/?invite=" + madeCode);
assert.strictEqual(logic.inviteScreen("", "used", ""), "signin");
assert.strictEqual(logic.inviteScreen("a".repeat(64), "unknown", ""), "checking");
assert.strictEqual(logic.inviteScreen("a".repeat(64), "open", ""), "signup");
assert.strictEqual(logic.inviteScreen("a".repeat(64), "unavailable", ""), "signup");
assert.strictEqual(logic.inviteScreen("a".repeat(64), "used", ""), "signin");
assert.strictEqual(logic.inviteScreen("a".repeat(64), "expired", ""), "signin");
assert.strictEqual(logic.inviteScreen("a".repeat(64), "missing", ""), "signin");
assert.strictEqual(logic.inviteScreen("a".repeat(64), "open", "signin"), "signin");
assert.strictEqual(logic.inviteScreen("a".repeat(64), "used", "signup"), "signup");
assert.strictEqual(logic.inviteScreen("", "", "signup"), "signup");
const pastedCode = "b".repeat(64);
assert.strictEqual(logic.extractInviteCode(pastedCode), pastedCode);
assert.strictEqual(logic.extractInviteCode("  " + logic.inviteLink(pastedCode) + "  "), pastedCode);
assert.strictEqual(logic.extractInviteCode("https://chazz8990.github.io/work-order-checklist/#invite=" + pastedCode), pastedCode);
assert.strictEqual(logic.extractInviteCode("not-an-invite"), "");
const savedStore = new Map();
global.sessionStorage = {
  getItem: (key) => savedStore.has(key) ? savedStore.get(key) : null,
  setItem: (key, value) => savedStore.set(key, value),
  removeItem: (key) => savedStore.delete(key)
};
assert.strictEqual(logic.readInviteCode("https://chazz8990.github.io/work-order-checklist/?invite=" + pastedCode), pastedCode);
assert.strictEqual(logic.readInviteCode("https://chazz8990.github.io/work-order-checklist/"), pastedCode);
logic.forgetInviteCode();
assert.strictEqual(logic.readInviteCode("https://chazz8990.github.io/work-order-checklist/"), "");
delete global.sessionStorage;
assert.match(app, /Have an invite\? Create account/);
assert.match(app, /extractInviteCode/);
assert.match(app, /Make your account here:/);
assert.match(app, /navigator\.share/);

const sampleOcr = [
  "VEHICLE DETAILS",
  "2025 SUBARU CROSSTREK WILDERNESS",
  "FULL SYNTHETIC (NON-DEXOS) OIL CHANGE",
  "037003355",
  "007001674",
  "SPARK PLUGS",
  "187042455",
  "COOLANT FLUSH",
  "087003302",
  "CVT FLUID EXCHANGE",
  "087003251",
  "FRONT DIFFERENTIAL SERVICE",
  "077006635",
  "REAR DIFFERENTIAL SERVICE",
  "077006635",
  "BRAKE FLUID EXCHANGE",
  "077086967",
  "VEHICLE INSPECTION",
  "057028789",
  "TIRE ROTATION",
  "007001119",
  "BATTERY CHECK",
  "007002909",
  "TIRE PRESSURE",
  "007002937",
  "007004302"
].join("\n");

const parsed = logic.parseWorkOrderText(sampleOcr, {
  tokens: [{ text: "037003355", confidence: 40 }, { text: "187042455", confidence: 96 }]
});
assert.strictEqual(parsed.vehicle, "2025 Subaru Crosstrek Wilderness");
assert.strictEqual(parsed.date, null);
assert.deepStrictEqual(parsed.jobs.map((job) => job.name), [
  "Full synthetic oil change",
  "Spark plugs",
  "Coolant flush",
  "Transmission/CVT fluid exchange",
  "Front diff service",
  "Rear diff service",
  "Brake fluid exchange",
  "Vehicle inspection"
]);
assert.deepStrictEqual(parsed.jobs.map((job) => job.tenths), [3, 18, 8, 8, 7, 7, 7, 5]);
assert.strictEqual(logic.formatHours(parsed.jobs.reduce((sum, job) => sum + job.tenths, 0)), "6.3");
assert.strictEqual(logic.parseWorkOrderText("2009 CHEVROLET SILVERADO 1500 LT\nCOURTESY CHECK\n017046930").vehicle, "2009 Chevrolet Silverado 1500 LT");
const flushRotation = logic.parseWorkOrderText([
  "FRH Hours",
  "TIRE ROTATION W/ LIFETIME BALANCE RECHECK",
  "TIRE ROTATION - NO CHARGE",
  "LIFETIME BALANCE RECHECK LABOR 7072354 35TS 0.5 1",
  "Page 1 of 1"
].join("\n"));
assert.strictEqual(flushRotation.jobs[0].name, "Tire rotation w/ lifetime balance recheck");
assert.strictEqual(flushRotation.jobs[0].tenths, 5);
const pageOne = logic.parseWorkOrderText("OIL CHANGE\n037003355\nPage 1 of 2");
const pageTwo = logic.parseWorkOrderText("COOLANT FLUSH\n087003302\nPage 2 of 2");
assert.strictEqual(pageOne.page, 1);
assert.strictEqual(pageOne.pages, 2);
assert.strictEqual(pageTwo.page, 2);
const missingPage = logic.mergeWorkOrders([pageOne]);
assert.strictEqual(missingPage.pageWarning, "");
const onlySecond = logic.mergeWorkOrders([pageTwo]);
assert.strictEqual(onlySecond.pageWarning, "");
const bothPages = logic.mergeWorkOrders([pageOne, pageTwo]);
assert.strictEqual(bothPages.pageWarning, "");
assert.deepStrictEqual(bothPages.jobs.map((job) => job.name), ["Oil change", "Coolant flush"]);
const shopNames = logic.visionToParsed({
  vehicle: "2025 Subaru Crosstrek Wilderness",
  pageInfo: { page: 1, pages: 1 },
  jobs: [
    { name: "OIL CHANGE LABOR", hours: 0.3, article: "037003355" },
    { name: "SPARK PLUGS", hours: 1.8, article: "187042455" },
    { name: "FRONT DIFFERENTIAL", hours: 0.7, article: "077006635" },
    { name: "CVT FLUID EXCHANGE", hours: 0.8, article: "087003251" }
  ]
});
assert.deepStrictEqual(shopNames.jobs.map((job) => job.name), [
  "Oil change",
  "Spark plugs",
  "Front diff service",
  "Transmission/CVT fluid exchange"
]);
assert.doesNotMatch(app, /review\.pageWarning/);
assert.strictEqual(parsed.jobs[0].lowConfidence, true);
assert.strictEqual(parsed.jobs[1].lowConfidence, false);
assert.strictEqual(logic.parseWorkOrderText("OIL CHANGE\nPART 1234567\n037003355").jobs.length, 1);
const fluidOrder = [
  "OIL CHANGE",
  "0W-20 FULL SYNTHETIC OIL 007095761 75 5 QT",
  "OIL FILTER 007013627 75 1",
  "037003355",
  "COOLANT FLUSH",
  "COOLANT 50/50 007075078 75 1.5 GAL",
  "087003302",
  "CVT FLUID EXCHANGE",
  "CVT FLUID 007009202 75 4 QT",
  "087003251",
  "FRONT DIFFERENTIAL SERVICE",
  "GEAR OIL 75W-90 7024341 75 1 QT",
  "077006635",
  "BRAKE FLUID EXCHANGE",
  "DOT 3/4 BRAKE FLUID 007075078 75 1 QT",
  "077086967"
].join("\n");
const fluidJobs = logic.parseWorkOrderText(fluidOrder).jobs;
assert.deepStrictEqual(fluidJobs.map((job) => job.name), [
  "Oil change",
  "Coolant flush",
  "Transmission/CVT fluid exchange",
  "Front diff service",
  "Brake fluid exchange"
]);
assert.deepStrictEqual(fluidJobs[0].fluids, [{ name: "0W-20 synthetic", qty: "5", unit: "qt" }]);
assert.strictEqual(logic.formatFluid(fluidJobs[0].fluids[0]), "0W-20 synthetic: 5 qt");
assert.deepStrictEqual(fluidJobs[1].fluids, [{ name: "Coolant", qty: "1.5", unit: "gal" }]);
assert.deepStrictEqual(fluidJobs[2].fluids, [{ name: "CVT fluid", qty: "4", unit: "qt" }]);
assert.deepStrictEqual(fluidJobs[3].fluids, [{ name: "75W-90 gear oil", qty: "1", unit: "qt" }]);
assert.deepStrictEqual(fluidJobs[4].fluids, [{ name: "DOT 3/4 brake fluid", qty: "1", unit: "qt" }]);
assert.strictEqual(logic.parseFluidLine("OIL FILTER 007013627 75 1"), null);
assert.deepStrictEqual(logic.parseFluidLine("0W-20 SYNTHETIC OIL $19.99 5 QT"), { name: "0W-20 synthetic", qty: "5", unit: "qt" });
const afterLabor = logic.parseWorkOrderText("OIL CHANGE\n037003355\n0W-20 SYNTHETIC OIL 5 QT\nOIL FILTER 1");
assert.deepStrictEqual(afterLabor.jobs[0].fluids, [{ name: "0W-20 synthetic", qty: "5", unit: "qt" }]);
assert.strictEqual(logic.isMissingFluidsColumn("column ticket_jobs.fluids does not exist"), true);
assert.strictEqual(logic.isMissingFluidsColumn("Could not find the 'fluids' column of 'ticket_jobs' in the schema cache"), true);
assert.strictEqual(logic.isMissingFluidsColumn("permission denied"), false);
const orderJobs = [
  { id: "a", position: 0 },
  { id: "b", position: 1 },
  { id: "c", position: 2 }
];
const writes = logic.positionWrites(orderJobs, ["c", "a", "b"]);
const sim = new Map(orderJobs.map((job) => [job.id, job.position]));
const taken = new Set(sim.values());
writes.forEach((write) => {
  const old = sim.get(write.id);
  taken.delete(old);
  assert.strictEqual(taken.has(write.position), false);
  sim.set(write.id, write.position);
  taken.add(write.position);
});
assert.deepStrictEqual(["c", "a", "b"].map((id, index) => sim.get(id) === index), [true, true, true]);
assert.strictEqual(logic.positionWrites(orderJobs, ["a", "b", "c"]).length, 0);
const paper = [
  { id: "a", position: 0, checked: false },
  { id: "b", position: 1, checked: true },
  { id: "c", position: 2, checked: false },
  { id: "d", position: 3, checked: true }
];
assert.deepStrictEqual(logic.checklistOrder(paper).map((job) => job.id), ["a", "c", "b", "d"]);
paper[1].checked = false;
assert.deepStrictEqual(logic.checklistOrder(paper).map((job) => job.id), ["a", "b", "c", "d"]);
assert.deepStrictEqual(paper.map((job) => job.position), [0, 1, 2, 3]);
assert.match(app, /arrangeChecklist/);
assert.match(app, /Logic\.checklistOrder\(ticket\.jobs\)/);
const dailyTickets = [
  { date: "2026-11-29", vehicle: "Sunday sample", jobs: [{ tenths: 4, checked: true }] },
  { date: "2026-12-01", vehicle: "Crosstrek", jobs: [{ tenths: 15, checked: true }, { tenths: 8, checked: false }] },
  { date: "2026-12-02", vehicle: "Highlander", jobs: [{ tenths: 8, checked: true }] },
  { date: "2026-12-02", vehicle: "Sierra", jobs: [{ tenths: 12, checked: true }] },
  { date: "2026-12-02", vehicle: "2009 Chevrolet Silverado 1500 LT", jobs: [{ tenths: 44, checked: true }, { tenths: 23, checked: false }] },
  { date: "2026-12-07", vehicle: "Next week", jobs: [{ tenths: 10, checked: true }] }
];
const daily = logic.dailyWeek(dailyTickets, "2026-12-02");
assert.strictEqual(daily.sunday, "2026-11-29");
assert.deepStrictEqual(daily.days.map((day) => day.date), [
  "2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"
]);
const wednesday = daily.days[3];
assert.strictEqual(wednesday.finishedTenths, 20);
assert.strictEqual(wednesday.finished, 2);
assert.strictEqual(wednesday.progress, 1);
assert.strictEqual(wednesday.list.length, 3);
assert.strictEqual(daily.finishedTenths, 24);
assert.strictEqual(daily.finished, 3);
assert.strictEqual(daily.progress, 2);
const quietDaily = logic.dailyWeek([
  { date: "2026-12-02", vehicle: "Silverado", jobs: [{ tenths: 10, checked: false }] }
], "2026-12-02");
assert.ok(!quietDaily.days.some((day) => day.date === "2026-11-29"));
assert.strictEqual(quietDaily.days.length, 6);
assert.strictEqual(quietDaily.finishedTenths, 0);
assert.strictEqual(quietDaily.progress, 1);
assert.match(app, /In progress/);
assert.match(app, /every job is checked/);
assert.match(app, /Change the date this ticket counts on/);
assert.match(app, /Move to today/);
assert.match(app, /patch\.ticket_date = fields\.date/);
assert.match(app, /text: "Daily"/);
assert.match(app, /href: "#daily"/);
assert.match(app, /name: "daily"/);
assert.strictEqual(logic.dropSlot([10, 40, 70], 0, 55), 1);
assert.strictEqual(logic.dropSlot([10, 40, 70], 1, 80), 2);
assert.strictEqual(logic.dropSlot([10, 40, 70], 2, 5), 0);
assert.strictEqual(logic.scrollVelocity(20, 80, 700), -20);
assert.strictEqual(logic.scrollVelocity(400, 80, 700), 0);
assert.strictEqual(logic.scrollVelocity(760, 80, 700), 20);
assert.strictEqual(logic.parseWorkOrderText("TRANSMISSION FLUID EXCHANGE\n087003251").jobs[0].name, "Transmission/CVT fluid exchange");
const tireBlock = [
  "DOZER SNE WERT SR BOTS LL",
  "4 LOW PR0F1LE T1RES",
  "MOUNT AND BALANCE",
  "LABOR 117003355 75 4"
].join("\n");
const tires = logic.parseWorkOrderText(tireBlock);
assert.strictEqual(tires.jobs[0].name, "4 low profile tires");
const lowInstall = logic.parseWorkOrderText("LOW PROFILE TIRE INSTALLATION 117006472 75 4 N/C N/C");
assert.strictEqual(lowInstall.jobs[0].name, "4 low profile tires");
assert.strictEqual(lowInstall.jobs[0].tenths, 11);
assert.strictEqual(logic.parseWorkOrderText("LOW PROFILE TIRE INSTALLATION 117006472 35 4").jobs[0].name, "4 low profile tires");
assert.strictEqual(logic.parseWorkOrderText("LOW PROFILE TIRE INSTALLATION 117006472 7 5 4").jobs[0].name, "Low profile tires");
assert.strictEqual(logic.tireQtyAfterArticle("117006472 75 4 N/C", "117006472"), "4");
assert.strictEqual(logic.tireQtyAfterArticle("117006472 35 2", "117006472"), "2");
assert.strictEqual(logic.tireQtyAfterArticle("117006472 75", "117006472"), null);
const rotationTicket = [
  "TIRE ROTATION W/ LIFETIME BALANCE RECHECK N/C",
  "LIFETIME BALANCE RECHECK 7072346",
  "TIRE ROTATION - NO CHARGE 007001119",
  "LIFETIME BALANCE RECHECK LABOR 057072354",
  "COURTESY CHECK",
  "017046930"
].join("\n");
const rotationJobs = logic.parseWorkOrderText(rotationTicket).jobs;
assert.deepStrictEqual(rotationJobs.map((job) => [job.name, job.tenths]), [
  ["Tire rotation w/ balance", 5],
  ["Courtesy check", 1]
]);
assert.strictEqual(logic.parseWorkOrderText("TIRE ROTATION\n087001119").jobs[0].name, "Tire rotation");
assert.strictEqual(logic.parseWorkOrderText("LIFETIME BALANCE RECHECK\n047072354").jobs[0].name, "Tire balance");
assert.strictEqual(logic.parseWorkOrderText("TIRE ROTATION\nLIFETIME BALANCE RECHECK 7072346\n057072354").jobs[0].name, "Tire rotation w/ balance");
assert.strictEqual(logic.isFluidService("Oil change"), true);
assert.strictEqual(logic.isFluidService("Coolant flush"), true);
assert.strictEqual(logic.isFluidService("Transmission/CVT fluid exchange"), true);
assert.strictEqual(logic.isFluidService("Front diff service"), true);
assert.strictEqual(logic.isFluidService("Rear diff service"), true);
assert.strictEqual(logic.isFluidService("Transfer case service"), true);
assert.strictEqual(logic.isFluidService("Brake fluid exchange"), true);
assert.strictEqual(logic.isFluidService("Power steering flush"), true);
assert.strictEqual(logic.isFluidService("Spark plugs"), false);
assert.strictEqual(logic.isFluidService("Tires"), false);
const existingJobs = [
  { id: "oil", name: "Oil change", tenths: 3, fluids: null },
  { id: "plugs", name: "Spark plugs", tenths: 18, fluids: [] },
  { id: "coolant", name: "Coolant flush", tenths: 8, fluids: [{ name: "Coolant", qty: "1", unit: "gal" }] }
];
const rescanned = logic.parseWorkOrderText([
  "OIL CHANGE",
  "0W-20 FULL SYNTHETIC OIL 5 QT",
  "037003355",
  "SPARK PLUGS",
  "187042455",
  "COOLANT FLUSH",
  "COOLANT 50/50 007075078 75 1.5 GAL",
  "087003302",
  "BRAKE FLUID EXCHANGE",
  "DOT 3/4 BRAKE FLUID 007075078 75 1 QT",
  "077086967"
].join("\n"));
assert.deepStrictEqual(rescanned.jobs[0].fluids, [{ name: "0W-20 synthetic", qty: "5", unit: "qt" }]);
const fluidUpdates = logic.mergeParsedFluids(existingJobs, rescanned.jobs);
assert.deepStrictEqual(fluidUpdates.map((item) => item.id), ["oil", "coolant"]);
assert.deepStrictEqual(fluidUpdates[0].fluids, [{ name: "0W-20 synthetic", qty: "5", unit: "qt" }]);
assert.deepStrictEqual(fluidUpdates[1].fluids, [
  { name: "Coolant", qty: "1", unit: "gal" },
  { name: "Coolant", qty: "1.5", unit: "gal" }
]);
const alreadyFilled = existingJobs.map((job) => job.id === "oil" ? { id: job.id, name: job.name, tenths: job.tenths, fluids: fluidUpdates[0].fluids } : job);
assert.strictEqual(logic.mergeParsedFluids(alreadyFilled, [{ name: "Oil change", tenths: 3, fluids: fluidUpdates[0].fluids }]).length, 0);
const photoMerge = logic.mergeParsedJobs(existingJobs, [
  { name: "Oil change", tenths: 3, fluids: [{ name: "0W-20 synthetic", qty: "5", unit: "qt" }] },
  { name: "Brake fluid exchange", tenths: 7, fluids: [] }
]);
assert.deepStrictEqual(photoMerge.fluidUpdates.map((item) => item.id), ["oil"]);
assert.deepStrictEqual(photoMerge.added.map((item) => item.name), ["Brake fluid exchange"]);
assert.match(app, /fluids-chevron/);
assert.match(app, /class: "fluids-label", text: "Fluids"/);
assert.doesNotMatch(app, /fluidPreview/);
assert.match(app, /text: "Add page"/);
assert.match(app, /class: "add-job-disclosure"/);
assert.match(app, /class: "add-job-label", text: "Add job"/);
assert.doesNotMatch(app, /text: "Add a job"/);
assert.match(app, /text: "Add page"/);
const privacyReader = app.slice(app.indexOf("async function photoForReader"), app.indexOf("async function readWorkOrderPhotos"));
const privacyRead = app.slice(app.indexOf("async function readWorkOrderPhotos"), app.indexOf("function drawForm"));
assert.match(privacyReader, /paintPrivacyBlock/);
assert.ok(privacyRead.indexOf("photoForReader") < privacyRead.indexOf("worker.recognize"));
const privacy = logic.privacyBlock(1000, 1400, null);
assert.deepStrictEqual([privacy.x, privacy.y, privacy.w, privacy.h], [0, 0, 550, 392]);
assert.equal(privacy.x <= 200 && 200 <= privacy.x + privacy.w && privacy.y <= 180 && 180 <= privacy.y + privacy.h, true);
assert.equal(800 < privacy.x + privacy.w, false);
assert.equal(900 < privacy.y + privacy.h, false);
const privacyCap = logic.privacyBlock(1000, 1400, { width: 1, height: 1 });
assert.deepStrictEqual([privacyCap.w, privacyCap.h], [660, 644]);
assert.equal(800 < privacyCap.x + privacyCap.w, false);
assert.equal(700 < privacyCap.y + privacyCap.h, false);
assert.deepStrictEqual(logic.privacyFractions({ width: 0.1, height: 9 }), { width: 0.45, height: 0.46 });
assert.equal(logic.privacyBlock(800, 1000, { width: 0.5, height: 0.2, x: 40, y: 90 }).x, 0);
assert.equal(logic.privacyBlock(800, 1000, { width: 0.5, height: 0.2, x: 40, y: 90 }).y, 0);
assert.deepStrictEqual(logic.privacyStep({ width: 0.55, height: 0.28 }, 1), { width: 0.57, height: 0.3 });
assert.deepStrictEqual(logic.privacyStep({ width: 0.66, height: 0.46 }, 1), { width: 0.66, height: 0.46 });
assert.deepStrictEqual(logic.privacyStep({ width: 0.45, height: 0.22 }, -1), { width: 0.45, height: 0.22 });
const fitWords = [
  { text: "FT", x0: 40, y0: 80, x1: 70, y1: 100 },
  { text: "WALTON", x0: 78, y0: 80, x1: 160, y1: 100 },
  { text: "MARY", x0: 168, y0: 80, x1: 230, y1: 100 },
  { text: "FT", x0: 520, y0: 82, x1: 550, y1: 102 },
  { text: "WALTON", x0: 558, y0: 82, x1: 640, y1: 102 },
  { text: "BEACH", x0: 648, y0: 82, x1: 730, y1: 102 },
  { text: "Description", x0: 40, y0: 360, x1: 180, y1: 384 }
];
const fitRules = [{ y: 120, span: 0.9 }, { y: 340, span: 0.92 }];
const fitted = logic.privacyFit(1000, 1000, fitWords, fitRules, { width: 0.55, height: 0.28 });
assert.strictEqual(fitted.detected, "both");
assert.strictEqual(fitted.x, 0);
assert.strictEqual(fitted.y, 0);
assert.ok(fitted.width > 0.5 && fitted.width < 0.6);
assert.ok(fitted.height > 0.33 && fitted.height < 0.38);
const phoneAboveRule = fitWords.concat([
  { text: "(555)", x0: 36, y0: 300, x1: 100, y1: 328 },
  { text: "010-0199", x0: 108, y0: 300, x1: 230, y1: 334 }
]);
const phoneFit = logic.privacyFit(1000, 1000, phoneAboveRule, [{ y: 336, y1: 346, span: 0.94 }], { width: 0.55, height: 0.28 });
assert.strictEqual(phoneFit.detected, "both");
assert.ok(phoneFit.height * 1000 > 346);
assert.ok(phoneFit.height * 1000 > 334);
assert.ok(phoneFit.height * 1000 < 360);
const phoneOnly = logic.privacyFit(1000, 1000, phoneAboveRule, [], { width: 0.55, height: 0.28 });
assert.strictEqual(phoneOnly.detected, "beach");
assert.ok(phoneOnly.height * 1000 >= 334 + 12);
assert.ok(phoneOnly.height * 1000 < 360);
const ruleOnly = logic.privacyFit(1000, 1000, [{ text: "Description", x0: 40, y0: 360, x1: 180, y1: 384 }], fitRules, { width: 0.5, height: 0.28 });
assert.strictEqual(ruleOnly.detected, "rule");
assert.ok(ruleOnly.width >= 0.55);
const neither = logic.privacyFit(1000, 1000, [], [], { width: 0.55, height: 0.28 });
assert.strictEqual(neither.detected, "fallback");
assert.strictEqual(neither.uncertain, true);
assert.strictEqual(neither.x, 0);
assert.strictEqual(neither.y, 0);
assert.ok(neither.width <= 0.55);
assert.ok(neither.height <= 0.22);
const pixels = new Uint8ClampedArray(40 * 80 * 4);
pixels.fill(245);
for (let x = 0; x < 40; x += 1) {
  const i = (50 * 40 + x) * 4;
  pixels[i] = 0; pixels[i + 1] = 0; pixels[i + 2] = 0; pixels[i + 3] = 255;
}
const scanned = logic.privacyRulesFromPixels(pixels, 40, 80);
assert.ok(scanned.some((rule) => rule.y <= 50 && rule.y1 >= 50 && rule.span >= 0.9));
const sceneW = 640;
const sceneH = 360;
const scene = new Uint8ClampedArray(sceneW * sceneH * 4);
for (let i = 0; i < scene.length; i += 4) {
  scene[i] = 28;
  scene[i + 1] = 32;
  scene[i + 2] = 36;
  scene[i + 3] = 255;
}
const sceneAngle = 8 * Math.PI / 180;
const sceneCos = Math.cos(sceneAngle);
const sceneSin = Math.sin(sceneAngle);
function scenePoint(px, py) {
  return [320 + px * sceneCos - py * sceneSin, 150 + px * sceneSin + py * sceneCos];
}
function sceneSet(x, y, r, g, b) {
  const sx = Math.round(x);
  const sy = Math.round(y);
  if (sx < 0 || sy < 0 || sx >= sceneW || sy >= sceneH) return;
  const i = (sy * sceneW + sx) * 4;
  scene[i] = r;
  scene[i + 1] = g;
  scene[i + 2] = b;
  scene[i + 3] = 255;
}
for (let py = -108; py <= 108; py += 1) {
  for (let px = -150; px <= 150; px += 1) {
    const point = scenePoint(px, py);
    sceneSet(point[0], point[1], 246, 246, 242);
  }
}
for (let thick = 0; thick < 4; thick += 1) {
  for (let px = -146; px <= 146; px += 1) {
    const point = scenePoint(px, -18 + thick);
    sceneSet(point[0], point[1], 0, 0, 0);
  }
}
for (let px = -140; px <= 140; px += 1) {
  if (Math.floor((px + 140) / 7) % 2 === 0) {
    const point = scenePoint(px, 22);
    sceneSet(point[0], point[1], 0, 0, 0);
  }
}
for (let start = -120; start < 100; start += 36) {
  for (let px = start; px < start + 16; px += 1) {
    const point = scenePoint(px, 58);
    sceneSet(point[0], point[1], 0, 0, 0);
  }
}
for (let px = -146; px <= 146; px += 1) {
  const point = scenePoint(px, 96);
  sceneSet(point[0], point[1], 0, 0, 0);
}
function sceneBox(px0, py0, px1, py1) {
  const corners = [scenePoint(px0, py0), scenePoint(px1, py0), scenePoint(px0, py1), scenePoint(px1, py1)];
  return {
    x0: Math.min.apply(null, corners.map((point) => point[0])),
    y0: Math.min.apply(null, corners.map((point) => point[1])),
    x1: Math.max.apply(null, corners.map((point) => point[0])),
    y1: Math.max.apply(null, corners.map((point) => point[1]))
  };
}
function sceneWord(text, px0, py0, px1, py1) {
  const box = sceneBox(px0, py0, px1, py1);
  return { text: text, x0: box.x0, y0: box.y0, x1: box.x1, y1: box.y1 };
}
const sceneWords = [
  sceneWord("Customer", -140, -62, -70, -48),
  sceneWord("Details", -66, -62, -10, -48),
  sceneWord("(555)", -140, -46, -90, -32),
  sceneWord("010-0199", -86, -46, -10, -32),
  sceneWord("Vehicle", 20, -62, 90, -48),
  sceneWord("Details", 94, -62, 140, -48),
  sceneWord("MILEAGE", 40, -46, 120, -32),
  sceneWord("FT", 70, -78, 90, -66),
  sceneWord("WALTON", 94, -78, 140, -66),
  sceneWord("BEACH", 144, -78, 180, -66),
  sceneWord("Description", -140, 8, -40, 22),
  sceneWord("Article", -140, 28, -70, 42),
  sceneWord("Number", -66, 28, -10, 42),
  sceneWord("ALIGNMENTS", -140, 48, -40, 62),
  sceneWord("charge", -130, 88, -70, 102)
];
const sceneRules = logic.privacyRulesFromPixels(scene, sceneW, sceneH);
const sceneFit = logic.privacyFit(sceneW, sceneH, sceneWords, sceneRules, { width: 0.55, height: 0.28 });
const scenePhone = sceneWords.find((word) => word.text === "010-0199");
const sceneDescription = sceneWords.find((word) => word.text === "Description");
const sceneJob = sceneWords.find((word) => word.text === "ALIGNMENTS");
const sceneBottom = (sceneFit.y + sceneFit.height) * sceneH;
assert.strictEqual(sceneFit.detected, "both");
assert.ok(sceneBottom > scenePhone.y1);
assert.ok(sceneBottom < sceneDescription.y0);
assert.ok(sceneBottom < sceneJob.y0);
const sceneFooter = sceneWords.find((word) => word.text === "charge");
assert.ok(sceneBottom < sceneFooter.y0);
assert.ok(sceneRules.some((rule) => rule.span >= 0.6 && rule.y < sceneDescription.y0 && rule.y1 > scenePhone.y1));
function shiftWord(word, dx, dy) {
  return { text: word.text, x0: word.x0 + dx, y0: word.y0 + dy, x1: word.x1 + dx, y1: word.y1 + dy };
}
const insetWords = fitWords.concat([
  { text: "(555)", x0: 36, y0: 300, x1: 100, y1: 328 },
  { text: "010-0199", x0: 108, y0: 300, x1: 230, y1: 334 },
  { text: "Customer", x0: 36, y0: 140, x1: 150, y1: 164 },
  { text: "MILEAGE", x0: 360, y0: 300, x1: 470, y1: 328 }
]).map((word) => shiftWord(word, 700, 400));
const insetFit = logic.privacyFit(2000, 1500, insetWords, [{ y: 736, y1: 748, x0: 720, x1: 1320, span: 0.3 }], { width: 0.55, height: 0.28 });
assert.strictEqual(insetFit.detected, "both");
assert.ok(insetFit.x > 0.2);
assert.ok(insetFit.y > 0.15);
assert.ok(insetFit.x * 2000 < 740);
assert.ok((insetFit.x + insetFit.width) * 2000 > 1200);
assert.ok((insetFit.y + insetFit.height) * 1500 > 734);
assert.ok((insetFit.y + insetFit.height) * 1500 < 760);
const halfWords = insetWords.map((word) => ({
  text: word.text,
  x0: word.x0 / 2,
  y0: word.y0 / 2,
  x1: word.x1 / 2,
  y1: word.y1 / 2
}));
const halfFit = logic.privacyFit(1000, 750, halfWords, [{ y: 368, y1: 374, x0: 360, x1: 660, span: 0.3 }], { width: 0.55, height: 0.28 });
assert.ok(Math.abs(halfFit.x - insetFit.x) < 0.03);
assert.ok(Math.abs(halfFit.y - insetFit.y) < 0.03);
assert.ok(Math.abs(halfFit.width - insetFit.width) < 0.03);
assert.ok(Math.abs(halfFit.height - insetFit.height) < 0.03);
function tiltWord(word, degrees) {
  const shift = word.x0 * Math.tan(degrees * Math.PI / 180);
  return { text: word.text, x0: word.x0, y0: word.y0 + shift, x1: word.x1, y1: word.y1 + shift };
}
const portraitWords = [
  { text: "FT", x0: 1500, y0: 180, x1: 1560, y1: 220 },
  { text: "WALTON", x0: 1580, y0: 180, x1: 1780, y1: 220 },
  { text: "BEACH", x0: 1800, y0: 180, x1: 1980, y1: 220 },
  { text: "Customer", x0: 180, y0: 420, x1: 420, y1: 470 },
  { text: "(555)", x0: 180, y0: 700, x1: 280, y1: 750 },
  { text: "010-0199", x0: 300, y0: 700, x1: 560, y1: 750 },
  { text: "Vehicle", x0: 1600, y0: 520, x1: 1860, y1: 570 },
  { text: "Details", x0: 1880, y0: 520, x1: 2140, y1: 570 },
  { text: "Description", x0: 180, y0: 980, x1: 520, y1: 1040 },
  { text: "Article", x0: 180, y0: 1060, x1: 400, y1: 1110 },
  { text: "ALIGNMENTS", x0: 180, y0: 1180, x1: 520, y1: 1240 },
  { text: "087022837", x0: 560, y0: 1180, x1: 860, y1: 1240 },
  { text: "charge", x0: 180, y0: 1500, x1: 360, y1: 1540 },
  { text: "represents", x0: 380, y0: 1500, x1: 640, y1: 1540 }
].map((word) => tiltWord(word, 4));
const portraitRules = [
  { y: 940, y1: 956, x0: 120, x1: 2700, span: 0.86 },
  { y: 1480, y1: 1492, x0: 120, x1: 2700, span: 0.86 }
].map((rule) => ({ y: rule.y + 80, y1: rule.y1 + 80, x0: rule.x0, x1: rule.x1, span: rule.span }));
const portraitFit = logic.privacyFit(3000, 4000, portraitWords, portraitRules, { width: 0.62, height: 0.4 });
const portraitBottom = (portraitFit.y + portraitFit.height) * 4000;
const portraitHeader = portraitWords.find((word) => word.text === "Description");
const portraitJob = portraitWords.find((word) => word.text === "ALIGNMENTS");
assert.ok(portraitBottom < portraitHeader.y0);
assert.ok(portraitBottom < portraitJob.y0);
assert.ok(portraitBottom > portraitWords.find((word) => word.text === "010-0199").y1);
const missedHeader = portraitWords.filter((word) => word.text !== "Description" && word.text !== "Article");
const missedFit = logic.privacyFit(3000, 4000, missedHeader, portraitRules, { width: 0.62, height: 0.4 });
assert.strictEqual(missedFit.uncertain, true);
assert.ok((missedFit.y + missedFit.height) * 4000 < portraitJob.y0);
const fallbackCapped = logic.privacyFit(3000, 4000, portraitWords, [], { width: 0.62, height: 0.4 });
assert.ok((fallbackCapped.y + fallbackCapped.height) * 4000 < portraitHeader.y0);
assert.ok((fallbackCapped.y + fallbackCapped.height) * 4000 < portraitJob.y0);
const headerOnly = portraitWords.filter((word) => word.text === "Description" || word.text === "Article" || word.text === "ALIGNMENTS");
const headerFallback = logic.privacyFit(3000, 4000, headerOnly, [], { width: 0.62, height: 0.4 });
assert.strictEqual(headerFallback.detected, "fallback");
assert.ok((headerFallback.y + headerFallback.height) * 4000 < portraitHeader.y0);
assert.ok(headerFallback.width <= 0.62);
assert.doesNotMatch(app, /Shrink privacy block/);
assert.doesNotMatch(app, /Grow privacy block/);
assert.match(app, /detectPrivacyFit/);
assert.match(app, /privacyRulesFromCanvas/);
assert.match(app, /Drag the corner to resize it/);
assert.match(app, /requestAnimationFrame\(paint\)/);
assert.match(app, /scale\(" \+ scaleX \+ ", " \+ scaleY \+ "\)/);
assert.match(app, /Check the privacy box/);
assert.match(app, /privacyLive && privacyLive\.uncertain/);
assert.match(app, /naturalWidth/);
assert.match(app, /naturalHeight/);
assert.match(app, /image\.style\.width = cssW \+ "px"/);
assert.match(app, /image\.style\.height = cssH \+ "px"/);
assert.match(app, /objectFit = "contain"/);
assert.match(app, /ocrImageSize\(bitmap\.width, bitmap\.height, 4000\)/);
assert.match(app, /imageSmoothingQuality = "high"/);
assert.match(app, /"image\/jpeg", 0\.92/);
assert.match(app, /full\.length <= 6000000/);
assert.match(app, /ocrImageSize\(bitmap\.width, bitmap\.height, 2560\)/);
assert.match(app, /"image\/jpeg", 0\.9/);
assert.doesNotMatch(app, /maxEdge = 720/);
assert.doesNotMatch(styles, /\.privacy-handle::after \{[^}]*box-shadow/);
assert.match(app, /savePrivacyFractions\(privacyLive\)/);
assert.match(styles, /\.privacy-handle::after/);
assert.match(styles, /touch-action: none/);
assert.doesNotMatch(styles, /\.privacy-handle \{[^}]*border-radius: 50%/);
assert.match(styles, /\.privacy-gate \.privacy-preview \{[^}]*height: auto;/);
assert.match(styles, /\.privacy-gate \.privacy-preview \{[^}]*object-fit: contain;/);
assert.match(styles, /\.privacy-gate \{[^}]*100dvh/);
assert.match(styles, /\.privacy-gate \{[^}]*safe-area-inset-bottom/);
assert.match(styles, /\.privacy-footer/);
assert.match(app, /class: "privacy-footer"/);
assert.match(app, /onclick: \(\) => cancelPrivacy\(\)/);
assert.doesNotMatch(styles, /\.privacy-frame \{[^}]*touch-action:\s*none/);
assert.match(styles, /\.privacy-handle \{[^}]*touch-action:\s*none/);
assert.match(styles, /\.privacy-box \{[^}]*pointer-events: none/);
assert.doesNotMatch(styles, /max-height:\s*52vh/);
assert.match(app, /start\.width \+ \(ev\.clientX - originX\) \/ Math\.max\(1, bounds\.width\)/);
assert.match(app, /if \(pageShots\.length\) finishPages\(\);/);
assert.match(app, /beginPrivacy\(files\)/);
const acceptPrivacy = app.slice(app.indexOf("async function acceptPrivacy"), app.indexOf("function cancelPrivacy"));
assert.ok(acceptPrivacy.indexOf("state.privacyGate = null") < acceptPrivacy.indexOf("blockedBlob"));
assert.match(acceptPrivacy, /privacyBusy/);
const finishPages = app.slice(app.indexOf("function finishPages"), app.indexOf("async function readChosenPhotos"));
assert.ok(finishPages.indexOf("state.addAnother = false") < finishPages.indexOf("readChosenPhotos"));
assert.match(app, /ignoreClickUntil/);
assert.match(app, /dataset\.picker/);
assert.match(app, /takePickerFiles\(photoInput\)/);
assert.match(app, /takePickerFiles\(cameraInput\)/);
const libraryHandler = app.slice(app.indexOf("function onLibraryPhotos"), app.indexOf("function finishPages"));
assert.match(libraryHandler, /beginPrivacy\(files\)/);
assert.doesNotMatch(libraryHandler, /readChosenPhotos/);
assert.match(app, /photoInput\.addEventListener\("change", \(\) => \{ onLibraryPhotos\(\); \}\)/);
assert.match(app, /imageElementFromFile/);
assert.match(app, /readWorkOrderPhotos\(\[file\]/);
const visionFn = app.slice(app.indexOf("async function readVision"), app.indexOf("async function readBlockedPhotos"));
assert.match(visionFn, /privacyBlocked !== true/);
assert.ok(visionFn.indexOf("privacyBlocked") < visionFn.indexOf("fetch("));
assert.match(visionFn, /45000/);
assert.match(app, /Choose photos/);
assert.match(app, /onclick: \(\) => openPhotoChoices\(null\)/);
assert.doesNotMatch(app, /Fluids from the photo/);
assert.match(app, /ticketDraftFromReading/);
assert.match(app, /upsertJobNameRule/);
const crosstrekDetails = [
  "Vehicle Detai1s:",
  "2O25 SUBARU CROSSTREK WILDERNESS",
  "2.5L H4 FI GAS",
  "VIN #:",
  "LIC #:",
  "MILEAGE: 84000"
].join("\n");
assert.deepStrictEqual(logic.parseVehicleDetails(crosstrekDetails), {
  vehicle: "2025 Subaru Crosstrek Wilderness",
  confident: true
});
const eclipseDetails = [
  "Vehic e Details",
  "20 08 MITSUBISHI ECLIPSE GT",
  "3.8L V6 FI GAS",
  "VIN #:",
  "LIC #:",
  "MILEAGE:"
].join("\n");
assert.deepStrictEqual(logic.parseVehicleDetails(eclipseDetails), {
  vehicle: "2008 Mitsubishi Eclipse GT",
  confident: true
});
assert.strictEqual(logic.parseVehicleDetails("Vehicle Details:\n20 25 SUBARU CROSSTREK WILDERNESS\nVIN #:").vehicle, "2025 Subaru Crosstrek Wilderness");
assert.strictEqual(logic.parseVehicleDetails("Vehicle Details:\n202S MITSUBISHI ECLIPSE GT\n3.8L V6 FI GAS").vehicle, "2025 Mitsubishi Eclipse GT");
assert.strictEqual(logic.parseVehicleDetails("Vehicle Details:\n20\nVIN #:").vehicle, "");
const unsureVehicle = logic.parseVehicleDetails("Vehicle Details:\n2025 SOMECAR CUSTOM\nVIN #:");
assert.strictEqual(unsureVehicle.vehicle, "2025 Somecar Custom");
assert.strictEqual(unsureVehicle.confident, false);
assert.doesNotMatch(unsureVehicle.vehicle, /VIN|LIC|MILEAGE|84000/);
assert.deepStrictEqual(logic.vehicleDetailCrop(4000, 3000), { x: 2000, y: 0, width: 2000, height: 750, scale: 2 });
assert.match(app, /vehicleDetailCrop/);
assert.match(app, /thresholdCanvas/);
assert.match(app, /Check vehicle/);
assert.match(app, /\+ Fluids/);
assert.match(app, /No fluids saved/);
assert.strictEqual(tires.jobs[0].tenths, 11);
assert.strictEqual(tires.jobs[0].lowConfidence, false);
// Labor articles start with 0 or 1. A 2-prefixed 9-digit number is not labor.
const garbage = logic.parseWorkOrderText("DOZER SNE WERT SR BOTS LL\nLABOR 217003355");
assert.deepStrictEqual(garbage.jobs, []);
const aligned = logic.parseWorkOrderText("Alignments 2\n087001111");
assert.strictEqual(aligned.jobs[0].name, "Alignment");
assert.strictEqual(aligned.jobs[0].tenths, 8);
const alignCheck = logic.parseWorkOrderText("4 WHEEL AL1GNMENT CHECK\n067003355");
assert.strictEqual(alignCheck.jobs[0].name, "Alignment check");
assert.strictEqual(alignCheck.jobs[0].tenths, 6);
assert.strictEqual(logic.parseWorkOrderText("ALIGN CHK\n067001111").jobs[0].name, "Alignment check");
const lexusText = [
  "Vehicle Details:",
  "2015 LEXUS IS250 BASE",
  "COMPLETE VEHICLE INSPECTION",
  "  Battery Test Results",
  "  Steering, Suspension, Alignment Symptoms Sheet",
  "  Brakes Symptoms Sheet",
  "  VEHICLE INSPECTION 057028789 1",
  "TPMS DIAGNOSTICS",
  "  ***HIT POTHOLE AND NOW NONE OF THE TPMS SENSORS ARE READING. ALSO HAS SHIMMY IN FRONT. CHECK SUSPENSION***",
  "  TPMS DIAGNOSTICS LABOR 057007272 1",
  "VEHICLE NOTES",
  "  CAUTION: Some models are equipped with uni-directional wheels; before mounting and rotating tires, check owner's manual."
].join("\n");
const lexus = logic.parseWorkOrderText(lexusText);
assert.strictEqual(lexus.vehicle, "2015 Lexus IS250 Base");
assert.deepStrictEqual(lexus.jobs.map((job) => [job.name, job.tenths]), [
  ["CVI", 5],
  ["TPMS diagnostics", 5]
]);
const cviSheet = [
  "COMPLETE VEHICLE INSPECTION",
  "STEERING, SUSPENSION, ALIGNMENT SYMPTOMS SHEET",
  "VEHICLE INSPECTION 057028789 1"
].join("\n");
assert.deepStrictEqual(logic.parseWorkOrderText(cviSheet).jobs.map((job) => [job.name, job.tenths]), [["CVI", 5]]);
const carCare = [
  "CAR CARE PACKAGE",
  "  COMPLETE VEHICLE INSPECTION",
  "  Rotate the tires while it is here",
  "ROTATE THE TIRES",
  "  TIRE ROTATION - NO CHARGE 007001119",
  "  CAR CARE PACKAGE 057014321 1"
].join("\n");
assert.deepStrictEqual(logic.parseWorkOrderText(carCare).jobs.map((job) => [job.name, job.tenths]), [
  ["Car care package w/ rotate", 5]
]);
const carCareThenRotation = [
  "CAR CARE PACKAGE",
  "  Please rotate the tires",
  "  CAR CARE PACKAGE 057014321 1",
  "TIRE ROTATION",
  "  TIRE ROTATION LABOR 087001119"
].join("\n");
assert.deepStrictEqual(logic.parseWorkOrderText(carCareThenRotation).jobs.map((job) => [job.name, job.tenths]), [
  ["Car care package w/ rotate", 5],
  ["Tire rotation", 8]
]);
const revision = [
  "WO REVISION",
  "Description  Rev Hist /Article #  ID  FRH Hours  Qty  Part  Labor",
  "Vehicle Details:",
  "2015 LEXUS IS250 BASE",
  "COMPLETE VEHICLE INSPECTION",
  "  Battery Test Results",
  "  Steering, Suspension, Alignment Symptoms Sheet",
  "  VEHICLE INSPECTION 7028789 75TN 0.5 1",
  "TPMS DIAGNOSTICS",
  "  TPMS DIAGNOSTICS 7011001 75TN 0.5 1",
  "ALIGNMENT SERVICE (LIFETIME WARRANTY)",
  "  LIFETIME WHEEL ALIGNMENT 7011002 75TN 1.2 1",
  "TIRE ROTATION W/ LIFETIME BALANCE RECHECK N/C",
  "  TIRE ROTATION - NO CHARGE 7001119 75TN",
  "  LBR-DISC",
  "  PRT-DISC",
  "  LIFETIME BALANCE RECHECK LABOR 7011003 75TN 0.3 1",
  "  LIFETIME WHEEL BAL LABOR (JOBS) 7011004 75TN 0.3 1",
  "TPMS SENSOR REPLACEMENT - LEFT REAR",
  "  TPMS RESET 7011005 75TN 0.3 1",
  "  TPMS SENSOR & BALANCE LABOR 7011006 75TN 0.6 1"
].join("\n");
const revised = logic.parseWorkOrderText(revision);
assert.strictEqual(revised.vehicle, "2015 Lexus IS250 Base");
assert.deepStrictEqual(revised.jobs.map((job) => [job.name, job.tenths]), [
  ["CVI", 5],
  ["TPMS diagnostics", 5],
  ["Alignment", 12],
  ["Tire rotation w/ balance", 6],
  ["TPMS sensor replacement left rear", 9]
]);
assert.strictEqual(revised.jobs.reduce((sum, job) => sum + job.tenths, 0), 37);
const revisionOcr = [
  "WO REVISION Vehicle Details:",
  "",
  "2015 LEXUS IS250 BASE [RED]",
  "Description Article # ID FRH Hours Qty",
  "COMPLETE VEHICLE INSPECTION",
  "Battery Test Results",
  "Steering, Suspension, Alignment Symptoms Sheet",
  "VEHICLE INSPECTION 7028789 75TN 05 1",
  "TPMS DIAGNOSTICS 7011001 75TN O.5 1",
  "ALIGNMENT SERVICE (LIFETIME WARRANTY)",
  "LIFETIME WHEEL ALIGNMENT 7011002 75TN 12 1",
  "TIRE ROTATION WI LIFETIME BALANCE RECHECK NIC",
  "TIRE ROTATION - NO CHARGE 7001119 75TN",
  "LBR-DISC",
  "LIFETIME BALANCE RECHECK LABOR 7011003 75TN 03 1",
  "LIFETIME WHEEL BAL LABOR (JOBS) 7011004 75TN 03 1",
  "TPMS SENSOR REPLACEMENT - LEFT REAR",
  "TPMS RESET 7011005 75TN 03 1",
  "TPMS SENSOR & BALANCE LABOR 7011006 75TN 06 1",
  "PRT-DISC"
].join("\n");
const revisedOcr = logic.parseWorkOrderText(revisionOcr);
assert.strictEqual(revisedOcr.vehicle, "2015 Lexus IS250 Base");
assert.deepStrictEqual(revisedOcr.jobs.map((job) => [job.name, job.tenths]), [
  ["CVI", 5],
  ["TPMS diagnostics", 5],
  ["Alignment", 12],
  ["Tire rotation w/ balance", 6],
  ["TPMS sensor replacement left rear", 9]
]);
assert.strictEqual(revisedOcr.jobs.reduce((sum, job) => sum + job.tenths, 0), 37);
assert.strictEqual(logic.parseWorkOrderText("ALIGNMENT SERVICE\nLIFETIME WHEEL ALIGNMENT 7011002 75TN iz 1").jobs[0].tenths, 12);
assert.strictEqual(logic.parseVehicleDetails("Vehicle Details:\n2015 LEXUS 1S250 BASE [RED]").vehicle, "2015 Lexus IS250 Base");
const splitFrh = [
  "FRH",
  "Hours",
  "COMPLETE VEHICLE INSPECTION",
  "7028789 75TN",
  "05",
  "TPMS DIAGNOSTICS",
  "7011001",
  "0.5"
].join("\n");
const split = logic.parseWorkOrderText(splitFrh);
assert.deepStrictEqual(split.jobs.map((job) => [job.name, job.tenths]), [
  ["CVI", 5],
  ["TPMS diagnostics", 5]
]);
assert.strictEqual(logic.parseWorkOrderText("VEHICLE INSPECTION\n057028789 0.5").jobs[0].tenths, 5);
const initialOrder = [
  "HEADLIGHT (Front-Left)",
  "  H11-55W H11-55W HEAD LIGHT 7010282 75 1 12.99 12.99",
  "  SMALL BULB LABOR 087009268 75 4 13.99 55.96",
  "HEADLIGHT (Front-Right)",
  "  H11-55W H11-55W HEAD LIGHT 7010282 75 1 12.99 12.99",
  "  SMALL BULB LABOR 087009268 75 4 13.99 55.96",
  "COURTESY CHECK",
  "  Battery Test Results",
  "  COURTESY CHECK 017046930 75 1 N/C N/C"
].join("\n");
const headlights = logic.parseWorkOrderText(initialOrder);
assert.deepStrictEqual(headlights.jobs.map((job) => [job.name, job.tenths]), [
  ["Headlight (Front-Left)", 8],
  ["Headlight (Front-Right)", 8],
  ["Courtesy check", 1]
]);
assert.strictEqual(headlights.jobs.reduce((sum, job) => sum + job.tenths, 0), 17);
const flatHeadlight = logic.parseWorkOrderText([
  "HEADLIGHT (Front-Left)",
  "H11-55W H11-55W HEAD LIGHT 7010282 75 1 12.99 12.99",
  "SMALL BULB LABOR 087009268 75 4 13.99 55.96"
].join("\n"));
assert.deepStrictEqual(flatHeadlight.jobs.map((job) => [job.name, job.tenths]), [
  ["Headlight (Front-Left)", 8]
]);
const wildHours = logic.ticketDraftFromReading({
  vehicle: "2015 Lexus IS250 Base",
  vehicleConfident: true,
  jobs: [{ name: "Headlight", tenths: 270, lowConfidence: false }]
}, "2026-12-01");
assert.strictEqual(wildHours.checkHours, true);
assert.strictEqual(wildHours.jobs[0].uncertainHours, true);
const saneHours = logic.ticketDraftFromReading({
  vehicle: "2015 Lexus IS250 Base",
  vehicleConfident: true,
  jobs: [
    { name: "Headlight (Front-Left)", tenths: 8, lowConfidence: false },
    { name: "Courtesy check", tenths: 1, lowConfidence: false }
  ]
}, "2026-12-01");
assert.strictEqual(saneHours.checkHours, false);
assert.strictEqual(logic.parseWorkOrderText("VEHICLE INSPECTION\n0570287 89").jobs[0].tenths, 5);
assert.strictEqual(logic.parseWorkOrderText("OIL CHANGE\nO37003355").jobs[0].tenths, 3);
assert.strictEqual(logic.parseWorkOrderText("SPARK PLUGS\n1870424 55").jobs[0].tenths, 18);
assert.deepStrictEqual(logic.parseWorkOrderText("FULL SYNTHETIC OIL CHANGE 037003355\nSPARK PLUGS 187042455").jobs.map((job) => [job.name, job.tenths]), [
  ["Full synthetic oil change", 3],
  ["Spark plugs", 18]
]);
assert.strictEqual(logic.parseWorkOrderText("GEAR OIL 75W-90 7024341 75 1 QT\nOIL CHANGE\n037003355").jobs.length, 1);
assert.strictEqual(logic.parseWorkOrderText("VEHICLE INSPECTION\n057028789 0.5").jobs.length, 1);
assert.strictEqual(logic.headerKey("COMPLETE VEHICLE INSPECTION"), "complete vehicle inspection");
assert.strictEqual(logic.applyJobNameRule([
  { headerKey: "complete vehicle inspection", name: "Shop inspection" }
], "COMPLETE VEHICLE INSPECTION", "057028789"), "Shop inspection");
assert.strictEqual(logic.applyJobNameRule([
  { headerKey: "complete vehicle inspection", name: "Shop inspection" },
  { articleNumber: "057028789", name: "Inspection plus" }
], "COMPLETE VEHICLE INSPECTION", "057028789"), "Inspection plus");
assert.strictEqual(logic.parseWorkOrderText(cviSheet, {
  rules: [{ headerKey: "complete vehicle inspection", name: "Shop inspection" }]
}).jobs[0].name, "Shop inspection");
const emptyDraft = logic.ticketDraftFromReading({ jobs: [] }, "2026-12-01");
assert.deepStrictEqual(emptyDraft.jobs, []);
assert.ok(emptyDraft.banners.includes("No jobs were read."));
assert.strictEqual(logic.ticketDraftFromReading({ jobs: [{ name: "CVI", tenths: 0 }], vehicle: "" }, "2026-12-01").vehicle, "Unknown vehicle");
const filled = logic.mergeReaderResults(
  { vehicle: "2019 Kia Sportage EX", jobs: [{ name: "Courtesy check", tenths: 1, sourceArticle: "017046930" }] },
  { jobs: [
    { name: "TPMS valve service kit labor", tenths: 3, sourceArticle: "037008190" },
    { name: "Courtesy check", tenths: 1, sourceArticle: "017046930" }
  ] }
);
assert.deepStrictEqual(filled.jobs.map((job) => job.sourceArticle), ["037008190", "017046930"]);
assert.strictEqual(filled.jobs[1].name, "Courtesy check");
const sameArticle = logic.mergeReaderResults(
  { jobs: [{ name: "Front diff service", tenths: 7, sourceArticle: "077006635" }] },
  { jobs: [
    { name: "Front diff service", tenths: 7, sourceArticle: "077006635" },
    { name: "Rear diff service", tenths: 7, sourceArticle: "077006635" }
  ] }
);
assert.deepStrictEqual(sameArticle.jobs.map((job) => job.name), ["Front diff service", "Rear diff service"]);
assert.match(app, /Couldn't read that, try again closer and flatter/);
assert.match(app, /text: "Delete ticket"/);
assert.match(app, /api\.deleteTicket\(ticket\.id\)/);
assert.match(app, /armPicker\(cameraInput\)/);
assert.doesNotMatch(app, /No jobs found in the photo/);
const oilDraft = logic.ticketDraftFromReading(logic.parseWorkOrderText("OIL CHANGE\n0W-20 FULL SYNTHETIC OIL 5 QT\n037003355"), "2026-12-01");
assert.strictEqual(oilDraft.jobs[0].name, "Oil change");
assert.deepStrictEqual(oilDraft.jobs[0].fluids, [{ name: "0W-20 synthetic", qty: "5", unit: "qt" }]);
const checkJob = { name: "Alignment check", tenths: 6, checked: true };
assert.strictEqual(logic.alignmentAction(checkJob), "sell");
assert.strictEqual(logic.alignmentAction({ name: "Alignment", tenths: 6 }), "");
assert.strictEqual(logic.alignmentAction({ name: "Alignment", tenths: 12 }), "");
assert.strictEqual(logic.alignmentAction({ name: "Alignment recheck", tenths: 8 }), "");
const sold = logic.soldAlignmentPatch(checkJob);
assert.deepStrictEqual({ name: sold.name, tenths: sold.tenths }, { name: "Alignment (sold)", tenths: 12 });
assert.strictEqual(checkJob.checked, true);
const undone = logic.soldAlignmentPatch({ name: sold.name, tenths: sold.tenths, checked: true });
assert.deepStrictEqual({ name: undone.name, tenths: undone.tenths }, { name: "Alignment check", tenths: 6 });
const withAlign = {
  id: "align",
  date: "2026-12-01",
  vehicle: "2018 Honda Civic",
  completedAt: "2026-12-01T18:00:00.000Z",
  jobs: [
    { name: "Alignment check", tenths: 6, checked: true },
    { name: "Oil change", tenths: 3, checked: true }
  ]
};
assert.strictEqual(logic.ticketTenths(withAlign), 9);
withAlign.jobs[0].name = "Alignment (sold)";
withAlign.jobs[0].tenths = 12;
assert.strictEqual(logic.ticketTenths(withAlign), 15);
assert.strictEqual(logic.groupCompletedByPayWeek([withAlign])[0].totalTenths, 15);
const battery = logic.parseWorkOrderText("Battery Test Results\n017008800");
assert.strictEqual(battery.jobs[0].name, "Battery");
assert.strictEqual(battery.jobs[0].tenths, 1);
assert.strictEqual(battery.jobs[0].lowConfidence, true);
const courtesy = logic.parseWorkOrderText("COURTESY CHECK\nBattery Test Results\nCOURTESY CHECK 017046930 75 1");
assert.strictEqual(courtesy.jobs.length, 1);
assert.strictEqual(courtesy.jobs[0].name, "Courtesy check");
assert.strictEqual(courtesy.jobs[0].tenths, 1);
assert.strictEqual(courtesy.jobs[0].lowConfidence, false);
const recheck = logic.parseWorkOrderText("LIFETIME WHEEL ALIGNMENT RECHECK 087022837");
assert.strictEqual(recheck.jobs[0].name, "Alignment recheck");
assert.strictEqual(recheck.jobs[0].tenths, 8);
assert.strictEqual(logic.alignmentAction(recheck.jobs[0]), "");
const fullAlign = logic.parseWorkOrderText("WHEEL ALIGNMENT 127022837");
assert.strictEqual(fullAlign.jobs[0].name, "Alignment");
assert.strictEqual(fullAlign.jobs[0].tenths, 12);
assert.strictEqual(logic.alignmentAction(fullAlign.jobs[0]), "");
assert.strictEqual(logic.alignmentAction(alignCheck.jobs[0]), "sell");
const excluded = ["007095761", "007013627", "7024341", "007075078", "7009202", "007009202", "7097782", "020454"];
excluded.forEach((article) => {
  assert.strictEqual(logic.parseWorkOrderText("PART " + article).jobs.length, 0, article);
});
assert.strictEqual(logic.parseWorkOrderText(excluded.map((article) => "PART " + article).join("\n")).jobs.length, 0);
assert.strictEqual(logic.parseWorkOrderText("Date: 12/01/2026\n2025 SUBARU CROSSTREK").date, "2026-12-01");
const merged = logic.mergeWorkOrders([
  logic.parseWorkOrderText("OIL CHANGE\n037003355"),
  logic.parseWorkOrderText("VEHICLE INSPECTION\n057028789")
]);
assert.deepStrictEqual(merged.jobs.map((job) => job.name), ["Oil change", "Vehicle inspection"]);

const migration = fs.readFileSync(path.join(root, "supabase/migrations/20261201180000_invites.sql"), "utf8");
assert.match(migration, /before insert on auth\.users/);
assert.match(migration, /security definer/);
assert.match(migration, /invite_code/);
assert.match(migration, /created_by = auth\.uid\(\)/);
assert.match(migration, /Invite has already been used/);
assert.match(migration, /Invite has expired/);
assert.match(migration, /Sign up requires an invite/);

const saturdayNight = "2026-12-06T05:00:00.000Z";
const sundayMorning = "2026-12-06T06:30:00.000Z";
const saturdayNoon = logic.chicagoNoon("2026-12-05");
const sundayNoon = logic.chicagoNoon("2026-12-06");
assert.strictEqual(saturdayNoon, "2026-12-05T18:00:00.000Z");
assert.strictEqual(sundayNoon, "2026-12-06T18:00:00.000Z");
assert.strictEqual(logic.payWeekForInstant(saturdayNoon).date, "2026-12-05");
assert.strictEqual(logic.payWeekForInstant(saturdayNoon).label, "Week of Nov 30 \u2013 Dec 5, 2026");
assert.strictEqual(logic.payWeekForInstant(sundayNoon).date, "2026-12-06");
assert.strictEqual(logic.payWeekForInstant(sundayNoon).label, "Week of Dec 7 \u2013 12, 2026");
assert.notStrictEqual(logic.payWeekForInstant(saturdayNoon).sunday, logic.payWeekForInstant(sundayNoon).sunday);
assert.strictEqual(logic.chicagoNoon("2026-07-11"), "2026-07-11T17:00:00.000Z");
assert.strictEqual(logic.chicagoNoon("2026-07-12"), "2026-07-12T17:00:00.000Z");
assert.strictEqual(logic.payWeekForInstant(logic.chicagoNoon("2026-07-11")).date, "2026-07-11");
assert.strictEqual(logic.payWeekForInstant(logic.chicagoNoon("2026-07-12")).date, "2026-07-12");
assert.strictEqual(logic.isFutureCivilDate("2026-12-06", new Date("2026-12-05T18:00:00.000Z")), true);
assert.strictEqual(logic.isFutureCivilDate("2026-12-05", new Date("2026-12-05T18:00:00.000Z")), false);
const backdatedSaturday = {
  id: "old-sat",
  date: "2026-11-20",
  vehicle: "2018 Honda Civic",
  completedAt: saturdayNoon,
  jobs: [{ name: "Brakes", tenths: 21, checked: true, checkedAt: saturdayNoon }]
};
const backdatedSunday = {
  id: "old-sun",
  date: "2026-11-20",
  vehicle: "2019 Toyota Camry",
  completedAt: sundayNoon,
  jobs: [{ name: "Oil change", tenths: 3, checked: true, checkedAt: sundayNoon }]
};
const backWeeks = logic.groupCompletedByPayWeek([backdatedSaturday, backdatedSunday]);
assert.strictEqual(backWeeks[0].label, "Week of Dec 7 \u2013 12, 2026");
assert.strictEqual(backWeeks[0].totalTenths, 3);
assert.strictEqual(backWeeks[1].label, "Week of Nov 30 \u2013 Dec 5, 2026");
assert.strictEqual(backWeeks[1].totalTenths, 21);

assert.strictEqual(logic.payWeekForInstant(saturdayNight).date, "2026-12-05");
assert.strictEqual(logic.payWeekForInstant(saturdayNight).label, "Week of Nov 30 \u2013 Dec 5, 2026");
assert.strictEqual(logic.payWeekForInstant(sundayMorning).date, "2026-12-06");
assert.strictEqual(logic.payWeekForInstant(sundayMorning).label, "Week of Dec 7 \u2013 12, 2026");
const saturdaySummer = "2026-07-12T03:30:00.000Z";
const sundaySummer = "2026-07-12T05:30:00.000Z";
assert.strictEqual(logic.payWeekForInstant(saturdaySummer).date, "2026-07-11");
assert.strictEqual(logic.payWeekForInstant(sundaySummer).date, "2026-07-12");
assert.notStrictEqual(logic.payWeekForInstant(saturdaySummer).sunday, logic.payWeekForInstant(sundaySummer).sunday);

const stillOpen = {
  id: "open",
  date: "2026-12-05",
  vehicle: "2025 Subaru Crosstrek Wilderness",
  completedAt: null,
  jobs: [
    { name: "Oil change", tenths: 3, checked: true, checkedAt: saturdayNight },
    { name: "Spark plugs", tenths: 18, checked: true, checkedAt: sundayMorning },
    { name: "Coolant flush", tenths: 8, checked: false, checkedAt: null }
  ]
};
assert.strictEqual(logic.groupCompletedByPayWeek([stillOpen]).length, 0);
assert.strictEqual(logic.openTickets([stillOpen]).length, 1);
assert.strictEqual(logic.openTenths([stillOpen]), 29);

const checkedNotComplete = {
  id: "ready",
  date: "2026-12-04",
  vehicle: "2019 Toyota Camry",
  completedAt: null,
  jobs: [
    { name: "Brakes", tenths: 12, checked: true, checkedAt: saturdayNight }
  ]
};
assert.strictEqual(logic.openTickets([checkedNotComplete]).length, 1);
assert.strictEqual(logic.groupCompletedByPayWeek([checkedNotComplete]).length, 0);

const finishedSaturday = {
  id: "sat",
  date: "2026-12-01",
  vehicle: "2025 Subaru Crosstrek Wilderness",
  completedAt: saturdayNight,
  jobs: [
    { name: "Oil change", tenths: 3, checked: true, checkedAt: "2026-12-01T18:00:00.000Z" },
    { name: "Spark plugs", tenths: 18, checked: true, checkedAt: saturdayNight }
  ]
};
const finishedSunday = {
  id: "sun",
  date: "2026-12-04",
  vehicle: "2018 Honda Civic",
  completedAt: sundayMorning,
  jobs: [
    { name: "Brakes", tenths: 12, checked: true, checkedAt: saturdayNight }
  ]
};
const completedWeeks = logic.groupCompletedByPayWeek([finishedSaturday, finishedSunday, stillOpen]);
assert.strictEqual(completedWeeks.length, 2);
assert.strictEqual(completedWeeks[0].label, "Week of Dec 7 \u2013 12, 2026");
assert.strictEqual(completedWeeks[0].totalTenths, 12);
assert.strictEqual(completedWeeks[0].tickets[0].id, "sun");
assert.strictEqual(completedWeeks[1].label, "Week of Nov 30 \u2013 Dec 5, 2026");
assert.strictEqual(completedWeeks[1].totalTenths, 21);
assert.strictEqual(logic.openTenths([finishedSaturday, finishedSunday, stillOpen]), 29);
assert.strictEqual(logic.openTickets([finishedSaturday, finishedSunday, stillOpen]).map((ticket) => ticket.id).join(","), "open");

const summerWeeks = logic.groupCompletedByPayWeek([
  { id: "ss", date: "2026-07-11", vehicle: "A", completedAt: saturdaySummer, jobs: [{ tenths: 10, checked: true }] },
  { id: "su", date: "2026-07-11", vehicle: "B", completedAt: sundaySummer, jobs: [{ tenths: 5, checked: true }] }
]);
assert.strictEqual(summerWeeks.length, 2);
assert.notStrictEqual(summerWeeks[0].sunday, summerWeeks[1].sunday);
assert.strictEqual(summerWeeks[0].totalTenths, 5);
assert.strictEqual(summerWeeks[1].totalTenths, 10);
assert.strictEqual(logic.payWeekForInstant(saturdaySummer).date, "2026-07-11");
assert.strictEqual(logic.payWeekForInstant(sundaySummer).date, "2026-07-12");

const waiting = {
  id: "wait",
  date: "2026-12-01",
  vehicle: "2016 Ford Focus",
  pausedAt: saturdayNight,
  completedAt: null,
  rtiAt: null,
  jobs: [{ tenths: 8, checked: true }]
};
const rtiSaturday = {
  id: "rti-sat",
  date: "2026-11-20",
  vehicle: "2018 Honda Civic",
  rtiAt: saturdayNight,
  completedAt: sundayMorning,
  jobs: [{ tenths: 18, checked: true }]
};
const rtiSunday = {
  id: "rti-sun",
  date: "2026-11-20",
  vehicle: "2019 Toyota Camry",
  rtiAt: sundayMorning,
  jobs: [{ tenths: 12, checked: true }]
};
assert.strictEqual(logic.ticketList(waiting), "waiting");
assert.strictEqual(logic.ticketList(rtiSaturday), "rti");
assert.strictEqual(logic.creditOf(rtiSaturday).kind, "rti");
assert.strictEqual(logic.creditOf(rtiSaturday).week.label, "Week of Nov 30 \u2013 Dec 5, 2026");
assert.strictEqual(logic.groupCompletedByPayWeek([rtiSaturday]).length, 0);
assert.strictEqual(logic.waitingTenths([waiting, rtiSaturday]), 8);
assert.strictEqual(logic.openTenths([waiting, rtiSaturday, stillOpen]), 29);
const rtiWeeks = logic.groupRtiByPayWeek([rtiSaturday, rtiSunday, finishedSaturday]);
assert.strictEqual(rtiWeeks.length, 2);
assert.strictEqual(rtiWeeks[0].label, "Week of Dec 7 \u2013 12, 2026");
assert.strictEqual(rtiWeeks[0].totalTenths, 12);
assert.strictEqual(rtiWeeks[1].label, "Week of Nov 30 \u2013 Dec 5, 2026");
assert.strictEqual(rtiWeeks[1].totalTenths, 18);
const paid = logic.paidWeeks([rtiSaturday, rtiSunday, finishedSaturday, waiting]);
const paidSat = paid.find((week) => week.label === "Week of Nov 30 \u2013 Dec 5, 2026");
const paidSun = paid.find((week) => week.label === "Week of Dec 7 \u2013 12, 2026");
assert.strictEqual(paidSat.rtiTenths, 18);
assert.strictEqual(paidSat.completedTenths, 21);
assert.strictEqual(paidSat.paidTenths, 39);
assert.strictEqual(paidSun.rtiTenths, 12);
assert.strictEqual(paidSun.completedTenths, 0);
assert.strictEqual(paidSun.paidTenths, 12);
assert.strictEqual(logic.groupCompletedByPayWeek([rtiSaturday, finishedSaturday]).reduce((sum, week) => sum + week.totalTenths, 0), 21);

const completedThenRti = {
  id: "done-then-rti",
  date: "2026-12-01",
  vehicle: "2018 Honda Civic",
  completedAt: logic.chicagoNoon("2026-12-05"),
  rtiAt: null,
  jobs: [{ name: "Brakes", tenths: 21, checked: true }]
};
assert.strictEqual(logic.ticketList(completedThenRti), "completed");
assert.strictEqual(logic.groupCompletedByPayWeek([completedThenRti])[0].label, "Week of Nov 30 \u2013 Dec 5, 2026");
assert.strictEqual(logic.groupCompletedByPayWeek([completedThenRti])[0].totalTenths, 21);
assert.strictEqual(logic.groupRtiByPayWeek([completedThenRti]).length, 0);
const keptCompletedAt = completedThenRti.completedAt;
completedThenRti.rtiAt = logic.chicagoNoon("2026-12-06");
assert.strictEqual(completedThenRti.completedAt, keptCompletedAt);
assert.strictEqual(logic.ticketList(completedThenRti), "rti");
assert.strictEqual(logic.creditOf(completedThenRti).kind, "rti");
assert.strictEqual(logic.groupCompletedByPayWeek([completedThenRti]).length, 0);
assert.strictEqual(logic.groupRtiByPayWeek([completedThenRti])[0].label, "Week of Dec 7 \u2013 12, 2026");
assert.strictEqual(logic.groupRtiByPayWeek([completedThenRti])[0].totalTenths, 21);
completedThenRti.rtiAt = null;
assert.strictEqual(logic.ticketList(completedThenRti), "completed");
assert.strictEqual(logic.groupRtiByPayWeek([completedThenRti]).length, 0);
assert.strictEqual(logic.groupCompletedByPayWeek([completedThenRti])[0].label, "Week of Nov 30 \u2013 Dec 5, 2026");
assert.strictEqual(logic.groupCompletedByPayWeek([completedThenRti])[0].totalTenths, 21);

const weekNow = logic.chicagoNoon("2026-12-03");
const weekPaid = logic.weekHours([
  finishedSaturday,
  rtiSaturday,
  rtiSunday,
  waiting,
  stillOpen
], weekNow);
assert.strictEqual(weekPaid.sunday, "2026-11-29");
assert.strictEqual(weekPaid.paidTenths, 21 + 18);
assert.strictEqual(weekPaid.openTenths, logic.openTenths([finishedSaturday, rtiSaturday, rtiSunday, waiting, stillOpen]));
const weekOther = logic.weekHours([rtiSunday, finishedSaturday], logic.chicagoNoon("2026-12-06"));
assert.strictEqual(weekOther.paidTenths, 12);
assert.strictEqual(weekOther.openTenths, 0);
const underGoal = logic.goalStatus(124, 40);
assert.strictEqual(underGoal.boosted, false);
assert.strictEqual(underGoal.overTenths, 0);
assert.strictEqual(underGoal.fill, 124 / 400);
const atGoal = logic.goalStatus(400, 40);
assert.strictEqual(atGoal.boosted, true);
assert.strictEqual(atGoal.tier.name, "Boosted");
assert.strictEqual(atGoal.overTenths, 0);
assert.strictEqual(atGoal.fill, 1);
const overGoal = logic.goalStatus(455, 40);
assert.strictEqual(overGoal.boosted, true);
assert.strictEqual(overGoal.overTenths, 55);
assert.strictEqual(logic.formatHours(overGoal.overTenths), "5.5");
assert.strictEqual(overGoal.fill, 1);
assert.strictEqual(logic.goalStatus(420, 40).tier.name, "Boosted");
assert.strictEqual(logic.goalStatus(420, 40).next.short, "Supercharged");
assert.strictEqual(logic.goalStatus(420, 40).remainTenths, 30);
assert.strictEqual(logic.formatHours(logic.goalStatus(335, 40).remainTenths), "6.5");
assert.strictEqual(logic.goalStatus(470, 40).tier.name, "Supercharged");
assert.strictEqual(logic.goalStatus(470, 40).next.name, "Overdrive");
assert.strictEqual(logic.goalStatus(520, 40).tier.name, "Overdrive");
assert.strictEqual(logic.goalStatus(520, 40).next, null);
assert.strictEqual(logic.goalStatus(399, 40).tier, null);

function flaggedWeek(sunday, tenths) {
  return {
    date: sunday,
    vehicle: "Week car",
    completedAt: logic.chicagoNoon(sunday),
    rtiAt: null,
    pausedAt: null,
    jobs: [{ tenths: tenths, checked: true }]
  };
}
const streakNow = logic.chicagoNoon("2026-12-03");
const streakTickets = [
  flaggedWeek("2026-11-29", 420),
  flaggedWeek("2026-11-22", 450),
  flaggedWeek("2026-11-15", 200),
  flaggedWeek("2026-11-08", 500)
];
assert.strictEqual(logic.goalStreak(streakTickets, 40, streakNow), 2);
assert.strictEqual(logic.goalStreak([flaggedWeek("2026-11-22", 450), flaggedWeek("2026-11-15", 500)], 40, streakNow), 2);
assert.strictEqual(logic.goalRecord(streakTickets, streakNow).bestTenths, 500);
assert.strictEqual(logic.goalRecord(streakTickets, streakNow).newRecord, false);
const recordTickets = streakTickets.concat([flaggedWeek("2026-11-29", 80)]);
assert.strictEqual(logic.goalReport(recordTickets, 40, streakNow).paidTenths, 500);
assert.strictEqual(logic.goalReport(recordTickets, 40, streakNow).newRecord, false);
const beaten = [
  flaggedWeek("2026-11-29", 530),
  flaggedWeek("2026-11-22", 450)
];
const beatenReport = logic.goalReport(beaten, 40, streakNow);
assert.strictEqual(beatenReport.tier.name, "Overdrive");
assert.strictEqual(beatenReport.newRecord, true);
assert.strictEqual(beatenReport.bestTenths, 530);
assert.strictEqual(beatenReport.streak, 2);
assert.strictEqual(logic.formatHours(beatenReport.overTenths), "13.0");

const pauseSql = fs.readFileSync(path.join(root, "supabase/migrations/20261201220000_pause_rti.sql"), "utf8");
assert.match(pauseSql, /add column if not exists paused_at timestamptz/);
assert.match(pauseSql, /add column if not exists rti_at timestamptz/);

const migrationComplete = fs.readFileSync(path.join(root, "supabase/migrations/20261201200000_ticket_completed_at.sql"), "utf8");
assert.match(migrationComplete, /add column if not exists completed_at timestamptz/);
assert.match(migrationComplete, /public\.tickets/);

assert.strictEqual(logic.repairArticleToken("O87OO3355"), "087003355");
assert.strictEqual(logic.repairArticleToken("l87003355"), "187003355");
assert.strictEqual(logic.repairArticleToken("08S003355"), "085003355");
assert.strictEqual(logic.repairArticleToken("007013627"), "");
assert.strictEqual(logic.repairArticleToken("7011004"), "");
assert.deepStrictEqual(logic.ocrReaderSize(800, 600, 2000), { width: 2000, height: 1500 });
assert.deepStrictEqual(logic.ocrReaderSize(4000, 3000, 2000), { width: 2000, height: 1500 });
assert.deepStrictEqual(logic.ocrImageSize(4032, 3024, 4000), { width: 4000, height: 3000 });
assert.deepStrictEqual(logic.ocrImageSize(3024, 4032, 4000), { width: 3000, height: 4000 });
assert.deepStrictEqual(logic.ocrImageSize(1024, 720, 4000), { width: 1024, height: 720 });
const digitFixed = logic.applyDigitPass("LIFTGATE STRUT\nLABOR O87003355", "087003355");
assert.match(digitFixed, /087003355/);
const fromDigits = logic.parseWorkOrderText(digitFixed);
assert.strictEqual(fromDigits.jobs[0].name, "Liftgate strut");
assert.strictEqual(fromDigits.jobs[0].tenths, 8);
assert.strictEqual(fromDigits.jobs[0].lowConfidence, true);
const boldJob = logic.parseWorkOrderText("", {
  lines: [
    { text: "Glovebox damper", bold: true, confidence: 42 },
    { text: "LABOR 127003355", bold: false, confidence: 96 }
  ]
});
assert.deepStrictEqual(boldJob.jobs.map((job) => [job.name, job.tenths, job.lowConfidence]), [
  ["Glovebox damper", 12, true]
]);
const unseen = fs.readFileSync(path.join(root, "fixtures/unseen-jobs.txt"), "utf8");
assert.doesNotMatch(unseen, /\b(?:VIN|PHONE|CUSTOMER|LICENSE)\b/);
const unseenJobs = logic.parseWorkOrderText(unseen);
assert.deepStrictEqual(unseenJobs.jobs.map((job) => [job.name, job.tenths, job.lowConfidence]), [
  ["Liftgate strut", 8, true],
  ["Glovebox latch", 4, true]
]);
assert.strictEqual(unseenJobs.vehicle, "");
assert.match(app, /grayscaleCanvas/);
assert.match(app, /ocrImageSize/);
assert.doesNotMatch(app, /ocrReaderSize\(/);
assert.match(app, /tessedit_pageseg_mode/);
assert.match(app, /tessedit_char_whitelist/);
assert.match(app, /0123456789/);
assert.match(app, /applyDigitPass/);
assert.match(app, /suppressGlare/);
assert.match(app, /cropToPaper/);
assert.match(app, /articleColumnCrop/);
assert.strictEqual(logic.repairArticleToken("O87022837"), "087022837");
assert.strictEqual(logic.repairArticleToken("08B022837"), "088022837");
assert.deepStrictEqual(logic.articleColumnCrop(1000, 800), { x: 280, y: 144, width: 420, height: 496 });
const sleeve = fs.readFileSync(path.join(root, "fixtures/sleeve-alignment.txt"), "utf8");
assert.match(sleeve, /Alex Sample/);
assert.match(sleeve, /\[1\] - This charge represents/);
assert.match(sleeve, /Sees li er gl ee/);
assert.match(sleeve, /PSI 36/);
assert.match(sleeve, /Page 1 of 2/);
const sleeveRead = logic.parseWorkOrderText(sleeve);
assert.strictEqual(sleeveRead.vehicle, "2022 Toyota Highlander Hybrid Platinum");
assert.deepStrictEqual(sleeveRead.jobs.map((job) => [job.name, job.tenths]), [
  ["Alignment recheck", 8]
]);
assert.strictEqual(logic.formatHours(sleeveRead.jobs[0].tenths), "0.8");
const doubled = logic.parseWorkOrderText("ALIGNMENTS\nLIFETIME WHEEL ALIGNMENT RECHECK\n087022837\n087022837");
assert.deepStrictEqual(doubled.jobs.map((job) => [job.name, job.tenths]), [["Alignment recheck", 8]]);
const nonsense = logic.parseWorkOrderText("Sees li er gl ee\n087003355");
// A number under gibberish text is not a job and never gets guessed hours.
assert.deepStrictEqual(nonsense.jobs, []);
function covers(boxes, x, y) {
  return boxes.some((box) => x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h);
}
function wordAt(text, x0, y0, x1, y1) {
  return { text, x0, y0, x1, y1 };
}
const ticketWords = [
  wordAt("Retail", 40, 70, 110, 90), wordAt("Work", 120, 70, 180, 90), wordAt("Order", 190, 70, 260, 90), wordAt("#", 270, 70, 290, 90), wordAt("998877", 310, 70, 400, 90),
  wordAt("Emailed", 40, 110, 130, 130), wordAt("to", 140, 110, 170, 130), wordAt("alex.sample@example.com", 180, 110, 460, 130),
  wordAt("Customer", 40, 180, 160, 200), wordAt("Details", 170, 180, 260, 200),
  wordAt("ALEX", 40, 220, 110, 240), wordAt("SAMPLE", 120, 220, 220, 240),
  wordAt("100", 40, 90, 90, 108), wordAt("MAIN", 100, 90, 170, 108), wordAt("STREET", 180, 90, 280, 108),
  wordAt("100", 40, 260, 90, 280), wordAt("MAIN", 100, 260, 170, 280), wordAt("STREET", 180, 260, 280, 280),
  wordAt("(555)", 40, 300, 110, 320), wordAt("010-0199", 120, 300, 230, 320),
  wordAt("Vehicle", 560, 160, 650, 180), wordAt("Details", 660, 160, 760, 180),
  wordAt("2022", 560, 210, 630, 230), wordAt("TOYOTA", 640, 210, 750, 230), wordAt("HIGHLANDER", 760, 210, 940, 230),
  wordAt("HYBRID", 560, 250, 660, 270), wordAt("PLATINUM", 670, 250, 800, 270),
  wordAt("VIN", 560, 360, 610, 380), wordAt("#", 620, 360, 640, 380), wordAt("4T1BF1FK5CU123456", 660, 360, 940, 380),
  wordAt("LIC", 560, 410, 610, 430), wordAt("#", 620, 410, 640, 430), wordAt("SAM123", 660, 410, 760, 430),
  wordAt("MILEAGE", 560, 460, 680, 480), wordAt("41200", 700, 460, 790, 480),
  wordAt("LIFETIME", 40, 700, 160, 720), wordAt("WHEEL", 170, 700, 260, 720), wordAt("ALIGNMENT", 270, 700, 410, 720), wordAt("RECHECK", 420, 700, 540, 720),
  wordAt("087022837", 620, 740, 760, 760)
];
const jittered = ticketWords.map((word, index) => ({
  text: word.text,
  x0: word.x0 + ((index % 3) - 1),
  y0: word.y0 + ((index % 5) - 2),
  x1: word.x1 + ((index % 3) - 1),
  y1: word.y1 + ((index % 5) - 2)
}));
const redacted = logic.redactionBoxes(jittered, 1000, 1400);
assert.equal(covers(redacted, 150, 230), true);
assert.equal(covers(redacted, 200, 120), true);
assert.equal(covers(redacted, 150, 100), true);
assert.equal(covers(redacted, 800, 370), true);
assert.equal(covers(redacted, 700, 420), true);
assert.equal(covers(redacted, 740, 470), true);
assert.equal(covers(redacted, 700, 220), false);
assert.equal(covers(redacted, 300, 710), false);
const fallbackBoxes = logic.redactionBoxes([], 1000, 1400);
assert.equal(covers(fallbackBoxes, 120, 300), true);
assert.equal(covers(fallbackBoxes, 200, 80), true);
assert.equal(covers(fallbackBoxes, 800, 330), true);
assert.equal(covers(fallbackBoxes, 800, 390), true);
assert.equal(covers(fallbackBoxes, 800, 440), true);
assert.equal(covers(fallbackBoxes, 700, 220), false);
const visionRead = logic.visionToParsed({
  vehicle: "2022 Toyota Highlander Hybrid Platinum",
  pageInfo: { page: 1, pages: 2 },
  jobs: [
    { name: "LIFETIME WHEEL ALIGNMENT RECHECK", hours: 0, article: "087022837" },
    { name: "Set ea", hours: 3.2, article: "327003211" },
    { name: "N/C filter", hours: "N/C", article: "007013627" },
    { name: "Spark plugs", hours: 1.8, article: "187042455" },
    { name: "Alignment", hours: 3.2, article: "087001111" }
  ]
});
assert.equal(visionRead.vehicle, "2022 Toyota Highlander Hybrid Platinum");
assert.deepStrictEqual(visionRead.jobs.map((job) => [job.name, job.tenths, job.sourceArticle]), [
  ["Alignment recheck", 8, "087022837"],
  ["Spark plugs", 18, "187042455"],
  ["Alignment", 8, "087001111"]
]);
const readerSource = fs.readFileSync(path.join(root, "supabase/functions/read-ticket/index.ts"), "utf8");
assert.match(readerSource, /VISION_API_KEY/);
assert.match(readerSource, /gemini-3\.5-flash-lite/);
assert.match(readerSource, /FRH Hours/);
assert.match(readerSource, /35TS/);
assert.match(readerSource, /not a filter/);
assert.match(readerSource, /127004578/);
assert.match(readerSource, /Do not add Courtesy check/);
assert.match(readerSource, /Self-check/);
assert.match(readerSource, /\^\\d\{9\}\$/);
assert.doesNotMatch(readerSource, /temperature/);
assert.doesNotMatch(readerSource, /console\.log\([^)]*image/);
assert.match(readerSource, /vision_unconfigured/);

const silverado = fs.readFileSync(path.join(root, "fixtures/silverado-revision.txt"), "utf8");
const silveradoRead = logic.parseWorkOrderText(silverado);
assert.strictEqual(silveradoRead.vehicle, "2009 Chevrolet Silverado 1500 LT");
assert.deepStrictEqual(silveradoRead.jobs.map((job) => [job.name, logic.formatHours(job.tenths), job.lowConfidence, job.fluids.length]), [
  ["Diagnostic service (engine analysis)", "1.5", false, 0],
  ["Courtesy check", "0.1", false, 0],
  ["Engine sensors", "2.1", false, 0],
  ["Belts", "0.7", false, 0],
  ["Battery replacement", "0.7", false, 0],
  ["Dexos oil change", "0.3", false, 0],
  ["Tire rotation w/ lifetime balance recheck", "0.5", false, 0],
  ["Alignment recheck", "0.8", false, 0]
]);
assert.strictEqual(silveradoRead.jobs.reduce((sum, job) => sum + job.tenths, 0), 67);
const sportage = [
  "Vehicle Details:",
  "2019 KIA SPORTAGE EX",
  "TECHNICIAN 75",
  "FIRESTONE TIRE PACKAGE",
  "  TIRE 003076 75 4",
  "  TPMS VALVE SERVICE KIT 7012743 75 4",
  "  TPMS VALVE SERVICE KIT LABOR 037008190 75 1",
  "  TIRE INSTALLATION 067015016 75 4",
  "  LIFETIME BALANCE 007013627 75 1",
  "  STATE TIRE FEE 007095761 75 4",
  "  SCRAP TIRE 007075078 75 4",
  "ALIGNMENT SERVICE",
  "  STANDARD WHEEL ALIGNMENT 127004578 75 1",
  "COURTESY CHECK",
  "  COURTESY CHECK 017046930 75 1"
].join("\n");
const sportageRead = logic.parseWorkOrderText(sportage);
assert.strictEqual(sportageRead.vehicle, "2019 Kia Sportage EX");
assert.doesNotMatch(sportageRead.vehicle, /75|Technician/);
assert.deepStrictEqual(sportageRead.jobs.map((job) => [job.name, logic.formatHours(job.tenths), job.sourceArticle]), [
  ["TPMS valve service kit labor", "0.3", "037008190"],
  ["Tire installation", "0.6", "067015016"],
  ["Standard wheel alignment", "1.2", "127004578"],
  ["Courtesy check", "0.1", "017046930"]
]);
assert.strictEqual(sportageRead.jobs.reduce((sum, job) => sum + job.tenths, 0), 22);
const noLabor = logic.parseWorkOrderText([
  "FIRESTONE TIRE PACKAGE",
  "TIRE 003076 75 4",
  "TPMS VALVE SERVICE KIT 7012743 75 4",
  "LIFETIME BALANCE 007013627 75 1",
  "STATE TIRE FEE 007095761 75 4",
  "SCRAP TIRE 007075078 75 4"
].join("\n"));
assert.deepStrictEqual(noLabor.jobs, []);
const sportageVision = logic.visionToParsed({
  vehicle: "2019 Kia Sportage EX",
  jobs: [
    { name: "TPMS valve service kit labor", hours: 0.3, frh: 0.3, article: "037008190", tech: "75" },
    { name: "Tire installation", hours: 0.6, article: "067015016", tech: "75" },
    { name: "Standard wheel alignment", hours: 1.2, article: "127004578", tech: "75" },
    { name: "Courtesy check", hours: 0.1, article: "017046930", tech: "75" },
    { name: "Lifetime balance", hours: 0, article: "007013627", tech: "75" },
    { name: "State tire fee", hours: 0, article: "007095761", tech: "75" },
    { name: "Scrap tire", hours: 0, article: "007075078", tech: "75" },
    { name: "TPMS valve service kit", hours: 4, article: "7012743", tech: "75" }
  ]
});
assert.deepStrictEqual(sportageVision.jobs.map((job) => [job.name, logic.formatHours(job.tenths)]), [
  ["TPMS valve service kit labor", "0.3"],
  ["Tire installation", "0.6"],
  ["Standard wheel alignment", "1.2"],
  ["Courtesy check", "0.1"]
]);
assert.strictEqual(sportageVision.jobs.reduce((sum, job) => sum + job.tenths, 0), 22);
const silveradoVision = logic.visionToParsed({
  vehicle: "2009 Chevrolet Silverado 1500 LT",
  jobs: [
    { name: "COMPUTERIZED ENGINE ANALYSIS", hours: 1.5, frh: 1.5, article: "7024546" },
    { name: "Courtesy check", hours: 0.1, frh: 0.1, article: "7046930" },
    { name: "Switch", hours: 7.0, frh: 7.0, article: "7024449" },
    { name: "Oil change", hours: 7.3, article: "7003355" },
    { name: "Dexos oil change", hours: 0.3, frh: 0.3, article: "7003355" },
    { name: "Alignment recheck", hours: 0.8, frh: 0.8, article: "7022837" }
  ]
});
assert.deepStrictEqual(silveradoVision.jobs.map((job) => [job.name, job.tenths]), [
  ["Diagnostic service (engine analysis)", 15],
  ["Courtesy check", 1],
  ["Dexos oil change", 3],
  ["Alignment recheck", 8]
]);

const highlander = fs.readFileSync(path.join(root, "fixtures/highlander-vehicle.txt"), "utf8");
const highlanderRead = logic.parseWorkOrderText(highlander);
assert.strictEqual(highlanderRead.vehicle, "2022 Toyota Highlander Hybrid Platinum");
assert.doesNotMatch(highlanderRead.vehicle, /VIN|LIC|MILEAGE|41000|SAM123|Main Street|2\.5L|FHEV|Alex/);
assert.deepStrictEqual(highlanderRead.jobs.map((job) => [job.name, logic.formatHours(job.tenths)]), [
  ["Alignment recheck", "0.8"]
]);
const highlanderFuzzy = logic.parseVehicleDetails([
  "Vehicle",
  "Details:",
  "2O22 T0Y0TA H1GHLANDER HYBR1D",
  "PLAT1NUM",
  "2.5L L4 FI FULL HYBRID EV-GAS (FHEV)",
  "VIN #:",
  "4T1BF1FK5CU123456"
].join("\n"));
assert.strictEqual(highlanderFuzzy.vehicle, "2022 Toyota Highlander Hybrid Platinum");
assert.strictEqual(highlanderFuzzy.confident, true);
assert.match(app, /savePhotoTicket\(parsed\)/);
assert.match(app, /class: "read-banner"/);
assert.match(app, /clearReadJob/);
assert.ok(emptyDraft.banners.includes("No jobs were read."));
assert.match(styles, /\.read-banner/);
assert.match(styles, /\.job\.is-uncertain/);
assert.match(styles, /\.edit-job\.is-uncertain/);


// Telluride layout (synthetic): 9-digit labor articles mixed with 7-digit
// parts, quart amounts, quantities, and dollars. Only the labor articles count.
const telluride = fs.readFileSync(path.join(root, "fixtures/telluride-oil-change.txt"), "utf8");
assert.match(telluride, /Alex Sample/);
assert.match(telluride, /7034629 35 19 2\.10/);
assert.match(telluride, /Page 1 of 2/);
const tellurideRead = logic.parseWorkOrderText(telluride);
assert.strictEqual(tellurideRead.vehicle, "2021 Kia Telluride SX");
assert.deepStrictEqual(tellurideRead.jobs.map((job) => [job.name, logic.formatHours(job.tenths), job.sourceArticle]), [
  ["Full synthetic oil change", "0.3", "037003355"],
  ["Tire rotation w/ balance", "0.5", "057072354"],
  ["Alignment recheck", "0.8", "087022837"],
  ["Vehicle inspection", "0.5", "057028789"]
]);
assert.strictEqual(tellurideRead.jobs.reduce((sum, job) => sum + job.tenths, 0), 21);
assert.ok(tellurideRead.jobs.every((job) => !/^\d{7}$/.test(job.sourceArticle)));
assert.strictEqual(tellurideRead.page, 1);
assert.strictEqual(tellurideRead.pages, 2);
const tellurideDraft = logic.ticketDraftFromReading(logic.mergeWorkOrders([tellurideRead]), "2026-12-04");
assert.strictEqual(tellurideDraft.checkHours, false);
assert.strictEqual(tellurideDraft.pageWarning, "");
assert.ok(tellurideDraft.jobs.every((job) => !job.uncertainHours));
// What Google sends now: raw sections, with bogus numbers it might add.
const tellurideSections = {
  vehicle: "2021 Kia Telluride SX",
  pageInfo: { page: 1, pages: 2 },
  sections: [
    { header: "FULL SYNTHETIC (NON-DEXOS) OIL CHANGE", hours: 19.7, lines: [
      { text: "6.9 QTS. / ACEA A5 or above, SAE 5W-30 / See owner's manual for specific requirements", article: "" },
      { text: "5W-30 PZL PLAT FULL SYN UP TO5 QTS", article: "7034628", id: "35", frh: "3.5", hours: 3.5 },
      { text: "ADDITIONAL OIL REQUIRED - 1.9 QTS", article: "7034629", id: "35", frh: "1.9", hours: 1.9 },
      { text: "PREMIUM OIL CHANGE LABOR", article: "037003355", id: "35", frh: "", hours: 6.01 },
      { text: "OIL FILTER WASTE RECYCLING", article: "7075051", id: "35", frh: "3.5" },
      { text: "CF8179 OIL FILTER", article: "7029769", id: "35", frh: "7.0" },
      { text: "PRT-DISC $25 Off Full Synthetic Oil Change", article: "7001674", id: "35" },
      { text: "LBR-DISC $25 Off Full Synthetic Oil Change", article: "007001674", id: "35", hours: 0.9 }
    ] },
    { header: "TIRE ROTATION W/ LIFETIME BALANCE RECHECK", lines: [
      { text: "LIFETIME BALANCE RECHECK", article: "7072346", id: "35", frh: "3.5" },
      { text: "TIRE ROTATION - NO CHARGE", article: "007001119", id: "35" },
      { text: "LIFETIME BALANCE RECHECK LABOR", article: "057072354", id: "35", hours: 4 }
    ] },
    { header: "ALIGNMENTS", lines: [
      { text: "LIFETIME WHEEL ALIGNMENT RECHECK", article: "087022837", id: "35" }
    ] },
    { header: "VEHICLE INSPECTION", lines: [
      { text: "//NOISE FROM UNDER THE CAR. INSPECT//", article: "" },
      { text: "Battery Test Results", article: "" },
      { text: "VEHICLE INSPECTION", article: "057028789", id: "35", hours: 20.00 },
      { text: "LBR-DISC 10% Off Service Discount", article: "007004302", id: "35" }
    ] }
  ]
};
const tellurideVision = logic.visionToParsed(tellurideSections);
assert.deepStrictEqual(tellurideVision.jobs.map((job) => [job.name, logic.formatHours(job.tenths), job.lowConfidence]), [
  ["Full synthetic oil change", "0.3", false],
  ["Tire rotation w/ lifetime balance recheck", "0.5", false],
  ["Alignment recheck", "0.8", false],
  ["Vehicle inspection", "0.5", false]
]);
assert.strictEqual(tellurideVision.jobs.reduce((sum, job) => sum + job.tenths, 0), 21);
const tellurideBoth = logic.ticketDraftFromReading(logic.mergeWorkOrders([logic.mergeReaderResults(tellurideVision, tellurideRead)]), "2026-12-04");
assert.deepStrictEqual(tellurideBoth.jobs.map((job) => [job.name, job.tenths]), [
  ["Full synthetic oil change", 3],
  ["Tire rotation w/ lifetime balance recheck", 5],
  ["Alignment recheck", 8],
  ["Vehicle inspection", 5]
]);
assert.strictEqual(tellurideBoth.pageWarning, "");
// The bug as it came back: one job per part line, hours lifted from QTS,
// Qty, and dollars on 7-digit articles. On a 9-digit page they are all dropped.
const tellurideBug = logic.visionToParsed({
  vehicle: "2021 Kia Telluride SX",
  jobs: [
    { name: "O S30 pzl plat full syn up TO5", hours: 3.5, frh: 3.5, article: "7034628" },
    { name: "Oil change", hours: 1.9, frh: 1.9, article: "7034629" },
    { name: "Oil change", hours: 0.3, article: "037003355" },
    { name: "Oil change", hours: 3.5, frh: 3.5, article: "7075051" },
    { name: "Oil change", hours: 7.0, frh: 7.0, article: "7029769" },
    { name: "Tire rotation w/ balance", hours: 3.5, frh: 3.5, article: "7072346" },
    { name: "LIFETIME BALANCE RECHECK LABOR", hours: 0.5, article: "057072354" },
    { name: "Alignments", hours: 0.8, article: "087022837" },
    { name: "Vehicle inspection", hours: 20.00, article: "057028789" }
  ]
});
assert.strictEqual(tellurideBug.jobs.reduce((sum, job) => sum + job.tenths, 0), 21);
assert.ok(tellurideBug.jobs.every((job) => /^\d{9}$/.test(job.sourceArticle)));
// A 7-digit phone line never adds hours on a 9-digit page.
const phonePart = logic.mergeReaderResults(tellurideVision, { jobs: [
  { name: "Oil change", tenths: 35, sourceArticle: "7075051" },
  { name: "Oil change", tenths: 3, sourceArticle: "037003355" }
] });
assert.strictEqual(phonePart.jobs.reduce((sum, job) => sum + job.tenths, 0), 21);
// WO REVISION through the same sections path: FRH on TS lines only.
const revisionSections = logic.visionToParsed({
  vehicle: "2009 Chevrolet Silverado 1500 LT",
  sections: [
    { header: "DIAGNOSTIC SERVICE", lines: [{ text: "COMPUTERIZED ENGINE ANALYSIS", article: "7024546", id: "35TS", frh: "1.5" }] },
    { header: "COURTESY CHECK", lines: [{ text: "Battery Test Results" }, { text: "COURTESY CHECK", article: "7046930", id: "75TS", frh: "0.1" }] },
    { header: "DEXOS OIL CHANGE", lines: [
      { text: "PREMIUM OIL CHANGE LABOR", article: "7003355", id: "35TS", frh: "0.3" },
      { text: "5W-30 DEXOS OIL 1 QT", article: "7123456", id: "35TN", frh: "1" }
    ] },
    { header: "TIRE ROTATION W/ LIFETIME BALANCE RECHECK", lines: [
      { text: "TIRE ROTATION - NO CHARGE" },
      { text: "LIFETIME BALANCE RECHECK LABOR", article: "7072354", id: "35TS", frh: "0.5" }
    ] },
    { header: "ALIGNMENT RECHECK", lines: [
      { text: "LIFETIME WHEEL ALIGNMENT RECHECK", article: "7022837", id: "35TS", frh: "0.8" },
      { text: "LBR-DISC", article: "7001656", id: "35TN" }
    ] },
    { header: "ORDER NOTES", lines: [{ text: "BRAKE INSPECTION CODE 12", article: "7000012", id: "35TS", frh: "1.2" }] }
  ]
});
assert.deepStrictEqual(revisionSections.jobs.map((job) => [job.name, job.tenths]), [
  ["Diagnostic service (engine analysis)", 15],
  ["Courtesy check", 1],
  ["Dexos oil change", 3],
  ["Tire rotation w/ lifetime balance recheck", 5],
  ["Alignment recheck", 8]
]);
// A hard-to-read article is flagged yellow, never guessed silently.
assert.deepStrictEqual(logic.articleKind("037003355"), { kind: "nine", digits: "037003355", ambiguous: false });
assert.strictEqual(logic.articleKind("O37OO3355").ambiguous, true);
assert.strictEqual(logic.articleKind("0?7003355").kind, "unclear");
assert.strictEqual(logic.articleKind("03700335").kind, "unclear");
const fuzzyArticle = logic.visionToParsed({ sections: [
  { header: "OIL CHANGE", lines: [{ text: "PREMIUM OIL CHANGE LABOR", article: "O37OO3355" }] },
  { header: "ALIGNMENTS", lines: [{ text: "LIFETIME WHEEL ALIGNMENT RECHECK", article: "0?7022837" }] },
  { header: "VEHICLE INSPECTION", lines: [{ text: "VEHICLE INSPECTION", article: "057028789" }, { text: "FILTER", article: "70?9769" }] }
] });
assert.deepStrictEqual(fuzzyArticle.jobs.map((job) => [job.name, job.tenths, job.lowConfidence]), [
  ["Dexos oil change", 3, true],
  ["Vehicle inspection", 5, true]
]);
assert.strictEqual(fuzzyArticle.readWarnings.length, 1);
assert.match(fuzzyArticle.readWarnings[0], /Alignments/);
const fuzzyDraft = logic.ticketDraftFromReading(logic.mergeWorkOrders([fuzzyArticle]), "2026-12-04");
assert.ok(fuzzyDraft.banners.some((text) => /hard to read/.test(text)));
assert.ok(fuzzyDraft.jobs.every((job) => job.uncertainHours));
// Sanity flags: a job over 4.0 hrs, or a ticket over 12.0 hrs, is yellow.
const fourOh = logic.ticketDraftFromReading({ vehicle: "2020 Ford F-150 XL", jobs: [{ name: "Brakes", tenths: 40 }] }, "2026-12-04");
assert.strictEqual(fourOh.checkHours, false);
assert.strictEqual(fourOh.jobs[0].uncertainHours, false);
const fourOne = logic.ticketDraftFromReading({ vehicle: "2020 Ford F-150 XL", jobs: [{ name: "Brakes", tenths: 41 }, { name: "Courtesy check", tenths: 1 }] }, "2026-12-04");
assert.strictEqual(fourOne.checkHours, true);
assert.deepStrictEqual(fourOne.jobs.map((job) => job.uncertainHours), [true, false]);
assert.ok(fourOne.banners.includes("Check the hours."));
const twelvePlus = logic.ticketDraftFromReading({ vehicle: "2020 Ford F-150 XL", jobs: [
  { name: "Brakes", tenths: 40 }, { name: "Spark plugs", tenths: 40 }, { name: "Coolant flush", tenths: 30 }, { name: "Oil change", tenths: 11 }
] }, "2026-12-04");
assert.strictEqual(twelvePlus.checkHours, true);
assert.ok(twelvePlus.jobs.every((job) => job.uncertainHours));
const twelve = logic.ticketDraftFromReading({ vehicle: "2020 Ford F-150 XL", jobs: [
  { name: "Brakes", tenths: 40 }, { name: "Spark plugs", tenths: 40 }, { name: "Coolant flush", tenths: 40 }
] }, "2026-12-04");
assert.strictEqual(twelve.checkHours, false);
assert.strictEqual(logic.hoursLookWrong([{ tenths: 41 }]), true);
assert.strictEqual(logic.hoursLookWrong([{ tenths: 40 }, { tenths: 40 }]), false);
assert.strictEqual(logic.hoursLookWrong([{ tenths: 40 }, { tenths: 40 }, { tenths: 41 }]), true);
assert.match(readerSource, /sections/);
assert.match(readerSource, /You do not compute or return hours/);
assert.doesNotMatch(readerSource, /"hours":0/);
assert.doesNotMatch(readerSource, /function jobHours/);
assert.match(app, /Logic\.hoursLookWrong\(ticket\.jobs\)/);


// F-150 CVI page (synthetic): store phone in the header, a footer bleed-through
// number, and one bold CVI section with labor article 057028789. One job, 0.5.
const f150 = fs.readFileSync(path.join(root, "fixtures/f150-cvi.txt"), "utf8");
assert.match(f150, /Alex Sample/);
assert.match(f150, /322 435 8900/);
assert.match(f150, /113003311/);
const f150Phone = logic.parseWorkOrderText(f150);
assert.strictEqual(f150Phone.vehicle, "2016 Ford F-150 Lariat");
assert.deepStrictEqual(f150Phone.jobs.map((job) => [job.name, logic.formatHours(job.tenths), job.sourceArticle]), [
  ["CVI", "0.5", "057028789"]
]);
const f150Google = logic.visionToParsed({
  vehicle: "2016 Ford F-150 Lariat",
  pageInfo: { page: 1, pages: 2 },
  sections: [
    { header: "Sample Beach, Zz. 322 435 8900", lines: [{ text: "Sample Beach, Zz. 322 435 8900", article: "322435890" }] },
    { header: "Ses li er gl ee", lines: [{ text: "113003311", article: "113003311" }] },
    { header: "COMPLETE VEHICLE INSPECTION", lines: [
      { text: "***CUSTOMER STATES A NOISE FROM THE FRONT WHEN TURNING***", article: "" },
      { text: "Battery Test Results", article: "" },
      { text: "Steering/Suspension/Alignment Symptoms Sheet", article: "" },
      { text: "Brakes Symptoms Sheet", article: "" },
      { text: "VEHICLE INSPECTION", article: "057028789", id: "35" }
    ] }
  ]
});
assert.deepStrictEqual(f150Google.jobs.map((job) => [job.name, logic.formatHours(job.tenths)]), [["CVI", "0.5"]]);
[[f150Google, f150Phone], [f150Phone, f150Google], [null, f150Phone]].forEach((pair) => {
  const draft = logic.ticketDraftFromReading(logic.mergeWorkOrders([logic.mergeReaderResults(pair[0], pair[1])]), "2026-12-07");
  assert.deepStrictEqual(draft.jobs.map((job) => [job.name, job.tenths, job.uncertainHours]), [["CVI", 5, false]]);
  assert.strictEqual(draft.checkHours, false);
  assert.strictEqual(draft.pageWarning, "");
});
// The 4.8 result, replayed: store phone 3.2 and an unreadable 1.1 beside CVI 0.5.
const f150OldShape = logic.visionToParsed({ jobs: [
  { name: "Walton Beach, Fl. .243.8900", hours: 3.2, frh: 3.2, article: "322435890" },
  { name: "Unreadable job — check this line", hours: 1.1, article: "113003311" },
  { name: "CVI", hours: 0.5, article: "057028789" }
] });
assert.deepStrictEqual(f150OldShape.jobs.map((job) => job.tenths), [5]);
// Phone numbers split into groups of three are not articles.
assert.deepStrictEqual(logic.parseWorkOrderText("100 Test Road Sample Beach, ZZ 00000 322 435 8900\nCOMPLETE VEHICLE INSPECTION\nVEHICLE INSPECTION 057028789").jobs.map((job) => job.tenths), [5]);
// A store line inside a real Google section adds nothing.
assert.deepStrictEqual(logic.visionToParsed({ sections: [
  { header: "COMPLETE VEHICLE INSPECTION", lines: [
    { text: "Sample Beach, Zz. .435.8900", article: "322435890" },
    { text: "VEHICLE INSPECTION", article: "057028789" }
  ] }
] }).jobs.map((job) => job.tenths), [5]);
// Merging never adds a job that has no article behind it.
assert.deepStrictEqual(logic.mergeReaderResults(
  { jobs: [{ name: "Something", tenths: 32 }, { name: "CVI", tenths: 5, sourceArticle: "057028789" }] },
  { jobs: [{ name: "CVI", tenths: 5, sourceArticle: "057028789" }] }
).jobs.map((job) => job.name), ["CVI"]);
assert.match(readerSource, /NEVER a labor article/);


// Corolla alignment page (synthetic): store ZIP+4 32548-4025 is 9 digits when
// the dash is dropped (3.2 hrs), and the store phone is dot-formatted.
const corolla = fs.readFileSync(path.join(root, "fixtures/corolla-alignment.txt"), "utf8");
assert.match(corolla, /Alex Sample/);
assert.match(corolla, /32548-4025 - 850\.243\.8900/);
const corollaPhone = logic.parseWorkOrderText(corolla);
assert.strictEqual(corollaPhone.vehicle, "2010 Toyota Corolla Base");
assert.deepStrictEqual(corollaPhone.jobs.map((job) => [job.name, logic.formatHours(job.tenths), job.sourceArticle]), [
  ["Alignment recheck", "0.8", "087022837"]
]);
assert.ok(corollaPhone.readText.includes("32548-4025"));
// Description row missed by OCR, and a TIRES-looking line above the store ZIP.
const corollaNoTable = corolla.replace(/Description Article Number.*\n/, "").replace("INITIAL WORK ORDER", "TIRES");
assert.deepStrictEqual(logic.parseWorkOrderText(corollaNoTable).jobs.map((job) => job.tenths), [8]);
// Bare ZIP digits inside the table, under a TIRES line.
const corollaBareZip = corolla.replace("ALIGNMENTS 0.00", "TIRES\n325484025\nALIGNMENTS 0.00");
assert.deepStrictEqual(logic.parseWorkOrderText(corollaBareZip).jobs.map((job) => job.tenths), [8]);
// The 4.0 result replayed as Gemini output, sections and old-style jobs.
const corollaGoogle = logic.visionToParsed({
  vehicle: "2010 Toyota Corolla Base",
  pageInfo: { page: 1, pages: 2 },
  sections: [
    { header: "Tires", lines: [{ text: "TEST STORE SAMPLE - SAMPLE BEACH, FL. 32548-4025 - 850.243.8900", article: "325484025" }] },
    { header: "ALIGNMENTS", lines: [{ text: "LIFETIME WHEEL ALIGNMENT RECHECK", article: "087022837", id: "35" }] },
    { header: "OE: P195/65R15", lines: [{ text: "PSI 30", article: "" }, { text: "Torque 76", article: "" }] }
  ]
});
assert.deepStrictEqual(corollaGoogle.jobs.map((job) => [job.name, job.tenths]), [["Alignment recheck", 8]]);
const corollaOldShape = logic.visionToParsed({ jobs: [
  { name: "Tires", hours: 3.2, frh: 3.2, article: "325484025" },
  { name: "Alignment recheck", hours: 0.8, article: "087022837" }
] });
assert.deepStrictEqual(corollaOldShape.jobs.map((job) => [job.name, job.tenths]), [["Alignment recheck", 8]]);
[[corollaGoogle, corollaPhone], [corollaPhone, corollaGoogle], [corollaOldShape, corollaPhone], [null, corollaPhone]].forEach((pair) => {
  const draft = logic.ticketDraftFromReading(logic.mergeWorkOrders([logic.mergeReaderResults(pair[0], pair[1])]), "2026-12-07");
  assert.deepStrictEqual(draft.jobs.map((job) => [job.name, job.tenths]), [["Alignment recheck", 8]]);
  assert.strictEqual(draft.pageWarning, "");
});
// ZIP+4 and dotted phones are never articles.
assert.strictEqual(logic.repairArticleToken("32548-4025"), "");
assert.strictEqual(logic.articleKind("32548-4025").kind, "none");
assert.strictEqual(logic.articleKind("850.243.8900").kind, "none");
assert.strictEqual(logic.articleKind("087022837").kind, "nine");
assert.strictEqual(logic.isLaborArticle("325484025"), false);
assert.strictEqual(logic.isLaborArticle("187042455"), true);
assert.strictEqual(logic.isLaborArticle("087022837"), true);
assert.strictEqual(logic.isLaborArticle("007022837"), false);
// F-150 case again, with a dot-format store phone and a ZIP+4.
const f150Dots = f150.replace("322 435 8900", "850.243.8900").replace("Sample Beach, ZZ 00000", "Sample Beach, ZZ 32548-4025");
assert.deepStrictEqual(logic.parseWorkOrderText(f150Dots).jobs.map((job) => [job.name, job.tenths]), [["CVI", 5]]);
assert.deepStrictEqual(logic.parseWorkOrderText(f150Dots.replace(/Description Article Number.*\n/, "")).jobs.map((job) => [job.name, job.tenths]), [["CVI", 5]]);
// Update flow: the service worker checks for a new copy on open, on return to
// the app, and every few minutes, bypassing the HTTP cache.
assert.match(swRegister, /updateViaCache: "none"/);
assert.match(swRegister, /registration\.update\(\)/);
assert.match(swRegister, /visibilitychange/);
assert.match(swRegister, /pageshow/);
assert.match(readerSource, /gemini-3\.1-pro-preview/);
assert.match(readerSource, /gemini-3\.5-flash-lite/);
assert.match(readerSource, /VERIFIED EXAMPLES/);


// Hours typed by hand.
[[".8", 8], ["0.8", 8], [",8", 8], ["0,8", 8], ["1", 10], ["8", 80], ["1.2", 12], ["8.", 80], [" 0.5 ", 5], [".25", 3], ["12", 120]].forEach((pair) => {
  assert.strictEqual(logic.parseHoursInput(pair[0]), pair[1], "hours " + pair[0]);
  assert.strictEqual(logic.parseLaborHours(pair[0]), pair[1], "labor " + pair[0]);
});
["", "abc", ".", ",", "1.2.3", "-1", "123"].forEach((bad) => {
  assert.strictEqual(logic.parseHoursInput(bad), null, "bad " + bad);
});
assert.strictEqual(logic.formatHours(logic.parseHoursInput(".8")), "0.8");
assert.doesNotMatch(app, /class: "job-hours-input",\s*type: "number"/);
assert.doesNotMatch(app, /pattern:/);
// No automatic page prompt.
assert.doesNotMatch(app, /state\.addAnother = true/);
assert.match(app, /class: "button-small add-page-button"/);

// F-150 XL national-account layout (synthetic): the CVI header carries
// "W/ TIRE ROTATION" (its line is a no-charge 007001119), then a full
// synthetic non-dexos oil change. Names keep the qualifier; hours are 0.5 + 0.3.
const cviRotation = fs.readFileSync(path.join(root, "fixtures/f150-cvi-tire-rotation.txt"), "utf8");
const cviRotationPhone = logic.parseWorkOrderText(cviRotation);
assert.deepStrictEqual(cviRotationPhone.jobs.map((job) => [job.name, logic.formatHours(job.tenths), job.sourceArticle]), [
  ["CVI w/ tire rotation", "0.5", "057028789"],
  ["Full synthetic oil change", "0.3", "037003355"]
]);
assert.strictEqual(cviRotationPhone.jobs.reduce((sum, job) => sum + job.tenths, 0), 8);
const cviRotationGoogle = logic.visionToParsed({
  vehicle: "2024 Ford F-150 XL",
  sections: [
    { header: "COMPLETE VEHICLE INSPECTION W/ TIRE ROTATION", lines: [
      { text: "TIRE ROTATION - NO CHARGE", article: "007001119", id: "35" },
      { text: "VEHICLE INSPECTION", article: "057028789", id: "35" }
    ] },
    { header: "FULL SYNTHETIC (NON-DEXOS) OIL CHANGE", lines: [
      { text: "OIL FILTER", article: "7014635", id: "35" },
      { text: "5W-30 FULL SYN UP TO 5 QTS", article: "7034628", id: "35" },
      { text: "ADDITIONAL OIL REQUIRED", article: "7034629", id: "35" },
      { text: "PREMIUM OIL CHANGE LABOR", article: "037003355", id: "35" }
    ] }
  ]
});
assert.deepStrictEqual(cviRotationGoogle.jobs.map((job) => [job.name, logic.formatHours(job.tenths)]), [
  ["CVI w/ tire rotation", "0.5"],
  ["Full synthetic oil change", "0.3"]
]);
[[cviRotationGoogle, cviRotationPhone], [cviRotationPhone, cviRotationGoogle]].forEach((pair) => {
  const draft = logic.ticketDraftFromReading(logic.mergeWorkOrders([logic.mergeReaderResults(pair[0], pair[1])]), "2026-12-08");
  assert.deepStrictEqual(draft.jobs.map((job) => [job.name, job.tenths]), [
    ["CVI w/ tire rotation", 5],
    ["Full synthetic oil change", 3]
  ]);
});
// Old Google shape (jobs instead of sections) keeps the qualifier too.
assert.deepStrictEqual(logic.visionToParsed({ jobs: [
  { name: "COMPLETE VEHICLE INSPECTION W/ TIRE ROTATION", article: "057028789" },
  { name: "FULL SYNTHETIC (NON-DEXOS) OIL CHANGE", article: "037003355" }
] }).jobs.map((job) => [job.name, job.tenths]), [["CVI w/ tire rotation", 5], ["Full synthetic oil change", 3]]);
// A plain CVI header stays "CVI", and rotation headers keep their own names.
assert.strictEqual(logic.visionToParsed({ sections: [
  { header: "COMPLETE VEHICLE INSPECTION", lines: [{ text: "VEHICLE INSPECTION", article: "057028789" }] }
] }).jobs[0].name, "CVI");
assert.strictEqual(logic.visionToParsed({ sections: [
  { header: "TIRE ROTATION W/ LIFETIME BALANCE RECHECK", lines: [{ text: "LIFETIME BALANCE RECHECK LABOR", article: "057072354" }] }
] }).jobs[0].name, "Tire rotation w/ lifetime balance recheck");
// A plain OIL CHANGE header with a synthetic oil part line stays "Oil change".
assert.strictEqual(logic.parseWorkOrderText("OIL CHANGE\n0W-20 FULL SYNTHETIC OIL 5 QT\n037003355").jobs[0].name, "Oil change");

// Edit name on a job card: full-width row, 16px+ text, iPhone contact autofill off,
// Save and Cancel, Enter saves.
assert.match(app, /class: "name-edit-panel"/);
assert.match(app, /name: "wol-job-title"/);
assert.match(app, /autocomplete: "off",\s*autocorrect: "off",\s*autocapitalize: "words"/);
assert.match(app, /text: "Save"/);
assert.match(app, /class: "button-small name-edit-cancel", text: "Cancel"/);
assert.doesNotMatch(app, /input\.addEventListener\("blur", \(\) => commit\(\)\);\s*\}\s*async function deleteTicket/);
assert.match(styles, /\.name-edit-panel \.name-editor \{[\s\S]*?font-size: 17px/);
assert.match(styles, /\.name-edit-panel \{[\s\S]*?grid-column: 1 \/ -1/);


// Home tracker: Daily -> Weekly -> Countdown. Today's hours use each ticket's date.
const trackerNow = new Date("2026-12-08T18:00:00Z");
const trackerTickets = [
  { date: "2026-12-08", jobs: [{ tenths: 5 }], completedAt: "2026-12-08T20:00:00Z" },
  { date: "2026-12-08", jobs: [{ tenths: 3 }], rtiAt: "2026-12-09T02:00:00Z" },
  { date: "2026-12-08", jobs: [{ tenths: 4 }] },
  { date: "2026-12-08", jobs: [{ tenths: 2 }], pausedAt: "2026-12-08T15:00:00Z" },
  { date: "2026-12-07", jobs: [{ tenths: 9 }], completedAt: "2026-12-08T15:00:00Z" }
];
assert.deepStrictEqual(logic.dayHours(trackerTickets, trackerNow), { date: "2026-12-08", flaggedTenths: 8, openTenths: 4 });
assert.deepStrictEqual(logic.dayHours([], trackerNow), { date: "2026-12-08", flaggedTenths: 0, openTenths: 0 });
assert.strictEqual(logic.dailyGoalHours(40), 8);
assert.strictEqual(logic.dailyGoalHours(35), 7);
assert.strictEqual(logic.dailyGoalHours(0), 8);
assert.deepStrictEqual(logic.weekHours(trackerTickets, trackerNow).paidTenths, 17);
assert.match(app, /const GOAL_VIEWS = \["daily", "weekly", "countdown"\]/);
assert.match(app, /GOAL_VIEWS\[\(GOAL_VIEWS\.indexOf\(goalView\) \+ 1\) % GOAL_VIEWS\.length\]/);
assert.match(app, /"Flagged today"/);
assert.match(app, /"Flagged this week"/);
assert.match(app, /class: "week-goal-dots"/);
assert.match(app, /Tap to " \+ nextLabel/);
assert.match(styles, /\.week-goal\[data-goal-view="daily"\] \.week-goal-daily/);
assert.match(styles, /\.week-goal-face \{\s*grid-area: 1 \/ 1;\s*transition: opacity 220ms ease;/);

// Tracker amounts: daily "5.4 / 8 hrs", weekly "5.4 / 40 hrs". Whole goals drop ".0".
assert.strictEqual(logic.formatGoalNumber(8), "8");
assert.strictEqual(logic.formatGoalNumber(40), "40");
assert.strictEqual(logic.formatGoalNumber(logic.dailyGoalHours(35)), "7");
assert.strictEqual(logic.formatGoalNumber(logic.dailyGoalHours(42.5)), "8.5");
assert.match(app, /Logic\.formatHours\(day\.flaggedTenths\) \+ " \/ " \+ Logic\.formatGoalNumber\(day\.goalHours\) \+ " hrs"/);
assert.match(app, /paid \+ " \/ " \+ Logic\.formatGoalNumber\(model\.goal\) \+ " hrs"/);
assert.match(styles, /\.week-goal \.week-goal-amount \{ white-space: nowrap; \}/);

// Past weeks: Home keeps the current pay week; earlier credited weeks go under Past weeks.
assert.strictEqual(logic.currentPayWeekSunday(new Date("2026-12-08T18:00:00Z")), "2026-12-06");
assert.strictEqual(logic.payWeekRangeShort("2026-11-29"), "Nov 30 \u2013 Dec 5");
assert.strictEqual(logic.payWeekRangeShort("2026-11-22"), "Nov 23 \u2013 28");
const pastTickets = [
  { id: "p1", date: "2026-12-08", vehicle: "A", completedAt: "2026-12-08T20:00:00Z", jobs: [{ tenths: 8 }] },
  { id: "p2", date: "2026-12-01", vehicle: "B", completedAt: "2026-12-02T20:00:00Z", jobs: [{ tenths: 67 }] },
  { id: "p3", date: "2026-12-04", vehicle: "C", rtiAt: "2026-12-04T20:00:00Z", jobs: [{ tenths: 12 }] },
  { id: "p4", date: "2026-11-24", vehicle: "D", completedAt: "2026-11-25T20:00:00Z", jobs: [{ tenths: 30 }] }
];
assert.deepStrictEqual(logic.paidWeeks(pastTickets).map((week) => [week.sunday, week.paidTenths, week.completedTenths, week.rtiTenths]), [
  ["2026-12-06", 8, 8, 0],
  ["2026-11-29", 79, 67, 12],
  ["2026-11-22", 30, 30, 0]
]);
assert.match(app, /const isCurrent = \(week\) => !currentSunday \|\| week\.sunday >= currentSunday/);
assert.match(app, /const isPast = \(week\) => Boolean\(currentSunday\) && week\.sunday < currentSunday/);
assert.match(app, /class: "past-weeks-title", text: "Past weeks"/);
assert.doesNotMatch(app, /href: "#weeks"/);

// 0.85 timestamps (synthetic). Chicago time; date only when not the ticket's date.
assert.strictEqual(logic.formatStamp("2026-12-17T15:05:00Z", "2026-12-17"), "9:05 AM");
assert.strictEqual(logic.formatStamp("2026-12-17T17:20:00Z", "2026-12-17"), "11:20 AM");
assert.strictEqual(logic.formatStamp("2026-12-17T18:00:00Z", "2026-12-17"), "12:00 PM");
assert.strictEqual(logic.formatStamp("2026-12-17T06:00:00Z", "2026-12-17"), "12:00 AM");
assert.strictEqual(logic.formatStamp("2026-12-10T16:00:00Z", "2026-12-09"), "Dec 10, 10:00 AM");
assert.strictEqual(logic.formatStamp("2026-12-18T03:30:00Z", "2026-12-17"), "9:30 PM");
assert.strictEqual(logic.formatStamp("2026-12-18T07:30:00Z", "2026-12-17"), "Dec 18, 1:30 AM");
assert.strictEqual(logic.formatStamp(null, "2026-12-17"), "");
assert.strictEqual(logic.formatStamp("not a time", "2026-12-17"), "");
const stampOpen = { date: "2026-12-17", createdAt: "2026-12-17T14:30:00Z", jobs: [] };
const stampClosed = { date: "2026-12-17", createdAt: "2026-12-17T15:05:00Z", completedAt: "2026-12-17T17:20:00Z", jobs: [] };
const stampRti = { date: "2026-12-09", createdAt: "2026-12-09T15:00:00Z", rtiAt: "2026-12-10T16:00:00Z", jobs: [] };
const stampOld = { date: "2026-12-11", completedAt: "2026-12-11T18:00:00Z", jobs: [] };
const stampNothing = { date: "2026-12-11", jobs: [] };
assert.strictEqual(logic.ticketTimeLine(stampOpen), "Started 8:30 AM");
assert.strictEqual(logic.ticketTimeLine(stampClosed), "Started 9:05 AM \u00b7 Closed 11:20 AM");
assert.strictEqual(logic.ticketTimeLine(stampRti), "Started 9:00 AM \u00b7 Closed Dec 10, 10:00 AM");
assert.strictEqual(logic.ticketTimeLine(stampOld), "Closed 12:00 PM");
assert.strictEqual(logic.ticketTimeLine(stampNothing), "");
assert.strictEqual(logic.ticketTimeLine({ date: "2026-12-11", completedAt: "2026-12-11T18:00:00Z", rtiAt: null, pausedAt: "x", jobs: [] }), "Closed 12:00 PM");
assert.strictEqual(logic.jobCheckTime({ checked: true, checkedAt: "2026-12-17T16:42:00Z" }, "2026-12-17"), "10:42 AM");
assert.strictEqual(logic.jobCheckTime({ checked: false, checkedAt: "2026-12-17T16:42:00Z" }, "2026-12-17"), "");
assert.strictEqual(logic.jobCheckTime({ checked: true, checkedAt: null }, "2026-12-17"), "");
// Closed cards: close time newest first; no time after, by ticket date.
const closedA = { id: "a", date: "2026-12-08", completedAt: "2026-12-08T19:00:00Z" };
const closedB = { id: "b", date: "2026-12-10", completedAt: "2026-12-10T20:15:00Z" };
const closedC = { id: "c", date: "2026-12-11", rtiAt: "2026-12-11T18:00:00Z" };
const closedD = { id: "d", date: "2026-12-12" };
const closedE = { id: "e", date: "2026-12-09" };
assert.deepStrictEqual(logic.sortClosedTickets([closedA, closedD, closedB, closedE, closedC]).map((t) => t.id), ["c", "b", "a", "d", "e"]);
// Open tickets: newest ticket date, then created time.
assert.deepStrictEqual(logic.openTickets([
  { id: "o1", date: "2026-12-16", createdAt: "2026-12-16T15:00:00Z", vehicle: "A", jobs: [] },
  { id: "o2", date: "2026-12-17", createdAt: "2026-12-17T16:00:00Z", vehicle: "B", jobs: [] },
  { id: "o3", date: "2026-12-17", createdAt: "2026-12-17T14:00:00Z", vehicle: "C", jobs: [] }
]).map((t) => t.id), ["o3", "o2", "o1"]);
assert.match(app, /created_at/);
assert.match(app, /class: "ticket-times"/);
assert.match(app, /class: "job-time"/);
assert.match(app, /Logic\.sortClosedTickets\(week\.tickets\)/);

console.log("All logic tests passed");

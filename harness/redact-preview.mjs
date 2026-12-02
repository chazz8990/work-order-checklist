// Draws a synthetic degraded sleeve photo (fake data) and checks the blackout.
import { createRequire } from "module";
import { pathToFileURL } from "url";

const require = createRequire("/tmp/ocr/node_modules/playwright/package.json");
const { chromium } = require("playwright");

const base = process.argv[2];
if (!base) {
  console.error("Usage: node harness/redact-preview.mjs http://127.0.0.1:PORT");
  process.exit(1);
}

const browser = await chromium.launch({
  executablePath: "/opt/google/chrome/chrome",
  args: ["--no-sandbox", "--disable-dev-shm-usage"]
});
const page = await browser.newPage({ viewport: { width: 420, height: 900 }, deviceScaleFactor: 2 });
await page.addInitScript(() => { window.WORK_ORDER_MANUAL_START = true; });
await page.goto(base + "/index.html", { waitUntil: "domcontentloaded" });
const result = await page.evaluate(async () => {
  const word = (text, x0, y0, x1, y1) => ({ text, x0, y0, x1, y1 });
  const words = [
    word("Retail", 40, 70, 110, 90), word("Work", 120, 70, 180, 90), word("Order", 190, 70, 260, 90), word("#", 270, 70, 290, 90), word("998877", 310, 70, 400, 90),
    word("Emailed", 40, 110, 130, 130), word("to", 140, 110, 170, 130), word("alex.sample@example.com", 180, 110, 460, 130),
    word("Customer", 40, 180, 160, 200), word("Details", 170, 180, 260, 200),
    word("ALEX", 40, 220, 110, 240), word("SAMPLE", 120, 220, 220, 240),
    word("100", 40, 90, 90, 108), word("MAIN", 100, 90, 170, 108), word("STREET", 180, 90, 280, 108),
    word("100", 40, 260, 90, 280), word("MAIN", 100, 260, 170, 280), word("STREET", 180, 260, 280, 280),
    word("(555)", 40, 300, 110, 320), word("010-0199", 120, 300, 230, 320),
    word("Vehicle", 560, 160, 650, 180), word("Details", 660, 160, 760, 180),
    word("2022", 560, 210, 630, 230), word("TOYOTA", 640, 210, 750, 230), word("HIGHLANDER", 760, 210, 940, 230),
    word("HYBRID", 560, 250, 660, 270), word("PLATINUM", 670, 250, 800, 270),
    word("VIN", 560, 360, 610, 380), word("#", 620, 360, 640, 380), word("4T1BF1FK5CU123456", 660, 360, 940, 380),
    word("LIC", 560, 410, 610, 430), word("#", 620, 410, 640, 430), word("SAM123", 660, 410, 760, 430),
    word("MILEAGE", 560, 460, 680, 480), word("41200", 700, 460, 790, 480),
    word("Description", 40, 640, 180, 660), word("Article", 560, 640, 660, 660), word("Number", 670, 640, 780, 660), word("Labor", 860, 640, 940, 660),
    word("LIFETIME", 40, 700, 160, 720), word("WHEEL", 170, 700, 260, 720), word("ALIGNMENT", 270, 700, 410, 720), word("RECHECK", 420, 700, 540, 720),
    word("087022837", 620, 740, 760, 760), word("0.8", 880, 740, 930, 760)
  ];
  const width = 1000;
  const height = 1400;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#f4f1ea";
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = "#222";
  ctx.lineWidth = 3;
  ctx.strokeRect(18, 18, width - 36, height - 36);
  ctx.fillStyle = "#111";
  ctx.font = "bold 28px sans-serif";
  ctx.fillText("FIRESTONE", 40, 55);
  const paint = (item) => {
    ctx.font = "22px sans-serif";
    ctx.fillStyle = "#1a1a1a";
    ctx.fillText(item.text, item.x0, item.y1 - 2);
  };
  words.forEach(paint);
  ctx.fillStyle = "rgba(20,20,20,0.85)";
  ctx.fillRect(780, 0, 220, 70);
  const glare = ctx.createLinearGradient(0, 0, width, height);
  glare.addColorStop(0, "rgba(255,255,255,0)");
  glare.addColorStop(0.45, "rgba(255,255,255,0.28)");
  glare.addColorStop(0.55, "rgba(255,255,255,0)");
  ctx.fillStyle = glare;
  ctx.fillRect(0, 0, width, height);
  const image = ctx.getImageData(0, 0, width, height);
  for (let i = 0; i < image.data.length; i += 16) {
    const n = ((i * 17) % 11) - 5;
    image.data[i] = Math.max(0, Math.min(255, image.data[i] + n));
    image.data[i + 1] = Math.max(0, Math.min(255, image.data[i + 1] + n));
    image.data[i + 2] = Math.max(0, Math.min(255, image.data[i + 2] + n));
  }
  ctx.putImageData(image, 0, 0);
  const boxes = window.ChecklistLogic.redactionBoxes(words, width, height);
  const burned = document.createElement("canvas");
  burned.width = width;
  burned.height = height;
  const burn = burned.getContext("2d");
  burn.drawImage(canvas, 0, 0);
  burn.fillStyle = "#000";
  boxes.forEach((box) => burn.fillRect(box.x, box.y, box.w, box.h));
  function pixel(context, x, y) {
    const data = context.getImageData(x, y, 1, 1).data;
    return [data[0], data[1], data[2]];
  }
  function black(rgb) { return rgb[0] === 0 && rgb[1] === 0 && rgb[2] === 0; }
  const checks = {
    customer: black(pixel(burn, 150, 230)),
    email: black(pixel(burn, 200, 120)),
    shop: black(pixel(burn, 150, 100)),
    vin: black(pixel(burn, 800, 370)),
    lic: black(pixel(burn, 700, 420)),
    mileage: black(pixel(burn, 740, 470)),
    vehicleKept: !black(pixel(burn, 700, 220)),
    jobKept: !black(pixel(burn, 300, 710))
  };
  window.WorkOrderApp.start({
    onAuthChange(cb) {
      cb("SIGNED_IN", { user: { id: "preview" }, access_token: "preview" });
    },
    subscribe() {},
    listTickets() { return Promise.resolve([]); }
  });
  window.WorkOrderApp.showRedactionPreview(canvas.toDataURL("image/jpeg", 0.85), width, height, words);
  return checks;
});
await page.waitForSelector(".redact-box");
await page.waitForTimeout(200);
const shot = "/opt/cursor/artifacts/redaction-preview.png";
await page.screenshot({ path: shot });
await browser.close();
const failed = Object.entries(result).filter((entry) => !entry[1]).map((entry) => entry[0]);
if (failed.length) {
  console.error("Redaction missed: " + failed.join(", "));
  process.exit(1);
}
console.log("redaction preview ok " + shot);

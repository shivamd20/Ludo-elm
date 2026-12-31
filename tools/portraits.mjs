// Usage: npm run dev, then: node tools/portraits.mjs   (needs Playwright with Chromium)
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";

const { chromium } = createRequire(import.meta.url)("playwright");
const base = process.env.BASE ?? "http://localhost:5173";
const out = new URL("../public/", import.meta.url);
for (const dir of ["family", "treasure"]) mkdirSync(new URL(dir, out), { recursive: true });

const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"] });
const save = (name, dataUrl) => writeFileSync(new URL(`${name}.webp`, out), Buffer.from(dataUrl.split(",")[1], "base64"));

const page = await browser.newPage();
await page.goto(`${base}/tools/portraits.html`);
await page.waitForFunction(() => window.pictures, null, { timeout: 60_000 });
for (const [name, data] of Object.entries(await page.evaluate(() => window.pictures))) save(name, data);

for (const hall of ["diya", "chandni", "basant"]) {
  const stage = await browser.newPage({ viewport: { width: 384, height: 384 } });
  await stage.goto(`${base}/tools/stage.html?showcase&top=120&bottom=10&hall=${hall}`);
  await stage.waitForSelector("ludo-board.ready", { timeout: 60_000 });
  await stage.waitForTimeout(700);
  const png = (await stage.screenshot()).toString("base64");
  const webp = await stage.evaluate(async (data) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = c.height = 384;
    c.getContext("2d").drawImage(img, 0, 0);
    return c.toDataURL("image/webp", 0.85);
  }, png);
  save(`treasure/hall-${hall}`, webp);
}
await browser.close();

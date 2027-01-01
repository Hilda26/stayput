// The whole app in a real browser, as somebody with no wallet would use it:
// set up, borrow, try to get the locked tokens out, repay. Every step is a real
// testnet transaction, and it takes a few minutes.
//
//   npm run judge-path                          against the live site
//   SITE=http://127.0.0.1:5173 npm run judge-path
//
// Screenshots of each step are left in e2e/shots/.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const SITE = process.env.SITE ?? "https://stayput-alpha.vercel.app";
const CHROME = process.env.CHROME_PATH ?? {
  win32: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  darwin: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
}[process.platform] ?? "/usr/bin/google-chrome";

const shots = fileURLToPath(new URL("./shots/", import.meta.url));
mkdirSync(shots, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  // Software 3D for machines without a graphics card. The only site opened is ours.
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", ...(process.env.CI ? ["--no-sandbox"] : [])],
  defaultViewport: { width: 1280, height: 800 },
  protocolTimeout: 300_000,
});
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));

const LONG = { timeout: 240_000, polling: 500 };
const started = Date.now();
const passed = async (what) => {
  console.log(`ok  ${what}  (${Math.round((Date.now() - started) / 1000)}s)`);
  await page.screenshot({ path: `${shots}${what.replaceAll(" ", "-")}.png` });
};
const text = (selector) => page.$eval(selector, (e) => e.textContent);
const shows = (words) => page.waitForFunction((w) => document.querySelector("main").innerText.includes(w), LONG, words);
const button = (label, nth = 0) => page.waitForFunction((l, n) => [...document.querySelectorAll("button")]
  .filter((b) => b.textContent.trim().startsWith(l))[n], LONG, label, nth);

/** Presses a button, waits for the app to finish, and returns what it said. */
async function press(label, nth = 0) {
  await (await button(label, nth)).evaluate((b) => b.click());
  await page.waitForFunction(() => document.body.classList.contains("busy"), { timeout: 10_000 });
  await page.waitForFunction(() => !document.body.classList.contains("busy"), LONG);
  return text("#toast");
}
const go = (screen) => page.evaluate((s) => { location.hash = s; }, screen);

try {
  await page.goto(SITE, { waitUntil: "networkidle0", timeout: 120_000 });
  await (await button("No wallet?")).evaluate((b) => b.click());
  await page.waitForFunction(() => {
    const toast = document.querySelector("#toast");
    return toast.className.includes("bad") || toast.textContent.includes("ready to borrow");
  }, LONG);
  assert.match(await text("#toast"), /ready to borrow/);
  await passed("test wallet set up");

  await go("borrow");
  await button("Take").catch(async () => {
    // Nothing on offer: put some up from the visitor's own wallet.
    await press("Put test money on offer");
  });
  await press("Take");
  await shows("Your tokens are locked");
  await passed("loan taken and tokens locked");

  await go("break");
  for (const [i, attack] of ["allowance", "burn", "over-withdraw", "borrow twice"].entries()) {
    await press("Try it", i);
    await page.waitForFunction((n) => document.querySelectorAll("main .outcome.refused").length >= n, LONG, i + 1);
    await passed(`${attack} refused`);
  }

  await go("loans");
  // Repaying takes a little more than the loan paid out.
  await press("Get 100 test USDC");
  await press("Repay");
  await shows("repaid");
  await passed("loan repaid");

  assert.deepEqual(errors, []);
  console.log("\nThe judge path works on", SITE);
} catch (error) {
  await page.screenshot({ path: `${shots}failed.png` }).catch(() => {});
  console.error("\nFAILED:", error.message, "| the app said:", await text("#toast").catch(() => "nothing"));
  process.exitCode = 1;
} finally {
  await browser.close();
}

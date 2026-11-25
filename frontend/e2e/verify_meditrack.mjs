import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "../..");
const FIXTURES_DIR = path.join(REPO_ROOT, "backend", "tests", "fixtures");
const FRONTEND_URL = process.env.E2E_FRONTEND_URL ?? "http://localhost:3000";
const SCREENSHOT_DIR = process.env.E2E_SCREENSHOT_DIR ?? "";

async function maybeShot(page, filename, fullPage = false) {
  if (!SCREENSHOT_DIR) return;
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, filename), fullPage });
}

function resolveChromiumExecutable() {
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    return process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  }

  const msPlaywrightDir = path.join(os.homedir(), "Library", "Caches", "ms-playwright");
  if (fs.existsSync(msPlaywrightDir)) {
    const entries = fs.readdirSync(msPlaywrightDir).sort().reverse();
    for (const entry of entries) {
      if (entry.startsWith("chromium_headless_shell-")) {
        const candidate = path.join(
          msPlaywrightDir,
          entry,
          "chrome-headless-shell-mac-arm64",
          "chrome-headless-shell"
        );
        if (fs.existsSync(candidate)) return candidate;
      }
      if (entry.startsWith("chromium-")) {
        const candidate = path.join(
          msPlaywrightDir,
          entry,
          "chrome-mac-arm64",
          "Google Chrome for Testing.app",
          "Contents",
          "MacOS",
          "Google Chrome for Testing"
        );
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  }

  const systemChrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  if (fs.existsSync(systemChrome)) return systemChrome;
  return undefined;
}

async function uploadFixture(page, filename, expectedDate, expectedLab, options = {}) {
  const { expectInferredDate = false } = options;
  const filePath = path.join(FIXTURES_DIR, filename);
  assert.ok(fs.existsSync(filePath), `Fixture missing: ${filePath}`);

  await page.getByRole("tab", { name: "Upload Report" }).click();
  await page.locator("#report-file-input").setInputFiles(filePath);

  const analyzeBtn = page.getByRole("button", { name: "Analyze Lab Report" });
  const consentCheckbox = page.locator("#cloud-consent-checkbox");

  // Consent checkbox must be explicitly checked before uploading.
  if (!(await consentCheckbox.isChecked())) {
    assert.equal(await analyzeBtn.isDisabled(), true, "Upload should stay disabled before consent");
    await consentCheckbox.check();
  }
  assert.equal(await analyzeBtn.isDisabled(), false, "Upload should enable after consent");

  await analyzeBtn.click();

  // Wait for automatic transition to Report Breakdown for the uploaded lab.
  await page.getByRole("heading", { name: expectedLab }).waitFor({ timeout: 15000 });
  const bodyText = await page.locator("main").innerText();
  assert.ok(
    bodyText.includes(`Report Date: ${expectedDate}`),
    `Expected normalized date ${expectedDate} for ${filename}`
  );
  assert.ok(
    bodyText.includes("Educational Disclaimer:"),
    `Expected persistent educational disclaimer for ${filename}`
  );

  if (expectInferredDate) {
    assert.ok(
      bodyText.includes("Inferred Date"),
      `Expected Inferred Date badge for ${filename}`
    );
  }
  assert.ok(
    bodyText.includes("Analyzed via "),
    `Expected provider badge for ${filename}`
  );
}

async function main() {
  const executablePath = resolveChromiumExecutable();
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
  });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    acceptDownloads: true,
  });
  const page = await context.newPage();

  const consoleErrors = [];
  const pageErrors = [];
  const failedResponses = [];

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      consoleErrors.push(msg.text());
    }
  });
  page.on("pageerror", (err) => {
    pageErrors.push(err.message);
  });
  page.on("response", (res) => {
    if (res.status() >= 400) {
      failedResponses.push(`${res.status()} ${res.url()}`);
    }
  });

  try {
    await page.goto(FRONTEND_URL, { waitUntil: "networkidle" });
    await page.locator("header").getByText("MediTrack").waitFor({ timeout: 10000 });
    await page.getByRole("heading", { level: 1 }).waitFor({ timeout: 10000 });
    await maybeShot(page, "01-upload-hero.png", true);

    // Verify Tailwind CSS v4 compiled and applied styling (MT badge has teal-700 background).
    const brandBg = await page
      .locator("header div")
      .filter({ hasText: /^MT$/ })
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.ok(
      brandBg && brandBg !== "rgba(0, 0, 0, 0)" && brandBg !== "transparent",
      `Expected compiled Tailwind background on MT badge, got ${brandBg}`
    );

    // Verify interactive 3D BloodStream Hero, state preset pills, 4-stage pipeline & HUD toggle
    const heroBox = await page.locator('[data-testid="blood-stream-3d"]').boundingBox();
    assert.ok(
      heroBox && heroBox.width >= 1000 && heroBox.height >= 300,
      "Expected 3D BloodStream hero dimensions"
    );
    const canvasBox = await page.locator('[data-testid="blood-stream-canvas"]').boundingBox();
    assert.ok(
      canvasBox && canvasBox.width >= 1000 && canvasBox.height >= 300,
      "Expected BloodStream3D canvas/fallback bounds"
    );
    for (const preset of [
      "Immune Response (High WBC)",
      "Lipid Surge (High LDL/TG)",
      "Anemia (Low Hb)",
      "Normal Flow",
    ]) {
      const btn = page.getByRole("button", { name: preset });
      await btn.click();
      assert.equal(await btn.getAttribute("aria-pressed"), "true");
    }
    const streamToggle = page.locator("#stream-toggle-button");
    assert.match(await streamToggle.innerText(), /Stream: Live/);
    await streamToggle.focus();
    const hudTooltipText = await page.locator("#stream-hud-tooltip").innerText();
    assert.ok(hudTooltipText.includes("3D Hemodynamic Studio Stream"));
    await streamToggle.click();
    assert.match(await streamToggle.innerText(), /Stream: Paused/);
    await streamToggle.click();
    assert.match(await streamToggle.innerText(), /Stream: Live/);

    // Upload Report 1 (15-11-2025 -> 2025-11-15, abnormal Hb/VitD/HbA1c + doctor questions)
    await uploadFixture(
      page,
      "report_1_nov2025.pdf",
      "2025-11-15",
      "Fictional Lab A - Kaveri Synthetic Diagnostics"
    );
    const report1Text = await page.locator("main").innerText();
    assert.ok(report1Text.includes("Hemoglobin"));
    assert.ok(report1Text.includes("Vitamin D (25-OH)"));
    assert.ok(report1Text.includes("HbA1c"));
    assert.ok(report1Text.includes("Attention Needed"));
    assert.match(report1Text, /Questions for Your Doctor/i);
    assert.ok(report1Text.includes("What factors could explain"));
    assert.match(report1Text, /Cross-Marker Pattern Summary/i);
    // Unified Linear table: flagged biomarkers appear sorted above routine NORMAL readings
    const tableText = await page.locator("table").innerText();
    assert.ok(tableText.includes("Hemoglobin"));
    assert.ok(tableText.includes("Total Cholesterol"));
    assert.ok(
      tableText.indexOf("Hemoglobin") < tableText.indexOf("Total Cholesterol"),
      "Expected flagged Hemoglobin row before NORMAL Total Cholesterol row"
    );
    await maybeShot(page, "02-report-breakdown.png", true);

    // Verify Print Doctor Brief handler, ABDM FHIR R4 download, and Organ Panel toggle
    await page.evaluate(() => {
      window.__meditrackPrinted = false;
      window.print = () => {
        window.__meditrackPrinted = true;
      };
    });
    await page.getByRole("button", { name: "Print / Save Doctor Brief" }).click();
    assert.equal(await page.evaluate(() => window.__meditrackPrinted), true);

    const [fhirResponse, fhirDownload] = await Promise.all([
      page.waitForResponse((res) => res.url().includes("/fhir") && res.request().method() === "GET"),
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export FHIR R4" }).click(),
    ]);
    assert.equal(fhirResponse.status(), 200);
    assert.match(fhirDownload.suggestedFilename(), /^meditrack_fhir_2025-11-15\.json$/);
    const fhirJson = await fhirResponse.json();
    assert.equal(fhirJson.resourceType, "Bundle");
    assert.ok(Array.isArray(fhirJson.entry) && fhirJson.entry.length >= 6);
    assert.ok(!JSON.stringify(fhirJson).includes("Rahul Sharma"));

    await page.getByRole("button", { name: "By Severity" }).click();
    await page.getByRole("button", { name: "Grouped by Organ Panel" }).click();
    const panelText = await page.locator("main").innerText();
    assert.match(panelText, /Complete Blood Count \(CBC\)/i);
    assert.match(panelText, /Vitamins & Hormones/i);

    // With only Report 1 uploaded (1 reading per biomarker), Trend Tracker must show single-point gauge
    await page.getByRole("tab", { name: /Trend Tracker/i }).click();
    await page.getByText("First-Report Reference Position Gauge").waitFor({ timeout: 10000 });
    await page.getByRole("tab", { name: /Report Breakdown/i }).click();

    // Upload Report 2 (15 May 2026 -> 2026-05-15, BORDERLINE ALT: 54 U/L + doctor questions)
    await uploadFixture(
      page,
      "report_2_may2026.pdf",
      "2026-05-15",
      "Fictional Lab B - Narmada Synthetic PathLabs"
    );
    const report2Text = await page.locator("main").innerText();
    assert.ok(report2Text.includes("BORDERLINE"), "Expected BORDERLINE badge on ALT: 54");
    assert.ok(report2Text.includes("54 U/L"), "Expected ALT 54 U/L reading");
    assert.match(report2Text, /Questions for Your Doctor/i);

    // Upload Report 3 (2026-11-15, all NORMAL readings)
    await uploadFixture(
      page,
      "report_3_nov2026.pdf",
      "2026-11-15",
      "Fictional Lab C - Deccan Synthetic Clinical Lab"
    );
    const report3Text = await page.locator("main").innerText();
    assert.ok(report3Text.includes("All (5)"));
    assert.ok(report3Text.includes("Normal (5)"));
    assert.ok(await page.locator("table tbody tr").count() >= 5);

    // Verify biomarker search filter narrows unified biomarker table and clears cleanly
    const searchInput = page.locator("#biomarker-search-input");
    await searchInput.fill("Cholesterol");
    const filteredText = await page.locator("table").innerText();
    assert.ok(filteredText.includes("Total Cholesterol"));
    assert.ok(!filteredText.includes("ALT (SGPT)"));
    await searchInput.fill("");

    // Upload Fixture 4 (report_3_scanned.jpg -> vision/crop path, date_inferred=true)
    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    await uploadFixture(
      page,
      "report_3_scanned.jpg",
      todayIso,
      "Synthetic Scan Diagnostics",
      { expectInferredDate: true }
    );
    const scanText = await page.locator("main").innerText();
    assert.ok(scanText.includes("BORDERLINE"));
    assert.match(scanText, /Questions for Your Doctor/i);

    // Switch back to Report 2 via selector to confirm persisted DB retrieval works
    const options = await page.locator("#report-selector option").allTextContents();
    assert.equal(options.length, 4, `Expected 4 reports in selector, got ${options.length}`);
    const report2Value = await page
      .locator("#report-selector option")
      .filter({ hasText: "Narmada Synthetic PathLabs" })
      .first()
      .getAttribute("value");
    assert.ok(report2Value, "Missing report 2 selector option");
    await page.locator("#report-selector").selectOption(report2Value);
    await page.getByRole("heading", { name: "Fictional Lab B - Narmada Synthetic PathLabs" }).waitFor({ timeout: 10000 });

    // Navigate to Trend Tracker and verify hemoglobin + vitamin_d chronological dates
    await page.getByRole("tab", { name: "Trend Tracker" }).click();
    const biomarkerSelect = page.locator("#trend-biomarker-select");
    await biomarkerSelect.waitFor({ timeout: 10000 });

    await biomarkerSelect.selectOption("hemoglobin");
    await page.locator(".recharts-wrapper svg").first().waitFor({ timeout: 10000 });
    const hbTrendText = await page.locator("main").innerText();
    for (const d of ["2025-11-15", "2026-05-15", "2026-11-15"]) {
      assert.ok(hbTrendText.includes(d), `Missing ${d} in hemoglobin trend view`);
    }
    const hbChartText = (await page.locator(".recharts-wrapper").first().textContent()) ?? "";
    for (const d of ["2025-11-15", "2026-05-15", "2026-11-15"]) {
      assert.ok(hbChartText.includes(d), `Missing ${d} on hemoglobin Recharts XAxis`);
    }
    await maybeShot(page, "03-trend-tracker.png", true);

    await biomarkerSelect.selectOption("vitamin_d");
    await page.getByRole("heading", { name: "Vitamin D (25-OH)" }).waitFor({ timeout: 10000 });
    await page.locator(".recharts-wrapper svg").first().waitFor({ timeout: 10000 });
    const vitDChartText = (await page.locator(".recharts-wrapper").first().textContent()) ?? "";
    for (const d of ["2025-11-15", "2026-05-15", "2026-11-15"]) {
      assert.ok(vitDChartText.includes(d), `Missing ${d} on vitamin_d Recharts XAxis`);
    }

    // Verify @media print hides .no-print controls cleanly
    await page.emulateMedia({ media: "print" });
    const noPrintVisible = await page.locator("header").evaluate((el) => getComputedStyle(el).display !== "none");
    assert.equal(noPrintVisible, false, "Expected header (.no-print) to be hidden in print media");
    await page.emulateMedia({ media: "screen" });

    // Verify jumping from Trend table back to Report Breakdown and deleting 1 report cleanly
    await page.getByRole("button", { name: "View Report" }).first().click();
    await page.locator("#report-selector").waitFor({ timeout: 10000 });

    // Verify zero horizontal overflow at desktop (1280x900) and mobile (390x844) across all 3 tabs
    const desktopOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    assert.equal(desktopOverflow, false, "Unexpected horizontal overflow at desktop viewport");

    await page.setViewportSize({ width: 390, height: 844 });
    const mobileBreakdownOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    assert.equal(mobileBreakdownOverflow, false, "Unexpected horizontal overflow on breakdown at 390px mobile viewport");
    await maybeShot(page, "04-mobile-breakdown.png", false);

    await page.getByRole("tab", { name: /Trend Tracker/i }).click();
    await page.waitForTimeout(150);
    const mobileTrendOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    assert.equal(mobileTrendOverflow, false, "Unexpected horizontal overflow on trend tracker at 390px mobile viewport");

    await page.getByRole("tab", { name: /Upload Report/i }).click();
    await page.waitForTimeout(150);
    const mobileUploadOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    assert.equal(mobileUploadOverflow, false, "Unexpected horizontal overflow on upload hero at 390px mobile viewport");
    await maybeShot(page, "05-mobile-upload.png", false);

    // Return to desktop breakdown for deletion check
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByRole("tab", { name: /Report Breakdown/i }).click();
    await page.locator("#report-selector").waitFor({ timeout: 10000 });
    await page.getByRole("button", { name: "Delete Report" }).click();
    await page.getByRole("button", { name: "Confirm Delete" }).click();
    await page.waitForFunction(
      () => document.querySelectorAll("#report-selector option").length === 3,
      { timeout: 10000 }
    );

    // Verify reduced-motion preference loads cleanly with zero errors
    const rmContext = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      reducedMotion: "reduce",
    });
    const rmPage = await rmContext.newPage();
    rmPage.on("pageerror", (err) => pageErrors.push(err.message));
    await rmPage.goto(FRONTEND_URL, { waitUntil: "networkidle" });
    await rmPage.locator('[data-testid="blood-stream-3d"]').waitFor({ timeout: 10000 });
    await rmContext.close();

    assert.deepEqual(pageErrors, [], `Uncaught page errors: ${pageErrors.join("; ")}`);
    assert.deepEqual(consoleErrors, [], `Browser console errors: ${consoleErrors.join("; ")}`);
    assert.deepEqual(failedResponses, [], `Failed HTTP responses: ${failedResponses.join("; ")}`);

    console.log("PLAYWRIGHT_E2E_PASSED: All 4 fixtures, breakdown assertions, print, mobile, reduced-motion, and trend charts verified.");
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("PLAYWRIGHT_E2E_FAILED:", err);
  process.exit(1);
});

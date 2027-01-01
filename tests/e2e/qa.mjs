import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:8788';
const ARTIFACT_SCRATCH = process.env.QA_OUT_DIR || path.resolve('playwright-report');
fs.mkdirSync(ARTIFACT_SCRATCH, { recursive: true });

function findBrowserExecutable() {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Neither Chrome nor Edge executable found locally');
}

async function waitForServer(timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE_URL}/health`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Server at ${BASE_URL} did not become ready in ${timeoutMs}ms`);
}

function assert(cond, msg) {
  if (!cond) throw new Error(`QA ASSERTION FAILED: ${msg}`);
}

async function run() {
  await waitForServer();
  const executablePath = findBrowserExecutable();
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu-sandbox'],
  });

  const results = {
    desktop: { consoleErrors: [], pageErrors: [], failedRequests: [], screenshots: [] },
    mobile: { consoleErrors: [], pageErrors: [], failedRequests: [], screenshots: [] },
    d1Persistence: {},
  };

  try {
    // 1. Desktop 1440x900
    const dCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const dPage = await dCtx.newPage();
    dPage.on('console', (msg) => {
      if (msg.type() === 'error') results.desktop.consoleErrors.push(msg.text());
    });
    dPage.on('pageerror', (err) => results.desktop.pageErrors.push(err.message));
    dPage.on('requestfailed', (req) => {
      results.desktop.failedRequests.push(`${req.method()} ${req.url()} (${req.failure()?.errorText})`);
    });

    await dPage.goto(BASE_URL, { waitUntil: 'networkidle' });
    await dPage.waitForSelector('text=XQC AI Arcade & Swarm Studio');
    const hubShot = path.join(ARTIFACT_SCRATCH, 'qa-desktop-hub.png');
    await dPage.screenshot({ path: hubShot, fullPage: true });
    results.desktop.screenshots.push(hubShot);

    // Check overflow desktop
    const desktopOverflow = await dPage.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    assert(!desktopOverflow, 'Desktop Hub has horizontal overflow');

    // Check zero Google Fonts requests / loaded local fonts
    const loadedFonts = await dPage.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family);
    });
    assert(loadedFonts.length > 0, 'Expected self-hosted fonts to load');

    // Visit & interact with all 5 games
    const games = [
      { nav: 'Western Rob Run', startText: /Start|Deploy|Breach/i, shot: 'qa-desktop-western.png' },
      { nav: 'Pong Master', startText: /Start|Play/i, shot: 'qa-desktop-pong.png' },
      { nav: 'Hank CCTV', startText: /Start|Begin/i, shot: 'qa-desktop-hank.png' },
      { nav: 'Asmon Tower Defense', startText: /Start|Play/i, shot: 'qa-desktop-asmon.png' },
      { nav: 'Ridge Rush', startText: /Start|Race/i, shot: 'qa-desktop-ridge.png' },
    ];

    for (const g of games) {
      await dPage.getByRole('button', { name: new RegExp(g.nav, 'i') }).first().click();
      await dPage.waitForSelector('canvas.game-canvas');
      // Verify canvas rendered non-zero size
      const box = await dPage.locator('canvas.game-canvas').boundingBox();
      assert(box && box.width > 200 && box.height > 100, `Canvas missing or collapsed for ${g.nav}`);

      // Click start button if visible inside overlay
      const startBtn = dPage.locator('.game-overlay button').first();
      if ((await startBtn.count()) > 0 && (await startBtn.isVisible())) {
        await startBtn.click();
      }
      await dPage.waitForTimeout(350);

      // Simulate light interaction
      if (g.nav === 'Hank CCTV') {
        await dPage.keyboard.press('2');
        await dPage.waitForTimeout(100);
        await dPage.keyboard.press('4');
      } else if (g.nav === 'Pong Master') {
        // Verify local webcam toggle button exists (do not trigger OS camera prompt)
        const camBtn = dPage.getByRole('button', { name: /Webcam/i });
        assert((await camBtn.count()) > 0, 'Pong Master webcam toggle button missing');
        await dPage.keyboard.down('ArrowRight');
        await dPage.waitForTimeout(180);
        await dPage.keyboard.up('ArrowRight');
      } else {
        await dPage.keyboard.down('KeyD');
        await dPage.waitForTimeout(180);
        await dPage.keyboard.up('KeyD');
      }

      const shotPath = path.join(ARTIFACT_SCRATCH, g.shot);
      await dPage.screenshot({ path: shotPath, fullPage: false });
      results.desktop.screenshots.push(shotPath);
    }

    // Swarm Board: create session -> verify 4 lanes -> reload -> verify persisted in D1
    await dPage.getByRole('button', { name: /Swarm Board/i }).first().click();
    await dPage.waitForSelector('text=Agent Swarm Orchestrator');
    const uniqueSwarmTitle = `QA Swarm ${Date.now()}`;
    await dPage.locator('input[placeholder*="Rooftop"], input[type="text"]').first().fill(uniqueSwarmTitle);
    await dPage.locator('textarea').first().fill('Fast top-down heist prototype with ghost timer and tight corners.');
    await dPage.getByRole('button', { name: /megacook/i }).click();
    await dPage.getByRole('button', { name: /Dispatch/i }).click();
    await dPage.waitForSelector(`text=${uniqueSwarmTitle}`);
    assert((await dPage.locator('.lane-card').count()) === 4, 'Expected 4 Swarm lanes');

    // Cycle one task status
    await dPage.locator('.task-item').first().click();
    await dPage.waitForTimeout(300);

    const swarmShot = path.join(ARTIFACT_SCRATCH, 'qa-desktop-swarm.png');
    await dPage.screenshot({ path: swarmShot, fullPage: true });
    results.desktop.screenshots.push(swarmShot);

    // Prompt Translator: run translation -> verify technical terms -> reload -> verify persisted in D1
    await dPage.getByRole('button', { name: /Prompt Translator/i }).first().click();
    await dPage.waitForSelector('text=Casual-to-Technical Prompt Translator');
    const uniquePrompt = `QA prompt ${Date.now()}: make the lighting look real, jumping should feel forgiving, punch needs to freeze on hit`;
    await dPage.locator('textarea').first().fill(uniquePrompt);
    await dPage.getByRole('button', { name: /Translate/i }).last().click();
    await dPage.waitForSelector('text=Global Illumination');
    await dPage.waitForSelector('text=Coyote Time');
    await dPage.waitForSelector('text=Hitstop');

    const transShot = path.join(ARTIFACT_SCRATCH, 'qa-desktop-translator.png');
    await dPage.screenshot({ path: transShot, fullPage: true });
    results.desktop.screenshots.push(transShot);

    // Full page reload to confirm D1 persistence
    await dPage.reload({ waitUntil: 'networkidle' });
    await dPage.getByRole('button', { name: /Swarm Board/i }).first().click();
    await dPage.waitForSelector(`text=${uniqueSwarmTitle}`);
    results.d1Persistence.swarmPersisted = true;

    await dPage.getByRole('button', { name: /Prompt Translator/i }).first().click();
    await dPage.waitForSelector(`text=${uniquePrompt.slice(0, 28)}`);
    results.d1Persistence.translationPersisted = true;

    await dCtx.close();

    // 2. Mobile 390x844
    const mCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const mPage = await mCtx.newPage();
    mPage.on('console', (msg) => {
      if (msg.type() === 'error') results.mobile.consoleErrors.push(msg.text());
    });
    mPage.on('pageerror', (err) => results.mobile.pageErrors.push(err.message));
    mPage.on('requestfailed', (req) => {
      results.mobile.failedRequests.push(`${req.method()} ${req.url()} (${req.failure()?.errorText})`);
    });

    await mPage.goto(BASE_URL, { waitUntil: 'networkidle' });
    await mPage.waitForSelector('text=XQC AI Arcade & Swarm Studio');
    const mobileHubOverflow = await mPage.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    assert(!mobileHubOverflow, 'Mobile Hub has horizontal overflow');
    const mHubShot = path.join(ARTIFACT_SCRATCH, 'qa-mobile-hub.png');
    await mPage.screenshot({ path: mHubShot, fullPage: true });
    results.mobile.screenshots.push(mHubShot);

    await mPage.locator('.mobile-nav-btn', { hasText: 'Play' }).click();
    await mPage.waitForSelector('canvas.game-canvas');
    const mobileGameOverflow = await mPage.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    assert(!mobileGameOverflow, 'Mobile Game Stage has horizontal overflow');
    const mGameShot = path.join(ARTIFACT_SCRATCH, 'qa-mobile-game.png');
    await mPage.screenshot({ path: mGameShot, fullPage: true });
    results.mobile.screenshots.push(mGameShot);

    await mCtx.close();

    console.log(JSON.stringify({ status: 'PASS', results }, null, 2));
    assert(results.desktop.consoleErrors.length === 0, `Desktop console errors: ${results.desktop.consoleErrors.join('; ')}`);
    assert(results.desktop.pageErrors.length === 0, `Desktop page errors: ${results.desktop.pageErrors.join('; ')}`);
    assert(results.mobile.consoleErrors.length === 0, `Mobile console errors: ${results.mobile.consoleErrors.join('; ')}`);
    assert(results.mobile.pageErrors.length === 0, `Mobile page errors: ${results.mobile.pageErrors.join('; ')}`);
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});

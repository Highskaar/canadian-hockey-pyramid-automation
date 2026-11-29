const { test, expect } = require('@playwright/test');
const analyticsOrigin = 'https://stats.canadianhockeypyramid.com';

async function openReadyApp(page) {
  await page.addInitScript(origin => {
    const originalFetch = window.fetch.bind(window);
    const originalSendBeacon = typeof navigator.sendBeacon === 'function'
      ? navigator.sendBeacon.bind(navigator)
      : null;
    window.fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input?.url;
      if (url?.startsWith(origin)) return Promise.resolve(new Response(null, { status: 204 }));
      return originalFetch(input, init);
    };
    navigator.sendBeacon = (url, data) => String(url).startsWith(origin)
      ? true
      : (originalSendBeacon ? originalSendBeacon(url, data) : false);
  }, analyticsOrigin);
  const response = await page.goto('/', { waitUntil: 'domcontentloaded' });
  expect(response?.ok()).toBeTruthy();
  await page.waitForFunction(() => window.CHP_BOOTSTRAP_READY === true);
  const overlay = page.locator('#p4Overlay');
  if (await overlay.isVisible().catch(() => false)) {
    await page.locator('[data-p4-new]').click();
    await expect(overlay).toBeHidden();
  }
}

test('failed major checkpoint is surfaced, blocks mutation, and reload restores the last coherent state', async ({ page }) => {
  test.setTimeout(180_000);
  const dialogs = [];
  page.on('dialog', async dialog => {
    dialogs.push(dialog.message());
    await dialog.accept();
  });
  await openReadyApp(page);
  await expect(page.locator('#seasonMenu')).toContainText('2026/27');

  await page.evaluate(() => {
    const originalSave = window.CHPStorage.save.bind(window.CHPStorage);
    let failed = false;
    window.CHPStorage.save = (state, options = {}) => {
      if (options.checkpoint && !failed) {
        failed = true;
        return Promise.reject(new Error('Synthetic v1.109 checkpoint failure'));
      }
      return originalSave(state, options);
    };
  });

  await page.locator('[data-sim="season"]').click();
  await expect.poll(() => dialogs.length, { timeout: 60_000 }).toBeGreaterThan(0);
  expect(dialogs.some(message =>
    message.includes('Season checkpoint failed') &&
    message.includes('Synthetic v1.109 checkpoint failure')
  )).toBeTruthy();

  await expect.poll(() => page.evaluate(() => window.CHP_PERSISTENCE_BLOCKED)).toBe(true);
  await expect(page.locator('#btnExport')).toBeDisabled();
  for (const button of await page.locator('[data-sim]').all()) {
    await expect(button).toBeDisabled();
  }

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.CHP_BOOTSTRAP_READY === true);
  await expect(page.locator('#seasonMenu')).toContainText('2026/27');
  await expect(page.locator('[data-sim="season"]')).toBeEnabled();
  await expect(page.locator('#btnExport')).toBeEnabled();

  const restored = await page.evaluate(() => ({
    season: state.season,
    phase: state.phase,
    summaries: (state.permanentSeasonRecords || []).length,
    blocked: Boolean(window.CHP_PERSISTENCE_BLOCKED)
  }));
  expect(restored).toEqual({
    season: 2026,
    phase: 'regular',
    summaries: 0,
    blocked: false
  });
});

test('normal reset clears installation-wide milestone flags for the new game', async ({ page }) => {
  await openReadyApp(page);
  await page.evaluate(() => {
    localStorage.setItem('chp-milestone-100-shown-v1', '1');
    localStorage.setItem('chp-milestone-1000-shown-v1', '1');
  });
  await page.locator('#btnClear').click();
  await expect(page.locator('#p4Overlay')).toBeVisible();
  const confirmation = page.locator('[data-p4-reset-yes]');
  await expect(confirmation).toBeVisible();
  await confirmation.click();
  await expect.poll(() => page.evaluate(() => ({
    hundred: localStorage.getItem('chp-milestone-100-shown-v1'),
    thousand: localStorage.getItem('chp-milestone-1000-shown-v1')
  }))).toEqual({ hundred: null, thousand: null });
  await expect(page.locator('#seasonMenu')).toContainText('2026/27');
});

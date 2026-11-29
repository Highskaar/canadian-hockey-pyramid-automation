const { test, expect } = require('@playwright/test');
const {
  installDeterministicRandom,
  openReadyApp,
  createCenturyChallenge
} = require('../chpcc-release-candidate/chpcc-rc-helpers');

async function injectOneCheckpointFailure(page, message) {
  await page.evaluate(failureMessage => {
    const originalSave = window.CHPStorage.save.bind(window.CHPStorage);
    let failed = false;
    window.CHPStorage.save = (state, options = {}) => {
      if (options.checkpoint && !failed) {
        failed = true;
        return Promise.reject(new Error(failureMessage));
      }
      return originalSave(state, options);
    };
  }, message);
}

async function expectBlocked(page, dialogs, failureMessage) {
  await expect.poll(() => dialogs.length, { timeout: 60_000 }).toBeGreaterThan(0);
  expect(dialogs.some(message =>
    message.includes('Season checkpoint failed') &&
    message.includes(failureMessage)
  )).toBeTruthy();
  await expect.poll(() => page.evaluate(() => window.CHP_PERSISTENCE_BLOCKED)).toBe(true);
  await expect(page.locator('#btnExport')).toBeDisabled();
  for (const button of await page.locator('[data-sim]').all()) {
    await expect(button).toBeDisabled();
  }
}

test('standard mode surfaces a failed major checkpoint and reloads the last coherent state', async ({ page }) => {
  test.setTimeout(180_000);
  const dialogs = [];
  page.on('dialog', async dialog => {
    dialogs.push(dialog.message());
    await dialog.accept();
  });
  await installDeterministicRandom(page, 23001);
  await openReadyApp(page);
  const before = await page.evaluate(() => ({
    season: state.season,
    phase: state.phase,
    summaries: (state.permanentSeasonRecords || []).length
  }));
  const failureMessage = 'Synthetic CHPCC standard checkpoint failure';
  await injectOneCheckpointFailure(page, failureMessage);
  await page.locator('[data-sim="season"]').click();
  await expectBlocked(page, dialogs, failureMessage);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.CHP_BOOTSTRAP_READY === true);
  const restored = await page.evaluate(() => ({
    season: state.season,
    phase: state.phase,
    summaries: (state.permanentSeasonRecords || []).length,
    blocked: Boolean(window.CHP_PERSISTENCE_BLOCKED)
  }));
  expect(restored).toEqual({ ...before, blocked: false });
  await expect(page.locator('#btnExport')).toBeEnabled();
  await expect(page.locator('[data-sim="season"]')).toBeEnabled();
});

test('Century Challenge checkpoint failure blocks rewards and reloads the unrewarded coherent state', async ({ page }) => {
  test.setTimeout(180_000);
  const dialogs = [];
  page.on('dialog', async dialog => {
    dialogs.push(dialog.message());
    await dialog.accept();
  });
  await installDeterministicRandom(page, 23002);
  await openReadyApp(page);
  await createCenturyChallenge(page);
  const before = await page.evaluate(() => ({
    season: state.season,
    phase: state.phase,
    summaries: (state.permanentSeasonRecords || []).length,
    capital: state.challenge?.capital,
    totalEarned: state.challenge?.totalEarned,
    rewardedSeasons: [...(state.challenge?.rewardedSeasons || [])],
    challengeSeasons: [...(state.challenge?.seasons || [])]
  }));

  const failureMessage = 'Synthetic CHPCC Challenge checkpoint failure';
  await injectOneCheckpointFailure(page, failureMessage);
  await page.locator('[data-sim="season"]').click();
  await expectBlocked(page, dialogs, failureMessage);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.CHP_BOOTSTRAP_READY === true);
  await expect(page.locator('#challengeDashboard')).toContainText('Season 1 of 100');
  const restored = await page.evaluate(() => ({
    season: state.season,
    phase: state.phase,
    summaries: (state.permanentSeasonRecords || []).length,
    capital: state.challenge?.capital,
    totalEarned: state.challenge?.totalEarned,
    rewardedSeasons: [...(state.challenge?.rewardedSeasons || [])],
    challengeSeasons: [...(state.challenge?.seasons || [])],
    blocked: Boolean(window.CHP_PERSISTENCE_BLOCKED)
  }));
  expect(restored).toEqual({ ...before, blocked: false });
  await expect(page.locator('#btnExport')).toBeEnabled();
  await expect(page.locator('[data-sim="season"]')).toBeEnabled();
});

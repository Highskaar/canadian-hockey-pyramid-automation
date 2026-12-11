'use strict';
const {
  test, expect, installDeterministicRandom, installExportCapture,
  openReadyApp, createCenturyChallenge, exportPortable, assertPortableFoundation
} = require('../chpcc-release-candidate/chpcc-rc-helpers');

function progress(save) {
  const current = save.current;
  const leagues = current.leagues || [];
  return {
    season: current.season,
    phase: current.phase,
    rounds: leagues.map(l => [l.id, l.round, l.complete]),
    gamesPlayed: leagues.reduce((total, l) => total + (l.teams || []).reduce((n, t) => n + (Number(t.gp) || 0), 0), 0),
    summaries: save.summaries?.length || 0,
    challengeClub: current.challenge?.clubId || null,
    challengeSeason: current.challenge?.seasons?.length || 0
  };
}
async function snapshot(page) {
  const result = await exportPortable(page);
  assertPortableFoundation(result.save);
  return progress(result.save);
}
async function reloadAndCheck(page, before) {
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.CHP_BOOTSTRAP_READY === true);
  await expect(page.locator('#p4Overlay')).toBeHidden();
  await expect(page.locator('#challengeDashboard')).toContainText('Century Challenge · Calgary Flames');
  expect(await snapshot(page)).toEqual(before);
}
async function advance(page, action, before) {
  const button = page.locator(`[data-sim="${action}"]`).first();
  await expect(button).toBeEnabled({ timeout: 60_000 });
  await button.click();
  await expect(page.locator('#btnExport')).toBeEnabled({ timeout: 60_000 });
  const after = await snapshot(page);
  expect(after, `${action} must advance the saved game`).not.toEqual(before);
  return after;
}

test('standard to Challenge transition and two-season simulation persist across repeated reloads', async ({ observed }) => {
  test.setTimeout(360_000);
  const { page } = observed;
  await installDeterministicRandom(page, 240203);
  await installExportCapture(page);
  await openReadyApp(page);

  const standardFresh = await snapshot(page);
  expect(standardFresh.challengeClub).toBeNull();
  const standardPlayed = await advance(page, 'one', standardFresh);
  expect(standardPlayed.gamesPlayed).toBeGreaterThan(0);

  await createCenturyChallenge(page);
  await expect(page.locator('[data-tier="1"]')).toHaveClass(/active/);
  await expect(page.locator('#mainView .standings tbody tr')).toHaveCount(20);
  await expect(page.locator('#mainView .standings tbody tr td:nth-child(3)').first()).toHaveText('0');
  const challengeFresh = await snapshot(page);
  expect(challengeFresh.challengeClub).toBe('calgary_flames');
  expect(challengeFresh.phase).toBe('regular');
  expect(challengeFresh.gamesPlayed).toBe(0);
  expect(challengeFresh.rounds.every(([, round]) => !round)).toBeTruthy();
  await reloadAndCheck(page, challengeFresh);

  const firstDay = await advance(page, 'one', challengeFresh);
  expect(firstDay.gamesPlayed).toBeGreaterThan(0);
  await reloadAndCheck(page, firstDay);
  const nextDays = await advance(page, 'five', firstDay);
  expect(nextDays.gamesPlayed).toBeGreaterThan(firstDay.gamesPlayed);
  await reloadAndCheck(page, nextDays);

  const regularDone = await advance(page, 'regular', nextDays);
  expect(regularDone.phase).toBe('regular-complete');
  await reloadAndCheck(page, regularDone);

  // Phase 2C retains the existing finish-season control for postseason.
  const firstComplete = await advance(page, 'season', regularDone);
  expect(firstComplete.phase).toBe('season-complete');
  expect(firstComplete.summaries).toBe(challengeFresh.summaries + 1);
  await reloadAndCheck(page, firstComplete);

  const secondFresh = await advance(page, 'next', firstComplete);
  expect(secondFresh.season).toBe(challengeFresh.season + 1);
  expect(secondFresh.phase).toBe('regular');
  expect(secondFresh.gamesPlayed).toBe(0);
  expect(secondFresh.summaries).toBe(challengeFresh.summaries + 1);
  await expect(page.locator('#challengeDashboard')).toContainText('Season 2 of 100');
  await reloadAndCheck(page, secondFresh);

  const secondDay = await advance(page, 'one', secondFresh);
  expect(secondDay.gamesPlayed).toBeGreaterThan(0);
  await reloadAndCheck(page, secondDay);
  await reloadAndCheck(page, secondDay);
  const secondMore = await advance(page, 'five', secondDay);
  expect(secondMore.gamesPlayed).toBeGreaterThan(secondDay.gamesPlayed);
  await reloadAndCheck(page, secondMore);
  await reloadAndCheck(page, secondMore);
});

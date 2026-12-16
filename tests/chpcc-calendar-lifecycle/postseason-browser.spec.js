'use strict';
const {
  test, expect, installDeterministicRandom, installExportCapture,
  openReadyApp, createCenturyChallenge, exportPortable, assertPortableFoundation
} = require('../chpcc-release-candidate/chpcc-rc-helpers');

function league(save, id) {
  const found = save.current.leagues.find(l => l.id === id);
  expect(found, `Missing league ${id}`).toBeTruthy();
  return found;
}
function postseasonGames(post) {
  if (!post) return [];
  const groups = [];
  for (const p of Object.values(post.leagues || {}))
    for (const r of p.rounds || []) groups.push(...(r.series || []));
  for (const pool of [post.playouts, post.qualifiers])
    for (const series of Object.values(pool || {}))
      if (Array.isArray(series)) groups.push(...series);
  return groups.flatMap(s => s.games || []);
}
function summary(save) {
  const s = save.current, games = postseasonGames(s.post);
  return {
    season: s.season, calendarSeason: s.calendar?.season,
    phase: s.phase, stage: s.post?.stage || null,
    lastDate: s.calendar?.lastSimulatedDateKey || null,
    rounds: s.leagues.map(l => [l.id, l.round, Boolean(l.complete)]),
    playoffComplete: Object.entries(s.post?.leagues || {}).filter(([,p]) => p.complete).map(([id]) => id).sort(),
    gameDates: games.map(g => g.calendarDateKey).sort(),
    games: games.length, summaries: save.summaries?.length || 0,
    challengeClub: s.challenge?.clubId || null,
    qualifierCount: (s.post?.qualifiers?.chc?.length || 0) + (s.post?.qualifiers?.d2?.length || 0)
  };
}
function checkCalendar(save) {
  assertPortableFoundation(save);
  const s = save.current, snap = summary(save);
  expect(s.calendar?.season).toBe(s.season);
  expect(s.calendar?.schemaVersion).toBe(1);
  expect(s.leagues).toHaveLength(64);
  expect(snap.gameDates.every(d => /^\d{4,}-\d{2}-\d{2}$/.test(d))).toBe(true);
  if (snap.lastDate) expect(snap.gameDates.every(d => d <= snap.lastDate)).toBe(true);
  return snap;
}
async function capture(page) {
  const result = await exportPortable(page);
  return { ...result, snapshot: checkCalendar(result.save) };
}
async function clickAndCapture(page, action) {
  const button = page.locator(`[data-sim="${action}"]`).first();
  await expect(button).toBeEnabled({ timeout: 60_000 });
  await button.click();
  await expect(page.locator('#btnExport')).toBeEnabled({ timeout: 60_000 });
  return capture(page);
}
async function reloadAndCompare(page, before) {
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.CHP_BOOTSTRAP_READY === true);
  await expect(page.locator('#p4Overlay')).toBeHidden();
  const after = await capture(page);
  expect(after.snapshot).toEqual(before.snapshot);
  return after;
}
async function importAndCompare(page, before) {
  const dialogs = [];
  const handler = async dialog => { dialogs.push(dialog.message()); await dialog.accept(); };
  page.on('dialog', handler);
  try {
    await page.locator('#importFile').setInputFiles({
      name: 'automation-calendar-checkpoint.json', mimeType: 'application/json',
      buffer: Buffer.from(before.text, 'utf8')
    });
    await expect.poll(() => dialogs.length, { timeout: 60_000 }).toBeGreaterThan(0);
    expect(dialogs.some(message => message.includes('Save loaded successfully'))).toBe(true);
    await page.waitForFunction(() => window.CHP_BOOTSTRAP_READY === true);
    const imported = await capture(page);
    expect(imported.snapshot).toEqual(before.snapshot);
    await reloadAndCompare(page, imported);
    return imported;
  } finally { page.off('dialog', handler); }
}
async function calendarUIState(page) {
  const toggle=page.locator('#mainView [data-calendar-toggle]');
  await expect(toggle).toBeVisible();
  await toggle.click();
  const panel=page.locator('#mainView .chp-calendar-panel');
  await expect(panel).toBeVisible();
  const state={month:await panel.locator('.chp-calendar-month-title').innerText(),marked:await panel.locator('[data-calendar-day].has-fixtures').count()};
  await toggle.click();
  return state;
}
async function selectDivision(page, tier, id) {
  await page.locator(`[data-tier="${tier}"]`).click();
  if (tier < 3) return;

  const button = page.locator(`[data-league="${id}"]`);
  await expect(button).toHaveCount(1);
  // Switching tiers automatically selects its first division. In that case
  // the selected button can legitimately remain inside a collapsed group.
  // Do not click a hidden button when the correct division is already active.
  if (!(await button.evaluate(element => element.classList.contains('active')))) {
    const group = button.locator('xpath=ancestor::details[1]');
    if (await group.count()) {
      const summary = group.locator('summary').first();
      if (!(await group.evaluate(element => element.open))) await summary.click();
    }
    await expect(button).toBeVisible();
    await button.click();
  }
  await expect(button).toHaveClass(/active/);
  await expect(page.locator('#mainView .view-heading h2')).toBeVisible();
}

for (const mode of ['standard', 'challenge']) {
  test(`${mode}: two calendar-native postseasons survive reload and active-postseason import`, async ({ observed }) => {
    test.setTimeout(540_000);
    const { page } = observed;
    await installDeterministicRandom(page, mode === 'standard' ? 260612 : 260613);
    await installExportCapture(page);
    await openReadyApp(page);
    if (mode === 'challenge') await createCenturyChallenge(page);
    const initial = await capture(page);
    const firstSeason = initial.snapshot.season;
    for (let index = 0; index < 2; index++) {
      const season = firstSeason + index;
      const start = await capture(page);
      expect(start.snapshot.season).toBe(season);
      expect(start.snapshot.phase).toBe('regular');
      const d5 = start.save.current.leagues.find(l => l.tier === 5);
      expect(d5).toBeTruthy();
      await selectDivision(page, 5, d5.id);
      const regularButton = page.locator('[data-sim="regular"]');
      await expect(regularButton).toContainText(d5.name);
      const regular = await clickAndCapture(page, 'regular');
      expect(league(regular.save, d5.id).complete).toBe(true);
      expect(league(regular.save, 'chc').complete).toBe(false);
      expect(regular.snapshot.phase).not.toBe('season-complete');
      await reloadAndCompare(page, regular);
      await page.locator('[data-view="playoffs"]').click();
      await expect(page.locator('[data-sim="playoffsall"]')).toContainText(d5.name);
      const playoffs = await clickAndCapture(page, 'playoffsall');
      expect(playoffs.save.current.post?.leagues?.[d5.id]?.complete).toBe(true);
      expect(playoffs.save.current.post?.leagues?.chc?.complete).not.toBe(true);
      expect(playoffs.snapshot.games).toBeGreaterThan(0);
      expect(playoffs.snapshot.lastDate >= regular.snapshot.lastDate).toBe(true);
      await reloadAndCompare(page, playoffs);
      // Import through the real file-input handler while postseason is active.
      const beforeImportCalendar = await calendarUIState(page);
      const imported = await importAndCompare(page, playoffs);
      const afterImportCalendar = await calendarUIState(page);
      expect(afterImportCalendar).toEqual(beforeImportCalendar);

      await page.locator('[data-view="qualifiers"]').click();
      const completed = await clickAndCapture(page, 'postall');
      expect(completed.snapshot.phase).toBe('season-complete');
      expect(completed.snapshot.stage).toBe('complete');
      expect(completed.snapshot.summaries).toBe(start.snapshot.summaries + 1);
      expect(completed.snapshot.qualifierCount).toBe(5);
      expect(completed.snapshot.games).toBeGreaterThan(imported.snapshot.games);
      await reloadAndCompare(page, completed);
      if (index === 0) {
        const next = await clickAndCapture(page, 'next');
        expect(next.snapshot.season).toBe(season + 1);
        expect(next.snapshot.calendarSeason).toBe(season + 1);
        expect(next.snapshot.phase).toBe('regular');
        expect(next.snapshot.summaries).toBe(start.snapshot.summaries + 1);
        expect(next.save.current.currentCupD6QualifierIds).toHaveLength(400);
        expect(new Set(next.save.current.currentCupD6QualifierIds).size).toBe(400);
        const rolledCalendar=await calendarUIState(page);
        expect(rolledCalendar.month).toBe(`${season + 1}-09`);
        await reloadAndCompare(page, next);
        expect((await calendarUIState(page)).month).toBe(`${season + 1}-09`);
      }
    }
  });
}

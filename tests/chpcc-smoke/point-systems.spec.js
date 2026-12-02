const { test: base, expect } = require('@playwright/test');

const analyticsOrigin = 'https://stats.canadianhockeypyramid.com';
const systems = [
  ['iihf_3210', 'IIHF-style (3-2-1-0)', 3, 2, 1, false],
  ['iihf_3200', 'IIHF-style no loser’s point (3-2-0-0)', 3, 2, 0, false],
  ['iihf_310_ties', 'IIHF-style allowing ties (3-1-0)', 3, 0, 0, true],
  ['nhl_2210', 'NHL-style (2-2-1-0)', 2, 2, 1, false],
  ['nhl_2200', 'NHL-style no loser’s point (2-2-0-0)', 2, 2, 0, false],
  ['nhl_210_ties', 'NHL-style allowing ties (2-1-0)', 2, 0, 0, true]
];

const test = base.extend({
  observed: async ({ page }, use) => {
    const errors = [];
    await page.addInitScript(origin => {
      const nativeFetch = window.fetch.bind(window);
      const nativeBeacon = typeof navigator.sendBeacon === 'function'
        ? navigator.sendBeacon.bind(navigator)
        : null;
      window.fetch = (input, init) => {
        const url = typeof input === 'string' ? input : input?.url;
        if (url?.startsWith(origin)) return Promise.resolve(new Response(null, { status: 204 }));
        return nativeFetch(input, init);
      };
      navigator.sendBeacon = (url, data) =>
        String(url).startsWith(origin) ? true : (nativeBeacon ? nativeBeacon(url, data) : false);
    }, analyticsOrigin);
    page.on('pageerror', error => errors.push(`Uncaught page error: ${error.message}`));
    page.on('console', message => {
      if (message.type() === 'error') errors.push(`Console error: ${message.text()}`);
    });
    page.on('requestfailed', request => {
      if (!request.url().startsWith(analyticsOrigin)) {
        errors.push(`Failed request: ${request.method()} ${request.url()} (${request.failure()?.errorText || 'unknown error'})`);
      }
    });
    await use({ page, errors });
    expect(errors, errors.join('\n')).toEqual([]);
  }
});

test.describe('CHPCC v0.24 point systems', () => {
  test.skip(({ browserName }, testInfo) =>
    browserName !== 'chromium' || testInfo.project.name !== 'desktop-chromium',
  'Focused rules regression runs once on desktop Chromium.');

  async function openCHPCC(page, dismiss = true) {
    const response = await page.goto('/', { waitUntil: 'domcontentloaded' });
    expect(response?.ok()).toBeTruthy();
    await page.waitForFunction(() => window.CHP_BOOTSTRAP_READY === true);
    if (dismiss && await page.locator('#p4Overlay').isVisible().catch(() => false)) {
      await page.locator('[data-p4-new]').click();
      await expect(page.locator('#p4Overlay')).toBeHidden();
    }
  }

  test('all six choices are exposed in standard and Century Challenge setup', async ({ observed }) => {
    const { page } = observed;
    await openCHPCC(page, false);
    await expect(page.locator('[data-p4-points] option')).toHaveCount(6);
    await expect(page.locator('[data-p4-points]')).toHaveValue('iihf_3210');
    const standardLabels = await page.locator('[data-p4-points] option').allTextContents();
    expect(standardLabels).toEqual(systems.map(system => system[1]));
    await page.locator('[data-p4-new]').click();
    await page.locator('#btnGameMode').click();
    await expect(page.locator('[data-cc-points] option')).toHaveCount(6);
    expect(await page.locator('[data-cc-points] option').allTextContents()).toEqual(standardLabels);
  });

  test('all six rules award exact regulation, overtime and tie points', async ({ observed }) => {
    const { page } = observed;
    await openCHPCC(page);
    const results = await page.evaluate(ids => {
      const fresh = () => ({ gp: 0, w: 0, ow: 0, t: 0, ol: 0, l: 0, gf: 0, ga: 0, gd: 0, p: 0, ratingP: 0 });
      return ids.map(id => {
        const rules = window.CHP_POINT_SYSTEMS[id];
        const rw = fresh(), rl = fresh(), ow = fresh(), ol = fresh(), ta = fresh(), tb = fresh();
        applyResult(rw, rl, 4, 2, false, rules);
        if (rules.allowTies) applyTie(ta, tb, 2, rules);
        else applyResult(ow, ol, 3, 2, true, rules);
        return { id, rules, regulation: [rw.p, rl.p], overtime: [ow.p, ol.p], tie: [ta.p, tb.p, ta.t, tb.t] };
      });
    }, systems.map(system => system[0]));
    for (const [id, , regWin, otWin, otLoss, ties] of systems) {
      const result = results.find(item => item.id === id);
      expect(result.regulation).toEqual([regWin, 0]);
      if (ties) expect(result.tie).toEqual([1, 1, 1, 1]);
      else expect(result.overtime).toEqual([otWin, otLoss]);
    }
  });

  test('tie and non-tie systems render the correct standings columns', async ({ observed }) => {
    const { page } = observed;
    await openCHPCC(page);
    await page.evaluate(() => { state.rules.pointSystemId = 'iihf_310_ties'; render(); });
    await expect(page.locator('#mainView .standings thead')).toContainText('T');
    await expect(page.locator('#mainView .standings thead')).not.toContainText('OTW');
    await page.evaluate(() => { state.rules.pointSystemId = 'iihf_3210'; render(); });
    await expect(page.locator('#mainView .standings thead')).toContainText('OTW');
    await expect(page.locator('#mainView .standings thead')).toContainText('OTL');
  });

  test('Century Challenge selection persists and appears on its dashboard', async ({ observed }) => {
    const { page } = observed;
    await openCHPCC(page);
    await page.locator('#btnGameMode').click();
    await page.locator('[data-cc-club]').selectOption('calgary_flames');
    await page.locator('[data-cc-tier]').selectOption('1');
    await page.locator('[data-cc-points]').selectOption('nhl_210_ties');
    await page.locator('[data-cc-begin]').click();
    await expect(page.locator('#challengeDashboard')).toContainText('NHL-style allowing ties (2-1-0)');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.CHP_BOOTSTRAP_READY === true);
    await expect(page.locator('#challengeDashboard')).toContainText('NHL-style allowing ties (2-1-0)');
    await expect.poll(() => page.evaluate(() => state.rules.pointSystemId)).toBe('nhl_210_ties');
  });

  test('legacy saves default safely and compact save round-trip preserves each system', async ({ observed }) => {
    const { page } = observed;
    await openCHPCC(page);
    const result = await page.evaluate(ids => {
      const legacy = createInitialState();
      delete legacy.rules;
      for (const team of allTeams(legacy)) delete team.t;
      CHPPointSystem.ensure(legacy);
      const roundTrips = ids.map(id => {
        const source = createInitialState();
        source.rules.pointSystemId = id;
        const portable = compactStateForStorage(source);
        const copy = JSON.parse(JSON.stringify(portable));
        hydrateCompactSave(copy);
        return copy.rules.pointSystemId;
      });
      return {
        legacyId: legacy.rules.pointSystemId,
        legacyTieFields: allTeams(legacy).every(team => team.t === 0),
        roundTrips
      };
    }, systems.map(system => system[0]));
    expect(result.legacyId).toBe('iihf_3210');
    expect(result.legacyTieFields).toBe(true);
    expect(result.roundTrips).toEqual(systems.map(system => system[0]));
  });

  test('Cup and postseason scoring remain decisive under a tie-enabled system', async ({ observed }) => {
    const { page } = observed;
    await openCHPCC(page);
    const decisive = await page.evaluate(() => {
      state.rules.pointSystemId = 'iihf_310_ties';
      const league = state.leagues[0];
      const home = league.teams[0], away = league.teams[1];
      const cup = Array.from({ length: 100 }, () => cupGame(home, away, false));
      const postseason = Array.from({ length: 100 }, () => postseasonScore(home, away));
      return {
        cup: cup.every(result => result.hg !== result.ag && typeof result.homeWin === 'boolean'),
        postseason: postseason.every(result => result.hg !== result.ag && typeof result.homeWin === 'boolean')
      };
    });
    expect(decisive).toEqual({ cup: true, postseason: true });
  });
});

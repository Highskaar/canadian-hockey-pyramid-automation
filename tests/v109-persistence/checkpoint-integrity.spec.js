const { test, expect, openApp, activate } = require('../fixtures/chp-test');
const {
  installDeterministicRandom,
  installExportCapture,
  exportPortable,
  assertPortableIntegrity,
  assertExactCapacities
} = require('../release-candidate/rc-helpers');

async function readIntegrityDatabase(page) {
  return page.evaluate(async () => {
    const dbName = window.CHPStorage?.dbName;
    if (!dbName) throw new Error('CHPStorage database name is unavailable.');
    const request = indexedDB.open(dbName);
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const transaction = db.transaction(
      ['meta', 'current', 'histories', 'summaries'],
      'readonly'
    );
    const read = requestObject => new Promise((resolve, reject) => {
      requestObject.onsuccess = () => resolve(requestObject.result);
      requestObject.onerror = () => reject(requestObject.error);
    });
    const [meta, current, historyCount, summaryCount] = await Promise.all([
      read(transaction.objectStore('meta').get('state')),
      read(transaction.objectStore('current').get('state')),
      read(transaction.objectStore('histories').count()),
      read(transaction.objectStore('summaries').count())
    ]);
    await new Promise((resolve, reject) => {
      transaction.oncomplete = resolve;
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
    db.close();
    return { meta, current, historyCount, summaryCount };
  });
}

test('fresh game commits the first completed season atomically and survives reload/export/import', async ({ page, criticalErrors }, testInfo) => {
  test.setTimeout(180_000);
  await installDeterministicRandom(page, 1092026);
  await installExportCapture(page);
  await openApp(page);

  const freshDb = await readIntegrityDatabase(page);
  expect(freshDb.historyCount).toBe(932);
  expect(freshDb.summaryCount).toBe(0);
  expect(freshDb.meta.historyCommittedThrough).toBe(-1);
  expect(freshDb.current.historyCommittedThrough).toBe(-1);
  expect(freshDb.meta.commitRevision).toBeGreaterThan(0);
  expect(freshDb.current.commitRevision).toBe(freshDb.meta.commitRevision);

  await activate(page.locator('[data-sim="season"]'), testInfo);
  await expect(page.locator('[data-sim="next"]').first()).toBeEnabled({ timeout: 60_000 });

  const completedDb = await readIntegrityDatabase(page);
  expect(completedDb.historyCount).toBe(932);
  expect(completedDb.summaryCount).toBe(1);
  expect(completedDb.meta.status).toBe('valid');
  expect(completedDb.meta.historyCommittedThrough).toBe(0);
  expect(completedDb.current.historyCommittedThrough).toBe(0);
  expect(completedDb.meta.commitRevision).toBeGreaterThan(freshDb.meta.commitRevision);
  expect(completedDb.current.commitRevision).toBe(completedDb.meta.commitRevision);

  const completed = await exportPortable(page, activate, testInfo);
  assertPortableIntegrity(completed.save, 2026, 'season-complete');
  assertExactCapacities(completed.save);
  expect(completed.save.summaries).toHaveLength(1);
  expect(completed.save.histories).toHaveLength(932);
  for (const [, record] of completed.save.histories) {
    expect(record.history).toHaveLength(1);
  }

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.CHP_BOOTSTRAP_READY === true);
  await expect(page.locator('#seasonMenu')).toContainText('2026/27');
  await expect(page.locator('[data-sim="next"]').first()).toBeEnabled();

  const reloadedDb = await readIntegrityDatabase(page);
  expect(reloadedDb.meta.historyCommittedThrough).toBe(0);
  expect(reloadedDb.current.historyCommittedThrough).toBe(0);
  expect(reloadedDb.current.commitRevision).toBe(reloadedDb.meta.commitRevision);

  await activate(page.locator('[data-sim="next"]').first(), testInfo);
  await expect(page.locator('#seasonMenu')).toContainText('2027/28', { timeout: 60_000 });

  page.once('dialog', async dialog => {
    expect(dialog.message()).toContain('Save loaded successfully');
    await dialog.accept();
  });
  await page.locator('#importFile').setInputFiles({
    name: 'v109-first-checkpoint.json',
    mimeType: 'application/json',
    buffer: Buffer.from(completed.text, 'utf8')
  });
  await expect(page.locator('#seasonMenu')).toContainText('2026/27', { timeout: 60_000 });
  await expect(page.locator('[data-sim="next"]').first()).toBeEnabled();
  expect(criticalErrors).toEqual([]);
});

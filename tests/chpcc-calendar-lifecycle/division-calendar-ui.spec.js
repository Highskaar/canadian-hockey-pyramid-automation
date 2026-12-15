'use strict';
const {test,expect,installDeterministicRandom,installExportCapture,openReadyApp,createCenturyChallenge,exportPortable}=require('../chpcc-release-candidate/chpcc-rc-helpers');

async function openCalendar(page){
 const toggle=page.locator('#mainView [data-calendar-toggle]');
 await expect(toggle).toBeVisible();
 await toggle.click();
 await expect(page.locator('#mainView .chp-calendar-panel')).toBeVisible();
 return page.locator('#mainView .chp-calendar-panel');
}
async function calendarSnapshot(page){
 const panel=await openCalendar(page);
 const result={month:await panel.locator('.chp-calendar-month-title').innerText(),selected:await panel.locator('[data-calendar-day].is-selected').getAttribute('data-calendar-day'),dates:await panel.locator('[data-calendar-day]').count(),marked:await panel.locator('[data-calendar-day].has-fixtures').count()};
 await page.locator('#mainView [data-calendar-toggle]').click();
 return result;
}
async function reload(page){await page.reload({waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.CHP_BOOTSTRAP_READY===true);await expect(page.locator('#mainView')).toBeVisible()}
async function importSave(page,text){
 const dialogs=[];const handler=async d=>{dialogs.push(d.message());await d.accept()};page.on('dialog',handler);
 try{await page.locator('#importFile').setInputFiles({name:'calendar-browser-regression.json',mimeType:'application/json',buffer:Buffer.from(text,'utf8')});await expect.poll(()=>dialogs.some(s=>s.includes('Save loaded successfully')),{timeout:60000}).toBe(true);await page.waitForFunction(()=>window.CHP_BOOTSTRAP_READY===true)}finally{page.off('dialog',handler)}
}
for(const mode of ['standard','challenge']){
 test(`${mode}: division calendar dates, game-day controls and rollover survive reload/import`,async({observed})=>{
  test.setTimeout(360000);const {page}=observed;
  await installDeterministicRandom(page,mode==='standard'?38171:38172);await installExportCapture(page);await openReadyApp(page);
  if(mode==='challenge')await createCenturyChallenge(page);
  const initial=await calendarSnapshot(page);
  expect(initial.month).toMatch(/^2026-09$/);expect(initial.dates).toBe(30);expect(initial.marked).toBeGreaterThan(0);
  await page.locator('[data-view="playoffs"]').click();expect((await calendarSnapshot(page)).marked).toBe(initial.marked);
  await page.locator('[data-view="qualifiers"]').click();expect((await calendarSnapshot(page)).marked).toBe(initial.marked);
  await page.locator('[data-view="regular"]').click();
  const before=await exportPortable(page);
  await page.locator('[data-sim="one"]').click();await expect(page.locator('#btnExport')).toBeEnabled({timeout:60000});
  const after=await exportPortable(page);expect(after.save.current.calendar.lastSimulatedDateKey).not.toBe(before.save.current.calendar.lastSimulatedDateKey);
  const advanced=await calendarSnapshot(page);expect(advanced.marked).toBeGreaterThan(0);
  await reload(page);expect((await calendarSnapshot(page)).marked).toBe(advanced.marked);
  await importSave(page,after.text);expect((await calendarSnapshot(page)).marked).toBe(advanced.marked);
  await page.locator('[data-sim="season"]').click();await expect(page.locator('[data-sim="next"]').first()).toBeEnabled({timeout:60000});
  await page.locator('[data-sim="next"]').first().click();await expect(page.locator('#btnExport')).toBeEnabled({timeout:60000});
  const next=await calendarSnapshot(page);expect(next.month).toBe('2027-09');
  await reload(page);expect((await calendarSnapshot(page)).month).toBe('2027-09');
 });
}

test('calendar date selection, competition markers, and compact clickable game rows',async({observed})=>{
 test.setTimeout(180000);const {page}=observed;await installDeterministicRandom(page,38173);await openReadyApp(page);
 const panel=await openCalendar(page);
 await expect(panel.locator('[data-calendar-day].is-selected')).toHaveCount(1);
 const chosen=panel.locator('[data-calendar-day].has-fixtures').first();const date=await chosen.getAttribute('data-calendar-day');await chosen.click();
 await expect(panel.locator(`[data-calendar-day="${date}"]`)).toHaveClass(/is-selected/);
 await expect(panel.locator('.chp-calendar-fixture .team-link').first()).toBeVisible();
 const rows=panel.locator('.chp-calendar-fixture');expect(await rows.count()).toBeGreaterThan(0);
 await expect(rows.first().locator('[data-team]')).toHaveCount(2);
 const markerClasses=await panel.locator('.chp-calendar-dot').evaluateAll(xs=>[...new Set(xs.map(x=>[...x.classList].find(c=>c.startsWith('dot-'))))]);
 expect(markerClasses).toContain('dot-regular');
});

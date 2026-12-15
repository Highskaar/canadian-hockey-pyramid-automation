'use strict';
const {test,expect,installDeterministicRandom,openReadyApp,createCenturyChallenge}=require('../chpcc-release-candidate/chpcc-rc-helpers');

async function openCalendar(page){
 const toggle=page.locator('#mainView [data-calendar-toggle]');
 await expect(toggle).toBeVisible();
 await toggle.click();
 const panel=page.locator('#mainView .chp-calendar-panel');
 await expect(panel).toBeVisible();
 return panel;
}
async function closeCalendar(page){await page.locator('#mainView [data-calendar-toggle]').click()}
async function calendarSnapshot(page){
 const panel=await openCalendar(page);
 const result={month:await panel.locator('.chp-calendar-month-title').innerText(),dates:await panel.locator('[data-calendar-day]').count(),marked:await panel.locator('[data-calendar-day].has-fixtures').count()};
 await closeCalendar(page);return result;
}
// CHC may have no September fixtures. Search the season's calendar rather than
// treating a legitimate empty month as an application defect.
async function findFixtureMonth(page){
 const panel=await openCalendar(page);
 for(let i=0;i<12;i++){
  const dates=panel.locator('[data-calendar-day].has-fixtures');
  if(await dates.count())return {panel,dates,month:await panel.locator('.chp-calendar-month-title').innerText()};
  const next=panel.locator('[data-calendar-shift="1"]');
  if(!(await next.isEnabled()))break;
  await next.click();
 }
 throw new Error('No marked game date found anywhere in the September-August calendar');
}
for(const mode of ['standard','challenge']){
 test(`${mode}: division calendar navigation and fixture markers survive reload`,async({observed})=>{
  test.setTimeout(180000);
  const {page}=observed;
  await installDeterministicRandom(page,mode==='standard'?38171:38172);
  await openReadyApp(page);
  if(mode==='challenge')await createCenturyChallenge(page);
  const initial=await calendarSnapshot(page);
  expect(initial.month).toBe('2026-09');expect(initial.dates).toBe(30);
  const {panel,dates}=await findFixtureMonth(page);
  const chosen=await dates.first().getAttribute('data-calendar-day');
  await dates.first().click();
  await expect(panel.locator(`[data-calendar-day="${chosen}"]`)).toHaveClass(/is-selected/);
  await closeCalendar(page);
  for(const view of ['playoffs','qualifiers','regular']){
   await page.locator(`[data-view="${view}"]`).click();
   await expect(page.locator('#mainView [data-calendar-toggle]')).toBeVisible();
  }
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.CHP_BOOTSTRAP_READY===true);
  await expect(page.locator('#mainView [data-calendar-toggle]')).toBeVisible();
  const after=await findFixtureMonth(page);
  expect(await after.dates.count()).toBeGreaterThan(0);
 });
}
test('calendar date selection, competition markers, and clickable game rows',async({observed})=>{
 test.setTimeout(180000);
 const {page}=observed;
 await installDeterministicRandom(page,38173);await openReadyApp(page);
 const {panel,dates}=await findFixtureMonth(page);
 const chosen=await dates.first().getAttribute('data-calendar-day');
 await dates.first().click();
 await expect(panel.locator(`[data-calendar-day="${chosen}"]`)).toHaveClass(/is-selected/);
 const rows=panel.locator('.chp-calendar-fixture');
 await expect(rows.first()).toBeVisible();
 await expect(rows.first().locator('[data-team]')).toHaveCount(2);
 const dots=panel.locator('.chp-calendar-dot');
 expect(await dots.count()).toBeGreaterThan(0);
});

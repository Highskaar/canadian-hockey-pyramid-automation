'use strict';
const {test,expect,installDeterministicRandom,installExportCapture,openReadyApp,exportPortable}=require('../chpcc-release-candidate/chpcc-rc-helpers');

async function exportState(page){return (await exportPortable(page)).save.current}
async function clickAndSettle(page,action){await page.locator(`[data-sim="${action}"]`).first().click();await expect(page.locator('#btnExport')).toBeEnabled({timeout:60000})}
function dateKey(x){return x?.dateKey||(x?.date?`${x.date.year}-${String(x.date.month).padStart(2,'0')}-${String(x.date.day).padStart(2,'0')}`:null)}
async function chooseTier(page,tier){await page.locator(`[data-tier="${tier}"]`).click()}
async function shownDates(page){return page.locator('#mainView .round-block .round-date').allTextContents()}
async function openCalendar(page){await page.locator('#mainView [data-calendar-toggle]').click();await expect(page.locator('#mainView .chp-calendar-panel')).toBeVisible();return page.locator('#mainView .chp-calendar-panel')}
async function scanMarkers(page){
 const panel=await openCalendar(page);
 const previous=panel.locator('[data-calendar-shift="-1"]');
 // A completed season opens around June. Rewind to September before scanning.
 for(let i=0;i<12&&await previous.isEnabled();i++)await previous.click();
 const firstMonth=(await panel.locator('.chp-calendar-month-title').innerText()).trim();
 expect(firstMonth).toMatch(/^\d{4,}-09$/);
 const seen=new Set();
 for(let i=0;i<12;i++){
  for(const symbol of await panel.locator('.chp-calendar-icon').allTextContents())seen.add(symbol.trim());
  const next=panel.locator('[data-calendar-shift="1"]');
  if(!(await next.isEnabled()))break;
  await next.click();
 }
 await page.locator('#mainView [data-calendar-toggle]').click();
 return seen;
}

test('Cup-inclusive next and five game days follow displayed division dates',async({observed})=>{
 test.setTimeout(300000);const {page}=observed;
 await installDeterministicRandom(page,260616);await installExportCapture(page);await openReadyApp(page);await chooseTier(page,6);
 const first=await exportState(page),league=first.leagues.find(l=>l.id===first.selectedLeagueId);
 expect(league?.tier).toBe(6);
 let cupReached=false;
 for(let i=0;i<18;i++){
  const dates=await shownDates(page);expect(dates.length).toBeLessThanOrEqual(2);
  const next=dates.at(-1)?.trim();
  const before=await exportState(page),old=before.calendar?.lastSimulatedDateKey||'';
  if(!(await page.locator('[data-sim="one"]').isEnabled()))break;
  await clickAndSettle(page,'one');const after=await exportState(page),now=after.calendar?.lastSimulatedDateKey;
  expect(now>old).toBe(true);
  if(next&&/^\d{4,}-\d{2}-\d{2}$/.test(next))expect(now).toBe(next);
  const cupDates=(after.calendar?.cup||[]).map(dateKey).filter(Boolean);
  if(cupDates.includes(now)){cupReached=true;break}
 }
 expect(cupReached,'The selected D6 division should reach a Cup game day').toBe(true);
 const before=await exportState(page);const dates=await shownDates(page);expect(dates.length).toBeLessThanOrEqual(2);
 if(await page.locator('[data-sim="five"]').isEnabled()){
  await clickAndSettle(page,'five');const after=await exportState(page);
  expect(after.calendar.lastSimulatedDateKey>before.calendar.lastSimulatedDateKey).toBe(true);
  expect((await shownDates(page)).length).toBeLessThanOrEqual(2);
 }
});

test('completed CHC and 1867 Cup finals expose distinct calendar symbols',async({observed})=>{
 test.setTimeout(300000);const {page}=observed;
 await installDeterministicRandom(page,260617);await installExportCapture(page);await openReadyApp(page);
 await clickAndSettle(page,'season');
 const completed=await exportState(page);expect(completed.phase).toBe('season-complete');
 await chooseTier(page,1);
 const symbols=await scanMarkers(page);
 expect(symbols.has('🏆'),'CHC final should display its trophy marker').toBe(true);
 const chcExpected=await page.evaluate(()=>{
  const live=eval('state');const league=live.leagues.find(l=>l.tier===1);
  const games=window.CHPDivisionFixtures.project(live,league).filter(g=>g.competition==='playoffs');
  return {final:[...new Set(games.filter(g=>/^Finals? - Game [1-7](?:\D|$)/i.test(g.label)).map(g=>g.dateKey))],earlier:[...new Set(games.filter(g=>!/^Finals? - Game [1-7](?:\D|$)/i.test(g.label)).map(g=>g.dateKey))]};
 });
 expect(chcExpected.final.length).toBeGreaterThanOrEqual(4);
 expect(chcExpected.final.length).toBeLessThanOrEqual(7);
 const chcPanel=await openCalendar(page);
 for(let i=0;i<12;i++){
  const month=(await chcPanel.locator('.chp-calendar-month-title').innerText()).trim();
  if(month.endsWith('-09'))break;
  await chcPanel.locator('[data-calendar-shift="-1"]').click();
 }
 const trophies=new Set();
 for(let i=0;i<12;i++){
  for(const day of await chcPanel.locator('[data-calendar-day]').evaluateAll(els=>els.filter(el=>el.querySelector('.chp-calendar-icon')?.textContent.includes('🏆')).map(el=>el.getAttribute('data-calendar-day'))))trophies.add(day);
  const next=chcPanel.locator('[data-calendar-shift="1"]');if(!(await next.isEnabled()))break;await next.click();
 }
 expect([...trophies].sort()).toEqual(chcExpected.final.sort());
 expect(chcExpected.earlier.some(date=>trophies.has(date))).toBe(false);
 await page.locator('#mainView [data-calendar-toggle]').click();

 // Use the application's read-only fixture projection, which already resolves
 // actual Cup participants and their season-start divisions. No save-format guesswork.
 const cupFinal=await page.evaluate(()=>{
  const live=eval('state');
  for(const league of live.leagues){
   const game=window.CHPDivisionFixtures.project(live,league).find(g=>g.competition==='cup'&&/1867 Cup - Final$/i.test(g.label));
   if(game)return {tier:league.tier,id:league.id,dateKey:game.dateKey};
  }
  return null;
 });
 expect(cupFinal,'A Cup final must be projected into at least one original division').toBeTruthy();
 await chooseTier(page,cupFinal.tier);
 if(cupFinal.tier>=3){
  const button=page.locator(`[data-league="${cupFinal.id}"]`);
  await expect(button).toHaveCount(1);
  if(!(await button.evaluate(el=>el.classList.contains('active')))){
   await button.evaluate(el=>{const details=el.closest('details');if(details)details.open=true});
   await button.click();
  }
 }
 const panel=await openCalendar(page);
 for(let i=0;i<12;i++){
  const month=(await panel.locator('.chp-calendar-month-title').innerText()).trim();
  if(month===cupFinal.dateKey.slice(0,7))break;
  const shift=month<cupFinal.dateKey.slice(0,7)?'1':'-1';
  await panel.locator(`[data-calendar-shift="${shift}"]`).click();
 }
 const finalDay=panel.locator(`[data-calendar-day="${cupFinal.dateKey}"]`);
 await expect(finalDay.locator('.chp-calendar-icon')).toContainText('🏅');
 const otherDays=panel.locator(`[data-calendar-day]:not([data-calendar-day="${cupFinal.dateKey}"]) .chp-calendar-icon`);
 expect((await otherDays.allTextContents()).filter(x=>x.includes('🏅'))).toHaveLength(0);
});

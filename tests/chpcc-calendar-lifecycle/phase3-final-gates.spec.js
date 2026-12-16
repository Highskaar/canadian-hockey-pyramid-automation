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
 // The Cup finalists need not be CHC clubs. Find the original division of
 // the actual finalist rather than assuming the CHC calendar contains it.
 const final=completed.cup?.rounds?.at(-1)?.matches?.[0];
 expect(final,'Completed Cup must contain a final match').toBeTruthy();
 const teams=completed.leagues.flatMap(l=>l.teams.map(t=>({id:t.id,league:l})));
 const ids=new Map(teams.map(t=>[String(t.id),t.league]));
 // Portable saves can use bare team IDs, team objects, or compact match rows.
 // Resolve against actual active team IDs rather than assuming .a.id/.b.id.
 const candidates=new Set();
 function collect(value,depth=0){
  if(depth>5||value==null)return;
  if(typeof value==='string'||typeof value==='number'){
   if(ids.has(String(value)))candidates.add(String(value));return;
  }
  if(Array.isArray(value)){for(const x of value)collect(x,depth+1);return;}
  if(typeof value==='object'){
   if(value.id!=null&&ids.has(String(value.id)))candidates.add(String(value.id));
   for(const [key,x] of Object.entries(value)){
    if(['a','b','home','away','homeId','awayId','winner','loser','teams','participants','result'].includes(key))collect(x,depth+1);
   }
  }
 }
 collect(final);
 expect(candidates.size,'Cup final must resolve at least one participant against active team IDs').toBeGreaterThan(0);
 const origin=ids.get([...candidates][0]);
 await chooseTier(page,origin.tier);
 if(origin.tier>=3){
   const button=page.locator(`[data-league="${origin.id}"]`);
   if(!(await button.evaluate(el=>el.classList.contains('active')))){
     await button.evaluate(el=>{const details=el.closest('details');if(details)details.open=true});
     await button.click();
   }
 }
 const cupSymbols=await scanMarkers(page);
 expect(cupSymbols.has('🏅'),'1867 Cup final should display its medal marker in a finalist division').toBe(true);
});

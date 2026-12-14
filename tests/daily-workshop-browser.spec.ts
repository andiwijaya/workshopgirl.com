import { test, expect, type Page } from '@playwright/test';

const base = '/tools/workshop/';
const button = (page: Page, name: string) => page.getByRole('button', {name, exact:true});
async function intake(page: Page, plate = 'WG-DAILY-A', existing = false) {
  await page.goto(base + 'vehicle-intake/');
  await expect(page.locator('#main')).toHaveAttribute('data-workshop-mounted','true');
  if (existing) await page.getByLabel('Customer record').selectOption({index:1});
  else await page.getByLabel('Name *').fill('Synthetic Daily');
  await page.getByLabel('License plate *').fill(plate);
  await button(page,'Save intake').click();
  await page.locator('#continue-inspection').click();
}
async function order(page: Page) {
  await intake(page);
  await button(page,'Save inspection & estimate').click();
  await page.locator('#continue-work-order').click();
  await expect(page.locator('#main[data-workshop-step="work-order"]')).toHaveAttribute('data-workshop-mounted','true');
}

test('Work Order leaves only after a successful save or explicit discard', async ({page})=>{
  await order(page);
  const notes = page.getByLabel('Mechanic notes');
  const parts = page.getByRole('link',{name:'Open job parts in Parts Inventory'});
  const dialog = page.getByRole('dialog');
  await notes.fill('Keep this note');
  await expect(notes).toHaveValue('Keep this note');
  await expect(page.locator('#work-dirty')).toBeVisible();
  await parts.click();
  await expect(dialog).toBeVisible();
  await button(page,'Keep editing').click();
  await expect(notes).toHaveValue('Keep this note');
  await page.getByLabel('Work order number').fill('');
  await parts.click();
  await button(page,'Save and continue').click();
  await expect(page.locator('#work-order-error')).toBeVisible();
  await expect(notes).toHaveValue('Keep this note');
  await page.getByLabel('Work order number').fill('WO-SYNTHETIC');
  await parts.click();
  await button(page,'Save and continue').click();
  await expect(page).toHaveURL(/parts-inventory\/#job=/);
  await page.getByRole('link',{name:'Open Work Order',exact:true}).click();
  await expect(notes).toHaveValue('Keep this note');
  await notes.fill('Discard only this edit');
  await parts.click();
  await button(page,'Discard changes').click();
  await page.getByRole('link',{name:'Open Work Order',exact:true}).click();
  await expect(notes).toHaveValue('Keep this note');
});

for (const failure of ['quota','conflict']) test('Work Order protects notes on ' + failure, async ({page})=>{
  await order(page);
  const notes = page.getByLabel('Mechanic notes');
  await notes.fill('Needs saving');
  await expect(page.locator('#work-dirty')).toBeVisible();
  if (failure === 'conflict') {
    const second = await page.context().newPage();
    await second.goto(page.url());
    await second.getByLabel('Mechanic notes').fill('Saved elsewhere');
    await button(second,'Save Work Order').click();
    await expect(second.locator('#next-qc')).toBeVisible();
    await second.close();
  } else await page.evaluate(()=>{Storage.prototype.setItem=()=>{throw new DOMException('Full','QuotaExceededError');};});
  await page.getByRole('link',{name:'Open job parts in Parts Inventory'}).click();
  await button(page,'Save and continue').click();
  await expect(page.locator('#work-order-error')).toContainText(failure==='conflict'?'another tab':'full or unavailable');
  await expect(notes).toHaveValue('Needs saving');
  await expect(page).toHaveURL(/work-order\/#job=/);
  await expect(page.locator('#work-dirty')).toBeVisible();
});

test('approval message and link track pending, partial, accepted and changed scope',async ({page})=>{
  await intake(page);
  const save = button(page,'Save inspection & estimate');
  const approval = page.getByLabel('Customer approved');
  const next = page.locator('#continue-work-order');
  await page.getByRole('textbox',{name:'Recommended work'}).fill('First');
  await button(page,'Add recommended job').click();
  await page.getByRole('textbox',{name:'Recommended work'}).last().fill('Second');
  await save.click();
  for (let step=0;step<2;step++) {
    await expect(page.locator('#inspection-result')).toContainText('Waiting for customer approval');
    await expect(next).toBeHidden();
    await expect(page.locator('#review-approval')).toBeVisible();
    await approval.nth(step).check();
    if (step===0) {
      await expect(page.locator('#estimate-progress')).toContainText('1 of 2 approvals checked');
      await save.click();
    }
  }
  await page.getByLabel('Approved by (customer / authorized contact)').fill('Synthetic Daily');
  await save.click();
  await expect(next).toBeVisible();
  await expect(page.locator('#inspection-result')).toContainText('approval recorded');
  await page.getByLabel('Fixed cost').fill('50000');
  await expect(page.locator('#estimate-progress')).toContainText('Scope changed');
  await expect(next).toBeHidden();
  await save.click();
  await expect(page.locator('#inspection-result')).toContainText('required again');
  await expect(next).toBeHidden();
  await expect(approval.first()).not.toBeChecked();
  await page.locator('[data-step-link="work-order"]').click();
  await expect(page.locator('#work-order-context')).toContainText('blocked until estimate approval');
});

test('first saved stock and purchase need replace empty hints immediately',async ({page})=>{
  await page.goto(base+'parts-inventory/');
  const hint = page.locator('#workshop-empty');
  await expect(hint).toBeVisible();
  await page.getByLabel('Part name').fill('Daily Part');
  await page.getByLabel('SKU / part number').fill('WG-DAILY');
  await page.getByLabel('Opening balance').fill('1');
  await page.getByLabel('Minimum stock').fill('2');
  await button(page,'Save part').click();
  await expect(hint).toBeHidden();
  await page.goto(base+'procurement/');
  await expect(hint).toBeVisible();
  await page.getByRole('combobox',{name:'Active Part',exact:true}).selectOption({index:1});
  await page.getByLabel('Quantity',{exact:true}).fill('1');
  await page.getByLabel('Reason',{exact:true}).fill('Demo');
  await button(page,'Create Purchase Need').click();
  await expect(hint).toBeHidden();
});

test('handover and navigation resolve the completed vehicle for a returning customer',async ({page})=>{
  await intake(page);
  await intake(page,'WG-DAILY-B',true);
  await button(page,'Save inspection & estimate').click();
  await page.locator('#continue-work-order').click();
  await page.getByLabel(/No repair performed/).check();
  await page.getByLabel('Reason / inspection-only finding').fill('Demo visit');
  await page.getByRole('combobox',{name:'Status',exact:true}).selectOption('Complete');
  await button(page,'Save Work Order').click();
  await page.locator('#continue-qc').click();
  const checks = page.locator('select[name^="qccheck:"]');
  await expect(checks).toHaveCount(5);
  for (const row of await checks.all()) await row.selectOption('Pass');
  await page.getByLabel('Final status').selectOption('Ready for handover');
  await page.getByLabel('Recipient *').fill('Synthetic Daily');
  await page.getByLabel('Staff member handing over *').fill('Demo');
  await page.getByLabel('Handover date *').fill('2026-12-14');
  await page.getByLabel('Handover time *').fill('09:30');
  await button(page,'Complete job').click();
  await expect(page.locator('#job-completed')).toBeVisible();
  const viaTab = await page.locator('[data-step-link="service-history"]').getAttribute('href');
  expect(viaTab).toMatch(/service-history\/#job=.+/);
  await expect(page.locator('#completed-history')).toHaveAttribute('href',viaTab!);
  await page.reload();
  await expect(page.locator('#job-completed')).toBeVisible();
  await expect(page.locator('#completed-history')).toHaveAttribute('href',viaTab!);
  await page.locator('#completed-history').click();
  await expect(page.locator('#history-content')).toContainText('WG-DAILY-B');
  await expect(page.locator('#history-content')).not.toContainText('WG-DAILY-A');
  await expect(page.locator('#history-content')).not.toContainText('Not recorded km');
  await page.goto(base+'queue/');
  const card = page.locator('.queue-job').filter({hasText:'WG-DAILY-B'});
  await expect(card.getByRole('link',{name:/Billing/})).toHaveAttribute('href',viaTab!.replace('service-history','billing'));
  await card.getByRole('link',{name:'View Service History'}).click();
  await expect(page.locator('#history-content')).toContainText('WG-DAILY-B');
  await expect(page.locator('#history-content')).not.toContainText('WG-DAILY-A');
});

test('daily actions are above the fold at small, phone and desktop sizes', async ({page},info)=>{
  test.setTimeout(90000);
  const metrics: Array<[number,string,number,number]> = [];
  for (const [width,height] of [[360,740],[390,844],[1366,768]]) {
    await page.setViewportSize({width,height});
    for (const [path,selectors] of [
      [base+'vehicle-intake/', ['[name=existingCustomerId]', '[name=customerName]']],
      [base+'queue/', ['#queue-search']]
    ] as const) {
      if (path.endsWith('queue/') && width===360) {
        await page.getByLabel('Name *').fill('Demo');
        await page.getByLabel('License plate *').fill('DAILY-TEST');
        await button(page,'Save intake').click();
        await expect(page.locator('#continue-inspection')).toBeVisible();
      }
      await page.goto(path);
      await expect(page.locator('main')).toHaveAttribute('data-workshop-mounted','true');
      await page.evaluate(()=>document.fonts.ready);
      for (const selector of selectors) {
        const box = await page.locator(selector).boundingBox();
        expect(box).toBeTruthy();
        expect(box!.y).toBeGreaterThanOrEqual(0);
        expect(box!.y+box!.height).toBeLessThanOrEqual(height);
        metrics.push([width,selector,Math.round(box!.y),Math.round(box!.height)]);
      }
      if (info.project.name==='chromium-desktop') await page.screenshot({path:info.outputPath(width+'-'+path.split('/')[3]+'.png')});
    }
  }
  if(info.project.name==='chromium-desktop') console.log('WORKSHOP_METRICS',JSON.stringify(metrics));
});

test('Empty queue has one intake action and existing jobs do not push the new form down', async ({page})=>{
  await page.setViewportSize({width:360,height:740});
  await page.goto(base+'queue/');
  await expect(page.locator('#workshop-empty a, #queue-list a')).toHaveCount(1);
  await intake(page);
  await intake(page,'DAILY-SECOND',true);
  await page.goto(base+'vehicle-intake/');
  const choices = page.locator('#workshop-job-picker');
  await expect(choices.locator('summary')).toContainText('(2)');
  await expect(page.getByLabel('Name *')).toBeInViewport({ratio:1});
  await choices.locator('summary').press('Enter');
  await expect(choices.locator('a')).toHaveCount(2);
  await choices.getByRole('link',{name:/DAILY-SECOND/}).click();
  await expect(page.getByLabel('License plate *')).toHaveValue('DAILY-SECOND');
});

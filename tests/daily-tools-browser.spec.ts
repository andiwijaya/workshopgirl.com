import { test, expect } from '@playwright/test';
import { pngFixture } from './photo-fixtures.ts';

test('Start and resume are in view and every tool fits the phone', async ({ page }, info) => {
  test.setTimeout(120000);
  const metrics = [];
  for (const [width,height] of [[360,740], [390,844], [1366,768]]) {
    await page.setViewportSize({width,height});
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    const links = page.locator('.hero-actions a');
    await expect(links).toHaveCount(3);
    const positions = await links.evaluateAll(items => items.map(item => {
      const {top,bottom,height} = item.getBoundingClientRect();
      return [Math.round(top), Math.round(bottom), Math.round(height)];
    }));
    for (const [top,bottom,size] of positions) {
      expect(top).toBeGreaterThanOrEqual(0);
      expect(bottom).toBeLessThanOrEqual(height);
      expect(size).toBeGreaterThanOrEqual(44);
    }
    await expect(links.nth(2)).toHaveAttribute('href','/tools/workshop/queue/');
    await expect(page.locator('.analyzer-links a')).toHaveCount(4);
    const photo = page.locator('#analyze a[href="/tools/photo-measurement/"]');
    metrics.push({width,positions,photo:Math.round((await photo.boundingBox())!.y),height:await page.evaluate(()=>document.documentElement.scrollHeight)});
    if (info.project.name==='chromium-desktop') await page.screenshot({path:info.outputPath('daily-home-'+width+'.png')});
    await links.nth(2).focus();
    await expect(links.nth(2)).toBeFocused();
  }
  if (info.project.name==='chromium-desktop') console.log('HOME_METRICS',JSON.stringify(metrics));
  await page.setViewportSize({width:360,height:740});
  for (const slug of ['sound-analyzer','speaker-sound-analyzer','engine-sound-analyzer','photo-measurement','dsp-validation',
    ...['queue','vehicle-intake','inspection-estimate','work-order','qc-handover','service-history','billing','procurement','parts-inventory'].map(tool=>'workshop/'+tool)]) {
    const response = await page.goto('/tools/'+slug+'/');
    expect(response!.ok(),slug).toBe(true);
    await page.evaluate(()=>document.fonts.ready);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),slug).toBe(true);
    await expect(page.locator('h1')).toHaveCount(1);
    if (info.project.name==='chromium-desktop') await page.screenshot({path:info.outputPath('phone-'+slug.replace('/','-')+'.png')});
  }
});

test('Result shortcuts move keyboard focus without replacing the private job fragment', async ({page})=>{
  for (const tool of ['sound-analyzer','engine-sound-analyzer']) {
    // Hold the lazy engine bundle until all shortcuts have worked. An early
    // Enter must work even if the audio module has not arrived yet.
    const engine = tool === 'engine-sound-analyzer';
    const engineBundle = /\/_astro\/controller\.[\w-]+\.js$/;
    let release = () => {};
    const pending = new Promise<void>(resolve => { release = resolve; });
    if (engine) await page.route(engineBundle, async route => {
      await pending;
      await route.continue();
    });
    try {
      const requested = engine ? page.waitForRequest(engineBundle) : undefined;
      await page.goto('/tools/'+tool+'/#job=daily-synthetic',{waitUntil:'domcontentloaded'});
      await requested;
      const shortcuts = page.locator('[data-result-target]');
      await expect(shortcuts).toHaveCount(engine?3:1);
      for (const button of await shortcuts.all()) {
        const id = await button.getAttribute('data-result-target');
        await button.press('Enter');
        await expect(page.locator('#'+id)).toBeFocused();
        await expect(page).toHaveURL(/#job=daily-synthetic$/);
      }
    } finally {
      release();
    }
  }
});

test('Known signal validation across seven cases and three sample rates', async ({page})=>{
  test.setTimeout(150000);
  await page.goto('/tools/dsp-validation/');
  const signals = page.locator('#reference-case option');
  await expect(signals).toHaveCount(7);
  for (const name of await signals.allTextContents()) {
    await page.locator('#reference-case').selectOption({ label:name });
    for (const rate of ['44100','48000','96000']) {
      await page.locator('#reference-rate').selectOption(rate);
      await page.locator('#run-reference').click();
      await expect(page.locator('#reference-status')).toContainText('PASS · '+name+' · '+rate+' Hz',{timeout:20000});
    }
  }
});

test('A 100 px reference of 10 mm yields 25 mm over 250 px', async ({page})=>{
  await page.goto('/tools/photo-measurement/');
  await page.locator('#photo-file').setInputFiles({name:'grid.png',mimeType:'image/png',buffer:pngFixture()});
  await expect(page.locator('#photo-status')).toContainText('Image opened locally');
  await page.locator('#photo-to-scale').click();
  await expect(page.locator('#photo-known')).toBeFocused();
  await page.locator('.photo-coordinates summary').click();
  for (const [x,y] of [[100,100],[200,100],[100,200],[350,200]]) {
    await page.locator('#photo-point-x').fill(String(x));
    await page.locator('#photo-point-y').fill(String(y));
    await page.locator('#photo-add-point').click();
    if (x===200) await page.locator('#photo-reference').click();
  }
  await expect(page.locator('#photo-list')).toContainText('25 mm');
  await page.locator('#photo-to-export').click();
  await expect(page.locator('#photo-export-heading')).toBeFocused();
  await expect(page.locator('#photo-json')).toBeEnabled();
});

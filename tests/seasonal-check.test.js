import { test, expect } from '@playwright/test';

test('christmas theme - announcement bar visible above garland', async ({ page }) => {
  await page.goto('https://thestrandbrand.com/?theme=christmas');
  await page.waitForLoadState('networkidle');
  
  await page.screenshot({ path: 'christmas-verify.png', fullPage: true });
  
  const announcementBar = page.locator('.announcement-bar').first();
  await expect(announcementBar).toBeVisible();
  
  const abBox = await announcementBar.boundingBox();
  const garland = page.locator('.xm-garland').first();
  const garlandBox = await garland.boundingBox();
  
  console.log('Announcement bar:', abBox);
  console.log('Garland:', garlandBox);
  
  if (abBox && garlandBox) {
    const garlandTop = garlandBox.y;
    const abBottom = abBox.y + abBox.height;
    const noOverlap = garlandTop >= abBottom;
    console.log('No overlap (garland below bar):', noOverlap);
    expect(noOverlap).toBe(true);
  }
  
  await page.close();
});

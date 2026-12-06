import { test, expect } from '@playwright/test';

test('christmas theme - announcement bar visibility', async ({ page }) => {
  await page.goto('https://thestrandbrand.com/?theme=christmas');
  
  // Wait for page to fully load
  await page.waitForLoadState('networkidle');
  
  // Take full page screenshot
  await page.screenshot({ path: 'christmas-full.png', fullPage: true });
  
  // Check announcement bar visibility
  const announcementBar = page.locator('.announcement-bar').first();
  const isVisible = await announcementBar.isVisible();
  console.log('Announcement bar visible:', isVisible);
  
  // Get bounding boxes
  const abBox = await announcementBar.boundingBox();
  console.log('Announcement bar box:', abBox);
  
  // Check garland position
  const garland = page.locator('.xm-garland').first();
  const garlandBox = await garland.boundingBox();
  console.log('Garland box:', garlandBox);
  
  // Check if garland overlaps announcement bar
  if (abBox && garlandBox) {
    const overlapTop = Math.max(abBox.y, garlandBox.y);
    const overlapBottom = Math.min(abBox.y + abBox.height, garlandBox.y + garlandBox.height);
    const overlapLeft = Math.max(abBox.x, garlandBox.x);
    const overlapRight = Math.min(abBox.x + abBox.width, garlandBox.x + garlandBox.width);
    const hasOverlap = overlapBottom > overlapTop && overlapRight > overlapLeft;
    console.log('Overlap between announcement bar and garland:', hasOverlap);
    if (hasOverlap) {
      console.log('Overlap area:', {
        top: overlapTop,
        bottom: overlapBottom,
        left: overlapLeft,
        right: overlapRight,
        width: overlapRight - overlapLeft,
        height: overlapBottom - overlapTop
      });
    }
  }
  
  // Check decoration elements
  const decorations = [
    '.xm-garland',
    '.xm-hat',
    '.xm-bulb',
    '.xm-hang',
    '.xm-overlay',
    '.xm-cf'
  ];
  
  for (const dec of decorations) {
    const el = page.locator(dec).first();
    const count = await el.count();
    if (count > 0) {
      const box = await el.boundingBox();
      console.log(`${dec}: count=${count}, box=${JSON.stringify(box)}`);
    }
  }
  
  await page.close();
});

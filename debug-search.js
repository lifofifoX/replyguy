import puppeteer from 'puppeteer-core';
import { execSync } from 'child_process';

const chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

async function debug() {
  const browser = await puppeteer.launch({
    executablePath: chromePath,
    headless: false, // Show browser
    args: ['--window-size=1280,800']
  });

  const page = await browser.newPage();
  await page.setUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36');

  console.log('Navigating to search...');
  await page.goto('https://x.com/search?q=bitcoin&src=typed_query&f=live', {
    waitUntil: 'networkidle2',
    timeout: 30000
  });

  console.log('Waiting 5 seconds...');
  await new Promise(r => setTimeout(r, 5000));

  // Take screenshot
  await page.screenshot({ path: 'debug-search.png' });
  console.log('Screenshot saved to debug-search.png');

  // Check page content
  const content = await page.content();
  console.log('Page has login wall:', content.includes('Sign in'));
  console.log('Page has tweets:', content.includes('data-testid="tweet"'));

  // Keep browser open for inspection
  console.log('Browser open for 30 seconds...');
  await new Promise(r => setTimeout(r, 30000));

  await browser.close();
}

debug().catch(console.error);

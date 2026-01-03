#!/usr/bin/env node
/**
 * Manual X login helper
 * Opens a browser window - log in manually, then press Enter to save cookies
 */

import puppeteer from 'puppeteer-core';
import { writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import readline from 'readline';

const __dirname = dirname(fileURLToPath(import.meta.url));
const COOKIES_PATH = join(__dirname, 'src/data/x-cookies.json');

const CHROME_PATHS = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  process.env.CHROME_PATH
];

async function findChrome() {
  for (const p of CHROME_PATHS) {
    if (p) {
      try {
        const { execSync } = await import('child_process');
        execSync(`test -f "${p}"`);
        return p;
      } catch (e) {}
    }
  }
  return null;
}

async function main() {
  const chromePath = await findChrome();
  if (!chromePath) {
    console.error('Chrome not found!');
    process.exit(1);
  }

  console.log('Opening browser...\n');

  const browser = await puppeteer.launch({
    executablePath: chromePath,
    headless: false,
    args: ['--window-size=1280,900']
  });

  const page = await browser.newPage();
  await page.setUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36');

  await page.goto('https://x.com/login', { waitUntil: 'networkidle2' });

  console.log('╔════════════════════════════════════════════════════════╗');
  console.log('║  Log in to X in the browser window                     ║');
  console.log('║  Complete any verification (email/phone/captcha)       ║');
  console.log('║                                                        ║');
  console.log('║  Once you see your home feed, come back here and       ║');
  console.log('║  press ENTER to save your session                      ║');
  console.log('╚════════════════════════════════════════════════════════╝\n');

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  await new Promise(resolve => {
    rl.question('Press ENTER after logging in... ', resolve);
  });

  rl.close();

  // Save cookies
  const cookies = await page.cookies();
  writeFileSync(COOKIES_PATH, JSON.stringify(cookies, null, 2));

  console.log(`\n✓ Saved ${cookies.length} cookies to ${COOKIES_PATH}`);
  console.log('✓ Restart the server to use the logged-in session\n');

  await browser.close();
}

main().catch(console.error);

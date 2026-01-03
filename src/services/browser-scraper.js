import puppeteer from 'puppeteer-extra';
import StealthPlugin from 'puppeteer-extra-plugin-stealth';
import { execSync } from 'child_process';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import config from '../utils/config.js';

// Use stealth plugin to avoid detection
puppeteer.use(StealthPlugin());

const __dirname = dirname(fileURLToPath(import.meta.url));
const COOKIES_PATH = join(__dirname, '../data/x-cookies.json');

const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Human-like random delay - adds natural variation to timing
 * @param {number} base - Base delay in ms
 * @param {number} variance - Random variance as percentage (0.3 = ±30%)
 */
const humanDelay = async (base, variance = 0.3) => {
  const variation = base * variance * (Math.random() * 2 - 1);
  const actualDelay = Math.max(base + variation, 100);
  await delay(actualDelay);
};

/**
 * Simulate human reading time based on content length
 */
const readingPause = async (contentLength = 500) => {
  // Humans read ~200-300 words per minute, roughly 1000-1500 chars
  const baseTime = Math.min(contentLength / 10, 3000); // Max 3 seconds
  await humanDelay(Math.max(baseTime, 500), 0.4);
};

/**
 * Random short pause like a human would have between actions
 */
const thinkingPause = async () => {
  await humanDelay(800 + Math.random() * 1500, 0.2);
};

/**
 * Human-like scrolling - varies speed and distance
 */
const humanScroll = async (page, options = {}) => {
  const { minDistance = 300, maxDistance = 900, steps = null } = options;
  const scrollSteps = steps || (2 + Math.floor(Math.random() * 3)); // 2-4 scrolls

  for (let i = 0; i < scrollSteps; i++) {
    const distance = minDistance + Math.random() * (maxDistance - minDistance);

    // Smooth scroll in smaller increments like a human
    const increments = 3 + Math.floor(Math.random() * 3);
    const perIncrement = distance / increments;

    for (let j = 0; j < increments; j++) {
      await page.evaluate((d) => window.scrollBy(0, d), perIncrement);
      await delay(50 + Math.random() * 100); // Small delay between scroll increments
    }

    // Pause between scrolls like reading
    await humanDelay(1000 + Math.random() * 2000, 0.3);
  }
};

/**
 * Find Chrome/Chromium executable
 */
function findChrome() {
  const paths = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium-browser',
    process.env.CHROME_PATH
  ];

  for (const p of paths) {
    if (p) {
      try {
        execSync(`test -f "${p}"`);
        return p;
      } catch (e) {
        // Path doesn't exist
      }
    }
  }

  return null;
}

/**
 * Parse proxy URL into components
 */
function parseProxyUrl(proxyUrl) {
  if (!proxyUrl) return null;

  try {
    const url = new URL(proxyUrl);
    return {
      server: `${url.protocol}//${url.host}`,
      username: url.username || null,
      password: url.password || null
    };
  } catch (e) {
    console.error('Invalid proxy URL:', e.message);
    return null;
  }
}

class BrowserScraper {
  constructor() {
    this.browser = null;
    this.chromePath = findChrome();
    this.isLoggedIn = false;
    this.proxyConfig = parseProxyUrl(config.proxy?.url);
  }

  async init() {
    if (this.browser) return;

    if (!this.chromePath) {
      throw new Error('Chrome not found. Set CHROME_PATH environment variable.');
    }

    const args = [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-accelerated-2d-canvas',
      '--disable-gpu',
      '--window-size=1280,800'
    ];

    // Add proxy if configured
    if (this.proxyConfig) {
      args.push(`--proxy-server=${this.proxyConfig.server}`);
      console.log(`Using proxy: ${this.proxyConfig.server}`);
    }

    this.browser = await puppeteer.launch({
      executablePath: this.chromePath,
      headless: 'new',
      args
    });

    console.log('Browser launched');

    // Load cookies from env or file
    await this.loadCookies();
  }

  /**
   * Authenticate with proxy if credentials are configured
   */
  async authenticateProxy(page) {
    if (this.proxyConfig?.username && this.proxyConfig?.password) {
      await page.authenticate({
        username: this.proxyConfig.username,
        password: this.proxyConfig.password
      });
    }
  }

  /**
   * Load cookies from env (X_COOKIES) or saved file
   */
  async loadCookiesFromEnv() {
    if (config.x.cookies) {
      try {
        const cookies = JSON.parse(config.x.cookies);
        writeFileSync(COOKIES_PATH, JSON.stringify(cookies, null, 2));
        console.log(`Loaded ${cookies.length} cookies from X_COOKIES env`);
        return true;
      } catch (err) {
        console.error('Failed to parse X_COOKIES:', err.message);
      }
    }
    return false;
  }

  /**
   * Load saved cookies (from env or file)
   */
  async loadCookies() {
    // Try loading from env first
    await this.loadCookiesFromEnv();

    if (!existsSync(COOKIES_PATH)) return false;

    try {
      const cookies = JSON.parse(readFileSync(COOKIES_PATH, 'utf8'));
      // Format cookies for Puppeteer
      const formattedCookies = cookies.map(c => ({
        name: c.name,
        value: c.value,
        domain: c.domain,
        path: c.path || '/',
        httpOnly: c.httpOnly || false,
        secure: c.secure || true,
        sameSite: c.sameSite === 'no_restriction' ? 'None' : (c.sameSite || 'Lax')
      }));
      const page = await this.browser.newPage();
      await page.setCookie(...formattedCookies);
      await page.close();
      this.isLoggedIn = true;
      console.log(`Loaded ${cookies.length} X cookies`);
      return true;
    } catch (err) {
      console.error('Failed to load cookies:', err.message);
      return false;
    }
  }

  /**
   * Save cookies after login
   */
  async saveCookies(page) {
    try {
      const cookies = await page.cookies();
      writeFileSync(COOKIES_PATH, JSON.stringify(cookies, null, 2));
      this.isLoggedIn = true;
      console.log('Saved X cookies');
    } catch (err) {
      console.error('Failed to save cookies:', err.message);
    }
  }

  /**
   * Import cookies from JSON (exported from browser extension)
   */
  async importCookies(cookiesJson) {
    try {
      let cookies = typeof cookiesJson === 'string' ? JSON.parse(cookiesJson) : cookiesJson;

      // Handle different cookie formats from various extensions
      cookies = cookies.map(c => ({
        name: c.name,
        value: c.value,
        domain: c.domain || '.x.com',
        path: c.path || '/',
        httpOnly: c.httpOnly ?? true,
        secure: c.secure ?? true,
        sameSite: c.sameSite || 'None'
      }));

      writeFileSync(COOKIES_PATH, JSON.stringify(cookies, null, 2));
      this.isLoggedIn = true;
      console.log(`Imported ${cookies.length} cookies`);
      return true;
    } catch (err) {
      console.error('Failed to import cookies:', err.message);
      return false;
    }
  }

  /**
   * Login to X with username/password
   */
  async login(username, password) {
    await this.init();

    const page = await this.browser.newPage();
    await this.authenticateProxy(page);
    await page.setUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');

    try {
      console.log('Logging in to X...');
      await page.goto('https://x.com/i/flow/login', {
        waitUntil: 'networkidle2',
        timeout: 60000
      });

      await delay(2000);

      // Enter username
      await page.waitForSelector('input[autocomplete="username"]', { timeout: 10000 });
      await page.type('input[autocomplete="username"]', username, { delay: 50 });
      await delay(500);

      // Click next
      const nextButtons = await page.$$('button');
      for (const btn of nextButtons) {
        const text = await page.evaluate(el => el.innerText, btn);
        if (text.toLowerCase().includes('next')) {
          await btn.click();
          break;
        }
      }

      await delay(2000);

      // Enter password
      await page.waitForSelector('input[type="password"]', { timeout: 10000 });
      await page.type('input[type="password"]', password, { delay: 50 });
      await delay(500);

      // Click login
      const loginButtons = await page.$$('button');
      for (const btn of loginButtons) {
        const text = await page.evaluate(el => el.innerText, btn);
        if (text.toLowerCase().includes('log in')) {
          await btn.click();
          break;
        }
      }

      // Wait for user to complete any verification (up to 2 minutes)
      console.log('Waiting for login to complete (you may need to verify via email/phone)...');

      let attempts = 0;
      while (attempts < 24) {  // 2 minutes max
        await delay(5000);
        const url = page.url();

        if (url.includes('/home') || (!url.includes('/login') && !url.includes('/i/flow'))) {
          console.log('Login successful!');
          await this.saveCookies(page);

          // Relaunch in headless mode
          await this.browser.close();
          this.browser = null;

          return true;
        }

        attempts++;
        if (attempts % 4 === 0) {
          console.log(`Still waiting for login... (${attempts * 5}s)`);
        }
      }

      console.log('Login timed out - please complete verification faster next time');
      return false;
    } catch (err) {
      console.error('Login error:', err.message);
      return false;
    } finally {
      // Don't close the page yet if still logging in
    }
  }

  async close() {
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
      this.isLoggedIn = false;
    }
  }

  /**
   * Create a new page with cookies applied and bandwidth optimization
   */
  async newPage() {
    const page = await this.browser.newPage();
    await this.authenticateProxy(page);
    await page.setUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');

    // Block heavy resources to save bandwidth
    await page.setRequestInterception(true);
    page.on('request', (req) => {
      const resourceType = req.resourceType();
      const url = req.url();

      // Block images, media, fonts, and tracking
      if (['image', 'media', 'font', 'websocket'].includes(resourceType)) {
        req.abort();
      } else if (url.includes('analytics') || url.includes('tracking') || url.includes('ads')) {
        req.abort();
      } else {
        req.continue();
      }
    });

    // Apply saved cookies before navigating
    if (existsSync(COOKIES_PATH)) {
      try {
        const cookies = JSON.parse(readFileSync(COOKIES_PATH, 'utf8'));
        // Format cookies for Puppeteer
        const formattedCookies = cookies.map(c => ({
          name: c.name,
          value: c.value,
          domain: c.domain,
          path: c.path || '/',
          httpOnly: c.httpOnly || false,
          secure: c.secure || true,
          sameSite: c.sameSite === 'no_restriction' ? 'None' : (c.sameSite || 'Lax')
        }));
        await page.setCookie(...formattedCookies);
      } catch (e) {
        console.error('Cookie apply error:', e.message);
      }
    }

    return page;
  }

  /**
   * Get tweets from For You feed (requires login)
   */
  async getForYouFeed(options = {}) {
    await this.init();

    const page = await this.newPage();
    const tweets = [];

    // Debug: check if we're logged in
    console.log('  Cookies loaded, navigating to home...');

    try {
      console.log('  Loading For You feed...');
      await page.goto('https://x.com/home', {
        waitUntil: 'networkidle2',
        timeout: 30000
      });

      // Human-like initial page load wait
      await humanDelay(3000, 0.4);

      // Check if we got redirected to login
      const currentUrl = page.url();
      if (currentUrl.includes('/login') || currentUrl.includes('/i/flow')) {
        console.log('  Not logged in - redirected to login page');
        return [];
      }
      console.log('  On home page, extracting tweets...');

      // Human-like scrolling to load tweets
      await humanScroll(page, { steps: 2 + Math.floor(Math.random() * 2) });

      // Debug: count articles on page
      const articleCount = await page.evaluate(() => {
        return document.querySelectorAll('article').length;
      });
      console.log(`  Found ${articleCount} article elements on page`);

      // Extract tweets
      const tweetData = await page.evaluate(() => {
        const tweets = [];
        const articles = document.querySelectorAll('article[data-testid="tweet"]');

        // Helper to get full tweet text
        const getFullTweetText = (article) => {
          const textEl = article.querySelector('[data-testid="tweetText"]');
          if (!textEl) return '';
          return textEl.innerText.trim();
        };

        for (const article of articles) {
          try {
            const text = getFullTweetText(article);

            const linkEl = article.querySelector('a[href*="/status/"]');
            const rawLink = linkEl?.href || '';
            const idMatch = rawLink.match(/status\/(\d+)/);
            const id = idMatch ? idMatch[1] : null;

            const userMatch = rawLink.match(/x\.com\/([^/]+)\/status/);
            const username = userMatch ? userMatch[1] : null;

            // Build clean link without /analytics or other suffixes
            const link = id && username ? `https://x.com/${username}/status/${id}` : '';

            const getMetric = (testId) => {
              const el = article.querySelector(`[data-testid="${testId}"]`);
              const text = el?.getAttribute('aria-label') || '';
              const match = text.match(/(\d[\d,]*)/);
              return match ? parseInt(match[1].replace(/,/g, ''), 10) : 0;
            };

            const timeEl = article.querySelector('time');
            const createdAt = timeEl?.getAttribute('datetime') || null;

            if (id && text && username) {
              tweets.push({
                id,
                text,
                username,
                link,
                createdAt,
                metrics: {
                  like_count: getMetric('like'),
                  retweet_count: getMetric('retweet'),
                  reply_count: getMetric('reply')
                }
              });
            }
          } catch (e) {
            // Skip
          }
        }

        return tweets;
      });

      for (const t of tweetData) {
        tweets.push({
          id: t.id,
          text: t.text,
          author: {
            username: t.username,
            name: t.username,
            followers_count: 0
          },
          metrics: t.metrics,
          createdAt: new Date(t.createdAt),
          link: t.link,
          source: 'foryou'
        });
      }

      console.log(`  Found ${tweets.length} For You tweets`);
    } catch (err) {
      console.error('  Error getting For You feed:', err.message);
    } finally {
      await page.close();
    }

    return tweets.slice(0, options.limit || 50);
  }

  /**
   * Get tweets from a user's profile
   */
  async getUserTweets(username, options = {}) {
    await this.init();

    const page = await this.browser.newPage();
    await this.authenticateProxy(page);
    const tweets = [];

    try {
      // Set a realistic user agent
      await page.setUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');

      // Navigate to user profile
      console.log(`  Loading @${username}...`);
      await page.goto(`https://x.com/${username}`, {
        waitUntil: 'networkidle2',
        timeout: 30000
      });

      // Human-like wait for page to load
      await humanDelay(2000, 0.4);

      // Human-like scrolling to get past pinned tweets
      await humanScroll(page, { steps: 2 + Math.floor(Math.random() * 2) });

      // Debug: check page content
      const articleCount = await page.evaluate(() => document.querySelectorAll('article').length);
      if (articleCount === 0) {
        // Check if there's a login prompt or error
        const pageText = await page.evaluate(() => document.body?.innerText?.slice(0, 500) || '');
        console.log(`  Page content: ${pageText.slice(0, 200)}...`);
      }

      // Extract tweet data
      const tweetData = await page.evaluate((username) => {
        const tweets = [];
        const articles = document.querySelectorAll('article[data-testid="tweet"]');

        // Helper to get full tweet text including all spans
        const getFullTweetText = (article) => {
          const textEl = article.querySelector('[data-testid="tweetText"]');
          if (!textEl) return '';

          let text = '';
          const walker = document.createTreeWalker(textEl, NodeFilter.SHOW_TEXT, null, false);
          let node;
          while (node = walker.nextNode()) {
            text += node.textContent;
          }
          return text.trim();
        };

        for (const article of articles) {
          try {
            const text = getFullTweetText(article);

            // Get link (contains tweet ID)
            const linkEl = article.querySelector('a[href*="/status/"]');
            const rawLink = linkEl?.href || '';
            const idMatch = rawLink.match(/status\/(\d+)/);
            const id = idMatch ? idMatch[1] : null;

            // Build clean link without /analytics or other suffixes
            const link = id ? `https://x.com/${username}/status/${id}` : '';

            // Get metrics
            const getMetric = (testId) => {
              const el = article.querySelector(`[data-testid="${testId}"]`);
              const text = el?.getAttribute('aria-label') || '';
              const match = text.match(/(\d[\d,]*)/);
              return match ? parseInt(match[1].replace(/,/g, ''), 10) : 0;
            };

            // Get time
            const timeEl = article.querySelector('time');
            const createdAt = timeEl?.getAttribute('datetime') || null;

            if (id && text) {
              tweets.push({
                id,
                text,
                link: link || `https://x.com/${username}/status/${id}`,
                createdAt,
                metrics: {
                  like_count: getMetric('like'),
                  retweet_count: getMetric('retweet'),
                  reply_count: getMetric('reply')
                }
              });
            }
          } catch (e) {
            // Skip this tweet if parsing fails
          }
        }

        return tweets;
      }, username);

      // Get user info
      const userInfo = await page.evaluate(() => {
        const nameEl = document.querySelector('[data-testid="UserName"]');
        const name = nameEl?.querySelector('span')?.innerText || '';

        // Parse follower count - handles 2.4M, 150K, 1,234 etc
        const parseFollowers = (text) => {
          if (!text) return 0;
          const cleaned = text.toLowerCase().replace(/,/g, '').trim();
          const match = cleaned.match(/([\d.]+)\s*(k|m|b)?/);
          if (!match) return 0;

          let num = parseFloat(match[1]);
          const suffix = match[2];
          if (suffix === 'k') num *= 1000;
          else if (suffix === 'm') num *= 1000000;
          else if (suffix === 'b') num *= 1000000000;

          return Math.round(num);
        };

        // Search entire page for "X Followers" pattern
        const bodyText = document.body?.innerText || '';
        // Try multiple patterns
        let followerMatch = bodyText.match(/([\d,.]+)\s*Followers/i);
        if (!followerMatch) {
          followerMatch = bodyText.match(/([\d.]+[KMB])\s*Followers/i);
        }
        const followersText = followerMatch ? followerMatch[1] : '0';
        const followers = parseFollowers(followersText);

        // Debug output
        const debugMatch = bodyText.slice(0, 2000).match(/.{0,20}[Ff]ollowers.{0,20}/);

        return { name, followers, debug: debugMatch?.[0] || 'no match' };
      });

      if (userInfo.debug && userInfo.followers === 0) {
        console.log(`  Follower debug for @${username}: ${userInfo.debug}`);
      }

      // Format tweets - keep all, scoring will prioritize recent ones
      for (const t of tweetData) {
        const createdAt = new Date(t.createdAt);
        tweets.push({
          id: t.id,
          text: t.text,
          author: {
            username,
            name: userInfo.name,
            followers_count: userInfo.followers
          },
          metrics: t.metrics,
          createdAt,
          link: t.link
        });
      }

      // Sort by newest first
      tweets.sort((a, b) => b.createdAt - a.createdAt);

      console.log(`  Found ${tweets.length} tweets`);
    } catch (err) {
      console.error(`  Error scraping @${username}:`, err.message);
    } finally {
      await page.close();
    }

    return tweets.slice(0, options.limit || 20);
  }

  /**
   * Search for tweets
   */
  async searchTweets(query, options = {}) {
    await this.init();

    const page = await this.browser.newPage();
    await this.authenticateProxy(page);
    const tweets = [];

    try {
      await page.setUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');

      // Navigate to search - use f=live for latest tweets
      const searchUrl = `https://x.com/search?q=${encodeURIComponent(query)}&src=typed_query&f=live`;
      console.log(`  Searching: ${query}`);
      await page.goto(searchUrl, {
        waitUntil: 'networkidle2',
        timeout: 30000
      });

      // Human-like wait for search results
      await humanDelay(2000, 0.4);

      // Human-like scroll through results
      await humanScroll(page, { steps: 1 + Math.floor(Math.random() * 2) });

      // Extract tweets
      const tweetData = await page.evaluate(() => {
        const tweets = [];
        const articles = document.querySelectorAll('article[data-testid="tweet"]');

        // Helper to get full tweet text including all spans
        const getFullTweetText = (article) => {
          const textEl = article.querySelector('[data-testid="tweetText"]');
          if (!textEl) return '';

          let text = '';
          const walker = document.createTreeWalker(textEl, NodeFilter.SHOW_TEXT, null, false);
          let node;
          while (node = walker.nextNode()) {
            text += node.textContent;
          }
          return text.trim();
        };

        for (const article of articles) {
          try {
            const text = getFullTweetText(article);

            const linkEl = article.querySelector('a[href*="/status/"]');
            const rawLink = linkEl?.href || '';
            const idMatch = rawLink.match(/status\/(\d+)/);
            const id = idMatch ? idMatch[1] : null;

            // Get username from link
            const userMatch = rawLink.match(/x\.com\/([^/]+)\/status/);
            const username = userMatch ? userMatch[1] : null;

            // Build clean link without /analytics or other suffixes
            const link = id && username ? `https://x.com/${username}/status/${id}` : '';

            // Get display name
            const userNameEl = article.querySelector('[data-testid="User-Name"]');
            const name = userNameEl?.querySelector('span')?.innerText || '';

            const getMetric = (testId) => {
              const el = article.querySelector(`[data-testid="${testId}"]`);
              const text = el?.getAttribute('aria-label') || '';
              const match = text.match(/(\d[\d,]*)/);
              return match ? parseInt(match[1].replace(/,/g, ''), 10) : 0;
            };

            const timeEl = article.querySelector('time');
            const createdAt = timeEl?.getAttribute('datetime') || null;

            if (id && text && username) {
              tweets.push({
                id,
                text,
                username,
                name,
                link,
                createdAt,
                metrics: {
                  like_count: getMetric('like'),
                  retweet_count: getMetric('retweet'),
                  reply_count: getMetric('reply')
                }
              });
            }
          } catch (e) {
            // Skip
          }
        }

        return tweets;
      });

      // Format all tweets - scoring handles freshness
      for (const t of tweetData) {
        const createdAt = new Date(t.createdAt);
        tweets.push({
          id: t.id,
          text: t.text,
          author: {
            username: t.username,
            name: t.name,
            followers_count: 0
          },
          metrics: t.metrics,
          createdAt,
          link: t.link
        });
      }

      // Sort by newest first
      tweets.sort((a, b) => b.createdAt - a.createdAt);

      console.log(`  Found ${tweets.length} tweets`);
    } catch (err) {
      console.error(`  Error searching "${query}":`, err.message);
    } finally {
      await page.close();
    }

    return tweets.slice(0, options.limit || 20);
  }

  /**
   * Get viral/trending tweets by searching popular terms
   */
  async getTrendingTweets(options = {}) {
    await this.init();

    const allTweets = [];
    const seenIds = new Set();

    // Viral phrases and trending topics that get engagement
    const viralSearches = [
      '"this is insane"',
      '"breaking news"',
      '"nobody is talking about"',
      '"hot take"',
      '"unpopular opinion"',
      '"ratio"',
      '"can\'t believe"',
      '"holy shit"',
      '"bro what"',
      '"not gonna lie"',
      '"I\'m crying"',
      '"I can\'t"',
      '"this is crazy"',
      '"breaking"',
      '"just announced"'
    ];

    // Pick 2 random searches (reduced to save bandwidth)
    const shuffled = [...viralSearches].sort(() => Math.random() - 0.5);
    const toSearch = shuffled.slice(0, 2);

    for (const query of toSearch) {
      const page = await this.browser.newPage();
      await this.authenticateProxy(page);

      try {
        await page.setUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');

        const searchUrl = `https://x.com/search?q=${encodeURIComponent(query)}&src=typed_query&f=live`;
        console.log(`  Searching: ${query}`);
        await page.goto(searchUrl, {
          waitUntil: 'networkidle2',
          timeout: 30000
        });

        // Human-like wait for results
        await humanDelay(1500, 0.4);

        // Human-like scroll
        await humanScroll(page, { steps: 1 });

        // Extract tweets
        const tweetData = await page.evaluate(() => {
          const tweets = [];
          const articles = document.querySelectorAll('article[data-testid="tweet"]');

          // Helper to get full tweet text including all spans
          const getFullTweetText = (article) => {
            const textEl = article.querySelector('[data-testid="tweetText"]');
            if (!textEl) return '';

            let text = '';
            const walker = document.createTreeWalker(textEl, NodeFilter.SHOW_TEXT, null, false);
            let node;
            while (node = walker.nextNode()) {
              text += node.textContent;
            }
            return text.trim();
          };

          for (const article of articles) {
            try {
              const text = getFullTweetText(article);

              const linkEl = article.querySelector('a[href*="/status/"]');
              const rawLink = linkEl?.href || '';
              const idMatch = rawLink.match(/status\/(\d+)/);
              const id = idMatch ? idMatch[1] : null;

              const userMatch = rawLink.match(/x\.com\/([^/]+)\/status/);
              const username = userMatch ? userMatch[1] : null;

              // Build clean link without /analytics or other suffixes
              const link = id && username ? `https://x.com/${username}/status/${id}` : '';

              const getMetric = (testId) => {
                const el = article.querySelector(`[data-testid="${testId}"]`);
                const text = el?.getAttribute('aria-label') || '';
                const match = text.match(/(\d[\d,]*)/);
                return match ? parseInt(match[1].replace(/,/g, ''), 10) : 0;
              };

              const timeEl = article.querySelector('time');
              const createdAt = timeEl?.getAttribute('datetime') || null;

              if (id && text && username) {
                tweets.push({
                  id,
                  text,
                  username,
                  link,
                  createdAt,
                  metrics: {
                    like_count: getMetric('like'),
                    retweet_count: getMetric('retweet'),
                    reply_count: getMetric('reply')
                  }
                });
              }
            } catch (e) {
              // Skip
            }
          }

          return tweets;
        });

        // Format and dedupe
        for (const t of tweetData) {
          if (seenIds.has(t.id)) continue;
          seenIds.add(t.id);

          allTweets.push({
            id: t.id,
            text: t.text,
            author: {
              username: t.username,
              name: t.username,
              followers_count: 0
            },
            metrics: t.metrics,
            createdAt: new Date(t.createdAt),
            link: t.link,
            source: 'viral'
          });
        }

        console.log(`  Found ${tweetData.length} tweets`);
      } catch (err) {
        console.error(`  Error searching "${query}":`, err.message);
      } finally {
        await page.close();
      }

      // Pause between searches like a human browsing
      await thinkingPause();
    }

    console.log(`  Total viral tweets: ${allTweets.length}`);
    return allTweets.slice(0, options.limit || 40);
  }

  /**
   * Curate the For You feed - click on interesting tweets to train the algorithm
   * This is a more natural browsing pattern that also curates future recommendations
   */
  async curateForYou(options = {}) {
    await this.init();

    const page = await this.newPage();
    const opportunities = [];
    const seenIds = new Set();
    const clickedTweets = [];

    // Criteria for clicking (trains the algorithm)
    const clickCriteria = {
      minEngagement: options.minEngagement || 50,  // likes + RTs + replies
      keywords: options.keywords || [
        'ai', 'gpt', 'claude', 'openai', 'anthropic', 'llm', 'chatgpt',
        'crypto', 'bitcoin', 'btc', 'eth', 'web3',
        'startup', 'founder', 'tech', 'silicon valley',
        'breaking', 'just announced', 'thread', 'hot take',
        'viral', 'ratio', 'insane', 'wild'
      ],
      randomClickChance: 0.15
    };

    // Criteria for collecting opportunities (lower bar than clicking)
    const collectCriteria = {
      minEngagement: 10,
      maxAge: options.maxAge || 6  // hours
    };

    console.log('  Curating For You feed...');

    try {
      await page.goto('https://x.com/home', {
        waitUntil: 'networkidle2',
        timeout: 30000
      });

      await humanDelay(3000, 0.4);

      // Check if logged in
      const currentUrl = page.url();
      if (currentUrl.includes('/login') || currentUrl.includes('/i/flow')) {
        console.log('  Not logged in - redirected to login page');
        return { opportunities: [], clicked: 0 };
      }

      // Browse through the feed naturally
      const scrollSessions = 4 + Math.floor(Math.random() * 3); // 4-6 scroll sessions

      for (let session = 0; session < scrollSessions; session++) {
        console.log(`  Browse session ${session + 1}/${scrollSessions}...`);

        // Extract visible tweets
        const visibleTweets = await page.evaluate(() => {
          const tweets = [];
          const articles = document.querySelectorAll('article[data-testid="tweet"]');

          const getFullTweetText = (article) => {
            const textEl = article.querySelector('[data-testid="tweetText"]');
            if (!textEl) return '';
            return textEl.innerText.trim();
          };

          for (const article of articles) {
            try {
              const text = getFullTweetText(article);
              const linkEl = article.querySelector('a[href*="/status/"]');
              const rawLink = linkEl?.href || '';
              const idMatch = rawLink.match(/status\/(\d+)/);
              const id = idMatch ? idMatch[1] : null;

              const userMatch = rawLink.match(/x\.com\/([^/]+)\/status/);
              const username = userMatch ? userMatch[1] : null;

              const getMetric = (testId) => {
                const el = article.querySelector(`[data-testid="${testId}"]`);
                const ariaLabel = el?.getAttribute('aria-label') || '';
                const match = ariaLabel.match(/(\d[\d,]*)/);
                return match ? parseInt(match[1].replace(/,/g, ''), 10) : 0;
              };

              const timeEl = article.querySelector('time');
              const createdAt = timeEl?.getAttribute('datetime') || null;

              // Get bounding rect for clicking
              const rect = article.getBoundingClientRect();

              if (id && text && username) {
                tweets.push({
                  id,
                  text,
                  username,
                  link: `https://x.com/${username}/status/${id}`,
                  createdAt,
                  metrics: {
                    like_count: getMetric('like'),
                    retweet_count: getMetric('retweet'),
                    reply_count: getMetric('reply')
                  },
                  rect: {
                    top: rect.top,
                    left: rect.left,
                    width: rect.width,
                    height: rect.height
                  }
                });
              }
            } catch (e) {
              // Skip
            }
          }

          return tweets;
        });

        let sessionClicks = 0;

        // Process all visible tweets
        for (const tweet of visibleTweets) {
          if (seenIds.has(tweet.id)) continue;
          seenIds.add(tweet.id);

          const engagement = (tweet.metrics?.like_count || 0) +
                           (tweet.metrics?.retweet_count || 0) +
                           (tweet.metrics?.reply_count || 0);

          // Check age
          let ageHours = 24;
          if (tweet.createdAt) {
            ageHours = (Date.now() - new Date(tweet.createdAt).getTime()) / (1000 * 60 * 60);
          }

          // Skip tweets older than max age
          if (ageHours > collectCriteria.maxAge) continue;

          // Collect as opportunity if meets minimum engagement (regardless of clicking)
          if (engagement >= collectCriteria.minEngagement) {
            opportunities.push({
              id: tweet.id,
              text: tweet.text,
              author: {
                username: tweet.username,
                name: tweet.username,
                followers_count: 0
              },
              metrics: tweet.metrics,
              createdAt: new Date(tweet.createdAt),
              link: tweet.link,
              source: 'curated'
            });
          }

          // Decide whether to click (for algorithm training)
          const textLower = tweet.text.toLowerCase();
          const hasKeyword = clickCriteria.keywords.some(kw => textLower.includes(kw.toLowerCase()));
          const hasHighEngagement = engagement >= clickCriteria.minEngagement;
          const randomClick = Math.random() < clickCriteria.randomClickChance;

          const shouldClick = (hasKeyword && hasHighEngagement) || (hasHighEngagement && randomClick);

          // Only click if in viewport and haven't clicked too many this session
          if (shouldClick && sessionClicks < 2 && tweet.rect.top > 0 && tweet.rect.top < 600) {
            console.log(`    Clicking: @${tweet.username} (${engagement} engagement)`);

            try {
              const clickX = tweet.rect.left + tweet.rect.width / 2;
              const clickY = tweet.rect.top + tweet.rect.height / 2;

              await page.mouse.click(clickX, clickY);
              clickedTweets.push(tweet.id);
              sessionClicks++;

              // Wait like we're reading the tweet
              await humanDelay(2000 + Math.random() * 3000, 0.3);

              // Go back to feed
              await page.goBack({ waitUntil: 'networkidle2' });
              await humanDelay(1500, 0.3);

            } catch (clickErr) {
              console.log(`    Click failed: ${clickErr.message}`);
            }
          }
        }

        // Scroll down naturally
        await humanScroll(page, { steps: 2 + Math.floor(Math.random() * 2) });

        // Random pause between sessions
        await thinkingPause();
      }

      console.log(`  Curated: clicked ${clickedTweets.length} tweets, found ${opportunities.length} opportunities`);

    } catch (err) {
      console.error('  Error curating For You:', err.message);
    } finally {
      await page.close();
    }

    return {
      opportunities,
      clicked: clickedTweets.length
    };
  }

  /**
   * Score a tweet - heavily penalizes old tweets
   */
  scoreTweet(tweet) {
    const likes = tweet.metrics?.like_count || 0;
    const retweets = tweet.metrics?.retweet_count || 0;
    const replies = tweet.metrics?.reply_count || 0;
    const followers = tweet.author?.followers_count || 1000;

    const engagement = likes + (retweets * 2) + (replies * 3);
    const reachMultiplier = Math.log10(Math.max(followers, 100)) / 5;

    // Freshness: decay over days, not hours
    // 0-6 hours: 1.0, 6-24 hours: 0.8, 1-3 days: 0.5, 3-7 days: 0.2, 7+ days: 0.05
    let freshnessBonus = 0.05;
    if (tweet.createdAt) {
      const ageHours = (Date.now() - new Date(tweet.createdAt).getTime()) / (1000 * 60 * 60);
      if (ageHours < 6) freshnessBonus = 1.0;
      else if (ageHours < 24) freshnessBonus = 0.8;
      else if (ageHours < 72) freshnessBonus = 0.5;
      else if (ageHours < 168) freshnessBonus = 0.2;
      else freshnessBonus = 0.05;
    }

    const score = engagement * reachMultiplier * freshnessBonus;
    const ageDays = tweet.createdAt
      ? Math.round((Date.now() - new Date(tweet.createdAt).getTime()) / (1000 * 60 * 60 * 24))
      : 0;

    return {
      score: Math.round(score * 100) / 100,
      breakdown: {
        engagement,
        followers,
        reachMultiplier: Math.round(reachMultiplier * 100) / 100,
        freshnessBonus,
        ageDays
      }
    };
  }
}

export default new BrowserScraper();

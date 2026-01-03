import { createServer } from 'http';
import { readFileSync, existsSync } from 'fs';
import { join, extname } from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

import config from './utils/config.js';
import opportunityFinder from './services/opportunity-finder.js';
import replyDrafter from './services/reply-drafter.js';
import analytics from './services/analytics.js';
import browserScraper from './services/browser-scraper.js';
import newsContext from './services/news-context.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(__dirname, '../public');

const MIME_TYPES = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon'
};

/**
 * Parse JSON body from request
 */
async function parseBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

/**
 * Send JSON response
 */
function sendJson(res, data, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

/**
 * Serve static file
 */
function serveStatic(res, filePath) {
  if (!existsSync(filePath)) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }

  const ext = extname(filePath);
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  const content = readFileSync(filePath);

  res.writeHead(200, { 'Content-Type': mime });
  res.end(content);
}

/**
 * API Routes
 */
const routes = {
  // Get opportunities from database
  'GET /api/opportunities': async (req, res) => {
    const opportunities = opportunityFinder.getTop(50);
    const stats = opportunityFinder.getStats();
    sendJson(res, { opportunities, stats });
  },

  // Clear all data
  'POST /api/clear': async (req, res) => {
    try {
      const database = (await import('./services/database.js')).default;
      database.clearAll();
      sendJson(res, { success: true, message: 'Database cleared' });
    } catch (err) {
      console.error('Clear error:', err);
      sendJson(res, { error: err.message }, 500);
    }
  },

  // Fetch a tweet by URL
  'POST /api/fetch-tweet': async (req, res) => {
    try {
      const body = await parseBody(req);
      const { url } = body;

      if (!url) {
        return sendJson(res, { error: 'Missing URL' }, 400);
      }

      // Extract tweet ID and username from URL
      const match = url.match(/(?:twitter|x)\.com\/([^/]+)\/status\/(\d+)/);
      if (!match) {
        return sendJson(res, { error: 'Invalid tweet URL' }, 400);
      }

      const [, username, tweetId] = match;

      // Use browser scraper to get the tweet
      const browserScraper = (await import('./services/browser-scraper.js')).default;
      await browserScraper.init();

      const page = await browserScraper.newPage();
      try {
        await page.goto(`https://x.com/${username}/status/${tweetId}`, {
          waitUntil: 'networkidle2',
          timeout: 30000
        });

        // Wait for tweet content to load
        try {
          await page.waitForSelector('article[data-testid="tweet"]', { timeout: 10000 });
        } catch (waitErr) {
          // Check if we hit a login wall or error page
          const pageContent = await page.evaluate(() => document.body?.innerText?.slice(0, 500) || '');
          console.error('Tweet page did not load. Content:', pageContent.slice(0, 200));
          await page.close();
          return sendJson(res, { error: 'Tweet page did not load - may need to re-login to X' }, 500);
        }

        await new Promise(r => setTimeout(r, 1000));

        // Scroll to load replies
        for (let i = 0; i < 3; i++) {
          await page.evaluate(() => window.scrollBy(0, 600));
          await new Promise(r => setTimeout(r, 500));
        }

        const tweetData = await page.evaluate((originalUsername) => {
          const articles = document.querySelectorAll('article[data-testid="tweet"]');
          if (!articles.length) return null;

          // First article is the main tweet
          const mainArticle = articles[0];
          const textEl = mainArticle.querySelector('[data-testid="tweetText"]');
          const text = textEl?.innerText || '';

          const getMetric = (article, testId) => {
            const el = article.querySelector(`[data-testid="${testId}"]`);
            const text = el?.getAttribute('aria-label') || '';
            const match = text.match(/(\d[\d,]*)/);
            return match ? parseInt(match[1].replace(/,/g, ''), 10) : 0;
          };

          const timeEl = mainArticle.querySelector('time');
          const createdAt = timeEl?.getAttribute('datetime') || '';

          // Get top replies (skip the main tweet)
          const topReplies = [];
          for (let i = 1; i < Math.min(articles.length, 6); i++) {
            const article = articles[i];
            const replyTextEl = article.querySelector('[data-testid="tweetText"]');
            const replyText = replyTextEl?.innerText || '';

            // Get reply author
            const linkEl = article.querySelector('a[href*="/status/"]');
            const href = linkEl?.href || '';
            const userMatch = href.match(/x\.com\/([^/]+)\/status/);
            const replyUsername = userMatch ? userMatch[1] : '';

            // Skip if it's the original author or empty
            if (replyText && replyUsername && replyUsername.toLowerCase() !== originalUsername.toLowerCase()) {
              const likes = getMetric(article, 'like');
              topReplies.push({
                username: replyUsername,
                text: replyText.slice(0, 280),
                likes
              });
            }
          }

          // Sort by likes and take top 5
          topReplies.sort((a, b) => b.likes - a.likes);

          return {
            text,
            createdAt,
            metrics: {
              like_count: getMetric(mainArticle, 'like'),
              retweet_count: getMetric(mainArticle, 'retweet'),
              reply_count: getMetric(mainArticle, 'reply')
            },
            topReplies: topReplies.slice(0, 5)
          };
        }, username);

        await page.close();

        if (!tweetData) {
          return sendJson(res, { error: 'Could not fetch tweet' }, 404);
        }

        sendJson(res, {
          tweet: {
            id: tweetId,
            text: tweetData.text,
            author: { username },
            metrics: tweetData.metrics,
            createdAt: tweetData.createdAt,
            link: `https://x.com/${username}/status/${tweetId}`,
            topReplies: tweetData.topReplies || []
          }
        });
      } catch (err) {
        await page.close();
        throw err;
      }
    } catch (err) {
      console.error('Fetch tweet error:', err);
      sendJson(res, { error: err.message }, 500);
    }
  },

  // Draft with custom context
  'POST /api/draft-with-context': async (req, res) => {
    try {
      const body = await parseBody(req);
      const { tweet, context, styles } = body;

      if (!tweet) {
        return sendJson(res, { error: 'Missing tweet' }, 400);
      }

      // Build full context including top replies
      let fullContext = context || '';
      if (tweet.topReplies && tweet.topReplies.length > 0) {
        const repliesContext = tweet.topReplies
          .map(r => `@${r.username}: "${r.text}"`)
          .join('\n');
        fullContext = `${fullContext}\n\nTop existing replies (for context, don't copy these):\n${repliesContext}`.trim();
      }

      // Generate replies with context passed separately
      const allReplies = [];
      const stylesToUse = styles || ['witty', 'savage', 'chaotic', 'deadpan'];

      // Generate all styles in parallel for speed (use Opus for compose page)
      const results = await Promise.all(
        stylesToUse.map(async (style) => {
          try {
            const replies = await replyDrafter.draftReply(tweet, {
              style,
              count: 2,
              context: fullContext,
              model: 'claude-opus-4-5-20251101'
            });
            return replies.map(text => ({ style, text }));
          } catch (err) {
            console.error(`Error generating ${style} reply:`, err.message);
            return [];
          }
        })
      );

      for (const styleReplies of results) {
        allReplies.push(...styleReplies);
      }

      sendJson(res, { replies: allReplies, tweet });
    } catch (err) {
      console.error('Draft with context error:', err);
      sendJson(res, { error: err.message }, 500);
    }
  },

  // Draft a reply
  'POST /api/draft': async (req, res) => {
    try {
      const body = await parseBody(req);
      const { tweet, style, count } = body;

      if (!tweet) {
        return sendJson(res, { error: 'Missing tweet' }, 400);
      }

      const replies = await replyDrafter.draftReply(tweet, {
        style,
        count,
        model: 'claude-opus-4-5-20251101'
      });
      sendJson(res, { replies });
    } catch (err) {
      console.error('Draft error:', err);
      sendJson(res, { error: err.message }, 500);
    }
  },

  // Quick draft
  'POST /api/quick-draft': async (req, res) => {
    try {
      const body = await parseBody(req);
      const { text, author } = body;

      if (!text) {
        return sendJson(res, { error: 'Missing text' }, 400);
      }

      const replies = await replyDrafter.quickDraft(text, author || 'unknown');
      sendJson(res, { replies });
    } catch (err) {
      console.error('Quick draft error:', err);
      sendJson(res, { error: err.message }, 500);
    }
  },

  // Track a reply
  'POST /api/track-reply': async (req, res) => {
    try {
      const body = await parseBody(req);
      analytics.trackReply(body);
      sendJson(res, { success: true });
    } catch (err) {
      console.error('Track error:', err);
      sendJson(res, { error: err.message }, 500);
    }
  },

  // Get analytics
  'GET /api/analytics': async (req, res) => {
    try {
      const report = analytics.getSummaryReport();
      sendJson(res, report);
    } catch (err) {
      console.error('Analytics error:', err);
      sendJson(res, { error: err.message }, 500);
    }
  },

  // Export analytics CSV
  'GET /api/analytics/export': async (req, res) => {
    try {
      const csv = analytics.exportAsCSV();
      res.writeHead(200, {
        'Content-Type': 'text/csv',
        'Content-Disposition': 'attachment; filename="replyguy-analytics.csv"'
      });
      res.end(csv);
    } catch (err) {
      console.error('Export error:', err);
      sendJson(res, { error: err.message }, 500);
    }
  },

  // Get current news context
  'GET /api/news': async (req, res) => {
    try {
      const summary = await newsContext.getSummary();
      sendJson(res, summary);
    } catch (err) {
      console.error('News context error:', err);
      sendJson(res, { error: err.message }, 500);
    }
  },

  // Refresh news context
  'POST /api/news/refresh': async (req, res) => {
    try {
      // Force refresh by clearing cache
      newsContext.cache.lastFetch = null;
      const summary = await newsContext.getSummary();
      sendJson(res, { success: true, ...summary });
    } catch (err) {
      console.error('News refresh error:', err);
      sendJson(res, { error: err.message }, 500);
    }
  },

  // Import X cookies (from browser extension export)
  'POST /api/x/cookies': async (req, res) => {
    try {
      const body = await parseBody(req);
      const { cookies } = body;

      if (!cookies) {
        return sendJson(res, { error: 'Cookies array required' }, 400);
      }

      const success = await browserScraper.importCookies(cookies);
      sendJson(res, { success, message: success ? 'Cookies imported successfully' : 'Failed to import cookies' });
    } catch (err) {
      console.error('Cookie import error:', err);
      sendJson(res, { error: err.message }, 500);
    }
  },

  // Check login status
  'GET /api/x/status': async (req, res) => {
    sendJson(res, {
      loggedIn: browserScraper.isLoggedIn,
      message: browserScraper.isLoggedIn ? 'Logged in with saved cookies' : 'Not logged in'
    });
  }
};

/**
 * Request handler
 */
async function handleRequest(req, res) {
  const { method, url } = req;
  const path = url.split('?')[0];

  console.log(`${method} ${path}`);

  // API routes
  const routeKey = `${method} ${path}`;
  if (routes[routeKey]) {
    return routes[routeKey](req, res);
  }

  // Static files
  if (method === 'GET') {
    let filePath = join(PUBLIC_DIR, path === '/' ? 'index.html' : path);
    return serveStatic(res, filePath);
  }

  res.writeHead(404);
  res.end('Not found');
}

/**
 * Continuous background curator
 */
let isCurating = false;
let curateCount = 0;

async function backgroundCurate() {
  if (isCurating) return;

  isCurating = true;
  curateCount++;

  try {
    console.log(`[Curate #${curateCount}] Browsing For You feed...`);
    const results = await opportunityFinder.curateScan();
    console.log(`[Curate #${curateCount}] Clicked ${results.clicked} tweets, saved ${results.curated?.length || 0}`);
  } catch (err) {
    console.error(`[Curate #${curateCount}] Error:`, err.message);
  } finally {
    isCurating = false;
    // Human-like interval: 3-6 minutes
    const baseDelay = 180000;
    const variance = 180000;
    const nextDelay = baseDelay + Math.random() * variance;
    console.log(`[BG] Next curate in ${Math.round(nextDelay / 1000)}s`);
    setTimeout(backgroundCurate, nextDelay);
  }
}

/**
 * Start server
 */
const server = createServer(handleRequest);
const PORT = config.server.port;

server.listen(PORT, () => {
  console.log(`
╔═══════════════════════════════════════════╗
║           ReplyGuy Dashboard              ║
╠═══════════════════════════════════════════╣
║  http://localhost:${PORT}                    ║
╚═══════════════════════════════════════════╝

Status:
  - Claude API: ${config.anthropic.apiKey ? '✓ Configured' : '✗ Missing ANTHROPIC_API_KEY'}
  - Background: ✓ Curating For You feed every 3-6 min
  `);

  console.log('[Curate] Starting background curator...');
  backgroundCurate();
});

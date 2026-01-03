import browserScraper from './browser-scraper.js';
import xClient from './x-client.js';
import database from './database.js';

const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Human-like random delay between actions
 */
const humanDelay = async (base, variance = 0.3) => {
  const variation = base * variance * (Math.random() * 2 - 1);
  const actualDelay = Math.max(base + variation, 500);
  await delay(actualDelay);
};

// Use browser scraping by default (no rate limits)
// Set USE_API=true to use official API instead
const USE_API = process.env.USE_API === 'true';

/**
 * Search queries for opportunities - expanded for more reach
 */
const SEARCHES = {
  ai: [
    'chatgpt',
    'claude ai',
    'openai',
    'ai agents',
    'gpt-4',
    'artificial intelligence',
    'llm',
    'machine learning'
  ],
  crypto: [
    'bitcoin',
    'btc',
    'ethereum',
    'crypto',
    'web3',
    'defi',
    'nft'
  ],
  tech: [
    'startup',
    'founder',
    'tech twitter',
    'silicon valley',
    'vc funding',
    'product hunt',
    'saas'
  ],
  culture: [
    'viral',
    'ratio',
    'hot take',
    'unpopular opinion',
    'controversial take',
    'nobody is talking about'
  ],
  trending: [
    'breaking',
    'just announced',
    'this is huge',
    'can\'t believe',
    'thread'
  ]
};

/**
 * High-value accounts to monitor - large pool for variety
 */
const SEED_ACCOUNTS = [
  // Breaking News (tweet constantly)
  'MarioNawfal',
  'unusual_whales',
  'WatcherGuru',
  'disclosetv',
  'BNONews',
  'Reuters',
  'AP',
  'BBCBreaking',
  'CNNBreaking',
  'spectatorindex',
  'Fxhedgers',
  'WallStreetSilv',
  // Culture/Entertainment
  'PopBase',
  'PopCrave',
  'CultureCrave',
  'FilmUpdates',
  'DiscussingFilm',
  'GameSpot',
  'IGN',
  'Normie',
  'BoringEnormous',
  // Commentary/Hot Takes
  'stillgray',
  'libsoftiktok',
  'TheRabbitHole84',
  'EndWokeness',
  'catturd2',
  'bennyjohnson',
  'greg16676935420',
  // Government/Politics
  'WhiteHouse',
  'POTUS',
  'VP',
  'SecDef',
  'StateDept',
  'FBI',
  'CIA',
  'NSAGov',
  'NASA',
  'USSupremeCourt',
  'SpeakerJohnson',
  'GOPLeader',
  'SenSchumer',
  'AOC',
  'RandPaul',
  'SenTedCruz',
  'RealDonaldTrump',
  'elikiowa',
  'DougJBurgum',
  'SecBlinken',
  // Tech/AI
  'elonmusk',
  'sama',
  'OpenAI',
  'AnthropicAI',
  'TechCrunch',
  'bindureddy',
  'levelsio',
  'goodside',
  'drjimfan',
  'karpathy',
  'ylecun',
  'emollick',
  // Viral/Meme Accounts
  'InternetH0F',
  'NoContextHumans',
  'historyinmemes',
  'QuoteTheAnime',
  'Mikiiicat',
  'PicturesFoIder',
  'AccidentallyTV',
  'ThatsInsane_',
  'HumansNoContext',
  // Sports
  'espn',
  'SportsCenter',
  'BleacherReport',
  // Crypto/Finance
  'whale_alert',
  'CryptoNews',
  'BitcoinMagazine',
  'WhalePanda',
  'cobie',
  'DocumentingBTC',
  'PeterSchiff',
  'saylor',
  // Podcasters/Influencers
  'joerogan',
  'lexfridman',
  'naval',
  'balajis',
  'pmarca',
  'paulg',
  'jason',
  'chamath'
];

class OpportunityFinder {
  constructor() {
    this.seenTweets = new Set();
    this.currentJobId = null;
    this.scanCount = 0;
  }

  /**
   * Clear seen tweets periodically to allow re-discovery
   */
  maybeClearSeen() {
    this.scanCount++;
    // Clear every 10 scans (about 5 minutes at 30s intervals)
    if (this.scanCount % 10 === 0) {
      console.log(`Clearing seen tweets cache (${this.seenTweets.size} items)`);
      this.seenTweets.clear();
    }
  }

  /**
   * Get scraper instance (browser or API)
   */
  getScraper() {
    return USE_API ? xClient : browserScraper;
  }

  /**
   * Search for tweets by query
   */
  async searchCategory(category) {
    const queries = SEARCHES[category] || SEARCHES.ai;
    const opportunities = [];
    const scraper = this.getScraper();

    // Pick 2 random queries
    const shuffled = [...queries].sort(() => Math.random() - 0.5);
    const toSearch = shuffled.slice(0, 2);

    for (const query of toSearch) {
      try {
        console.log(`  Searching: ${query}`);
        const tweets = await scraper.searchTweets(query, { limit: 15 });

        for (const tweet of tweets) {
          if (this.seenTweets.has(tweet.id)) continue;
          this.seenTweets.add(tweet.id);

          const scoring = browserScraper.scoreTweet(tweet);
          opportunities.push({
            ...tweet,
            ...scoring,
            category,
            query,
            foundAt: new Date()
          });
        }

        // Human-like delay between searches (2-4 seconds)
        await humanDelay(3000, 0.4);
      } catch (err) {
        console.error(`  Error searching "${query}":`, err.message);
      }
    }

    return opportunities.sort((a, b) => b.score - a.score);
  }

  /**
   * Check seed accounts for recent tweets
   */
  async checkSeedAccounts() {
    const opportunities = [];
    const scraper = this.getScraper();

    // Check 8 random seed accounts per scan (reduced to avoid detection)
    const shuffled = [...SEED_ACCOUNTS].sort(() => Math.random() - 0.5);
    const toCheck = shuffled.slice(0, 8);

    for (const username of toCheck) {
      try {
        console.log(`  Checking @${username}`);
        const tweets = await scraper.getUserTweets(username, { limit: 10 });

        for (const tweet of tweets) {
          if (this.seenTweets.has(tweet.id)) continue;

          // Hard filter: skip tweets older than 6 hours
          if (tweet.createdAt) {
            const ageHours = (Date.now() - new Date(tweet.createdAt).getTime()) / (1000 * 60 * 60);
            if (ageHours > 6) continue;
          }

          // Skip low engagement tweets (likely bots or dead accounts)
          const likes = tweet.metrics?.like_count || 0;
          const replies = tweet.metrics?.reply_count || 0;
          const retweets = tweet.metrics?.retweet_count || 0;
          if (likes + replies + retweets < 5) continue;

          this.seenTweets.add(tweet.id);

          const scoring = browserScraper.scoreTweet(tweet);
          scoring.score *= 1.5; // Boost seed accounts

          // Cache follower count if we have it
          const followers = tweet.author?.followers_count || 0;
          if (followers > 0 && tweet.author?.username) {
            database.cacheFollowers(tweet.author.username, followers);
          }

          opportunities.push({
            ...tweet,
            ...scoring,
            category: 'seed',
            foundAt: new Date()
          });
        }

        // Human-like delay between checking accounts (2-5 seconds)
        await humanDelay(3000, 0.4);
      } catch (err) {
        console.error(`  Error fetching @${username}:`, err.message);
      }
    }

    return opportunities.sort((a, b) => b.score - a.score);
  }

  /**
   * Check explore page for trending/viral tweets
   */
  async checkTrending() {
    const opportunities = [];
    const scraper = this.getScraper();

    try {
      console.log('Checking explore...');
      const tweets = await scraper.getTrendingTweets({ limit: 60 });

      for (const tweet of tweets) {
        if (this.seenTweets.has(tweet.id)) continue;

        // Hard filter: skip tweets older than 6 hours
        if (tweet.createdAt) {
          const ageHours = (Date.now() - new Date(tweet.createdAt).getTime()) / (1000 * 60 * 60);
          if (ageHours > 6) continue;
        }

        // Skip low engagement tweets
        const likes = tweet.metrics?.like_count || 0;
        const replies = tweet.metrics?.reply_count || 0;
        const retweets = tweet.metrics?.retweet_count || 0;
        if (likes + replies + retweets < 10) continue;

        this.seenTweets.add(tweet.id);

        const scoring = browserScraper.scoreTweet(tweet);
        scoring.score *= 2.5; // Big boost for explore tweets - they're already viral

        // Try to get cached follower count if missing
        let followers = tweet.author?.followers_count || 0;
        if (followers === 0 && tweet.author?.username) {
          followers = database.getCachedFollowers(tweet.author.username);
          if (followers > 0) {
            tweet.author.followers_count = followers;
          }
        } else if (followers > 0 && tweet.author?.username) {
          // Cache it for future lookups
          database.cacheFollowers(tweet.author.username, followers);
        }

        opportunities.push({
          ...tweet,
          ...scoring,
          category: tweet.source || 'explore',
          foundAt: new Date()
        });
      }

      console.log(`  Found ${opportunities.length} explore opportunities`);
    } catch (err) {
      console.error('  Error checking explore:', err.message);
    }

    return opportunities.sort((a, b) => b.score - a.score);
  }

  /**
   * Check For You feed (requires login)
   */
  async checkForYou() {
    const opportunities = [];

    try {
      console.log('Checking For You feed...');
      const tweets = await browserScraper.getForYouFeed({ limit: 75 });

      for (const tweet of tweets) {
        if (this.seenTweets.has(tweet.id)) continue;

        // Hard filter: skip tweets older than 6 hours
        if (tweet.createdAt) {
          const ageHours = (Date.now() - new Date(tweet.createdAt).getTime()) / (1000 * 60 * 60);
          if (ageHours > 6) continue;
        }

        // Skip low engagement tweets
        const likes = tweet.metrics?.like_count || 0;
        const replies = tweet.metrics?.reply_count || 0;
        const retweets = tweet.metrics?.retweet_count || 0;
        if (likes + replies + retweets < 10) continue;

        this.seenTweets.add(tweet.id);

        const scoring = browserScraper.scoreTweet(tweet);
        scoring.score *= 3; // Big boost for For You - algorithmic picks

        // Try to get cached follower count if missing
        let followers = tweet.author?.followers_count || 0;
        if (followers === 0 && tweet.author?.username) {
          followers = database.getCachedFollowers(tweet.author.username);
          if (followers > 0) {
            tweet.author.followers_count = followers;
          }
        } else if (followers > 0 && tweet.author?.username) {
          // Cache it for future lookups
          database.cacheFollowers(tweet.author.username, followers);
        }

        opportunities.push({
          ...tweet,
          ...scoring,
          category: 'foryou',
          foundAt: new Date()
        });
      }

      console.log(`  Found ${opportunities.length} For You opportunities`);
    } catch (err) {
      console.error('  Error checking For You:', err.message);
    }

    return opportunities.sort((a, b) => b.score - a.score);
  }

  /**
   * Run full scan - saves to database
   */
  async scan() {
    console.log(`Scanning for opportunities (${USE_API ? 'API' : 'browser'} mode)...`);

    // Clear seen cache periodically
    this.maybeClearSeen();

    // Create scan job
    this.currentJobId = database.createScanJob();
    let totalFound = 0;

    const results = {
      seed: [],
      trending: [],
      foryou: [],
      timestamp: new Date()
    };

    try {
      // Check seed accounts
      console.log('Checking accounts...');
      results.seed = await this.checkSeedAccounts();

      if (results.seed.length > 0) {
        database.saveOpportunities(results.seed);
        totalFound += results.seed.length;
      }

      // Check For You feed (if logged in)
      results.foryou = await this.checkForYou();

      if (results.foryou.length > 0) {
        database.saveOpportunities(results.foryou);
        totalFound += results.foryou.length;
      }

      // Check trending
      results.trending = await this.checkTrending();

      if (results.trending.length > 0) {
        database.saveOpportunities(results.trending);
        totalFound += results.trending.length;
      }

      console.log(`Saved ${totalFound} opportunities to database`);

      // Get all from database
      results.topOpportunities = database.getTopOpportunities(30);
      results.all = results.topOpportunities;

      // Complete job
      database.completeScanJob(this.currentJobId, totalFound);

      console.log(`Scan complete: ${totalFound} new opportunities found`);
    } catch (err) {
      database.completeScanJob(this.currentJobId, totalFound, err.message);
      results.error = err.message;
      console.error('Scan error:', err.message);
    }

    // Close browser if using browser scraping
    if (!USE_API) {
      try {
        await browserScraper.close();
      } catch (e) {
        // Ignore
      }
    }

    return results;
  }

  /**
   * Quick scan - just check a few accounts
   */
  async quickScan() {
    console.log('Quick scan...');
    const scraper = this.getScraper();

    // Pick 2 random accounts
    const shuffled = [...SEED_ACCOUNTS].sort(() => Math.random() - 0.5);
    const toCheck = shuffled.slice(0, 2);
    const opportunities = [];

    for (const account of toCheck) {
      try {
        console.log(`  Checking @${account}`);
        const tweets = await scraper.getUserTweets(account, { limit: 10 });

        for (const tweet of tweets) {
          if (this.seenTweets.has(tweet.id)) continue;

          // Hard filter: skip tweets older than 6 hours
          if (tweet.createdAt) {
            const ageHours = (Date.now() - new Date(tweet.createdAt).getTime()) / (1000 * 60 * 60);
            if (ageHours > 6) continue;
          }

          // Skip low engagement tweets
          const likes = tweet.metrics?.like_count || 0;
          const replies = tweet.metrics?.reply_count || 0;
          const retweets = tweet.metrics?.retweet_count || 0;
          if (likes + replies + retweets < 5) continue;

          this.seenTweets.add(tweet.id);

          const scoring = browserScraper.scoreTweet(tweet);

          // Cache follower count if we have it
          const followers = tweet.author?.followers_count || 0;
          if (followers > 0 && tweet.author?.username) {
            database.cacheFollowers(tweet.author.username, followers);
          }

          opportunities.push({
            ...tweet,
            ...scoring,
            category: 'seed',
            foundAt: new Date()
          });
        }
      } catch (err) {
        console.error(`  Error checking @${account}:`, err.message);
      }
    }

    // Save to database
    if (opportunities.length > 0) {
      database.saveOpportunities(opportunities);
      console.log(`Saved ${opportunities.length} to database`);
    }

    // Close browser if using browser scraping
    if (!USE_API) {
      try {
        await browserScraper.close();
      } catch (e) {
        // Ignore
      }
    }

    return {
      opportunities,
      topOpportunities: database.getTopOpportunities(20),
      timestamp: new Date()
    };
  }

  getTop(n = 20) {
    return database.getTopOpportunities(n);
  }

  getRecent(hours = 24) {
    return database.getRecentOpportunities(hours);
  }

  getStats() {
    return database.getStats();
  }

  /**
   * Curate mode - browse For You feed and click on interesting tweets
   * This trains X's algorithm while finding opportunities
   */
  async curateScan() {
    console.log('Curating For You feed...');

    // Create scan job
    this.currentJobId = database.createScanJob();
    let totalFound = 0;

    const results = {
      curated: [],
      clicked: 0,
      timestamp: new Date()
    };

    try {
      const curateResult = await browserScraper.curateForYou({
        minEngagement: 50,
        maxAge: 6,
        // Could make these configurable via env
      });

      results.clicked = curateResult.clicked;

      for (const tweet of curateResult.opportunities) {
        if (this.seenTweets.has(tweet.id)) continue;
        this.seenTweets.add(tweet.id);

        const scoring = browserScraper.scoreTweet(tweet);
        scoring.score *= 2; // Boost curated tweets

        results.curated.push({
          ...tweet,
          ...scoring,
          category: 'curated',
          foundAt: new Date()
        });
      }

      if (results.curated.length > 0) {
        database.saveOpportunities(results.curated);
        totalFound = results.curated.length;
      }

      // Get all from database
      results.topOpportunities = database.getTopOpportunities(30);
      results.all = results.topOpportunities;

      // Complete job
      database.completeScanJob(this.currentJobId, totalFound);

      console.log(`Curate complete: clicked ${results.clicked} tweets, saved ${totalFound} opportunities`);
    } catch (err) {
      database.completeScanJob(this.currentJobId, totalFound, err.message);
      results.error = err.message;
      console.error('Curate error:', err.message);
    }

    // Close browser
    try {
      await browserScraper.close();
    } catch (e) {
      // Ignore
    }

    return results;
  }
}

export { SEARCHES, SEED_ACCOUNTS };
export default new OpportunityFinder();

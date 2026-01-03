import axios from 'axios';
import { XMLParser } from 'fast-xml-parser';

/**
 * News Context Service
 * Fetches current news headlines to provide context for reply generation
 */
class NewsContext {
  constructor() {
    this.cache = {
      headlines: [],
      lastFetch: null,
      ttl: 30 * 60 * 1000 // 30 minutes cache
    };

    // RSS feeds to check (no API key needed)
    this.feeds = [
      { name: 'BBC World', url: 'https://feeds.bbci.co.uk/news/world/rss.xml' },
      { name: 'Tech Crunch', url: 'https://techcrunch.com/feed/' },
      { name: 'Hacker News', url: 'https://hnrss.org/frontpage' },
    ];

    // Reddit JSON feeds (easier than RSS)
    this.redditFeeds = [
      { name: 'r/technology', subreddit: 'technology' },
      { name: 'r/worldnews', subreddit: 'worldnews' },
      { name: 'r/popular', subreddit: 'popular' },
    ];

    this.parser = new XMLParser({
      ignoreAttributes: false,
      attributeNamePrefix: '@_'
    });
  }

  /**
   * Parse Reddit JSON feed
   */
  async parseReddit(subreddit, name) {
    try {
      const response = await axios.get(`https://www.reddit.com/r/${subreddit}/hot.json?limit=15`, {
        timeout: 10000,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; NewsBot/1.0)'
        }
      });

      const posts = response.data?.data?.children || [];
      return posts
        .filter(p => !p.data.stickied)
        .slice(0, 10)
        .map(p => ({
          title: p.data.title || '',
          source: name,
          link: `https://reddit.com${p.data.permalink}`,
          score: p.data.score
        }))
        .filter(h => h.title);
    } catch (err) {
      console.error(`Failed to fetch ${name}:`, err.message);
      return [];
    }
  }

  /**
   * Parse RSS feed and extract headlines
   */
  async parseFeed(feedUrl, feedName) {
    try {
      const response = await axios.get(feedUrl, {
        timeout: 10000,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; NewsBot/1.0)'
        }
      });

      const parsed = this.parser.parse(response.data);
      const channel = parsed.rss?.channel || parsed.feed;
      const items = channel?.item || channel?.entry || [];

      return (Array.isArray(items) ? items : [items]).slice(0, 10).map(item => ({
        title: item.title?.['#text'] || item.title || '',
        source: feedName,
        link: item.link?.['@_href'] || item.link || '',
        pubDate: item.pubDate || item.published || item.updated || ''
      })).filter(h => h.title);
    } catch (err) {
      console.error(`Failed to fetch ${feedName}:`, err.message);
      return [];
    }
  }

  /**
   * Fetch all headlines from configured feeds
   */
  async fetchHeadlines() {
    // Check cache
    if (this.cache.lastFetch && Date.now() - this.cache.lastFetch < this.cache.ttl) {
      return this.cache.headlines;
    }

    console.log('Fetching fresh news headlines...');

    const allHeadlines = [];

    // Fetch all RSS feeds in parallel
    const rssResults = await Promise.allSettled(
      this.feeds.map(feed => this.parseFeed(feed.url, feed.name))
    );

    for (const result of rssResults) {
      if (result.status === 'fulfilled') {
        allHeadlines.push(...result.value);
      }
    }

    // Fetch Reddit feeds in parallel
    const redditResults = await Promise.allSettled(
      this.redditFeeds.map(feed => this.parseReddit(feed.subreddit, feed.name))
    );

    for (const result of redditResults) {
      if (result.status === 'fulfilled') {
        allHeadlines.push(...result.value);
      }
    }

    // Also try to get trending topics from web
    try {
      const trending = await this.getTrendingTopics();
      allHeadlines.push(...trending);
    } catch (err) {
      // Ignore trending errors
    }

    // Deduplicate by title similarity
    const seen = new Set();
    const unique = allHeadlines.filter(h => {
      const key = h.title.toLowerCase().slice(0, 50);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    this.cache.headlines = unique;
    this.cache.lastFetch = Date.now();

    console.log(`Fetched ${unique.length} unique headlines`);
    return unique;
  }

  /**
   * Try to get trending topics
   */
  async getTrendingTopics() {
    // Use Google Trends RSS as backup
    try {
      const response = await axios.get('https://trends.google.com/trending/rss?geo=US', {
        timeout: 5000,
        headers: { 'User-Agent': 'Mozilla/5.0' }
      });

      const parsed = this.parser.parse(response.data);
      const items = parsed.rss?.channel?.item || [];

      return (Array.isArray(items) ? items : [items]).slice(0, 10).map(item => ({
        title: item.title || '',
        source: 'Google Trends',
        link: item.link || ''
      })).filter(h => h.title);
    } catch {
      return [];
    }
  }

  /**
   * Get formatted context for Claude prompt
   */
  async getContextForPrompt() {
    const headlines = await this.fetchHeadlines();

    if (headlines.length === 0) {
      return '';
    }

    // Group by source
    const bySource = {};
    for (const h of headlines) {
      if (!bySource[h.source]) bySource[h.source] = [];
      bySource[h.source].push(h.title);
    }

    let context = '\n\n## Current News Context (for topical references)\n';

    for (const [source, titles] of Object.entries(bySource)) {
      context += `\n${source}:\n`;
      for (const title of titles.slice(0, 5)) {
        context += `- ${title}\n`;
      }
    }

    context += '\nUse this context naturally if relevant to the tweet. Don\'t force news references.';

    return context;
  }

  /**
   * Get summary of current events
   */
  async getSummary() {
    const headlines = await this.fetchHeadlines();
    return {
      count: headlines.length,
      sources: [...new Set(headlines.map(h => h.source))],
      topHeadlines: headlines.slice(0, 20).map(h => h.title),
      lastFetch: this.cache.lastFetch
    };
  }
}

export default new NewsContext();

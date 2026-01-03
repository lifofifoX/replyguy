import { readFileSync, writeFileSync, existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ANALYTICS_FILE = join(__dirname, '../data/analytics.json');

/**
 * Analytics tracking service for ReplyGuy
 * Tracks replies posted and calculates engagement metrics
 */
class AnalyticsService {
  constructor() {
    this.data = this.loadData();
  }

  /**
   * Load analytics data from JSON file
   */
  loadData() {
    try {
      if (existsSync(ANALYTICS_FILE)) {
        const raw = readFileSync(ANALYTICS_FILE, 'utf8');
        return JSON.parse(raw);
      }
    } catch (error) {
      console.error('Error loading analytics data:', error.message);
    }

    // Return default structure if file doesn't exist or is invalid
    return {
      replies: [],
      metrics: {
        totalReplies: 0,
        repliesByCategory: {
          ai: 0,
          crypto: 0,
          dunk: 0,
          hot: 0,
          seed: 0
        },
        repliesByDay: {},
        totalEstimatedViews: 0
      },
      lastUpdated: null
    };
  }

  /**
   * Save analytics data to JSON file
   */
  saveData() {
    try {
      this.data.lastUpdated = new Date().toISOString();
      writeFileSync(ANALYTICS_FILE, JSON.stringify(this.data, null, 2), 'utf8');
    } catch (error) {
      console.error('Error saving analytics data:', error.message);
    }
  }

  /**
   * Track a new reply
   * @param {Object} replyData - Reply information
   * @param {string} replyData.tweetId - ID of the tweet we replied to
   * @param {string} [replyData.replyId] - ID of our reply tweet (if available)
   * @param {string} replyData.authorUsername - Username of who we replied to
   * @param {number} replyData.authorFollowers - Follower count of the author
   * @param {number} replyData.opportunityScore - Score when we found the opportunity
   * @param {string} replyData.replyText - The text of our reply
   * @param {string} replyData.category - Category: ai, crypto, dunk, hot, seed
   */
  trackReply(replyData) {
    const {
      tweetId,
      replyId = null,
      authorUsername,
      authorFollowers,
      opportunityScore,
      replyText,
      category
    } = replyData;

    // Validate category
    const validCategories = ['ai', 'crypto', 'dunk', 'hot', 'seed'];
    const normalizedCategory = validCategories.includes(category) ? category : 'seed';

    const reply = {
      tweetId,
      replyId,
      authorUsername,
      authorFollowers: authorFollowers || 0,
      opportunityScore: opportunityScore || 0,
      replyText,
      category: normalizedCategory,
      postedAt: new Date().toISOString(),
      estimatedViews: this.estimateViewsForReply(authorFollowers || 0)
    };

    // Add to replies array
    this.data.replies.push(reply);

    // Update metrics
    this.data.metrics.totalReplies++;
    this.data.metrics.repliesByCategory[normalizedCategory]++;

    // Update daily count
    const today = new Date().toISOString().split('T')[0];
    this.data.metrics.repliesByDay[today] = (this.data.metrics.repliesByDay[today] || 0) + 1;

    // Update total estimated views
    this.data.metrics.totalEstimatedViews += reply.estimatedViews;

    this.saveData();

    return reply;
  }

  /**
   * Estimate views for a reply based on author followers
   * Uses a rough engagement model:
   * - ~5-10% of followers see any given tweet
   * - Replies get ~1-3% of that visibility
   * - Higher engagement tweets get more visibility
   * @param {number} authorFollowers - Follower count of the tweet author
   * @param {number} [engagementBoost=1] - Multiplier for high engagement tweets
   */
  estimateViewsForReply(authorFollowers, engagementBoost = 1) {
    if (!authorFollowers || authorFollowers <= 0) return 0;

    // Base visibility: 7% of author's followers see the tweet
    const tweetVisibility = authorFollowers * 0.07;

    // Reply visibility: 2% of those people see the reply
    const replyVisibility = tweetVisibility * 0.02;

    // Apply engagement boost
    const estimatedViews = Math.round(replyVisibility * engagementBoost);

    // Minimum of 1 view if there are any followers
    return Math.max(1, estimatedViews);
  }

  /**
   * Calculate estimated views for all tracked replies
   * @returns {number} Total estimated views
   */
  calculateTotalEstimatedViews() {
    return this.data.replies.reduce((total, reply) => {
      return total + (reply.estimatedViews || this.estimateViewsForReply(reply.authorFollowers));
    }, 0);
  }

  /**
   * Calculate average opportunity score across all replies
   * @returns {number} Average score
   */
  getAverageOpportunityScore() {
    if (this.data.replies.length === 0) return 0;

    const total = this.data.replies.reduce((sum, reply) => sum + (reply.opportunityScore || 0), 0);
    return Math.round((total / this.data.replies.length) * 100) / 100;
  }

  /**
   * Get summary report for dashboard display
   * @returns {Object} Summary statistics
   */
  getSummaryReport() {
    const replies = this.data.replies;
    const now = new Date();
    const today = now.toISOString().split('T')[0];
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    // Get replies from last 7 days
    const recentReplies = replies.filter(r => new Date(r.postedAt) >= sevenDaysAgo);

    // Calculate top authors replied to (by frequency)
    const authorCounts = {};
    replies.forEach(r => {
      authorCounts[r.authorUsername] = (authorCounts[r.authorUsername] || 0) + 1;
    });
    const topAuthors = Object.entries(authorCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([username, count]) => ({ username, count }));

    // Calculate average reply length
    const avgReplyLength = replies.length > 0
      ? Math.round(replies.reduce((sum, r) => sum + (r.replyText?.length || 0), 0) / replies.length)
      : 0;

    // Get daily activity for last 7 days
    const dailyActivity = {};
    for (let i = 0; i < 7; i++) {
      const date = new Date(now.getTime() - i * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      dailyActivity[date] = this.data.metrics.repliesByDay[date] || 0;
    }

    return {
      overview: {
        totalReplies: this.data.metrics.totalReplies,
        repliesToday: this.data.metrics.repliesByDay[today] || 0,
        repliesLast7Days: recentReplies.length,
        totalEstimatedViews: this.data.metrics.totalEstimatedViews,
        averageOpportunityScore: this.getAverageOpportunityScore()
      },
      byCategory: this.data.metrics.repliesByCategory,
      dailyActivity,
      topAuthors,
      averageReplyLength: avgReplyLength,
      lastUpdated: this.data.lastUpdated,
      recentReplies: replies.slice(-10).reverse() // Last 10 replies, newest first
    };
  }

  /**
   * Export all reply data as CSV
   * @returns {string} CSV formatted string
   */
  exportAsCSV() {
    const headers = [
      'tweetId',
      'replyId',
      'authorUsername',
      'authorFollowers',
      'opportunityScore',
      'replyText',
      'category',
      'postedAt',
      'estimatedViews'
    ];

    const escapeCSV = (value) => {
      if (value === null || value === undefined) return '';
      const str = String(value);
      // Escape quotes and wrap in quotes if contains comma, quote, or newline
      if (str.includes(',') || str.includes('"') || str.includes('\n')) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    const rows = this.data.replies.map(reply => {
      return headers.map(header => escapeCSV(reply[header])).join(',');
    });

    return [headers.join(','), ...rows].join('\n');
  }

  /**
   * Get replies filtered by category
   * @param {string} category - Category to filter by
   * @returns {Array} Filtered replies
   */
  getRepliesByCategory(category) {
    return this.data.replies.filter(r => r.category === category);
  }

  /**
   * Get replies for a specific date
   * @param {string} date - Date in YYYY-MM-DD format
   * @returns {Array} Replies from that date
   */
  getRepliesByDate(date) {
    return this.data.replies.filter(r => r.postedAt.startsWith(date));
  }

  /**
   * Get raw data (for debugging or advanced usage)
   * @returns {Object} Raw analytics data
   */
  getRawData() {
    return this.data;
  }

  /**
   * Clear all analytics data (use with caution)
   */
  clearData() {
    this.data = {
      replies: [],
      metrics: {
        totalReplies: 0,
        repliesByCategory: {
          ai: 0,
          crypto: 0,
          dunk: 0,
          hot: 0,
          seed: 0
        },
        repliesByDay: {},
        totalEstimatedViews: 0
      },
      lastUpdated: null
    };
    this.saveData();
  }
}

export default new AnalyticsService();

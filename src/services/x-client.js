import axios from 'axios';
import config from '../utils/config.js';

const API_BASE = 'https://api.x.com/2';

/**
 * X API client for fetching tweets and trends
 */
class XClient {
  constructor() {
    this.client = axios.create({
      baseURL: API_BASE,
      headers: {
        'Authorization': `Bearer ${config.x.bearerToken}`
      }
    });
  }

  /**
   * Search recent tweets by query
   */
  async searchTweets(query, options = {}) {
    const params = {
      query,
      max_results: options.maxResults || 100,
      'tweet.fields': 'author_id,created_at,public_metrics,conversation_id,in_reply_to_user_id',
      'user.fields': 'username,name,public_metrics,verified',
      'expansions': 'author_id'
    };

    if (options.sinceId) params.since_id = options.sinceId;

    const response = await this.client.get('/tweets/search/recent', { params });
    return this.formatTweets(response.data);
  }

  /**
   * Get tweets from a specific user
   */
  async getUserTweets(username, options = {}) {
    // First get user ID
    const userResponse = await this.client.get(`/users/by/username/${username}`);
    const userId = userResponse.data.data.id;

    const params = {
      max_results: options.maxResults || 100,
      'tweet.fields': 'author_id,created_at,public_metrics,conversation_id',
      exclude: 'replies,retweets'
    };

    const response = await this.client.get(`/users/${userId}/tweets`, { params });
    return this.formatTweets({
      ...response.data,
      includes: { users: [userResponse.data.data] }
    });
  }

  /**
   * Get user info by username
   */
  async getUser(username) {
    const response = await this.client.get(`/users/by/username/${username}`, {
      params: {
        'user.fields': 'public_metrics,description,verified'
      }
    });
    return response.data.data;
  }

  /**
   * Format API response into usable tweet objects
   */
  formatTweets(response) {
    if (!response.data) return [];

    const users = {};
    if (response.includes?.users) {
      response.includes.users.forEach(u => {
        users[u.id] = u;
      });
    }

    return response.data.map(tweet => ({
      id: tweet.id,
      text: tweet.text,
      authorId: tweet.author_id,
      author: users[tweet.author_id] || null,
      createdAt: new Date(tweet.created_at),
      metrics: tweet.public_metrics,
      conversationId: tweet.conversation_id,
      isReply: !!tweet.in_reply_to_user_id
    }));
  }

  /**
   * Calculate opportunity score for a tweet
   */
  scoreTweet(tweet) {
    const metrics = tweet.metrics || {};
    const author = tweet.author || {};
    const authorMetrics = author.public_metrics || {};

    // Base engagement score
    const likes = metrics.like_count || 0;
    const retweets = metrics.retweet_count || 0;
    const replies = metrics.reply_count || 0;
    const engagement = likes + retweets * 2 + replies * 3;

    // Author reach multiplier
    const followers = authorMetrics.followers_count || 0;
    const reachMultiplier = Math.log10(Math.max(followers, 100)) / 5;

    // Freshness score (decays over time)
    const ageMinutes = (Date.now() - tweet.createdAt.getTime()) / 60000;
    const freshnessScore = Math.max(0, 1 - (ageMinutes / 120)); // 2 hour decay

    // Velocity (engagement per minute)
    const velocity = ageMinutes > 0 ? engagement / ageMinutes : engagement;

    // Combined score
    const score = (engagement * reachMultiplier * freshnessScore) + (velocity * 10);

    return {
      score: Math.round(score * 100) / 100,
      breakdown: {
        engagement,
        followers,
        reachMultiplier: Math.round(reachMultiplier * 100) / 100,
        freshnessScore: Math.round(freshnessScore * 100) / 100,
        velocity: Math.round(velocity * 100) / 100,
        ageMinutes: Math.round(ageMinutes)
      }
    };
  }
}

export default new XClient();

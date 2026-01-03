import Database from 'better-sqlite3';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DB_PATH = join(__dirname, '../data/replyguy.db');

class DatabaseService {
  constructor() {
    this.db = new Database(DB_PATH);
    this.init();
  }

  init() {
    // Create tables
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS opportunities (
        id TEXT PRIMARY KEY,
        text TEXT,
        author_username TEXT,
        author_name TEXT,
        author_followers INTEGER DEFAULT 0,
        like_count INTEGER DEFAULT 0,
        retweet_count INTEGER DEFAULT 0,
        reply_count INTEGER DEFAULT 0,
        score REAL DEFAULT 0,
        category TEXT,
        link TEXT,
        created_at TEXT,
        found_at TEXT DEFAULT CURRENT_TIMESTAMP,
        is_replied INTEGER DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS replies (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        opportunity_id TEXT,
        reply_text TEXT,
        gif_url TEXT,
        posted_at TEXT DEFAULT CURRENT_TIMESTAMP,
        estimated_views INTEGER DEFAULT 0,
        FOREIGN KEY (opportunity_id) REFERENCES opportunities(id)
      );

      CREATE TABLE IF NOT EXISTS scan_jobs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        status TEXT DEFAULT 'pending',
        started_at TEXT,
        completed_at TEXT,
        opportunities_found INTEGER DEFAULT 0,
        error TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_opp_score ON opportunities(score DESC);
      CREATE INDEX IF NOT EXISTS idx_opp_found ON opportunities(found_at DESC);
      CREATE INDEX IF NOT EXISTS idx_opp_category ON opportunities(category);

      CREATE TABLE IF NOT EXISTS follower_cache (
        username TEXT PRIMARY KEY,
        followers INTEGER DEFAULT 0,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
    `);

    console.log('Database initialized');
  }

  // Opportunities
  saveOpportunity(opp) {
    // Get created_at - skip if invalid or missing
    let createdAt = opp.createdAt?.toISOString?.() || opp.createdAt || '';
    if (!createdAt || createdAt === 'Invalid Date') {
      console.log(`Skipping tweet ${opp.id} - no valid created_at`);
      return;
    }

    // Validate it's a recent tweet (within 7 days)
    try {
      const tweetDate = new Date(createdAt);
      const ageHours = (Date.now() - tweetDate.getTime()) / (1000 * 60 * 60);
      if (ageHours > 168) { // 7 days
        console.log(`Skipping old tweet ${opp.id} - ${Math.round(ageHours)}h old`);
        return;
      }
    } catch (e) {
      return;
    }

    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO opportunities
      (id, text, author_username, author_name, author_followers,
       like_count, retweet_count, reply_count, score, category, link, created_at, found_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      opp.id,
      opp.text,
      opp.author?.username || '',
      opp.author?.name || '',
      opp.author?.followers_count || 0,
      opp.metrics?.like_count || 0,
      opp.metrics?.retweet_count || 0,
      opp.metrics?.reply_count || 0,
      opp.score || 0,
      opp.category || 'general',
      opp.link || '',
      createdAt,
      new Date().toISOString()
    );
  }

  saveOpportunities(opportunities) {
    const saveMany = this.db.transaction((opps) => {
      for (const opp of opps) {
        this.saveOpportunity(opp);
      }
    });
    saveMany(opportunities);
  }

  getTopOpportunities(limit = 50, maxAgeHours = 6) {
    const cutoff = new Date(Date.now() - maxAgeHours * 60 * 60 * 1000).toISOString();
    const stmt = this.db.prepare(`
      SELECT * FROM opportunities
      WHERE is_replied = 0 AND created_at > ?
      ORDER BY created_at DESC
      LIMIT ?
    `);

    return stmt.all(cutoff, limit).map(row => ({
      id: row.id,
      text: row.text,
      author: {
        username: row.author_username,
        name: row.author_name,
        followers_count: row.author_followers
      },
      metrics: {
        like_count: row.like_count,
        retweet_count: row.retweet_count,
        reply_count: row.reply_count
      },
      score: row.score,
      category: row.category,
      link: row.link,
      createdAt: row.created_at,
      foundAt: row.found_at
    }));
  }

  getRecentOpportunities(hours = 24, limit = 50) {
    const cutoff = new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
    const stmt = this.db.prepare(`
      SELECT * FROM opportunities
      WHERE found_at > ? AND is_replied = 0
      ORDER BY score DESC
      LIMIT ?
    `);

    return stmt.all(cutoff, limit).map(row => ({
      id: row.id,
      text: row.text,
      author: {
        username: row.author_username,
        name: row.author_name,
        followers_count: row.author_followers
      },
      metrics: {
        like_count: row.like_count,
        retweet_count: row.retweet_count,
        reply_count: row.reply_count
      },
      score: row.score,
      category: row.category,
      link: row.link,
      createdAt: row.created_at,
      foundAt: row.found_at
    }));
  }

  markAsReplied(opportunityId) {
    const stmt = this.db.prepare(`
      UPDATE opportunities SET is_replied = 1 WHERE id = ?
    `);
    stmt.run(opportunityId);
  }

  // Replies
  saveReply(reply) {
    const stmt = this.db.prepare(`
      INSERT INTO replies (opportunity_id, reply_text, gif_url, estimated_views)
      VALUES (?, ?, ?, ?)
    `);
    stmt.run(
      reply.opportunityId,
      reply.text,
      reply.gifUrl || null,
      reply.estimatedViews || 0
    );

    // Mark opportunity as replied
    this.markAsReplied(reply.opportunityId);
  }

  getReplyStats() {
    const stmt = this.db.prepare(`
      SELECT
        COUNT(*) as total,
        SUM(estimated_views) as total_views,
        COUNT(CASE WHEN DATE(posted_at) = DATE('now') THEN 1 END) as today
      FROM replies
    `);
    return stmt.get();
  }

  // Scan jobs
  createScanJob() {
    const stmt = this.db.prepare(`
      INSERT INTO scan_jobs (status, started_at) VALUES ('running', ?)
    `);
    const result = stmt.run(new Date().toISOString());
    return result.lastInsertRowid;
  }

  completeScanJob(jobId, opportunitiesFound, error = null) {
    const stmt = this.db.prepare(`
      UPDATE scan_jobs
      SET status = ?, completed_at = ?, opportunities_found = ?, error = ?
      WHERE id = ?
    `);
    stmt.run(
      error ? 'failed' : 'completed',
      new Date().toISOString(),
      opportunitiesFound,
      error,
      jobId
    );
  }

  getLatestScan() {
    const stmt = this.db.prepare(`
      SELECT * FROM scan_jobs ORDER BY id DESC LIMIT 1
    `);
    return stmt.get();
  }

  // Stats
  getStats() {
    const opps = this.db.prepare(`
      SELECT
        COUNT(*) as total,
        COUNT(CASE WHEN is_replied = 0 THEN 1 END) as unreplied,
        AVG(score) as avg_score
      FROM opportunities
    `).get();

    const replies = this.getReplyStats();
    const lastScan = this.getLatestScan();

    return {
      opportunities: opps,
      replies,
      lastScan
    };
  }

  // Cleanup old data
  cleanup(daysToKeep = 7) {
    const cutoff = new Date(Date.now() - daysToKeep * 24 * 60 * 60 * 1000).toISOString();
    const stmt = this.db.prepare(`
      DELETE FROM opportunities WHERE found_at < ? AND is_replied = 0
    `);
    const result = stmt.run(cutoff);
    return result.changes;
  }

  // Clear all opportunities
  clearAll() {
    this.db.exec(`DELETE FROM opportunities`);
    this.db.exec(`DELETE FROM scan_jobs`);
    return { cleared: true };
  }

  // Follower cache
  cacheFollowers(username, followers) {
    if (!username || followers <= 0) return;
    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO follower_cache (username, followers, updated_at)
      VALUES (?, ?, ?)
    `);
    stmt.run(username.toLowerCase(), followers, new Date().toISOString());
  }

  getCachedFollowers(username) {
    if (!username) return 0;
    const stmt = this.db.prepare(`SELECT followers FROM follower_cache WHERE username = ?`);
    const row = stmt.get(username.toLowerCase());
    return row?.followers || 0;
  }
}

export default new DatabaseService();

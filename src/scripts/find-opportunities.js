#!/usr/bin/env node

/**
 * CLI script to find and display opportunities
 * Usage: node src/scripts/find-opportunities.js [category]
 */

import opportunityFinder from '../services/opportunity-finder.js';

const category = process.argv[2] || 'all';

console.log(`Scanning for opportunities (${category})...\n`);

try {
  const results = await opportunityFinder.scan();

  const opportunities = category === 'all'
    ? results.topOpportunities
    : results[category] || [];

  if (opportunities.length === 0) {
    console.log('No opportunities found.');
    process.exit(0);
  }

  console.log(`Found ${opportunities.length} opportunities:\n`);

  for (const opp of opportunities.slice(0, 15)) {
    const author = opp.author?.username || 'unknown';
    const followers = opp.author?.public_metrics?.followers_count || 0;
    const likes = opp.metrics?.like_count || 0;
    const rts = opp.metrics?.retweet_count || 0;

    console.log(`━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
    console.log(`@${author} (${followers.toLocaleString()} followers) | Score: ${opp.score}`);
    console.log(`${opp.text.substring(0, 200)}${opp.text.length > 200 ? '...' : ''}`);
    console.log(`❤️  ${likes} | 🔄 ${rts} | ⏱️  ${opp.breakdown?.ageMinutes}m ago | 📂 ${opp.category}`);
    console.log(`🔗 https://x.com/${author}/status/${opp.id}`);
    console.log('');
  }

} catch (err) {
  console.error('Error:', err.message);
  if (err.message.includes('401') || err.message.includes('403')) {
    console.error('\nMake sure X_BEARER_TOKEN is set correctly in .env');
  }
  process.exit(1);
}

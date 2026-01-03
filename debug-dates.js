import browserScraper from './src/services/browser-scraper.js';

async function debug() {
  console.log('Current time:', new Date().toISOString());

  // Check high-frequency accounts
  for (const username of ['elonmusk', 'MarioNawfal', 'unusual_whales', 'WatcherGuru']) {
    console.log('\n@' + username + ':');
    const tweets = await browserScraper.getUserTweets(username, { limit: 5 });

    let passed = 0;
    tweets.slice(0, 5).forEach((t, i) => {
      const ageHours = (Date.now() - new Date(t.createdAt).getTime()) / (1000 * 60 * 60);
      const pass24h = ageHours <= 24;
      if (pass24h) passed++;
      const status = pass24h ? 'OK' : Math.round(ageHours) + 'h';
      console.log('  ' + status + ': ' + (t.text || '').slice(0, 40) + '...');
    });
    console.log('  -> ' + passed + ' within 24h');
  }

  await browserScraper.close();
}

debug().catch(console.error);

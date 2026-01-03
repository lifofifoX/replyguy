#!/usr/bin/env node

/**
 * CLI script to draft a reply to a tweet
 * Usage: node src/scripts/draft-reply.js "tweet text" [@author] [style]
 */

import replyDrafter from '../services/reply-drafter.js';

const tweetText = process.argv[2];
const author = process.argv[3] || 'unknown';
const style = process.argv[4] || 'balanced';

if (!tweetText) {
  console.log('Usage: node src/scripts/draft-reply.js "tweet text" [@author] [style]');
  console.log('');
  console.log('Styles: balanced, dunk, supportive, technical');
  console.log('');
  console.log('Example:');
  console.log('  node src/scripts/draft-reply.js "Bitcoin is dead" @skeptic dunk');
  process.exit(1);
}

console.log(`Drafting ${style} reply to @${author}...\n`);
console.log(`Original: "${tweetText}"\n`);

try {
  const replies = await replyDrafter.draftReply({
    text: tweetText,
    author: { username: author },
    metrics: {}
  }, { style, count: 3 });

  console.log('Draft replies:\n');
  replies.forEach((reply, i) => {
    console.log(`${i + 1}. ${reply}`);
    console.log(`   (${reply.length} chars)\n`);
  });

} catch (err) {
  console.error('Error:', err.message);
  if (err.message.includes('401') || err.message.includes('invalid')) {
    console.error('\nMake sure ANTHROPIC_API_KEY is set correctly in .env');
  }
  process.exit(1);
}

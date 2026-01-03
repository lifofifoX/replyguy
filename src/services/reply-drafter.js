import axios from 'axios';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import config from '../utils/config.js';
import newsContext from './news-context.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Load voice profile
const voiceProfile = JSON.parse(
  readFileSync(join(__dirname, '../data/voice-profile.json'), 'utf8')
);

// Keywords to detect AI/tech tweets
const TECH_KEYWORDS = [
  'ai', 'gpt', 'llm', 'claude', 'openai', 'anthropic', 'chatgpt', 'gemini',
  'machine learning', 'neural', 'model', 'training', 'inference', 'agent',
  'startup', 'founder', 'vc', 'funding', 'saas', 'api', 'developer',
  'programming', 'code', 'software', 'engineer', 'tech', 'silicon valley'
];

/**
 * Reply drafter using Claude API with voice profile
 */
class ReplyDrafter {
  constructor() {
    this.apiKey = config.anthropic.apiKey;
    this.voiceProfile = voiceProfile;
    this.newsContext = newsContext;
  }

  /**
   * Detect if tweet is tech/AI focused
   */
  isTechTweet(text) {
    const lower = text.toLowerCase();
    return TECH_KEYWORDS.some(kw => lower.includes(kw));
  }

  /**
   * Build system prompt - different for tech vs culture
   */
  buildSystemPrompt(isTech = false) {
    const bannedPhrases = `
## CRITICAL - NEVER USE THESE WORDS/PHRASES (instant rejection):
- "speedrun" or "speedrunning"
- "any%" or "any% run"
- "world record"
- "doing a lot of heavy lifting" or "heavy lifting"
- "the real X is"
- "tell me you're X without telling me"
- "main character"
- "understood the assignment"
`;

    if (isTech) {
      return `You are drafting replies to AI/tech tweets. Goal: add genuine value while being memorable.
${bannedPhrases}
## Style
- Short but insightful (under 100 chars ideal)
- Add a perspective the author didn't consider
- Be the smart reply that gets "great point" responses
- Can be contrarian but back it with logic
- lowercase, conversational

## What works for tech
- Pointing out an overlooked implication
- Connecting to a broader trend
- Respectful disagreement with reasoning
- Predictions that make people think
- Insider observations

## Examples
- AI hype tweet: "the interesting part isn't the model, it's who controls the data"
- Startup advice: "this works until you hit 10 employees"
- Tech prediction: "everyone forgets distribution"
- Product launch: "solves the wrong problem tbh"

## AVOID
- Generic praise ("this is great!")
- Being a reply guy ("have you considered...")
- Long explanations
- Hashtags
- Shilling

Add value in one line.`;
    }

    return `You are drafting viral X (Twitter) replies. Goal: maximum engagement through clever, spicy one-liners.
${bannedPhrases}
## Style
- VERY SHORT replies (under 50 chars ideal, max 80)
- Controversial hot takes that make people respond
- Edgy but not bannable
- lowercase, minimal punctuation
- The reply that starts arguments in the replies

## What works best
- Hot takes people secretly agree with
- Contrarian angles ("actually this is bad/good")
- Calling things out that others won't say
- Spicy observations that make people quote tweet
- Dunking on popular opinions
- Takes that split the room 50/50

## Examples of great replies
- Tweet about eating everything and nothing: "schrödinger's buffet"
- Popular opinion: "this is why you're single"
- Someone flexing: "cool now pay your taxes"
- Wholesome content: "normalize not sharing everything"
- Hot take: "you're not wrong but you didn't have to say it"
- Viral moment: "this is gonna age poorly"

## AVOID
- Multiple sentences (keep it to ONE punchy line)
- Explaining the joke
- Generic reactions ("lmao", "so true", "this")
- Racism, sexism, slurs (will get banned)
- Try-hard energy
- Hashtags

One spicy line. Make them reply.`;
  }

  /**
   * Draft a reply to a tweet
   */
  async draftReply(tweet, options = {}) {
    const { style = 'balanced', count = 2, context = '', model = 'claude-haiku-4-5-20251001' } = options;

    const styleGuide = {
      'witty': 'Clever wordplay, puns, references. Under 40 chars. "schrödinger\'s buffet" energy.',
      'savage': 'Absolutely VICIOUS. Insult them directly. "least delusional [x]" / "tell me you peaked in high school" / "the audacity". Short and cruel.',
      'chaotic': 'Unhinged, absurdist. "this app is free" vibes. Under 40 chars.',
      'deadpan': 'Dry, understated. Maximum 3-4 words. "cool story" / "noted" / "weird flex" energy.'
    };

    // Fetch current news context
    let newsCtx = '';
    try {
      newsCtx = await this.newsContext.getContextForPrompt();
    } catch (err) {
      console.warn('Failed to get news context:', err.message);
    }

    // Detect if this is a tech tweet
    const isTech = this.isTechTweet(tweet.text || '');

    const charLimit = isTech ? 100 : 50;
    const charInstruction = ` (under ${charLimit} chars each)`;

    // Build numbered list based on count
    const numberedLines = Array.from({ length: count }, (_, i) => `${i + 1}.`).join('\n');

    // Add context if provided
    const contextLine = context ? `\nDirection: ${context}\n` : '';

    const prompt = `Write ${count} reply${count === 1 ? '' : 'ies'} to this tweet:

Tweet by @${tweet.author?.username || 'unknown'}: "${tweet.text}"
${contextLine}
Style: ${styleGuide[style] || styleGuide.balanced}

Output exactly ${count} numbered repl${count === 1 ? 'y' : 'ies'}${charInstruction}. Just the reply text, no meta-commentary.

${numberedLines}`;

    // Build system prompt with news context
    const systemPrompt = this.buildSystemPrompt(isTech) + newsCtx;

    let response;
    try {
      response = await axios.post(
        'https://api.anthropic.com/v1/messages',
        {
          model,
          max_tokens: 500,
          temperature: 1,  // Max creativity for varied replies
          system: systemPrompt,
          messages: [{ role: 'user', content: prompt }]
        },
        {
          headers: {
            'x-api-key': this.apiKey,
            'anthropic-version': '2023-06-01',
            'content-type': 'application/json'
          }
        }
      );
    } catch (err) {
      console.error('Anthropic API error:', err.response?.data || err.message);
      throw err;
    }

    const content = response.data.content[0].text;

    // Parse numbered replies
    const replies = content
      .split(/\n/)
      .filter(line => /^\d+\./.test(line.trim()))
      .map(line => line.replace(/^\d+\.\s*/, '').trim())
      .filter(r => r.length > 0);

    return replies;
  }

  /**
   * Quick draft for real-time opportunities
   */
  async quickDraft(tweetText, authorUsername) {
    return this.draftReply({
      text: tweetText,
      author: { username: authorUsername },
      metrics: {}
    }, { count: 2, style: 'balanced' });
  }
}

export default new ReplyDrafter();

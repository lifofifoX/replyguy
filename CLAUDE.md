# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

ReplyGuy is a dashboard for finding high-opportunity tweets and drafting engaging replies using AI. It uses browser scraping to find tweets and Claude to generate contextually-aware replies.

## Commands

```bash
npm install   # Install dependencies
npm start     # Start dashboard server (includes background curation)
```

## Configuration

Copy `.env.example` to `.env` and configure:
- `ANTHROPIC_API_KEY` - Required for reply generation
- `PROXY_URL` - Optional proxy for scraping (recommended if IP blocked)

### X Authentication

Export cookies from your logged-in X session:
1. Use a cookie export extension (Cookie-Editor, EditThisCookie)
2. Save as `src/data/x-cookies.json`

## Key Files

- `src/data/x-cookies.json` - X session cookies (not committed)
- `src/data/voice-profile.json` - Writing style reference (not committed, copy from .example)

## Architecture

```
src/
  services/
    browser-scraper.js    - Puppeteer + stealth + proxy support
    opportunity-finder.js - For You feed curation
    reply-drafter.js      - Claude API, auto-detects tech vs culture tweets
    news-context.js       - RSS + Reddit headlines for topical context
    database.js           - SQLite storage
  server.js               - HTTP server + background curator

public/
  index.html              - Dashboard UI
  compose.html            - Manual tweet reply composer
  styles.css              - Terminal aesthetic styling
  app.js                  - Client logic, polling, reply caching
```

## API Routes

- `GET /api/opportunities` - Get opportunities (sorted by newest, filtered to last 12h)
- `POST /api/draft` - Generate replies for a tweet
- `POST /api/fetch-tweet` - Fetch a tweet by URL (for compose page)
- `POST /api/draft-with-context` - Generate replies with custom context
- `POST /api/track-reply` - Track a posted reply
- `GET /api/analytics` - Analytics summary
- `POST /api/clear` - Clear database

## Features

### Background Curation

- Browses For You feed like a human
- Clicks on interesting tweets to train X's algorithm
- 3-6 minute intervals with randomized delays
- Over time, curates your feed to show more relevant content
- Stealth plugin + optional proxy to avoid detection

### Reply Generation
- Claude Opus 4.5 with temperature=1
- Auto-detects tweet type:
  - Tech/AI tweets → insightful, value-adding replies
  - Culture/meme tweets → short, snarky one-liners
- 4 parallel styles: witty, savage, chaotic, deadpan

### Compose Page
- `/compose.html` - Manual tweet reply generation
- Paste any tweet URL
- Add custom context/direction
- Generates all 4 styles with context applied

### Dashboard
- Color-coded cards (red = hot, amber = warm)
- 10-second auto-refresh
- Toast notifications for new opportunities
- Click to draft, copy, or open in X

// replyguy — dashboard client

let opportunities = [];
let currentTweet = null;
let selectedReply = null;
let lastOpportunityCount = 0;
let pollInterval = null;

// Reply cache: tweetId -> { replies: [...], timestamp }
const replyCache = new Map();
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

// DOM Elements
const feed = document.getElementById('opportunities');
const modal = document.getElementById('reply-modal');
const statCount = document.getElementById('stat-count');

// Initialize
document.addEventListener('DOMContentLoaded', () => {
  setupEventListeners();
  loadOpportunities();
  startPolling();
});

function setupEventListeners() {
  // Modal close via button
  document.querySelector('.modal-close').addEventListener('click', closeModal);

  // Modal close via backdrop
  document.querySelector('.modal-backdrop').addEventListener('click', closeModal);

  // Refresh replies button
  document.getElementById('btn-refresh').addEventListener('click', () => {
    if (currentTweet) {
      replyCache.delete(currentTweet.id);
      generateAllReplies();
    }
  });

  // Custom reply textarea
  const customReply = document.getElementById('custom-reply');
  customReply.addEventListener('input', () => {
    document.getElementById('char-count').textContent = customReply.value.length;
    selectedReply = customReply.value;
  });

  // Copy button
  document.getElementById('btn-copy').addEventListener('click', handleCopy);

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modal.classList.contains('hidden')) {
      closeModal();
    }
  });
}

// Polling for new opportunities
function startPolling() {
  pollInterval = setInterval(async () => {
    try {
      const response = await fetch('/api/opportunities');
      const data = await response.json();

      const newOpps = data.opportunities || [];
      const newCount = newOpps.length;

      if (newCount > lastOpportunityCount && lastOpportunityCount > 0) {
        const diff = newCount - lastOpportunityCount;
        showToast(`${diff} new opportunit${diff === 1 ? 'y' : 'ies'} found`);
      }

      // Check if content changed (compare first few IDs)
      const oldIds = opportunities.slice(0, 5).map(o => o.id).join(',');
      const newIds = newOpps.slice(0, 5).map(o => o.id).join(',');

      if (newCount !== opportunities.length || oldIds !== newIds) {
        opportunities = newOpps;
        updateStats(data.stats || {});
        renderOpportunities();
      }

      lastOpportunityCount = newCount;
    } catch (err) {
      console.error('Poll failed:', err);
    }
  }, 10000);
}

function showToast(message) {
  const container = document.getElementById('toast-container');
  const existing = container.querySelector('.toast');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.innerHTML = `<span>${message}</span>`;
  container.appendChild(toast);

  toast.addEventListener('click', () => {
    toast.classList.add('fade-out');
    setTimeout(() => toast.remove(), 200);
  });

  setTimeout(() => {
    toast.classList.add('fade-out');
    setTimeout(() => toast.remove(), 200);
  }, 5000);
}

async function loadOpportunities() {
  try {
    feed.innerHTML = '<div class="loading-state"><span class="loading-text">loading tweets...</span></div>';
    const response = await fetch('/api/opportunities');
    const data = await response.json();

    opportunities = data.opportunities || [];
    lastOpportunityCount = opportunities.length;
    updateStats(data.stats || {});
    renderOpportunities();
  } catch (err) {
    console.error('Failed to load opportunities:', err);
    feed.innerHTML = '<div class="loading-state"><span class="loading-text">waiting for curator...</span></div>';
  }
}

async function clearCache() {
  if (!confirm('Clear all tweets?')) return;

  try {
    await fetch('/api/clear', { method: 'POST' });
    opportunities = [];
    lastOpportunityCount = 0;
    replyCache.clear();
    feed.innerHTML = '<div class="loading-state"><span class="loading-text">database cleared</span></div>';
    statCount.textContent = '0';
  } catch (err) {
    console.error('Clear failed:', err);
    alert('Failed to clear database');
  }
}


function updateStats(stats) {
  statCount.textContent = opportunities.length;
}

function getTimeAgo(date) {
  const seconds = Math.floor((new Date() - date) / 1000);
  if (seconds < 60) return 'now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  return `${Math.floor(seconds / 86400)}d`;
}

function getScoreClass(score) {
  if (score >= 500) return 'score-hot';
  if (score >= 100) return 'score-warm';
  return '';
}

function renderOpportunities() {
  if (opportunities.length === 0) {
    feed.innerHTML = '<div class="loading-state"><span class="loading-text">no tweets yet</span></div>';
    return;
  }

  feed.innerHTML = opportunities.map(opp => {
    const age = opp.createdAt ? getTimeAgo(new Date(opp.createdAt)) : '?';
    const tweetUrl = opp.link || `https://x.com/${opp.author?.username}/status/${opp.id}`;
    const username = opp.author?.username || 'unknown';
    const followerCount = opp.author?.followers_count || opp.author?.public_metrics?.followers_count || 0;
    const followers = followerCount > 0 ? formatNumber(followerCount) : '?';
    const scoreClass = getScoreClass(opp.score);

    return `
    <article class="post-card ${scoreClass}" data-id="${opp.id}">
      <div class="post-card-header">
        <div class="post-card-author">
          <strong>${username}</strong>
          <span class="post-card-followers">${followers} followers</span>
        </div>
        <div class="post-card-actions">
          <a href="${tweetUrl}" target="_blank" class="post-card-link" title="View on X" onclick="event.stopPropagation()">↗</a>
          <span class="post-card-score">${Math.round(opp.score)}</span>
        </div>
      </div>
      <p class="post-card-text">${escapeHtml(opp.text)}</p>
      <div class="post-card-meta">
        <span>${formatNumber(opp.metrics?.like_count || 0)} likes</span>
        <span>${formatNumber(opp.metrics?.retweet_count || 0)} reposts</span>
        <span>${age}</span>
      </div>
    </article>
  `;
  }).join('');

  // Add click handlers
  document.querySelectorAll('.post-card').forEach(card => {
    card.addEventListener('click', () => {
      const id = card.dataset.id;
      const opp = opportunities.find(o => o.id === id);
      if (opp) openModal(opp);
    });
  });
}

function openModal(opp) {
  currentTweet = opp;
  selectedReply = null;

  const username = opp.author?.username || 'unknown';
  const followerCount = opp.author?.followers_count || opp.author?.public_metrics?.followers_count || 0;
  const followers = followerCount > 0 ? formatNumber(followerCount) : '?';

  document.getElementById('modal-author').textContent = `@${username}`;
  document.getElementById('modal-followers').textContent = `${followers} followers`;
  document.getElementById('modal-tweet-text').textContent = opp.text;
  document.getElementById('modal-metrics').innerHTML = `
    <span>${opp.metrics?.like_count || 0} likes</span>
    <span>${opp.metrics?.retweet_count || 0} reposts</span>
    <span>${opp.metrics?.reply_count || 0} replies</span>
  `;

  // Set link to original tweet
  const tweetUrl = opp.link || `https://x.com/${username}/status/${opp.id}`;
  document.getElementById('btn-view-tweet').href = tweetUrl;

  // Set X link to open reply composer
  document.getElementById('btn-open-x').onclick = (e) => {
    e.preventDefault();
    let replyText = document.getElementById('custom-reply').value || selectedReply || '';
    const intentUrl = `https://twitter.com/intent/tweet?in_reply_to=${opp.id}&text=${encodeURIComponent(replyText)}`;
    window.open(intentUrl, '_blank');
  };

  // Clear textarea
  document.getElementById('custom-reply').value = '';
  document.getElementById('char-count').textContent = '0';

  modal.classList.remove('hidden');

  // Check cache or generate
  const cached = replyCache.get(opp.id);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    displayReplies(cached.replies);
  } else {
    generateAllReplies();
  }
}

function closeModal() {
  modal.classList.add('hidden');
  currentTweet = null;
}

// Generate replies in multiple styles
async function generateAllReplies() {
  if (!currentTweet) return;

  const container = document.getElementById('draft-replies');
  const refreshBtn = document.getElementById('btn-refresh');

  refreshBtn.disabled = true;
  refreshBtn.classList.add('spinning');
  container.innerHTML = '<div class="replies-loading">generating...</div>';

  const styles = ['witty', 'savage', 'chaotic', 'deadpan'];
  const allReplies = [];

  try {
    // Generate all styles in parallel
    const results = await Promise.all(
      styles.map(style =>
        fetch('/api/draft', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tweet: currentTweet, style, count: 2 })
        }).then(r => r.json()).then(data => ({
          style,
          replies: data.replies || []
        })).catch(() => ({ style, replies: [] }))
      )
    );

    for (const { style, replies } of results) {
      for (const reply of replies) {
        allReplies.push({ style, text: reply });
      }
    }

    // Cache the results
    replyCache.set(currentTweet.id, {
      replies: allReplies,
      timestamp: Date.now()
    });

    displayReplies(allReplies);

  } catch (err) {
    console.error('Generate failed:', err);
    container.innerHTML = `<div class="replies-loading">error: ${err.message}</div>`;
  } finally {
    refreshBtn.disabled = false;
    refreshBtn.classList.remove('spinning');
  }
}

function displayReplies(replies) {
  const container = document.getElementById('draft-replies');

  if (!replies || replies.length === 0) {
    container.innerHTML = '<div class="replies-loading">no replies generated</div>';
    return;
  }

  const styleEmoji = {
    witty: '🎯',
    savage: '🔥',
    chaotic: '🤪',
    deadpan: '😐'
  };

  container.innerHTML = replies.map((r, i) => `
    <div class="reply-option" data-index="${i}">
      <span class="reply-style">${styleEmoji[r.style] || '💬'}</span>
      <span class="reply-text">${escapeHtml(r.text)}</span>
    </div>
  `).join('');

  // Add click handlers for selection
  container.querySelectorAll('.reply-option').forEach(el => {
    el.addEventListener('click', () => {
      container.querySelectorAll('.reply-option').forEach(e => e.classList.remove('selected'));
      el.classList.add('selected');
      const idx = parseInt(el.dataset.index);
      selectedReply = replies[idx].text;
      document.getElementById('custom-reply').value = selectedReply;
      document.getElementById('char-count').textContent = selectedReply.length;
    });
  });
}

function handleCopy() {
  const text = document.getElementById('custom-reply').value || selectedReply;
  if (!text) {
    showToast('no reply to copy');
    return;
  }

  navigator.clipboard.writeText(text).then(() => {
    const btn = document.getElementById('btn-copy');
    btn.textContent = 'copied';
    setTimeout(() => { btn.textContent = 'copy'; }, 2000);
  });
}


function formatNumber(num) {
  if (!num) return '0';
  if (num >= 1000000) return (num / 1000000).toFixed(1) + 'M';
  if (num >= 1000) return (num / 1000).toFixed(1) + 'K';
  return num.toString();
}

function escapeHtml(text) {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

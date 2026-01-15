import Parser from 'rss-parser';
import axios from 'axios';
import { config } from './config.js';

const parser = new Parser();

function googleNewsUrl(symbol) {
  const q = encodeURIComponent(`${symbol} stock`);
  return `https://news.google.com/rss/search?q=${q}&hl=en-US&gl=US&ceid=US:en`;
}

function yahooFinanceRssUrl(symbol) {
  // Common Yahoo Finance RSS endpoint
  return `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(symbol)}&region=US&lang=en-US`;
}

async function fetchFeed(url, source, symbol) {
  try {
    const resp = await axios.get(url, {
      timeout: config.newsTimeoutMs,
      headers: {
        // Some feeds can be picky; a basic UA helps reliability.
        'User-Agent': 'DeepBrowser/1.0 (+rss)'
      },
      responseType: 'text',
      transformResponse: (r) => r
    });

    const feed = await parser.parseString(resp.data);
    const items = (feed.items || []).slice(0, config.newsLimit).map((it) => ({
      source,
      symbol,
      title: it.title || '',
      link: it.link || '',
      pubDate: it.pubDate || it.isoDate || ''
    }));
    return items;
  } catch (err) {
    return [{ source, symbol, title: '', link: '', pubDate: '', error: String(err?.message || err) }];
  }
}

async function mapWithConcurrency(items, limit, fn) {
  const out = new Array(items.length);
  let nextIndex = 0;

  const workers = Array.from({ length: Math.max(1, limit) }, async () => {
    while (true) {
      const i = nextIndex;
      nextIndex += 1;
      if (i >= items.length) return;
      out[i] = await fn(items[i]);
    }
  });

  await Promise.all(workers);
  return out;
}

export async function getNewsForSymbol(symbol) {
  const [google, yahoo] = await Promise.all([
    fetchFeed(googleNewsUrl(symbol), 'google_news_rss', symbol),
    fetchFeed(yahooFinanceRssUrl(symbol), 'yahoo_finance_rss', symbol)
  ]);

  // de-dup by title+link
  const seen = new Set();
  const out = [];
  for (const item of [...google, ...yahoo]) {
    const key = `${item.title}::${item.link}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

export async function getNewsForSymbols(symbols) {
  const all = await mapWithConcurrency(symbols, config.newsConcurrency, (s) => getNewsForSymbol(s));
  return all.flat();
}

import axios from 'axios';
import { config } from './config.js';

function clampHeadlines(newsItems, symbol) {
  const items = newsItems
    .filter((n) => n.symbol === symbol && n.title && !n.error)
    .slice(0, config.aiMaxHeadlinesPerSymbol);
  return items.map((n) => ({ title: n.title, source: n.source, pubDate: n.pubDate }));
}

function safeJsonParse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function normalizeDirection(value) {
  const v = String(value || '').toLowerCase();
  if (v === 'bullish' || v === 'bearish' || v === 'neutral') return v;
  return null;
}

function normalizeRationale(value) {
  const s = String(value ?? '').trim();
  return s.length ? s : null;
}

export async function decideDirectionsAI({ universe, newsItems }) {
  if (!config.aiEnabled) {
    throw new Error('AI is disabled (set AI_ENABLED=true and OPENAI_API_KEY).');
  }

  const perSymbol = {};
  for (const symbol of universe) {
    perSymbol[symbol] = clampHeadlines(newsItems, symbol);
  }

  const system =
    'You are a strict JSON-only classifier for short-term stock direction. ' +
    'Given recent headlines per ticker, output a direction and a short rationale. ' +
    'Directions allowed: bullish, bearish, neutral. ' +
    'Be conservative: if unclear or mixed, choose neutral. ' +
    'Rationale must be 1-2 short sentences, based only on the provided headlines (no outside facts), ' +
    'and should mention what in the headlines drove the choice. ' +
    'Return ONLY valid JSON with no markdown.';

  const user = {
    task: 'Classify each ticker based on headlines. Provide direction + rationale.',
    output_schema: {
      decisions: {
        '<TICKER>': {
          direction: 'bullish|bearish|neutral',
          rationale: '1-2 short sentences'
        }
      }
    },
    tickers: perSymbol
  };

  const url = `${config.openaiBaseUrl}/chat/completions`;
  const resp = await axios.post(
    url,
    {
      model: config.openaiModel,
      temperature: 0,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: JSON.stringify(user) }
      ]
    },
    {
      headers: {
        Authorization: `Bearer ${config.openaiApiKey}`,
        'Content-Type': 'application/json'
      },
      timeout: 60_000
    }
  );

  const content = resp?.data?.choices?.[0]?.message?.content || '';
  const parsed = safeJsonParse(content);

  // Back-compat parsing:
  // - New format: { decisions: { TICKER: { direction, rationale } } }
  // - Old format: { directions: { TICKER: 'bullish|bearish|neutral' } }
  // - Bare map: { TICKER: 'bullish|bearish|neutral' }
  const decisions = parsed?.decisions || null;
  const legacyDirections = parsed?.directions || null;

  const directions = {};
  const rationales = {};
  for (const symbol of universe) {
    const d = normalizeDirection(decisions?.[symbol]?.direction ?? legacyDirections?.[symbol] ?? parsed?.[symbol]);
    directions[symbol] = d || 'neutral';

    const r = normalizeRationale(decisions?.[symbol]?.rationale);
    if (r) rationales[symbol] = r;
  }

  return { directions, rationales };
}

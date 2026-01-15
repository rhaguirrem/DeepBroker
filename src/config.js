import 'dotenv/config';

function normalizeBaseUrl(url) {
  const u = (url || '').trim().replace(/\/+$/, '');
  return u.endsWith('/v2') ? u.slice(0, -3) : u;
}

function parseBool(v, defaultValue = false) {
  if (v == null) return defaultValue;
  return String(v).toLowerCase() === 'true' || String(v) === '1';
}

function parseNumber(v, defaultValue) {
  const n = Number(v);
  return Number.isFinite(n) ? n : defaultValue;
}

function parseString(v, defaultValue = '') {
  const s = (v ?? '').toString().trim();
  return s.length ? s : defaultValue;
}

export const config = {
  alpacaBaseUrl: normalizeBaseUrl(process.env.ALPACA_BASE_URL || 'https://paper-api.alpaca.markets'),
  alpacaKey: (process.env.ALPACA_API_KEY || '').trim(),
  alpacaSecret: (process.env.ALPACA_API_SECRET || '').trim(),

  dryRun: parseBool(process.env.DRY_RUN, true),
  watchlist: (process.env.WATCHLIST || '')
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean),

  cron: (process.env.CRON || '31 9 * * 1-5').trim(),
  timezone: (process.env.TIMEZONE || 'America/New_York').trim(),

  verbose: parseBool(process.env.VERBOSE, false),

  // Execution phase: 'sell', 'buy', or 'both'
  runPhase: parseString(process.env.RUN_PHASE, 'both').toLowerCase(),

  // If true, skip creating orders for symbols that already have an open order of the same side.
  skipSymbolsWithOpenOrders: parseBool(process.env.SKIP_SYMBOLS_WITH_OPEN_ORDERS, true),

  // If true, cancel open orders created on a previous NY calendar day before placing new orders.
  // This prevents holiday/weekend runs from leaving orders that execute next trading day.
  cancelStaleOpenOrders: parseBool(process.env.CANCEL_STALE_OPEN_ORDERS, true),

  // If true, do not place any new orders on non-trading days (weekends/market holidays).
  // Cleanup (e.g., canceling stale orders) can still run.
  skipNonTradingDays: parseBool(process.env.SKIP_NON_TRADING_DAYS, true),

  maxOrdersPerRun: parseNumber(process.env.MAX_ORDERS_PER_RUN, 20),
  minNotionalUsd: parseNumber(process.env.MIN_NOTIONAL_USD, 1),
  buyFractionOfCash: parseNumber(process.env.BUY_FRACTION_OF_CASH, 0.10),

  newsLimit: parseNumber(process.env.NEWS_LIMIT, 15),
  newsTimeoutMs: parseNumber(process.env.NEWS_TIMEOUT_MS, 15000),
  newsConcurrency: parseNumber(process.env.NEWS_CONCURRENCY, 5),

  // AI decision engine (optional)
  aiEnabled: parseBool(process.env.AI_ENABLED, false),
  aiMaxHeadlinesPerSymbol: parseNumber(process.env.AI_MAX_HEADLINES_PER_SYMBOL, 12),
  openaiApiKey: parseString(process.env.OPENAI_API_KEY, ''),
  openaiBaseUrl: normalizeBaseUrl(parseString(process.env.OPENAI_BASE_URL, 'https://api.openai.com/v1')),
  openaiModel: parseString(process.env.OPENAI_MODEL, 'gpt-4o-mini')
};

export function assertConfig() {
  if (!config.alpacaKey || !config.alpacaSecret) {
    throw new Error('Missing ALPACA_API_KEY / ALPACA_API_SECRET in .env');
  }
  if (config.aiEnabled && !config.openaiApiKey) {
    throw new Error('AI_ENABLED is true but OPENAI_API_KEY is missing in .env');
  }
}

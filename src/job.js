import { config } from './config.js';
import { cancelOrder, getAccount, getCalendar, getClock, getOpenOrders, getPositions, submitMarketOrder } from './alpaca.js';
import { getNewsForSymbols } from './news.js';
import { decideDirection } from './strategy.js';
import { decideDirectionsAI } from './ai.js';
import { isoDateInTimeZone, zonedDateTimeToUtcDate } from './time.js';

function asNumber(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export async function runJob() {
  const todayNy = isoDateInTimeZone(new Date(), config.timezone);

  // 1) Cleanup: cancel open orders created before the current trading session.
  // This prevents runs on holidays/weekends from leaving an order that executes on the next trading day.
  const cleanup = { action: 'cleanup', todayNy, canceled: 0, attempted: 0, errors: 0, skipped: false };
  if (config.cancelStaleOpenOrders) {
    try {
      const [open, clock, todayCal] = await Promise.all([
        getOpenOrders({ limit: 200 }),
        getClock(),
        getCalendar({ start: todayNy, end: todayNy })
      ]);

      const isTradingDayToday = Array.isArray(todayCal) && todayCal.length > 0;
      const todaysOpenUtc = isTradingDayToday
        ? zonedDateTimeToUtcDate({
          isoDate: todayNy,
          time: String(todayCal[0]?.open || '09:30'),
          timeZone: config.timezone
        })
        : null;

      const now = new Date();
      const marketIsOpen = Boolean(clock?.is_open);
      const nextOpenUtc = clock?.next_open ? new Date(clock.next_open) : null;

      // Cutoff logic:
      // - During regular session: cancel anything created before today's session open.
      // - Pre-market on a trading day: cancel only orders created on a prior NY date (do not kill same-day premarket orders).
      // - Otherwise (after-hours, weekends/holidays): cancel anything created before next open.
      let cutoffUtc = null;
      let mode = 'unknown';
      if (marketIsOpen && todaysOpenUtc) {
        cutoffUtc = todaysOpenUtc;
        mode = 'session-open-today';
      } else if (!marketIsOpen && isTradingDayToday && todaysOpenUtc && now < todaysOpenUtc) {
        cutoffUtc = todaysOpenUtc;
        mode = 'pre-market-today';
      } else if (nextOpenUtc) {
        cutoffUtc = nextOpenUtc;
        mode = 'next-open';
      }

      cleanup.mode = mode;
      cleanup.cutoffUtc = cutoffUtc ? cutoffUtc.toISOString() : null;

      const stale = (open || []).filter((o) => {
        const createdAt = o?.created_at || o?.submitted_at || o?.updated_at;
        if (!createdAt || !cutoffUtc) return false;
        const createdDate = new Date(createdAt);

        if (mode === 'pre-market-today') {
          const createdNy = isoDateInTimeZone(createdDate, config.timezone);
          return createdNy < todayNy;
        }

        return createdDate < cutoffUtc;
      });

      cleanup.attempted = stale.length;
      for (const o of stale) {
        try {
          await cancelOrder(o.id);
          cleanup.canceled += 1;
        } catch (err) {
          cleanup.errors += 1;
          if (config.verbose) {
            console.error(`[job] Failed to cancel stale order id=${o?.id} symbol=${o?.symbol}:`, err?.message || err);
          }
        }
      }
    } catch (err) {
      cleanup.errors += 1;
      cleanup.skipped = true;
      cleanup.reason = `Cleanup failed: ${err?.message || err}`;
    }
  } else {
    cleanup.skipped = true;
    cleanup.reason = 'CANCEL_STALE_OPEN_ORDERS=false';
  }

  // 2) Guard: optionally skip placing orders on non-trading days (weekends/market holidays).
  let isTradingDay = true;
  if (config.skipNonTradingDays) {
    try {
      const cal = await getCalendar({ start: todayNy, end: todayNy });
      isTradingDay = Array.isArray(cal) && cal.length > 0;
    } catch (err) {
      // If calendar lookup fails, do NOT block trading; just log and proceed.
      isTradingDay = true;
      if (config.verbose) {
        console.error('[job] Calendar lookup failed; proceeding:', err?.message || err);
      }
    }
  }

  const account = await getAccount();
  const cash = asNumber(account.cash);

  if (config.skipNonTradingDays && !isTradingDay) {
    return {
      account: { cash, buying_power: account.buying_power, portfolio_value: account.portfolio_value },
      universe: [],
      newsSummary: {},
      dryRun: config.dryRun,
      runPhase: config.runPhase,
      aiEnabled: config.aiEnabled,
      actions: [cleanup, { action: 'trade', skipped: true, reason: `Non-trading day (${todayNy})` }]
    };
  }

  const openOrders = config.skipSymbolsWithOpenOrders ? await getOpenOrders({ limit: 200 }) : [];
  const openBuySymbols = new Set();
  const openSellSymbols = new Set();
  for (const o of openOrders || []) {
    const sym = String(o.symbol || '').toUpperCase();
    const side = String(o.side || '').toLowerCase();
    if (!sym) continue;
    if (side === 'buy') openBuySymbols.add(sym);
    if (side === 'sell') openSellSymbols.add(sym);
  }

  const positions = await getPositions();
  const heldSymbols = positions.map((p) => String(p.symbol).toUpperCase());

  const universe = Array.from(new Set([...heldSymbols, ...config.watchlist])).sort();
  if (universe.length === 0) {
    return { account: { cash }, actions: [cleanup], note: 'No symbols in holdings or WATCHLIST.' };
  }

  const news = await getNewsForSymbols(universe);

  const newsBySymbol = new Map();
  for (const item of news) {
    const symbol = String(item.symbol || '').toUpperCase();
    if (!newsBySymbol.has(symbol)) newsBySymbol.set(symbol, []);
    newsBySymbol.get(symbol).push(item);
  }

  const newsSummary = {};
  for (const symbol of universe) {
    const items = newsBySymbol.get(symbol) || [];
    const okCount = items.filter((n) => n.title && !n.error).length;
    const errCount = items.filter((n) => n.error).length;
    const sources = Array.from(new Set(items.map((n) => n.source).filter(Boolean))).sort();
    const sampleHeadlines = items
      .filter((n) => n.title && !n.error)
      .slice(0, 3)
      .map((n) => n.title);
    newsSummary[symbol] = { total: items.length, ok: okCount, errors: errCount, sources, sampleHeadlines };
  }

  if (config.verbose) {
    console.log('[job] News summary per symbol:');
    for (const symbol of universe) {
      const s = newsSummary[symbol];
      console.log(`  - ${symbol}: ok=${s.ok} err=${s.errors} sources=${s.sources.join(',') || 'none'}`);
      for (const t of s.sampleHeadlines) console.log(`      • ${t}`);
    }
  }

  const actions = [];
  actions.push(cleanup);
  let orderCount = 0;

  const phase = (config.runPhase || 'both').toLowerCase();
  const doSells = phase !== 'buy';
  const doBuys = phase !== 'sell';

  let directions = null;
  let rationales = null;
  if (config.aiEnabled) {
    try {
      const ai = await decideDirectionsAI({ universe, newsItems: news });
      directions = ai?.directions || null;
      rationales = ai?.rationales || null;
      if (config.verbose) {
        console.log('[job] AI directions:', directions);
        if (rationales && Object.keys(rationales).length) {
          console.log('[job] AI rationales:', rationales);
        }
      }
    } catch (err) {
      directions = null;
      rationales = null;
      actions.push({ action: 'ai', skipped: true, reason: `AI error: ${err?.message || err}` });
    }
  }

  const decisionEngine = directions ? 'ai' : 'heuristic';
  if (config.verbose) {
    console.log(`[job] Decision engine: ${decisionEngine}`);
  }

  // Sell everything if bearish
  if (doSells) {
    for (const pos of positions) {
      const symbol = String(pos.symbol).toUpperCase();
      const direction = directions?.[symbol] || decideDirection(news, symbol);
      if (direction !== 'bearish') continue;

      if (config.skipSymbolsWithOpenOrders && openSellSymbols.has(symbol)) {
        actions.push({ symbol, action: 'sell', skipped: true, reason: 'Open sell order already exists' });
        continue;
      }

      if (orderCount >= config.maxOrdersPerRun) {
        actions.push({ symbol, action: 'sell', skipped: true, reason: 'MAX_ORDERS_PER_RUN reached' });
        continue;
      }

      const qty = pos.qty; // string in Alpaca response
      try {
        const res = await submitMarketOrder({ symbol, side: 'sell', qty });
        if (config.skipSymbolsWithOpenOrders) openSellSymbols.add(symbol);
        actions.push({
          symbol,
          direction,
          rationale: decisionEngine === 'ai' ? rationales?.[symbol] : undefined,
          decisionEngine,
          action: 'sell',
          qty,
          result: res
        });
        orderCount += 1;
      } catch (err) {
        actions.push({
          symbol,
          direction,
          rationale: decisionEngine === 'ai' ? rationales?.[symbol] : undefined,
          decisionEngine,
          action: 'sell',
          qty,
          error: err?.message || String(err)
        });
      }
    }
  } else {
    actions.push({ action: 'sell', skipped: true, reason: `RUN_PHASE=${phase}` });
  }

  // Buy 10% of available cash if bullish
  if (doBuys) {
    const buyFractionThresholdUsd = 10;
    let remainingCash = cash;
    const perOrderNotionalUsd = remainingCash >= buyFractionThresholdUsd
      ? remainingCash * config.buyFractionOfCash
      : config.minNotionalUsd;

    if (orderCount < config.maxOrdersPerRun) {
      if (remainingCash < config.minNotionalUsd) {
        actions.push({
          action: 'buy',
          skipped: true,
          reason: `Not enough cash for min notional (cash=${remainingCash.toFixed(2)} < min=${config.minNotionalUsd})`
        });
      } else {
        for (const symbol of universe) {
          const direction = directions?.[symbol] || decideDirection(news, symbol);
          if (direction !== 'bullish') continue;

          if (config.skipSymbolsWithOpenOrders && openBuySymbols.has(symbol)) {
            actions.push({ symbol, action: 'buy', skipped: true, reason: 'Open buy order already exists' });
            continue;
          }

          if (orderCount >= config.maxOrdersPerRun) {
            actions.push({ symbol, action: 'buy', skipped: true, reason: 'MAX_ORDERS_PER_RUN reached' });
            continue;
          }

          if (remainingCash < config.minNotionalUsd) {
            actions.push({ symbol, action: 'buy', skipped: true, reason: 'Not enough remaining cash for min notional' });
            continue;
          }

          let notionalUsd = Math.min(perOrderNotionalUsd, remainingCash);
          const leftoverCash = remainingCash - notionalUsd;
          if (leftoverCash > 0 && leftoverCash < 1) {
            notionalUsd = remainingCash;
          }
          if (notionalUsd < config.minNotionalUsd) {
            actions.push({ symbol, action: 'buy', skipped: true, reason: 'Not enough remaining cash for min notional' });
            continue;
          }

          try {
            const res = await submitMarketOrder({ symbol, side: 'buy', notionalUsd });
            if (config.skipSymbolsWithOpenOrders) openBuySymbols.add(symbol);
            actions.push({
              symbol,
              direction,
              rationale: decisionEngine === 'ai' ? rationales?.[symbol] : undefined,
              decisionEngine,
              action: 'buy',
              notionalUsd,
              result: res
            });
            orderCount += 1;
            remainingCash -= notionalUsd;
          } catch (err) {
            actions.push({
              symbol,
              direction,
              rationale: decisionEngine === 'ai' ? rationales?.[symbol] : undefined,
              decisionEngine,
              action: 'buy',
              notionalUsd,
              error: err?.message || String(err)
            });
          }
        }
      }
    } else {
      actions.push({ action: 'buy', skipped: true, reason: 'MAX_ORDERS_PER_RUN reached' });
    }
  } else {
    actions.push({ action: 'buy', skipped: true, reason: `RUN_PHASE=${phase}` });
  }

  return {
    account: { cash, buying_power: account.buying_power, portfolio_value: account.portfolio_value },
    universe,
    newsSummary,
    dryRun: config.dryRun,
    runPhase: config.runPhase,
    aiEnabled: config.aiEnabled,
    actions
  };
}

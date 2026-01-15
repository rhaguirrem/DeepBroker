import cron from 'node-cron';
import { assertConfig, config } from './config.js';
import { runJob } from './job.js';

function truncate(s, maxLen = 280) {
  const str = String(s ?? '');
  if (!str) return undefined;
  return str.length > maxLen ? `${str.slice(0, Math.max(0, maxLen - 1))}…` : str;
}

function logSafeSummary(result) {
  const actions = (result.actions || []).map((a) => ({
    symbol: a.symbol,
    action: a.action,
    direction: a.direction,
    decisionEngine: a.decisionEngine,
    rationale: truncate(a.rationale),
    skipped: a.skipped,
    reason: a.reason,
    dryRun: a.result?.dryRun === true
  }));
  console.log(JSON.stringify({
    at: new Date().toISOString(),
    dryRun: result.dryRun,
    cash: result.account?.cash,
    portfolio_value: result.account?.portfolio_value,
    actions
  }, null, 2));
}

async function executeOnce() {
  console.log(`[scheduler] Run starting. DRY_RUN=${config.dryRun} base=${config.alpacaBaseUrl}`);
  const result = await runJob();
  logSafeSummary(result);
}

try {
  assertConfig();

  console.log(`[scheduler] Scheduled with CRON="${config.cron}" TZ=${config.timezone} DRY_RUN=${config.dryRun}`);
  cron.schedule(
    config.cron,
    () => {
      executeOnce().catch((err) => console.error('[scheduler] Run failed:', err?.message || err));
    },
    { timezone: config.timezone }
  );

  // Run immediately at startup (handy for testing) if RUN_IMMEDIATELY=true
  if (String(process.env.RUN_IMMEDIATELY || '').toLowerCase() === 'true') {
    executeOnce().catch((err) => console.error('[scheduler] Initial run failed:', err?.message || err));
  }
} catch (err) {
  console.error('[scheduler] Config error:', err?.message || err);
  process.exit(1);
}

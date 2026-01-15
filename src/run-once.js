import { assertConfig, config } from './config.js';
import { runJob } from './job.js';

try {
  assertConfig();
  console.log(`[run-once] Starting. DRY_RUN=${config.dryRun} RUN_PHASE=${config.runPhase} base=${config.alpacaBaseUrl}`);
  const result = await runJob();
  console.log(JSON.stringify(result, null, 2));
} catch (err) {
  console.error('[run-once] Failed:', err?.message || err);
  process.exit(1);
}

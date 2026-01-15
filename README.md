# DeepBrowser Alpaca Backend (Node)

This replaces a Zapier-style weekday automation with a local Node.js job you can schedule.

## Setup

1. Install Node.js 18+.
2. In this folder:

```powershell
npm install
```

3. Copy `.env.example` to `.env` and fill in `ALPACA_API_KEY` / `ALPACA_API_SECRET`.
4. Start in safe mode:

- Keep `DRY_RUN=true` until you are confident.

## Run once (recommended for Task Scheduler)

```powershell
npm run run-once
```

## Optional: AI-based decisions

By default the project uses a simple keyword heuristic. You can switch to an LLM-based classifier by setting `AI_ENABLED=true` and `OPENAI_API_KEY` in `.env`.

## Run as an in-process scheduler

```powershell
npm start
```

Defaults to 9:31am Mon–Fri in `America/New_York`. Configure via `CRON` and `TIMEZONE` in `.env`.

## Windows Task Scheduler

Create a task that runs daily on weekdays, and set the **Action** to:

- Program/script: `powershell.exe`
- Arguments:

```powershell
-NoProfile -ExecutionPolicy Bypass -Command "cd c:\Projects\DeepBrowser; npm run run-once"
```

## Safety

- Do not commit `.env`.
- Start with Alpaca paper trading keys if possible.

### Preventing “out of sync” orders (holidays/weekends)

If the job runs on a market holiday/weekend, Alpaca can accept a `day` order and keep it queued for the next market session.
To reduce surprises, the job now:

- Cancels any *open* orders created on a previous NY calendar day before placing new orders.
- Cancels any *open* orders created before the current trading session before placing new orders.
- Skips placing any new orders on non-trading days (weekends/market holidays).

You can control this via env vars:

- `CANCEL_STALE_OPEN_ORDERS` (default `true`)
- `SKIP_NON_TRADING_DAYS` (default `true`)

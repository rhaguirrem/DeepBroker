import axios from 'axios';
import { config } from './config.js';

function alpacaHeaders() {
  return {
    'APCA-API-KEY-ID': config.alpacaKey,
    'APCA-API-SECRET-KEY': config.alpacaSecret
  };
}

async function request(method, path, body) {
  const url = `${config.alpacaBaseUrl}${path}`;
  try {
    const res = await axios.request({
      method,
      url,
      headers: alpacaHeaders(),
      data: body,
      params: undefined,
      timeout: 30_000
    });
    return res.data;
  } catch (err) {
    const status = err?.response?.status;
    const statusText = err?.response?.statusText;
    const data = err?.response?.data;
    if (status != null) {
      const detail =
        typeof data === 'string'
          ? data
          : data != null
            ? JSON.stringify(data)
            : '';
      const e = new Error(
        `Alpaca request failed: ${method} ${path} -> ${status}${statusText ? ` ${statusText}` : ''}${detail ? ` | ${detail}` : ''}`
      );
      e.cause = err;
      throw e;
    }
    throw err;
  }
}

async function requestWithParams(method, path, params, body) {
  const url = `${config.alpacaBaseUrl}${path}`;
  try {
    const res = await axios.request({
      method,
      url,
      headers: alpacaHeaders(),
      params,
      data: body,
      timeout: 30_000
    });
    return res.data;
  } catch (err) {
    const status = err?.response?.status;
    const statusText = err?.response?.statusText;
    const data = err?.response?.data;
    if (status != null) {
      const detail =
        typeof data === 'string'
          ? data
          : data != null
            ? JSON.stringify(data)
            : '';
      const e = new Error(
        `Alpaca request failed: ${method} ${path} -> ${status}${statusText ? ` ${statusText}` : ''}${detail ? ` | ${detail}` : ''}`
      );
      e.cause = err;
      throw e;
    }
    throw err;
  }
}

export async function getAccount() {
  return request('GET', '/v2/account');
}

export async function getPositions() {
  return request('GET', '/v2/positions');
}

export async function getOpenOrders({ limit = 200 } = {}) {
  // Alpaca: GET /v2/orders?status=open
  return requestWithParams('GET', '/v2/orders', { status: 'open', limit }, undefined);
}

export async function getCalendar({ start, end } = {}) {
  // Alpaca: GET /v2/calendar?start=YYYY-MM-DD&end=YYYY-MM-DD
  // Returns an array of trading days (empty if market is closed on that date).
  const params = {};
  if (start) params.start = start;
  if (end) params.end = end;
  return requestWithParams('GET', '/v2/calendar', params, undefined);
}

export async function getClock() {
  // Alpaca: GET /v2/clock
  // Returns market clock (is_open, next_open, next_close, timestamp).
  return request('GET', '/v2/clock');
}

export async function cancelOrder(orderId) {
  if (!orderId) throw new Error('cancelOrder requires orderId');
  if (config.dryRun) {
    return { dryRun: true, orderId };
  }
  return request('DELETE', `/v2/orders/${encodeURIComponent(orderId)}`);
}

export async function submitMarketOrder({ symbol, side, notionalUsd, qty }) {
  const hasNotional = notionalUsd != null;
  const hasQty = qty != null;
  if (hasNotional === hasQty) {
    // Alpaca requires specifying either qty OR notional, but not both.
    throw new Error('submitMarketOrder requires exactly one of qty or notionalUsd');
  }

  const order = {
    symbol,
    side,
    type: 'market',
    time_in_force: 'day'
  };

  if (hasNotional) {
    const n = Number(notionalUsd);
    if (!Number.isFinite(n) || n <= 0) {
      throw new Error(`Invalid notionalUsd: ${notionalUsd}`);
    }
    order.notional = String(n.toFixed(2));
  }

  if (hasQty) {
    const q = Number(qty);
    if (!Number.isFinite(q) || q <= 0) {
      throw new Error(`Invalid qty: ${qty}`);
    }
    order.qty = String(qty);
  }

  if (config.dryRun) {
    return { dryRun: true, order };
  }

  return request('POST', '/v2/orders', order);
}

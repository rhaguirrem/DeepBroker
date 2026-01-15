export const BULLISH_KEYWORDS = new Set([
  'beats',
  'surge',
  'upgrade',
  'upgrades',
  'record',
  'growth',
  'strong',
  'raises',
  'profit'
]);

export const BEARISH_KEYWORDS = new Set([
  'misses',
  'lawsuit',
  'downgrade',
  'downgrades',
  'cuts',
  'cut',
  'fraud',
  'weak',
  'drops',
  'plunge'
]);

export function headlineScore(title) {
  if (!title) return 0;
  const t = title.toLowerCase();
  let score = 0;
  for (const w of BULLISH_KEYWORDS) if (t.includes(w)) score += 1;
  for (const w of BEARISH_KEYWORDS) if (t.includes(w)) score -= 1;
  return score;
}

export function decideDirection(newsItems, symbol) {
  const items = newsItems.filter((n) => n.symbol === symbol && n.title);
  const total = items.reduce((acc, n) => acc + headlineScore(n.title), 0);
  if (total >= 2) return 'bullish';
  if (total <= -2) return 'bearish';
  return 'neutral';
}

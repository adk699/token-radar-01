// Token launch radar scoring model, written for this entry.
// Every number comes from the frozen snapshot: TVL, 7-day TVL change, the listing date and chain count.
// No protocol name is special-cased, and no clock or random source is read.

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface ModelConfig {
  base_multiple: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_span: number;
  maturity_days: number;
  unknown_age_days: number;
  chain_step: number;
  chain_cap: number;
}

export const MODEL: ModelConfig = {
  base_multiple: 0.31,
  growth_weight: 0.85,
  growth_floor: -50,
  growth_cap: 120,
  maturity_floor: 0.58,
  maturity_span: 0.42,
  maturity_days: 1460,
  unknown_age_days: 420,
  chain_step: 0.025,
  chain_cap: 6,
};

export const MODEL_VERSION = 'launch-radar-v2';
export const BOARD_SIZE = 200;
export const EARLY_ROWS = 160;

const DAY_MS = 86400000;
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

export function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

export function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Whole days between the snapshot date and the first tracked day; null when the date is missing. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const end = Date.parse(asOf + 'T00:00:00Z');
  const start = Date.parse(listedAt + 'T00:00:00Z');
  if (!Number.isFinite(end) || !Number.isFinite(start)) return null;
  return Math.max(0, Math.floor((end - start) / DAY_MS));
}

/** Bigger TVL is a bigger launch surface. */
export function tvlComponent(p: Protocol, model: ModelConfig): number {
  return p.tvl_usd * model.base_multiple;
}

/** Seven-day TVL change, clamped so one outlier cannot own the board. */
export function growthComponent(p: Protocol, model: ModelConfig): { pct: number; multiplier: number } {
  const pct = clamp(finite(p.change_7d, 0), model.growth_floor, model.growth_cap);
  return { pct, multiplier: 1 + (pct / 100) * model.growth_weight };
}

/** Longer time without a token counts as longer runway before a launch. */
export function ageComponent(age: number | null, model: ModelConfig): number {
  const days = age === null ? model.unknown_age_days : age;
  return model.maturity_floor + (clamp(days, 0, model.maturity_days) / model.maturity_days) * model.maturity_span;
}

/** Extra chains add a small, capped breadth bonus. */
export function chainComponent(p: Protocol, model: ModelConfig): number {
  const extra = Math.max(0, p.chains.length - 1);
  return 1 + Math.min(extra, model.chain_cap) * model.chain_step;
}

export interface Score {
  implied: number;
  age: number | null;
  growthPct: number;
  growthMultiplier: number;
  maturityMultiplier: number;
  chainMultiplier: number;
  tvlBase: number;
}

/** The single scoring function used on every board row. */
export function scoreProtocol(p: Protocol, asOf: string, model: ModelConfig = MODEL): Score {
  const age = ageDays(asOf, p.listed_at);
  const growth = growthComponent(p, model);
  const maturity = ageComponent(age, model);
  const chain = chainComponent(p, model);
  const base = tvlComponent(p, model);
  const implied = Math.max(1, Math.round(base * growth.multiplier * maturity * chain));
  return {
    implied,
    age,
    growthPct: growth.pct,
    growthMultiplier: growth.multiplier,
    maturityMultiplier: maturity,
    chainMultiplier: chain,
    tvlBase: base,
  };
}

/** A protocol is pre-token only when the snapshot records no market cap, CoinGecko id or ticker. */
export function isPreToken(p: Protocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** A rankable protocol is pre-token, not an exchange, and not a versioned product. */
export function isRankable(p: Protocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/** Deterministic slug ordering for tie-breaks. */
function bySlug(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function budgetFor(tvl: number): number {
  if (tvl >= 1000000000) return 400;
  if (tvl >= 100000000) return 250;
  if (tvl >= 10000000) return 120;
  return 60;
}

function holdFor(age: number | null): number {
  if (age === null) return 21;
  if (age < 180) return 45;
  if (age < 365) return 35;
  return 21;
}

function firstChain(p: Protocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its primary chain';
}

function actionFor(p: Protocol, budget: number): string {
  const c = (p.category ?? '').toLowerCase();
  const chain = firstChain(p);
  const borrow = Math.max(20, Math.floor(budget / 3));
  const half = Math.max(20, Math.floor(budget / 2));
  if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0 || c.indexOf('credit') >= 0) {
    return 'Supply $' + budget + ' of USDC to ' + p.name + ' on ' + chain + ', borrow $' + borrow + ' against it, and keep both legs open.';
  }
  if (c.indexOf('dex') >= 0 || c.indexOf('amm') >= 0 || c.indexOf('liquidity') >= 0 || c.indexOf('exchange') >= 0) {
    return 'Provide $' + budget + ' of two-sided liquidity to the deepest ' + p.name + ' pool on ' + chain + ' and record the position hash.';
  }
  if (c.indexOf('yield') >= 0 || c.indexOf('vault') >= 0 || c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('aggregator') >= 0 || c.indexOf('asset management') >= 0) {
    return 'Deposit $' + budget + ' of USDC into the main ' + p.name + ' strategy on ' + chain + ' and save the share receipt.';
  }
  if (c.indexOf('rwa') >= 0 || c.indexOf('treasury') >= 0 || c.indexOf('bond') >= 0) {
    return 'Mint $' + budget + ' of the ' + p.name + ' yield asset on ' + chain + ', hold it, and note the next distribution date.';
  }
  if (c.indexOf('derivative') >= 0 || c.indexOf('perpetual') >= 0 || c.indexOf('option') >= 0 || c.indexOf('basis') >= 0) {
    return 'Post $' + budget + ' of USDC as margin on ' + p.name + ', open one small hedged position on ' + chain + ', and cap loss at $' + borrow + '.';
  }
  if (c.indexOf('prediction') >= 0) {
    return 'Fund $' + budget + ' and take one $' + half + ' position on ' + p.name + ' in a market you can follow weekly.';
  }
  if (c.indexOf('stable') >= 0) {
    return 'Mint $' + budget + ' of the stable asset through ' + p.name + ' on ' + chain + ' and keep the pegged position for the full window.';
  }
  if (c.indexOf('staking') >= 0 || c.indexOf('restaking') >= 0) {
    return 'Stake $' + budget + ' of the native asset through ' + p.name + ' on ' + chain + ' and keep the receipt token in the same wallet.';
  }
  if (c.indexOf('insurance') >= 0 || c.indexOf('cover') >= 0) {
    return 'Buy $' + budget + ' of cover from ' + p.name + ' on ' + chain + ' and store the policy id and expiry in the log.';
  }
  if (c.indexOf('launchpad') >= 0 || c.indexOf('sale') >= 0) {
    return 'Allocate $' + budget + ' to one published ' + p.name + ' sale on ' + chain + ' and keep the contribution receipt.';
  }
  if (c.indexOf('payment') >= 0 || c.indexOf('transfer') >= 0) {
    return 'Route one $' + half + ' test transfer through ' + p.name + ' on ' + chain + ' and repeat it weekly from the same wallet.';
  }
  return 'Deposit $' + budget + ' of USDC into ' + p.name + ' on ' + chain + ' and keep the position active for the full window.';
}

function step(text: string, spend: string, time: string): string {
  const full = text + ' Spend: ' + spend + '. Duration: ' + time + '.';
  return full.length > 600 ? full.slice(0, 596) + '...' : full;
}

/** Concrete, category-aware farm plan derived only from the protocol record. */
export function farmSteps(p: Protocol, score: Score): string[] {
  const budget = budgetFor(p.tvl_usd);
  const hold = holdFor(score.age);
  const chain = firstChain(p);
  const second = p.chains.length > 1 ? p.chains[1]! : chain;
  const gas = budget >= 250 ? 12 : 6;
  const plan = [
    step('Open a dedicated wallet on ' + chain + ', send it $' + budget + ' plus $' + gas + ' for gas, and write the address in a farm log.', '$' + gas + ' network fees', '10 minutes'),
    step(actionFor(p, budget), '$' + budget + ' principal plus $' + gas + ' fees', '20 minutes'),
    p.chains.length > 1
      ? step('Repeat the smallest qualifying action on ' + second + ' with $' + Math.floor(budget / 2) + ' so one wallet is active on both chains.', '$' + Math.floor(budget / 2) + ' capital and $4 gas', '20 minutes')
      : step('Check the ' + chain + ' transaction in the protocol dashboard and confirm the position is visible before adding more funds.', '$0 beyond existing gas', '10 minutes'),
    step('Schedule one deposit, swap, borrow or vote each week and save every transaction hash beside the date in the log.', '$3 of gas each week', '8 minutes per week'),
    step('Open the rewards or points page every Monday and record any change in eligibility, rank or accrued points.', '$0 to check', '5 minutes per week'),
    step('Leave the position untouched for at least ' + hold + ' days so more than one weekly snapshot counts the activity.', '$' + budget + ' stays deployed', hold + ' days'),
    step('Claim only from the link published by ' + p.name + ', then withdraw principal and close the log entry.', '$' + Math.max(3, Math.floor(gas / 2)) + ' claim gas', '15 minutes'),
  ];
  return plan;
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  cohort: 'watchlist' | 'early';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    base_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    chain_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  cohort: 'watchlist' | 'early';
  age_days: number | null;
  implied_value_usd: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  chain_multiplier: number;
  farm_steps: string[];
}

export interface RadarData {
  as_of: string;
  model: ModelConfig;
  model_version: string;
  floor_usd: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  rows: RadarRow[];
}

function radarRow(r: BoardRow): RadarRow {
  return {
    rank: r.rank,
    slug: r.slug,
    name: r.name,
    category: r.category,
    chains: r.chains,
    tvl_usd: r.tvl_usd,
    change_7d: r.change_7d,
    mcap_usd: r.mcap_usd,
    listed_at: r.listed_at,
    gecko_id: r.gecko_id,
    symbol: r.symbol,
    token_status: r.token_status,
    cohort: r.cohort,
    age_days: r.age_days,
    implied_value_usd: r.implied_value_usd,
    growth_multiplier: r.model.growth_multiplier,
    maturity_multiplier: r.model.maturity_multiplier,
    chain_multiplier: r.model.chain_multiplier,
    farm_steps: r.farm_steps,
  };
}

/** 200 rows: every watchlist protocol, then the highest-TVL eligible protocols outside it. */
export function buildBoard(snapshot: Snapshot, model: ModelConfig = MODEL): BoardRow[] {
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p] as const));
  const watch: { p: Protocol; cohort: 'watchlist' }[] = [];
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p === undefined) throw new SnapshotError('watchlist slug ' + slug + ' has no protocol record');
    if (!isRankable(p)) throw new SnapshotError('watchlist slug ' + slug + ' is not a pre-token candidate');
    watch.push({ p, cohort: 'watchlist' });
  }
  const watchSet = new Set(snapshot.watchlist);
  const need = BOARD_SIZE - watch.length;
  const extras = snapshot.protocols
    .filter((p) => !watchSet.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || bySlug(a.slug, b.slug))
    .slice(0, need)
    .map((p) => ({ p, cohort: 'early' as const }));
  if (watch.length + extras.length !== BOARD_SIZE) {
    throw new SnapshotError('only ' + (watch.length + extras.length) + ' eligible protocols for a ' + BOARD_SIZE + ' row board');
  }
  const scored = watch.concat(extras).map((item) => {
    const s = scoreProtocol(item.p, snapshot.as_of, model);
    return { p: item.p, cohort: item.cohort, s };
  });
  scored.sort((a, b) => b.s.implied - a.s.implied || b.p.tvl_usd - a.p.tvl_usd || bySlug(a.p.slug, b.p.slug));
  return scored.map((item, i) => ({
    rank: i + 1,
    slug: item.p.slug,
    name: item.p.name,
    category: item.p.category,
    chains: item.p.chains,
    tvl_usd: item.p.tvl_usd,
    change_7d: item.p.change_7d,
    mcap_usd: item.p.mcap_usd,
    listed_at: item.p.listed_at,
    gecko_id: item.p.gecko_id,
    symbol: item.p.symbol,
    token_status: 'pre-token',
    cohort: item.cohort,
    age_days: item.s.age,
    implied_value_usd: item.s.implied,
    model: {
      base_multiple: model.base_multiple,
      growth_pct: item.s.growthPct,
      growth_multiplier: Math.round(item.s.growthMultiplier * 10000) / 10000,
      maturity_multiplier: Math.round(item.s.maturityMultiplier * 10000) / 10000,
      chain_multiplier: Math.round(item.s.chainMultiplier * 10000) / 10000,
      age_days: item.s.age,
    },
    farm_steps: farmSteps(item.p, item.s),
  }));
}

export function buildRadar(snapshot: Snapshot, model: ModelConfig = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    model,
    model_version: MODEL_VERSION,
    floor_usd: snapshot.floor_usd,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => r.cohort === 'early').length,
    rows: board.map(radarRow),
  };
  return { board, radar };
}

/** The snapshot text as a validated object; malformed input is refused before any output is written. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not an object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd)) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError('protocol ' + i + ' is not an object');
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError('protocol ' + i + ' lacks a slug, name or TVL');
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Gate-shaped checks: coverage, ranks, ordering, value type and farm-step bounds. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length !== BOARD_SIZE) return 'board has ' + board.length + ' rows, not ' + BOARD_SIZE;
  const slugs = new Set(board.map((r) => r.slug));
  if (slugs.size !== board.length) return 'duplicate slugs on the board';
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return 'missing watchlist slugs: ' + missing.slice(0, 5).join(', ');
  for (let i = 0; i < board.length; i++) {
    if (board[i]!.rank !== i + 1) return 'rank at row ' + (i + 1) + ' is ' + board[i]!.rank;
    const r = board[i]!;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return r.slug + ' has implied value ' + r.implied_value_usd;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return r.slug + ' has ' + r.farm_steps.length + ' farm steps';
    for (const s of r.farm_steps) {
      if (s.length < 20 || s.length > 600) return r.slug + ' has a farm step of ' + s.length + ' characters';
    }
    if (i > 0 && board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return 'row ' + (i + 1) + ' outranks row ' + i;
  }
  return null;
}

/** One local script with the whole dataset: no fetch, no network, no clock. */
export function dataScript(radar: RadarData): string {
  return 'window.RADAR=' + JSON.stringify(radar) + ';\n';
}

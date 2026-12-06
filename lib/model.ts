// Token Radar "radar-2" model: one snapshot in, one ranked board out.
//
// Classification (rule-based, no protocol name is ever special-cased):
//   has-token  : mcap_usd, gecko_id or symbol is non-null in the snapshot -> already trading,
//                never ranked; these protocols are the peer set the valuation learns from.
//   pre-token  : all three are null.
//   derivative-excluded (pre-token, not on the watchlist): the protocol is a product of another
//                protocol rather than an independent launch candidate when any of these holds:
//                  - category is Bridge, Canonical Bridge, Liquid Staking, Liquid Restaking,
//                    Restaked BTC or CEX;
//                  - the name ends in a version marker (a space + V2 / v2 / 2.0 style suffix);
//                  - the name carries the whole word wrapped, staked or staking (any case);
//                  - the name begins with a major exchange's name.
//   ranked     : every watchlist slug (the floor, never a ceiling), plus every non-excluded
//                pre-token protocol below the snapshot's floor_usd. Non-excluded pre-token
//                protocols at or above the floor that the watchlist leaves out stay unranked,
//                matching the house board's definition.
//
// Valuation (only snapshot figures; no outside data, no hand-set per-protocol numbers):
//   peers      = has-token protocols with a market cap and TVL > 0 (129 in this snapshot)
//   ratio(p)   = mcap_usd / tvl_usd for a peer
//   multiple   = median ratio of the protocol's own category peers when that category has at
//                least 3 peers, otherwise the global median ratio of all peers
//   growthMult = 1 + clamp(change_7d, -60, 120)/100 * 0.5        (bounded: 0.70 .. 1.60)
//   maturity   = 0.6 + min(age_days, 1095)/1095 * 0.4            (bounded: 0.60 .. 1.00;
//                age from listed_at vs the snapshot's as_of; unknown age uses 365 days)
//   implied    = min(1e14, max(1, round(tvl_usd * multiple * growthMult * maturity)))
//
// Everything is a pure function of the snapshot bytes: stable sorts, fixed rounding, no clock,
// no randomness, so two runs write identical bytes.

export interface SnapshotProtocol {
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
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface ModelConstants {
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  min_category_peers: number;
}

export const MODEL: ModelConstants = {
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
  min_category_peers: 3,
};

export const MODEL_VERSION = 'radar-2';
export const LIVE_ROWS = 24;

export const DERIVATIVE_CATEGORIES: ReadonlySet<string> = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

export type ExclusionReason = 'category' | 'versioned-name' | 'wrapped-or-staked-name' | 'exchange-prefix';

export interface FarmStep {
  text: string;
  cost: string;
  time: string;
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
  age_days: number | null;
  implied_value_usd: number;
  model: {
    multiple: number;
    multiple_source: 'category' | 'global';
    category_peer_count: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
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
  age_days: number | null;
  implied_value_usd: number;
  multiple: number;
  multiple_source: 'category' | 'global';
  category_peer_count: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  watchlist: boolean;
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

export interface CategoryMedian {
  category: string;
  median: number;
  peers: number;
}

export interface RadarStats {
  total: number;
  has_token: number;
  pre_token: number;
  excluded_category: number;
  excluded_versioned: number;
  excluded_word: number;
  excluded_exchange: number;
  unranked_above_floor: number;
  ranked_discovered: number;
  peer_count: number;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  global_median: number;
  category_medians: CategoryMedian[];
  stats: RadarStats;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

export function hasToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd !== null || p.gecko_id !== null || p.symbol !== null;
}

export function isPreToken(p: SnapshotProtocol): boolean {
  return !hasToken(p);
}

/** Why a pre-token protocol is a derivative product, or null when it is an independent candidate. */
export function exclusionReason(p: SnapshotProtocol): ExclusionReason | null {
  if (p.category !== null && DERIVATIVE_CATEGORIES.has(p.category)) return 'category';
  if (VERSIONED.test(p.name)) return 'versioned-name';
  if (WRAPPED_WORD.test(p.name)) return 'wrapped-or-staked-name';
  const first = p.name.split(/\s+/)[0] ?? '';
  if (EXCHANGE_PREFIXES.includes(first)) return 'exchange-prefix';
  return null;
}

/** Median of a non-empty list, computed on a sorted copy (deterministic). */
export function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

export interface PeerStats {
  globalMedian: number;
  peerCount: number;
  byCategory: Map<string, { median: number; peers: number }>;
  categoryMedians: CategoryMedian[];
}

/** The valuation peer set: already-trading protocols with both a market cap and TVL. */
export function peerStats(snapshot: Snapshot): PeerStats {
  const ratios: number[] = [];
  const grouped = new Map<string, number[]>();
  for (const p of snapshot.protocols) {
    // A recorded market cap of exactly 0 is the index's "no figure" placeholder, not a ratio.
    if (!hasToken(p) || p.mcap_usd === null || p.mcap_usd === 0 || p.tvl_usd <= 0) continue;
    const r = p.mcap_usd / p.tvl_usd;
    ratios.push(r);
    if (p.category !== null) {
      const list = grouped.get(p.category) ?? [];
      list.push(r);
      grouped.set(p.category, list);
    }
  }
  // Medians are rounded to 6 decimals before use, so the dashboard recomputing from the same
  // published figures in data.js lands on exactly the same implied values as board.json.
  const globalMedian = ratios.length > 0 ? round6(median(ratios)) : 0;
  const byCategory = new Map<string, { median: number; peers: number }>();
  const categoryMedians: CategoryMedian[] = [];
  for (const category of [...grouped.keys()].sort()) {
    const list = grouped.get(category)!;
    const entry = { median: round6(median(list)), peers: list.length };
    byCategory.set(category, entry);
    categoryMedians.push({ category, median: round6(entry.median), peers: entry.peers });
  }
  return { globalMedian, peerCount: ratios.length, byCategory, categoryMedians };
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;

export interface Scored {
  implied: number;
  multiple: number;
  multipleSource: 'category' | 'global';
  categoryPeerCount: number;
  growthPct: number;
  growthMult: number;
  maturityMult: number;
  age: number | null;
}

export function impliedValue(p: SnapshotProtocol, asOf: string, model: ModelConstants, peers: PeerStats): Scored {
  const age = ageDays(asOf, p.listed_at);
  const cat = p.category !== null ? peers.byCategory.get(p.category) : undefined;
  const useCategory = cat !== undefined && cat.peers >= model.min_category_peers;
  const multiple = useCategory ? cat.median : peers.globalMedian;
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, finite(p.change_7d, 0)));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const raw = p.tvl_usd * multiple * growthMult * maturityMult;
  const implied = Math.min(100_000_000_000_000, Math.max(1, Math.round(raw)));
  return {
    implied,
    multiple,
    multipleSource: useCategory ? 'category' : 'global',
    categoryPeerCount: cat?.peers ?? 0,
    growthPct,
    growthMult,
    maturityMult,
    age,
  };
}

function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

export interface Classification {
  chosen: Map<string, SnapshotProtocol>;
  stats: RadarStats;
}

export function classify(snapshot: Snapshot): Classification {
  const index = bySlug(snapshot.protocols);
  const watch = new Set(snapshot.watchlist);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const stats: RadarStats = {
    total: snapshot.protocols.length,
    has_token: snapshot.protocols.filter(hasToken).length,
    pre_token: snapshot.protocols.filter(isPreToken).length,
    excluded_category: 0,
    excluded_versioned: 0,
    excluded_word: 0,
    excluded_exchange: 0,
    unranked_above_floor: 0,
    ranked_discovered: 0,
    peer_count: 0,
  };
  for (const p of snapshot.protocols) {
    if (!isPreToken(p) || watch.has(p.slug)) continue;
    const reason = exclusionReason(p);
    if (reason === 'category') { stats.excluded_category++; continue; }
    if (reason === 'versioned-name') { stats.excluded_versioned++; continue; }
    if (reason === 'wrapped-or-staked-name') { stats.excluded_word++; continue; }
    if (reason === 'exchange-prefix') { stats.excluded_exchange++; continue; }
    if (p.tvl_usd >= snapshot.floor_usd) { stats.unranked_above_floor++; continue; }
    chosen.set(p.slug, p);
    stats.ranked_discovered++;
  }
  return { chosen, stats };
}

export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const peers = peerStats(snapshot);
  const { chosen } = classify(snapshot);
  const scored = [...chosen.values()].map((p) => ({ p, s: impliedValue(p, snapshot.as_of, model, peers) }));
  scored.sort((a, b) => b.s.implied - a.s.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map(({ p, s }, i) => ({
    rank: i + 1,
    slug: p.slug,
    name: p.name,
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    mcap_usd: p.mcap_usd,
    listed_at: p.listed_at,
    gecko_id: p.gecko_id,
    symbol: p.symbol,
    token_status: 'pre-token',
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      multiple: round6(s.multiple),
      multiple_source: s.multipleSource,
      category_peer_count: s.categoryPeerCount,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      age_days: s.age,
    },
    farm_steps: farmSteps(p, s.age).map(stepText),
  }));
}

export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}
function secondChainOf(p: SnapshotProtocol): string {
  return p.chains.length > 1 ? p.chains[1]! : chainOf(p);
}
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  if (p.tvl_usd >= 10_000_000) return 50;
  return 25;
}
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}
function gasFor(chain: string): number {
  const c = chain.toLowerCase();
  if (c.includes('ethereum')) return 12;
  if (c.includes('solana')) return 1;
  if (c.includes('bitcoin')) return 6;
  return 3;
}

function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend')) return `Supply $${capital} of USDC as collateral in ${name} on ${chain}, then borrow a small amount against it and repay once to record both sides of the market`;
  if (c.includes('cdp')) return `Deposit $${capital} of collateral into a ${name} vault on ${chain} and mint a small amount of its stablecoin, keeping the vault well above its liquidation ratio`;
  if (c.includes('dex')) return `Swap $${capital} of USDC for the main pair asset on ${name} (${chain}), then provide both sides to its busiest pool and keep the LP position open`;
  if (c.includes('yield') || c.includes('farm')) return `Deposit $${capital} of USDC into the highest-TVL ${name} vault on ${chain} and leave auto-compounding on so the yield history is visible`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis')) return `Deposit $${capital} of USDC as margin on ${name} (${chain}) and open one small hedged position, half long and half short, so funding payments are recorded`;
  if (c.includes('rwa')) return `Mint $${capital} of the tokenised real-world asset ${name} offers on ${chain} through its own onboarding flow and hold the asset in the farming wallet`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} for a position you actually hold, and keep the policy active for its full term`;
  if (c.includes('risk curator') || c.includes('curator') || c.includes('allocator') || c.includes('capital')) return `Allocate $${capital} of USDC to a ${name} curated vault on ${chain} and keep the vault shares; curators count depositors who stay through a full rebalancing cycle`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold it rather than swapping out the same day`;
  if (c.includes('payment')) return `Route a real $${capital} payment through ${name} on ${chain} to a second wallet you control and keep the receipt transaction in the farm log`;
  if (c.includes('governance')) return `Deposit $${capital} into the ${name} earn product on ${chain} and take part in the next governance vote or incentive epoch it runs`;
  if (c.includes('chain')) return `Bridge $${capital} to ${chain} and make ${name} your active chain wallet for a week: one swap, one transfer and one contract interaction on separate days`;
  if (c.includes('pooling') || c.includes('staking')) return `Stake $${capital} of the native asset through ${name} on ${chain} and keep the staking receipt unstaked for the full hold period`;
  if (c.includes('prediction')) return `Fund $${capital} on ${name} and place one small position in its most liquid market on ${chain}, letting it settle naturally`;
  return `Deposit $${capital} of USDC into ${name}'s main product on ${chain} and keep the position open; use its core feature once rather than only parking funds`;
}

function secondActionFor(p: SnapshotProtocol, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp')) return `Repeat the supply side on ${chain} in week two with a second small deposit to ${name} so the account shows two separate active weeks`;
  if (c.includes('dex')) return `Make one direct swap per week on ${name} (${chain}) in a different pair each time, keeping each swap above $10 so it is not dust`;
  if (c.includes('rwa') || c.includes('insurance')) return `Complete any identity or eligibility check ${name} asks of holders on ${chain} early, since late checks are the usual reason real users miss a distribution`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis')) return `Close and reopen the ${name} hedge once in week three so the account records realised activity on ${chain}, not just an idle deposit`;
  return `Use a second ${name} feature on ${chain} in week two (a different vault, pool or market than the first deposit) so the wallet is a user of the protocol, not of one button`;
}

/**
 * A protocol's farm plan: six steps built from its own category, chains, TVL tier and age.
 * The dashboard's app.js carries the same derivation so the page and board.json agree.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const second = secondChainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = gasFor(chain);
  const multi = p.chains.length > 1 ? ` It lists ${p.chains.length} chains; start on ${chain} and only add ${second} in week three if gas stays cheap.` : ` It lists one chain, ${chain}, so keep all activity there.`;
  return [
    {
      text: `Set up a fresh wallet for ${p.name} only, fund it with $${capital + gas * 4} on ${chain}, and keep its seed phrase offline.${multi}`,
      cost: `about $${gas} of gas to fund and approve`,
      time: '10 minutes',
    },
    {
      text: actionFor(p, capital, chain),
      cost: `$${capital} of capital plus about $${gas} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: secondActionFor(p, chain),
      cost: `about $${gas} of gas for the second action`,
      time: '10 minutes in week two',
    },
    {
      text: `Make one qualifying ${p.name} action each week (a deposit, swap, borrow, vote or claim check) and never two in the same hour, so the history reads as real use`,
      cost: `about $${gas} of gas a week`,
      time: '10 minutes a week',
    },
    {
      text: `Hold the ${p.name} position for at least ${hold} days, spanning more than one weekly snapshot of its $${Math.round(p.tvl_usd / 1_000_000)}M TVL market, before judging whether to add capital`,
      cost: `the $${capital} stays in the position for the whole hold`,
      time: `${hold} days`,
    },
    {
      text: `Before withdrawing from ${p.name}, open its own points or rewards page, claim only from the link it publishes, then unwind on ${chain} and log every transaction hash in a farm log`,
      cost: 'no fee to check, and never pay anyone to claim',
      time: '15 minutes to exit and log',
    },
  ];
}

export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => hasToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

export function radarRow(row: BoardRow, watch: Set<string>): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    multiple: row.model.multiple,
    multiple_source: row.model.multiple_source,
    category_peer_count: row.model.category_peer_count,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    watchlist: watch.has(row.slug),
  };
}

export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const peers = peerStats(snapshot);
  const { stats } = classify(snapshot);
  stats.peer_count = peers.peerCount;
  const watch = new Set(snapshot.watchlist);
  const early = board.filter((r) => !watch.has(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    global_median: round6(peers.globalMedian),
    category_medians: peers.categoryMedians,
    stats,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    rows: board.map((r) => radarRow(r, watch)),
    live,
  };
  return { board, radar };
}

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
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
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}

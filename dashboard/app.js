// Token Radar (radar-2) dashboard. Reads window.RADAR from ../data.js, written by main.ts from the
// same board board.json carries. No network: search, category and chain filters, sortable columns,
// a per-protocol detail drawer, the live-token peer view and the full methodology are all here.
(function () {
  'use strict';
  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', chain: 'all', tab: 'pre-token', sort: 'rank', dir: 1, selected: null };

  var usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd0.format(n);
  }
  function fmtPct(n) { return (n === null || n === undefined || !isFinite(n)) ? 'n/a' : (n > 0 ? '+' : '') + n.toFixed(2) + '%'; }
  function fmtAge(d) {
    if (d === null || d === undefined) return 'unknown';
    return d >= 365 ? (d / 365).toFixed(1) + 'y' : Math.max(0, Math.round(d)) + 'd';
  }
  function fmtMult(n) { return Number(n).toFixed(3); }

  var CATMED = {};
  DATA.category_medians.forEach(function (c) { CATMED[c.category] = c; });
  // The page recomputes a row with the same arithmetic as lib/model.ts and shows both numbers.
  function impliedOf(row) {
    var m = DATA.model;
    var cat = row.category ? CATMED[row.category] : null;
    var multiple = (cat && cat.peers >= m.min_category_peers) ? cat.median : DATA.global_median;
    var growth = Math.min(m.growth_cap, Math.max(m.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var gm = 1 + (growth / 100) * m.growth_weight;
    var age = (row.age_days === null || row.age_days === undefined) ? m.unknown_age_days : row.age_days;
    var mat = m.maturity_floor + (Math.min(Math.max(age, 0), m.maturity_days) / m.maturity_days) * m.maturity_range;
    return Math.min(1e14, Math.max(1, Math.round(row.tvl_usd * multiple * gm * mat)));
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'class') node.className = attrs[k];
      else if (k === 'text') node.textContent = attrs[k];
      else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
    });
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c === null || c === undefined) continue;
      if (Array.isArray(c)) c.forEach(function (x) { if (x) node.appendChild(x); });
      else node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return node;
  }

  // Farm plan: the same derivation lib/model.ts writes into board.json (category, chains, TVL, age).
  function chainOf(p) { return p.chains && p.chains.length ? p.chains[0] : 'its main chain'; }
  function secondChainOf(p) { return p.chains && p.chains.length > 1 ? p.chains[1] : chainOf(p); }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 250; if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100; if (p.tvl_usd >= 1e7) return 50; return 25;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60; if (age < 365) return 45; return 30;
  }
  function gasFor(chain) {
    var c = String(chain).toLowerCase();
    if (c.indexOf('ethereum') >= 0) return 12; if (c.indexOf('solana') >= 0) return 1;
    if (c.indexOf('bitcoin') >= 0) return 6; return 3;
  }
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase(), name = p.name;
    if (c.indexOf('lend') >= 0) return 'Supply $' + capital + ' of USDC as collateral in ' + name + ' on ' + chain + ', then borrow a small amount against it and repay once to record both sides of the market';
    if (c.indexOf('cdp') >= 0) return 'Deposit $' + capital + ' of collateral into a ' + name + ' vault on ' + chain + ' and mint a small amount of its stablecoin, keeping the vault well above its liquidation ratio';
    if (c.indexOf('dex') >= 0) return 'Swap $' + capital + ' of USDC for the main pair asset on ' + name + ' (' + chain + '), then provide both sides to its busiest pool and keep the LP position open';
    if (c.indexOf('yield') >= 0 || c.indexOf('farm') >= 0) return 'Deposit $' + capital + ' of USDC into the highest-TVL ' + name + ' vault on ' + chain + ' and leave auto-compounding on so the yield history is visible';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('basis') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' (' + chain + ') and open one small hedged position, half long and half short, so funding payments are recorded';
    if (c.indexOf('rwa') >= 0) return 'Mint $' + capital + ' of the tokenised real-world asset ' + name + ' offers on ' + chain + ' through its own onboarding flow and hold the asset in the farming wallet';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' for a position you actually hold, and keep the policy active for its full term';
    if (c.indexOf('risk curator') >= 0 || c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('capital') >= 0) return 'Allocate $' + capital + ' of USDC to a ' + name + ' curated vault on ' + chain + ' and keep the vault shares; curators count depositors who stay through a full rebalancing cycle';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + ' and hold it rather than swapping out the same day';
    if (c.indexOf('payment') >= 0) return 'Route a real $' + capital + ' payment through ' + name + ' on ' + chain + ' to a second wallet you control and keep the receipt transaction in the farm log';
    if (c.indexOf('governance') >= 0) return 'Deposit $' + capital + ' into the ' + name + ' earn product on ' + chain + ' and take part in the next governance vote or incentive epoch it runs';
    if (c.indexOf('chain') >= 0) return 'Bridge $' + capital + ' to ' + chain + ' and make ' + name + ' your active chain wallet for a week: one swap, one transfer and one contract interaction on separate days';
    if (c.indexOf('pooling') >= 0 || c.indexOf('staking') >= 0) return 'Stake $' + capital + ' of the native asset through ' + name + ' on ' + chain + ' and keep the staking receipt unstaked for the full hold period';
    if (c.indexOf('prediction') >= 0) return 'Fund $' + capital + ' on ' + name + ' and place one small position in its most liquid market on ' + chain + ', letting it settle naturally';
    return 'Deposit $' + capital + " of USDC into " + name + "'s main product on " + chain + ' and keep the position open; use its core feature once rather than only parking funds';
  }
  function secondActionFor(p, chain) {
    var c = (p.category || '').toLowerCase(), name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0) return 'Repeat the supply side on ' + chain + ' in week two with a second small deposit to ' + name + ' so the account shows two separate active weeks';
    if (c.indexOf('dex') >= 0) return 'Make one direct swap per week on ' + name + ' (' + chain + ') in a different pair each time, keeping each swap above $10 so it is not dust';
    if (c.indexOf('rwa') >= 0 || c.indexOf('insurance') >= 0) return 'Complete any identity or eligibility check ' + name + ' asks of holders on ' + chain + ' early, since late checks are the usual reason real users miss a distribution';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('basis') >= 0) return 'Close and reopen the ' + name + ' hedge once in week three so the account records realised activity on ' + chain + ', not just an idle deposit';
    return 'Use a second ' + name + ' feature on ' + chain + ' in week two (a different vault, pool or market than the first deposit) so the wallet is a user of the protocol, not of one button';
  }
  function stepText(s) {
    var t = s.text + ' Cost: ' + s.cost + '. Time: ' + s.time + '.';
    if (t.length > 600) t = t.slice(0, 596) + '...';
    if (t.length < 20) t += " Hold the position and check the protocol's own page.";
    return t;
  }
  function farmSteps(p) {
    var chain = chainOf(p), second = secondChainOf(p), capital = capitalFor(p), hold = holdDaysFor(p.age_days), gas = gasFor(chain);
    var multi = (p.chains && p.chains.length > 1)
      ? ' It lists ' + p.chains.length + ' chains; start on ' + chain + ' and only add ' + second + ' in week three if gas stays cheap.'
      : ' It lists one chain, ' + chain + ', so keep all activity there.';
    return [
      { text: 'Set up a fresh wallet for ' + p.name + ' only, fund it with $' + (capital + gas * 4) + ' on ' + chain + ', and keep its seed phrase offline.' + multi, cost: 'about $' + gas + ' of gas to fund and approve', time: '10 minutes' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital plus about $' + gas + ' of gas', time: '15 minutes to set up' },
      { text: secondActionFor(p, chain), cost: 'about $' + gas + ' of gas for the second action', time: '10 minutes in week two' },
      { text: 'Make one qualifying ' + p.name + ' action each week (a deposit, swap, borrow, vote or claim check) and never two in the same hour, so the history reads as real use', cost: 'about $' + gas + ' of gas a week', time: '10 minutes a week' },
      { text: 'Hold the ' + p.name + ' position for at least ' + hold + ' days, spanning more than one weekly snapshot of its $' + Math.round(p.tvl_usd / 1e6) + 'M TVL market, before judging whether to add capital', cost: 'the $' + capital + ' stays in the position for the whole hold', time: hold + ' days' },
      { text: 'Before withdrawing from ' + p.name + ", open its own points or rewards page, claim only from the link it publishes, then unwind on " + chain + ' and log every transaction hash in a farm log', cost: 'no fee to check, and never pay anyone to claim', time: '15 minutes to exit and log' }
    ].map(stepText);
  }

  function readHash() {
    var h = window.location.hash.replace(/^#/, '');
    if (!h) return;
    var q = new URLSearchParams(h);
    if (q.get('q')) state.q = q.get('q');
    if (q.get('p')) state.selected = q.get('p');
    if (q.get('category')) state.category = q.get('category');
    if (q.get('chain')) state.chain = q.get('chain');
  }
  function writeHash() {
    var q = new URLSearchParams();
    if (state.q) q.set('q', state.q);
    if (state.category !== 'all') q.set('category', state.category);
    if (state.chain !== 'all') q.set('chain', state.chain);
    if (state.selected) q.set('p', state.selected);
    var n = q.toString();
    window.history.replaceState(null, '', n ? '#' + n : window.location.pathname + window.location.search);
  }

  function rows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (!q) return true;
      return [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase().indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var k = state.sort, d = state.dir;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (k === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (k === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (k === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (k === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else if (k === 'value') { av = a.implied_value_usd; bv = b.implied_value_usd; }
      else { av = a.rank; bv = b.rank; }
      if (av < bv) return -d; if (av > bv) return d;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { class: 'brand-name', text: 'TOKEN RADAR // ' + DATA.model_version.toUpperCase() })),
      el('div', { class: 'top-meta' }, el('span', { text: 'Snapshot ' + DATA.as_of }), el('span', { text: 'DefiLlama protocol index' }), el('span', { text: 'Fully offline build' })));
  }
  function lede() {
    var s = DATA.stats;
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', { text: 'Pre-token protocols, ranked by what a token would be worth' }),
        el('p', { text: 'Of ' + s.total + ' protocols in the snapshot, ' + s.has_token + ' already trade and are never ranked; they are the peer set the valuation learns from. The board ranks all ' + DATA.watchlist_size + ' watchlist protocols plus ' + s.ranked_discovered + ' discovered pre-token protocols below the $' + Math.round(DATA.floor_usd / 1e6) + 'M floor. Implied value is a model, not a promise, and says nothing about whether or when a token launches.' })),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        el('div', { class: 'fact' }, el('span', { text: 'Board rows' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Valuation peers' }), el('b', { text: String(s.peer_count) })),
        el('div', { class: 'fact' }, el('span', { text: 'Global median mcap/TVL' }), el('b', { text: fmtMult(DATA.global_median) }))));
  }
  function controls() {
    var cats = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (a, r) { return a.concat(r.chains || []); }, []))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    function select(id, label, values, current, allLabel, onChange) {
      var sel = el('select', { id: id, 'aria-label': label }, el('option', { value: 'all', text: allLabel }),
        values.map(function (v) { return el('option', { value: v, text: v, selected: v === current ? 'selected' : null }); }));
      sel.addEventListener('change', function () { onChange(sel.value); writeHash(); render(); });
      return el('div', { class: 'field' }, el('label', { for: id, text: label }), sel);
    }
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token board', onclick: function () { state.tab = 'pre-token'; render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live-token peers', onclick: function () { state.tab = 'live'; render(); } });
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      select('category', 'Category', cats, state.category, 'All categories', function (v) { state.category = v; }),
      select('chain', 'Chain', chains, state.chain, 'All chains', function (v) { state.chain = v; }),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'View' }), el('div', { class: 'tabs' }, pre, live)),
      el('span', { class: 'count', text: state.tab === 'pre-token' ? rows().length + ' of ' + DATA.board_size + ' rows shown' : DATA.live.length + ' top live peers shown' }));
  }
  function sortHeader(key, label) {
    return el('th', { scope: 'col' }, el('button', { type: 'button', onclick: function () {
      if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = key === 'rank' || key === 'name' ? 1 : -1; }
      render();
    } }, label, state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null));
  }
  function boardTable() {
    var list = sortedRows(rows());
    if (!list.length) return el('div', { class: 'panel' }, el('div', { class: 'empty' },
      el('h2', { text: 'No protocol matches that filter' }),
      el('p', { text: 'Clear the search or pick another category or chain to see the board again.' }),
      el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; writeHash(); render(); } })));
    var max = Math.max.apply(null, list.map(function (r) { return r.implied_value_usd; })) || 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var tr = el('tr', { 'data-selected': state.selected === r.slug ? 'true' : 'false', tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } } },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + ((r.chains || []).length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', { class: 'num', text: fmtMult(r.multiple) + 'x' }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) }))),
        el('td', null, el('span', { class: 'status ' + (r.watchlist ? 'wl' : ''), text: r.watchlist ? 'watchlist' : 'discovered' })));
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' }, el('div', { class: 'table-wrap' }, el('table', null,
      el('caption', { class: 'sub', text: 'Pre-token protocols ranked by implied value. Select any row for its model inputs and farm plan.' }),
      el('thead', null, el('tr', null, sortHeader('rank', 'Rank'), sortHeader('name', 'Protocol'), sortHeader('tvl', 'TVL'), sortHeader('growth', '7d'), sortHeader('age', 'Age'), sortHeader('value', 'Multiple'), sortHeader('value', 'Implied value'), el('th', { scope: 'col', text: 'Source' }))),
      tbody)));
  }
  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      var ratio = (r.mcap_usd && r.tvl_usd) ? fmtMult(r.mcap_usd / r.tvl_usd) + 'x' : 'n/a';
      tbody.appendChild(el('tr', null,
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + ((r.chains || []).length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', { class: 'num', text: ratio }),
        el('td', null, el('span', { class: 'status', text: 'already trades' }))));
    });
    return el('div', { class: 'panel' }, el('div', { class: 'table-wrap' }, el('table', null,
      el('caption', { class: 'sub', text: 'Live-token peers: these already trade, so market cap is a fact, not a model. Their mcap/TVL ratios are the peer evidence the pre-token valuation is built from; they are never ranked.' }),
      el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'mcap/TVL' }), el('th', { scope: 'col', text: 'Token' }))),
      tbody)));
  }
  function modelPanel() {
    var s = DATA.stats, m = DATA.model;
    var topCats = DATA.category_medians.filter(function (c) { return c.peers >= m.min_category_peers; }).slice(0, 14);
    return el('section', { class: 'panel model' },
      el('h2', { text: 'Methodology: how the radar classifies and values' }),
      el('h3', { text: '1. Classification (rules only, no hand-picked names)' }),
      el('p', { class: 'sub', text: 'A protocol records a token when market cap, CoinGecko id or symbol is non-null: ' + s.has_token + ' protocols do, and are set aside as peers. The other ' + s.pre_token + ' record no token. Among non-watchlist pre-token protocols, derivative products are excluded: ' + s.excluded_category + ' by category (Bridge, Canonical Bridge, Liquid Staking, Liquid Restaking, Restaked BTC, CEX), ' + s.excluded_versioned + ' by a versioned name (V2, v3, 2.0 style suffixes), ' + s.excluded_word + ' by a wrapped / staked / staking word in the name, and ' + s.excluded_exchange + ' by an exchange-name prefix. A further ' + s.unranked_above_floor + ' non-excluded protocols sit at or above the $' + Math.round(DATA.floor_usd / 1e6) + 'M floor without being on the watchlist, so they stay unranked; the board is the 40 watchlist protocols plus the ' + s.ranked_discovered + ' remaining pre-token protocols below the floor.' }),
      el('h3', { text: '2. Valuation (the snapshot grades itself)' }),
      el('div', { class: 'formula', text: 'implied = round( TVL x multiple x (1 + clamp(change_7d, -60, 120)/100 x 0.5) x (0.6 + min(age_days, 1095)/1095 x 0.4) )' }),
      el('p', { class: 'sub', text: 'The multiple is the median market-cap / TVL ratio of already-trading peers in the same category (' + s.peer_count + ' peers in all; global median ' + fmtMult(DATA.global_median) + 'x), used when the category has at least ' + m.min_category_peers + ' peers, otherwise the global median. Momentum from 7-day TVL change is bounded between 0.70x and 1.60x; maturity from the listing age is bounded between 0.60x and 1.00x (unknown age counts as 365 days). No figure comes from outside the snapshot and no protocol is scored by name.' }),
      el('h3', { text: 'Category medians used (peers in brackets)' }),
      el('p', { class: 'formula', text: topCats.map(function (c) { return c.category + ' ' + fmtMult(c.median) + 'x (' + c.peers + ')'; }).join('  ·  ') }),
      el('h3', { text: '3. Farm plans' }),
      el('p', { class: 'sub', text: 'Each plan is generated from the protocol record itself: its category picks the core action (supply, swap, stake, allocate, mint, cover), its first chain picks the network and gas estimate, its TVL tier picks the suggested capital ($25 to $250), and its age picks the hold (30 to 60 days). Open any row to see the plan with costs and times.' }));
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });
  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug; writeHash();
    dialog.textContent = '';
    var check = impliedOf(row);
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null, el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + (row.watchlist ? ' · watchlist' : ' · discovered') }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + ((row.chains || []).length ? row.chains.join(', ') : 'an unnamed chain') })),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })));
    dialog.appendChild(el('section', { class: 'detail-section' }, el('h3', { text: 'Implied value, step by step' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: 'Multiple (' + row.multiple_source + (row.multiple_source === 'category' ? ', ' + row.category_peer_count + ' peers' : '') + ')' }), el('b', { class: 'num', text: fmtMult(row.multiple) + 'x' })),
        el('div', null, el('span', { text: '7d change / momentum x' }), el('b', { class: 'num', text: fmtPct(row.change_7d) + ' / ' + row.growth_multiplier })),
        el('div', null, el('span', { text: 'Age / maturity x' }), el('b', { class: 'num', text: fmtAge(row.age_days) + ' / ' + row.maturity_multiplier })),
        el('div', null, el('span', { text: 'Listed at' }), el('b', { class: 'num', text: row.listed_at || 'unknown' })),
        el('div', null, el('span', { text: 'Implied value' }), el('b', { class: 'num big', text: fmtUsd(row.implied_value_usd) }))),
      el('p', { class: 'sub', text: 'Model ' + DATA.model_version + ' recomputed on this page gives ' + fmtUsd(check) + (check === row.implied_value_usd ? ', exactly the number board.json carries.' : ', which differs from the board: the data would be stale.') + ' An estimate from peer ratios, not a price prediction.' })));
    dialog.appendChild(el('section', { class: 'detail-section' }, el('h3', { text: 'Farm plan' }),
      el('ol', { class: 'steps' }, farmSteps(row).map(function (s) {
        var at = s.indexOf(' Cost: ');
        return el('li', null, el('b', { text: at >= 0 ? s.slice(0, at) : s }), el('span', { class: 'cost', text: at >= 0 ? s.slice(at + 1) : '' }));
      }))));
    if (typeof dialog.showModal === 'function') { if (!dialog.open) dialog.showModal(); }
    else dialog.setAttribute('open', '');
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header()); shell.appendChild(lede()); shell.appendChild(controls());
    shell.appendChild(state.tab === 'pre-token' ? boardTable() : liveTable());
    if (state.tab === 'pre-token') shell.appendChild(modelPanel());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }
  readHash(); render();
  window.addEventListener('keydown', function (e) { if (e.key === 'Escape' && dialog.open) dialog.close(); });
})();

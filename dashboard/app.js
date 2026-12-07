(function () {
  'use strict';
  var DATA = window.RADAR;
  if (!DATA) return;
  var rows = DATA.rows || [];
  var state = { q: '', category: 'all', chain: 'all', sort: 'implied', dir: -1, selected: '' };
  var heads = [
    ['rank', '#'], ['name', '协议'], ['category', '分类'], ['chains', '链'],
    ['tvl', 'TVL'], ['growth', '7D'], ['age', '无币时长'], ['implied', '隐含价值']
  ];
  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'class') node.className = attrs[k];
      else if (k === 'text') node.textContent = attrs[k];
      else if (k === 'onclick') node.addEventListener('click', attrs[k]);
      else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
    });
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(d) {
    if (d === null || d === undefined) return '未提供';
    if (d >= 365) return (d / 365).toFixed(1) + ' 年';
    return d + ' 天';
  }
  function byId(id) { return document.getElementById(id); }
  function unique(list) { return Array.from(new Set(list)).filter(Boolean).sort(); }

  function readHash() {
    var raw = location.hash.replace(/^#/, '');
    if (!raw) return;
    var p = new URLSearchParams(raw);
    state.q = p.get('q') || '';
    state.category = p.get('cat') || 'all';
    state.chain = p.get('chain') || 'all';
    state.sort = p.get('sort') || 'implied';
    state.dir = p.get('dir') === 'asc' ? 1 : -1;
    state.selected = p.get('p') || '';
  }
  function writeHash() {
    var p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    if (state.category !== 'all') p.set('cat', state.category);
    if (state.chain !== 'all') p.set('chain', state.chain);
    if (state.sort !== 'implied') p.set('sort', state.sort);
    if (state.dir === 1) p.set('dir', 'asc');
    if (state.selected) p.set('p', state.selected);
    var s = p.toString();
    history.replaceState(null, '', s ? '#' + s : location.pathname);
  }

  function filtered() {
    var q = state.q.trim().toLowerCase();
    return rows.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (!q) return true;
      return [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase().indexOf(q) >= 0;
    });
  }
  function sorted(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else if (key === 'rank') { av = a.rank; bv = b.rank; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.rank - b.rank;
    });
  }

  function renderHead() {
    var tr = byId('headRow');
    tr.textContent = '';
    heads.forEach(function (h) {
      var label = h[1] + (state.sort === h[0] ? (state.dir < 0 ? ' ↓' : ' ↑') : '');
      tr.appendChild(el('th', { scope: 'col' }, el('button', {
        type: 'button', class: state.sort === h[0] ? 'active' : '', text: label,
        onclick: function () {
          if (state.sort === h[0]) state.dir = -state.dir;
          else { state.sort = h[0]; state.dir = h[0] === 'name' || h[0] === 'rank' ? 1 : -1; }
          writeHash(); renderBoard();
        }
      })));
    });
  }

  function renderBoard() {
    var list = sorted(filtered());
    var max = list.length ? Math.max.apply(null, list.map(function (r) { return r.implied_value_usd; })) : 1;
    var body = byId('rows');
    body.textContent = '';
    byId('empty').hidden = list.length > 0;
    byId('visibleCount').textContent = list.length + ' / ' + rows.length + ' 条';
    list.forEach(function (r) {
      var growthClass = r.change_7d === null ? '' : (r.change_7d >= 0 ? 'pos' : 'neg');
      var chains = r.chains || [];
      var chainText = chains.length > 2 ? chains.slice(0, 2).join(' · ') + ' +' + (chains.length - 2) : (chains.join(' · ') || '未标注');
      var badge = r.cohort === 'watchlist' ? '观察名单' : '早期雷达';
      var tr = el('tr', {
        tabindex: '0', class: state.selected === r.slug ? 'selected' : '',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num rank ' + (r.rank <= 3 ? 'top3' : ''), text: String(r.rank).padStart(3, '0') }),
        el('td', { class: 'name-cell' }, el('b', { text: r.name }), el('span', { text: r.slug + ' ' }, el('em', { class: 'badge ' + (r.cohort === 'watchlist' ? 'watch' : 'early'), text: badge }))),
        el('td', { class: 'tag', text: r.category || 'Other' }),
        el('td', { class: 'tag', text: chainText }),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', { class: 'num' }, el('div', { class: 'implied' }, el('span', { class: 'bar' }, el('i', { style: 'width:' + Math.max(4, Math.round(r.implied_value_usd / max * 100)) + '%' })), el('span', { text: fmtUsd(r.implied_value_usd) })))
      );
      body.appendChild(tr);
    });
    renderHead();
  }

  function splitStep(s) {
    var spendAt = s.indexOf(' Spend: ');
    var durationAt = s.indexOf(' Duration: ');
    var action = spendAt >= 0 ? s.slice(0, spendAt) : s;
    var spend = spendAt >= 0 ? s.slice(spendAt + 8, durationAt >= 0 ? durationAt : s.length) : '';
    var duration = durationAt >= 0 ? s.slice(durationAt + 11).replace(/\.$/, '') : '';
    return { action: action, spend: spend, duration: duration };
  }

  function openDetail(slug) {
    var r = rows.filter(function (x) { return x.slug === slug; })[0];
    if (!r) return;
    state.selected = slug;
    writeHash();
    var box = byId('detailBody');
    box.textContent = '';
    var inner = el('div', { class: 'detail-inner' });
    inner.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('p', { class: 'eyebrow', text: 'SIGNAL ' + String(r.rank).padStart(3, '0') + ' / ' + DATA.model_version }),
        el('h2', { text: r.name })
      ),
      el('button', { class: 'close', type: 'button', text: '关闭', onclick: function () { byId('detail').close(); } })
    ));
    inner.appendChild(el('div', { class: 'detail-grid' },
      el('div', null, el('span', { text: 'TVL' }), el('b', { text: fmtUsd(r.tvl_usd) })),
      el('div', null, el('span', { text: '7 日变化' }), el('b', { class: r.change_7d >= 0 ? 'pos' : 'neg', text: fmtPct(r.change_7d) })),
      el('div', null, el('span', { text: '隐含价值' }), el('b', { text: fmtUsd(r.implied_value_usd) })),
      el('div', null, el('span', { text: '首次追踪' }), el('b', { text: r.listed_at || '未提供' })),
      el('div', null, el('span', { text: '无币时长' }), el('b', { text: fmtAge(r.age_days) })),
      el('div', null, el('span', { text: '发币情况' }), el('b', { text: '未发币' }))
    ));
    inner.appendChild(el('h3', { text: '模型拆解' }));
    inner.appendChild(el('div', { class: 'formula-line', text: 'TVL × ' + DATA.model.base_multiple + ' × 涨幅 ' + r.growth_multiplier + ' × 时长 ' + r.maturity_multiplier + ' × 链广度 ' + r.chain_multiplier + ' = ' + fmtUsd(r.implied_value_usd) }));
    inner.appendChild(el('p', { class: 'lede', text: '标记：' + (r.cohort === 'watchlist' ? '观察名单' : '早期雷达') + ' · 分类：' + (r.category || 'Other') + ' · 链：' + ((r.chains || []).join('、') || '未标注') + ' · CoinGecko id：' + (r.gecko_id || '无') + ' · 符号：' + (r.symbol || '无') }));
    inner.appendChild(el('h3', { text: '耕作步骤' }));
    var ol = el('ol', { class: 'steps' });
    (r.farm_steps || []).forEach(function (s) {
      var parts = splitStep(s);
      ol.appendChild(el('li', null, el('b', { text: parts.action }), el('span', { text: parts.spend + ' · ' + parts.duration })));
    });
    inner.appendChild(ol);
    box.appendChild(inner);
    var d = byId('detail');
    if (!d.open) d.showModal();
  }

  function render() {
    byId('asOf').textContent = 'SNAPSHOT ' + DATA.as_of;
    byId('modelTag').textContent = DATA.model_version;
    byId('rowCount').textContent = DATA.board_size + ' SIGNALS';
    var m = DATA.model;
    byId('formula').textContent = 'implied = round(tvl × ' + m.base_multiple + ' × (1 + clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 × ' + m.growth_weight + ') × (' + m.maturity_floor + ' + min(age, ' + m.maturity_days + ') / ' + m.maturity_days + ' × ' + m.maturity_span + ') × (1 + min(extra_chains, ' + m.chain_cap + ') × ' + m.chain_step + '))';
    var stats = byId('stats');
    stats.textContent = '';
    [
      ['200', ' scored protocols', 1],
      [String(DATA.watchlist_size), ' watchlist covered', 0],
      [String(DATA.early_size), ' early discoveries', 0],
      [fmtUsd(rows[0] ? rows[0].implied_value_usd : 0), ' top implied value', 1]
    ].forEach(function (x) { stats.appendChild(el('div', { class: 'stat ' + (x[2] ? 'accent' : '') }, el('b', { text: x[0] }), el('span', { text: x[1] }))); });

    var cats = unique(rows.map(function (r) { return r.category || 'Other'; }));
    var chains = unique(rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []));
    var catSel = byId('category');
    var chainSel = byId('chain');
    catSel.textContent = '';
    chainSel.textContent = '';
    catSel.appendChild(el('option', { value: 'all', text: '全部分类' }));
    cats.forEach(function (c) { catSel.appendChild(el('option', { value: c, text: c })); });
    chainSel.appendChild(el('option', { value: 'all', text: '全部链' }));
    chains.forEach(function (c) { chainSel.appendChild(el('option', { value: c, text: c })); });
    catSel.value = state.category;
    chainSel.value = state.chain;
    byId('q').value = state.q;
    renderBoard();
    if (state.selected) openDetail(state.selected);
  }

  byId('q').addEventListener('input', function (e) { state.q = e.target.value; writeHash(); renderBoard(); });
  byId('category').addEventListener('change', function (e) { state.category = e.target.value; writeHash(); renderBoard(); });
  byId('chain').addEventListener('change', function (e) { state.chain = e.target.value; writeHash(); renderBoard(); });
  byId('reset').addEventListener('click', function () {
    state.q = ''; state.category = 'all'; state.chain = 'all'; state.sort = 'implied'; state.dir = -1;
    writeHash(); render();
  });
  byId('detail').addEventListener('close', function () { state.selected = ''; writeHash(); });
  readHash();
  render();
})();

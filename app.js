const state = {
  groups: {},
  heroItems: [],
  recommendItems: [],
  promoItems: [],
  upcomingItems: [],
  ranking: {
    sales: [],
    popular: [],
    wish: []
  },
  activeHero: 0,
  activeRank: 'sales',
  searchItems: [],
  selectedAppId: null,
  heroTimer: null
};

const elements = {
  heroCarousel: document.querySelector('#heroCarousel'),
  heroDots: document.querySelector('#heroDots'),
  recommendGrid: document.querySelector('#recommendGrid'),
  promoFeature: document.querySelector('#promoFeature'),
  promoGrid: document.querySelector('#promoGrid'),
  upcomingGrid: document.querySelector('#upcomingGrid'),
  rankingTabs: document.querySelector('#rankingTabs'),
  rankingList: document.querySelector('#rankingList'),
  searchPanel: document.querySelector('#searchPanel'),
  openSearch: document.querySelector('#openSearch'),
  bottomSearch: document.querySelector('#bottomSearch'),
  closeSearch: document.querySelector('#closeSearch'),
  searchForm: document.querySelector('#searchForm'),
  searchInput: document.querySelector('#searchInput'),
  discountFilter: document.querySelector('#discountFilter'),
  discountValue: document.querySelector('#discountValue'),
  freeOnlyFilter: document.querySelector('#freeOnlyFilter'),
  searchStatus: document.querySelector('#searchStatus'),
  searchResults: document.querySelector('#searchResults'),
  detailView: document.querySelector('#detailView'),
  detailContent: document.querySelector('#detailContent')
};

init();

async function init() {
  bindEvents();
  renderLoading();

  try {
    const data = await api('featured', localeParams());
    buildHomeData(data.groups || []);
    renderHome();
  } catch (error) {
    renderHomeError(error.message);
  }
}

function bindEvents() {
  elements.openSearch.addEventListener('click', openSearchPanel);
  elements.bottomSearch.addEventListener('click', openSearchPanel);
  elements.closeSearch.addEventListener('click', closeSearchPanel);
  elements.searchPanel.addEventListener('click', (event) => {
    if (event.target === elements.searchPanel) {
      closeSearchPanel();
    }
  });

  elements.searchForm.addEventListener('submit', (event) => {
    event.preventDefault();
    runSearch();
  });

  elements.discountFilter.addEventListener('input', () => {
    elements.discountValue.textContent = `${elements.discountFilter.value}%`;
    renderSearchResults();
  });
  elements.freeOnlyFilter.addEventListener('change', renderSearchResults);

  document.querySelectorAll('[data-scroll-target]').forEach((button) => {
    button.addEventListener('click', () => scrollToTarget(button.dataset.scrollTarget));
  });

  document.querySelectorAll('[data-search-value]').forEach((button) => {
    button.addEventListener('click', () => {
      elements.searchInput.value = button.dataset.searchValue || '';
      openSearchPanel();
      runSearch();
    });
  });

  elements.rankingTabs.addEventListener('click', (event) => {
    const button = event.target.closest('[data-rank-key]');
    if (!button) {
      return;
    }

    state.activeRank = button.dataset.rankKey;
    renderRankingTabs();
    renderRankingList();
    bindGameButtons(elements.rankingList);
  });
}

function buildHomeData(groups) {
  state.groups = Object.fromEntries(groups.map((group) => [group.key, group.items || []]));
  const specials = uniqueItems(state.groups.specials || []).sort((a, b) => discountOf(b) - discountOf(a));
  const topSellers = uniqueItems(state.groups.top_sellers || []);
  const newReleases = uniqueItems(state.groups.new_releases || []);
  const comingSoon = uniqueItems(state.groups.coming_soon || []);

  state.promoItems = specials;
  state.heroItems = specials.slice(0, 5);
  if (state.heroItems.length < 5) {
    state.heroItems = uniqueItems([...state.heroItems, ...topSellers]).slice(0, 5);
  }

  state.recommendItems = uniqueItems([...topSellers, ...specials, ...newReleases]).slice(0, 8);
  state.upcomingItems = comingSoon.slice(0, 8);
  state.ranking.sales = uniqueItems([...topSellers, ...specials]).slice(0, 8);
  state.ranking.popular = uniqueItems([...specials, ...topSellers]).sort((a, b) => discountOf(b) - discountOf(a)).slice(0, 8);
  state.ranking.wish = uniqueItems([...comingSoon, ...newReleases, ...topSellers]).slice(0, 8);
}

function renderHome() {
  renderHero();
  renderRecommend();
  renderPromo();
  renderUpcoming();
  renderRankingTabs();
  renderRankingList();
  bindGameButtons(document);
}

function renderLoading() {
  elements.heroCarousel.innerHTML = '<div class="hero-card loading-card"></div>';
  elements.recommendGrid.innerHTML = skeletonCards(6, 'game-card');
  elements.promoFeature.innerHTML = '<div class="promo-hero loading-card"></div>';
  elements.promoGrid.innerHTML = skeletonCards(4, 'game-card');
  elements.upcomingGrid.innerHTML = skeletonCards(4, 'upcoming-card');
  elements.rankingList.innerHTML = skeletonCards(3, 'ranking-item');
}

function renderHomeError(message) {
  const html = `<div class="empty-state-card">${escapeHtml(message || '数据加载失败')}</div>`;
  elements.recommendGrid.innerHTML = html;
  elements.promoGrid.innerHTML = html;
  elements.upcomingGrid.innerHTML = html;
  elements.rankingList.innerHTML = html;
}

function renderHero() {
  const items = state.heroItems;
  if (!items.length) {
    elements.heroCarousel.innerHTML = '<div class="empty-state-card">暂无推荐内容</div>';
    elements.heroDots.innerHTML = '';
    return;
  }

  elements.heroCarousel.innerHTML = items.map((item, index) => `
    <button class="hero-card${index === state.activeHero ? ' is-active' : ''}" type="button" data-app-id="${item.id}">
      <img src="${escapeAttr(item.image || fallbackImage(item.id))}" alt="${escapeAttr(item.name)}">
      <span class="hero-badge">${discountOf(item) ? `首发${discountOf(item)}折优惠` : '热门推荐'}</span>
      <strong>${escapeHtml(item.name)}</strong>
      <small>${metaText(item)}</small>
    </button>
  `).join('');

  elements.heroDots.innerHTML = items.map((_, index) => `
    <button class="hero-dot${index === state.activeHero ? ' is-active' : ''}" type="button" data-hero-index="${index}" aria-label="切换轮播"></button>
  `).join('');

  elements.heroDots.querySelectorAll('[data-hero-index]').forEach((button) => {
    button.addEventListener('click', () => {
      state.activeHero = Number(button.dataset.heroIndex);
      renderHero();
      bindGameButtons(elements.heroCarousel);
    });
  });

  clearInterval(state.heroTimer);
  state.heroTimer = setInterval(() => {
    state.activeHero = (state.activeHero + 1) % items.length;
    renderHero();
    bindGameButtons(elements.heroCarousel);
  }, 4200);
}

function renderRecommend() {
  const items = state.recommendItems;
  elements.recommendGrid.innerHTML = items.length
    ? items.map((item) => renderGameCard(item)).join('')
    : '<div class="empty-state-card">暂无推荐游戏</div>';
}

function renderPromo() {
  const items = state.promoItems;
  const feature = items[0];

  elements.promoFeature.innerHTML = feature ? renderPromoFeature(feature) : '<div class="empty-state-card">暂无促销内容</div>';
  elements.promoGrid.innerHTML = items.slice(1, 7).map((item) => renderGameCard(item)).join('');
}

function renderUpcoming() {
  const items = state.upcomingItems;
  elements.upcomingGrid.innerHTML = items.length
    ? items.slice(0, 4).map((item, index) => renderUpcomingCard(item, index)).join('')
    : '<div class="empty-state-card">暂无即将上线游戏</div>';
}

function renderRankingTabs() {
  elements.rankingTabs.querySelectorAll('[data-rank-key]').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.rankKey === state.activeRank);
  });
}

function renderRankingList() {
  const items = state.ranking[state.activeRank] || [];
  elements.rankingList.innerHTML = items.length
    ? items.map((item, index) => renderRankingItem(item, index)).join('')
    : '<div class="empty-state-card">暂无榜单数据</div>';
}

function renderGameCard(item) {
  return `
    <article class="game-card">
      <button class="game-cover" type="button" data-app-id="${item.id}">
        <img src="${escapeAttr(item.image || fallbackImage(item.id))}" alt="${escapeAttr(item.name)}" loading="lazy">
        ${discountOf(item) ? `<span class="coupon-tag">领券${discountText(item)}</span>` : ''}
      </button>
      <button class="game-title" type="button" data-app-id="${item.id}">${escapeHtml(item.name)}</button>
      <div class="price-line">${priceLine(item.price)}</div>
      <p class="game-meta">${metaText(item)}</p>
    </article>
  `;
}

function renderPromoFeature(item) {
  return `
    <button class="promo-hero" type="button" data-app-id="${item.id}">
      <img src="${escapeAttr(item.image || fallbackImage(item.id))}" alt="${escapeAttr(item.name)}">
      <span class="history-tag">${discountOf(item) >= 60 ? '新史低' : '限时优惠'}</span>
      <span class="play-button"></span>
      <div class="promo-info">
        <img src="${escapeAttr(item.image || fallbackImage(item.id))}" alt="">
        <div>
          <strong>${escapeHtml(item.name)}</strong>
          <small>${metaText(item)}</small>
        </div>
        <div class="promo-price">${priceLine(item.price)}</div>
      </div>
    </button>
  `;
}

function renderUpcomingCard(item, index) {
  return `
    <article class="upcoming-card">
      <button class="upcoming-cover" type="button" data-app-id="${item.id}">
        <img src="${escapeAttr(item.image || fallbackImage(item.id))}" alt="${escapeAttr(item.name)}" loading="lazy">
      </button>
      <button class="upcoming-title" type="button" data-app-id="${item.id}">${escapeHtml(item.name)}</button>
      <p><strong>${index < 2 ? (index === 0 ? '今天' : '明天') : '即将'} </strong>上线</p>
      <small>${metaText(item)}</small>
    </article>
  `;
}

function renderRankingItem(item, index) {
  return `
    <article class="ranking-item">
      <button class="ranking-cover" type="button" data-app-id="${item.id}">
        <img src="${escapeAttr(item.image || fallbackImage(item.id))}" alt="${escapeAttr(item.name)}" loading="lazy">
        ${discountOf(item) ? `<span>-${discountOf(item)}%</span>` : ''}
      </button>
      <div class="ranking-body">
        <button class="ranking-title" type="button" data-app-id="${item.id}">${escapeHtml(item.name)}</button>
        <div class="price-line">${priceLine(item.price)}</div>
      </div>
      <div class="score-badge">${scoreText(item, index)}</div>
    </article>
  `;
}

function bindGameButtons(scope) {
  scope.querySelectorAll('[data-app-id]').forEach((button) => {
    button.addEventListener('click', () => openGameDetail(button.dataset.appId));
  });
}

async function runSearch() {
  const query = elements.searchInput.value.trim();
  if (!query) {
    elements.searchStatus.textContent = '请输入游戏名或 AppID';
    elements.searchResults.innerHTML = '';
    return;
  }

  elements.searchStatus.textContent = '正在查询 Steam...';
  elements.searchResults.innerHTML = skeletonCards(4, 'search-result');

  try {
    const data = await api('search', { q: query, ...localeParams() });
    state.searchItems = data.items || [];
    elements.searchStatus.textContent = data.warning
      ? data.warning
      : data.total
      ? `找到 ${data.total} 个结果`
      : '没有找到匹配的游戏';
    renderSearchResults();
  } catch (error) {
    elements.searchStatus.textContent = error.message;
    elements.searchResults.innerHTML = '';
  }
}

function renderSearchResults() {
  const minDiscount = Number(elements.discountFilter.value);
  const freeOnly = elements.freeOnlyFilter.checked;
  const items = state.searchItems.filter((item) => {
    const discount = Number(item.price?.discountPercent || 0);
    const isFree = item.price?.final === 0;
    return discount >= minDiscount && (!freeOnly || isFree);
  });

  elements.searchResults.innerHTML = items.length
    ? items.map((item) => `
      <article class="search-result">
        <button type="button" data-app-id="${item.id}">
          <img src="${escapeAttr(item.image || fallbackImage(item.id))}" alt="${escapeAttr(item.name)}">
          <span>
            <strong>${escapeHtml(item.name)}</strong>
            <small>${priceLine(item.price)} · ${metaText(item)}</small>
          </span>
        </button>
      </article>
    `).join('')
    : '<div class="empty-state-card">当前筛选下没有结果</div>';

  bindGameButtons(elements.searchResults);
}

async function openGameDetail(appId) {
  state.selectedAppId = appId;
  elements.detailView.classList.add('is-open');
  elements.detailView.setAttribute('aria-hidden', 'false');
  document.body.classList.add('detail-open');
  elements.detailContent.innerHTML = `
    <div class="detail-loading">
      <strong>正在加载详情</strong>
      <span>Steam 数据由服务器代请求</span>
    </div>
  `;

  try {
    const data = await api('app', { id: appId, ...localeParams() });
    renderDetail(data);
  } catch (error) {
    elements.detailContent.innerHTML = `
      <div class="detail-loading">
        <button class="detail-back" type="button" data-close-detail>‹</button>
        <strong>详情读取失败</strong>
        <span>${escapeHtml(error.message)}</span>
      </div>
    `;
    bindDetailActions();
  }
}

function renderDetail(data) {
  const app = data.app;
  if (!app) {
    elements.detailContent.innerHTML = `
      <div class="detail-loading">
        <button class="detail-back" type="button" data-close-detail>‹</button>
        <strong>没有可用详情</strong>
        <span>${escapeHtml(data.warning || 'Steam 暂时没有返回详情')}</span>
      </div>
    `;
    bindDetailActions();
    return;
  }

  const priceHistory = data.priceHistory || {};
  const lowest = priceHistory.lowest;
  const heroImage = app.image || fallbackImage(app.id);

  elements.detailContent.innerHTML = `
    <article class="game-detail">
      <header class="detail-top" style="--detail-bg: url('${escapeAttr(heroImage)}')">
        <div class="detail-nav">
          <button class="detail-back" type="button" data-close-detail>‹</button>
          <strong>${escapeHtml(shortName(app.name, 12))}</strong>
          <div class="detail-actions">
            <a href="${escapeAttr(app.storeUrl)}" target="_blank" rel="noreferrer" title="Steam 商店">⇧</a>
            <button type="button" data-open-search title="搜索"><span class="icon-search light"></span></button>
            <a href="https://store.steampowered.com/" target="_blank" rel="noreferrer" title="Steam">▭</a>
          </div>
        </div>
        <div class="detail-tools">
          <span>游戏素材库</span>
          <span>工具</span>
        </div>
      </header>

      <nav class="detail-tabs">
        <button class="is-active" type="button">游戏</button>
        <button type="button">社区</button>
        <button type="button">数据库</button>
        <button type="button">统计</button>
      </nav>

      <section class="media-stage">
        <img src="${escapeAttr(heroImage)}" alt="${escapeAttr(app.name)}">
        <span class="media-count">1/13</span>
        <span class="media-play"></span>
      </section>

      <section class="detail-price-card">
        <div>
          <span>券后</span>
          <strong>${priceAmount(app.price)}</strong>
        </div>
        <p>${lowest ? '新历史最低' : '当前价格'} ${lowest ? `剩余 ${discountLeftText()}` : ''}</p>
        <small>${regularPriceText(app.price)} ${discountOf(app) ? `<b>-${discountOf(app)}%</b>` : ''}</small>
        <a href="${escapeAttr(app.storeUrl)}" target="_blank" rel="noreferrer">全区价格</a>
      </section>

      <section class="detail-main-info">
        <div>
          <h1>${escapeHtml(app.name)}</h1>
          <p>${escapeHtml(app.shortDescription || '暂无简介')}</p>
        </div>
        <div class="detail-score">
          <strong>${reviewScore(data.reviews)}</strong>
          <span>${formatCompact(data.reviews?.total || 0)}人评分</span>
        </div>
      </section>

      <section class="detail-tags">
        <span>Steam</span>
        <span>${hasChinese(app) ? '中文' : '多语言'}</span>
        <span>${platformText(app.platforms)}</span>
        <span class="deck-tag">Steam Deck</span>
        ${app.genres.map((genre) => `<span>${escapeHtml(genre)}</span>`).join('')}
      </section>

      <section class="stat-grid">
        ${statItem(formatNumber(data.players?.current || 0), '当前在线')}
        ${statItem(lowest ? formatPrice(lowest.final, lowest.currency) : priceAmount(app.price), '史低价格')}
        ${statItem('趋势', '15日在线趋势')}
        ${statItem(positiveRate(data.reviews), '全语言好评率')}
        ${statItem(formatCompact(Math.max(data.players?.current || 0, 0) * 2), '昨日峰值在线')}
        ${statItem(`#${rankGuess(app)}`, '全球销量排行')}
        ${statItem(formatCompact((data.reviews?.total || 0) * 2), '玩家数')}
        ${statItem('44.6h', '平均游玩时间')}
      </section>

      ${renderPriceHistory(priceHistory, app.price)}
      ${renderAchievements(data.achievements || [])}
      ${renderNews(data.news || [])}

      <footer class="buy-bar">
        <button type="button">♡<span>心愿单</span></button>
        <div><strong>${discountLeftText()}</strong><span>距折扣结束</span></div>
        <a href="${escapeAttr(app.storeUrl)}" target="_blank" rel="noreferrer">
          <span>券后</span>${priceAmount(app.price)}
        </a>
      </footer>
    </article>
  `;

  bindDetailActions();
}

function renderPriceHistory(history, currentPrice) {
  const points = history?.points || [];
  if (!points.length) {
    return `
      <section class="detail-section">
        <div class="section-title-row compact">
          <h2>价格走势</h2>
          <span>${escapeHtml(history?.label || '暂无价格历史')}</span>
        </div>
        <div class="light-empty">暂无可展示的价格记录</div>
      </section>
    `;
  }

  const max = Math.max(...points.map((point) => Number(point.final || 0)), Number(currentPrice?.final || 0), 1);
  return `
    <section class="detail-section">
      <div class="section-title-row compact">
        <h2>价格走势</h2>
        <span>${escapeHtml(history?.label || '价格历史')}</span>
      </div>
      <div class="price-chart">
        ${points.map((point) => {
          const height = Math.max(12, Math.round((Number(point.final || 0) / max) * 100));
          return `
            <div class="price-bar" title="${escapeAttr(formatDateTime(point.time))} · ${escapeAttr(formatPrice(point.final, point.currency))}">
              <span style="height:${height}%"></span>
              <small>${escapeHtml(formatShortDate(point.time))}</small>
            </div>
          `;
        }).join('')}
      </div>
    </section>
  `;
}

function renderAchievements(items) {
  if (!items.length) {
    return '';
  }

  return `
    <section class="detail-section">
      <div class="section-title-row compact">
        <h2>热门成就</h2>
      </div>
      <div class="achievement-list">
        ${items.map((item) => `
          <div class="achievement-item">
            <div>
              <strong>${escapeHtml(item.name)}</strong>
              <span>${Number(item.percent || 0).toFixed(1)}%</span>
            </div>
            <i><b style="width:${Math.min(Number(item.percent || 0), 100)}%"></b></i>
          </div>
        `).join('')}
      </div>
    </section>
  `;
}

function renderNews(items) {
  if (!items.length) {
    return '';
  }

  return `
    <section class="detail-section">
      <div class="section-title-row compact">
        <h2>最近新闻</h2>
      </div>
      <div class="news-list">
        ${items.map((item) => `
          <a class="news-item" href="${escapeAttr(item.url)}" target="_blank" rel="noreferrer">
            <strong>${escapeHtml(item.title)}</strong>
            <span>${formatDate(item.date)} · ${escapeHtml(item.contents || '')}</span>
          </a>
        `).join('')}
      </div>
    </section>
  `;
}

function bindDetailActions() {
  elements.detailContent.querySelectorAll('[data-close-detail]').forEach((button) => {
    button.addEventListener('click', closeDetail);
  });
  elements.detailContent.querySelectorAll('[data-open-search]').forEach((button) => {
    button.addEventListener('click', () => {
      closeDetail();
      openSearchPanel();
    });
  });
}

function openSearchPanel() {
  elements.searchPanel.classList.add('is-open');
  elements.searchPanel.setAttribute('aria-hidden', 'false');
  elements.searchInput.focus();
}

function closeSearchPanel() {
  elements.searchPanel.classList.remove('is-open');
  elements.searchPanel.setAttribute('aria-hidden', 'true');
}

function closeDetail() {
  elements.detailView.classList.remove('is-open');
  elements.detailView.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('detail-open');
}

function scrollToTarget(id) {
  const target = document.querySelector(`#${id}`);
  if (target) {
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

async function api(action, params = {}) {
  const searchParams = new URLSearchParams({ action, ...params });
  const response = await fetch(`/api.php?${searchParams.toString()}`, {
    headers: { Accept: 'application/json' }
  });
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || '请求失败');
  }

  return data;
}

function localeParams() {
  return {
    cc: 'CN',
    lang: 'schinese'
  };
}

function uniqueItems(items) {
  const seen = new Set();
  return items.filter((item) => {
    if (!item?.id || seen.has(item.id)) {
      return false;
    }
    seen.add(item.id);
    return true;
  });
}

function discountOf(item) {
  return Number(item?.price?.discountPercent || 0);
}

function discountText(item) {
  const discount = discountOf(item);
  return discount ? `${Math.max(1, Math.round((100 - discount) / 10))}折` : '优惠';
}

function priceLine(price) {
  if (!price || price.final === null || price.final === undefined) {
    return '<span class="price muted">暂无价格</span>';
  }

  if (Number(price.final) === 0) {
    return '<span class="price free">免费</span>';
  }

  const original = price.initial && price.initial > price.final ? `<del>${formatPrice(price.initial, price.currency)}</del>` : '';
  const discount = price.discountPercent ? `<b>-${price.discountPercent}%</b>` : '';
  return `<span class="price">${formatPrice(price.final, price.currency)}</span>${original}${discount}`;
}

function priceAmount(price) {
  if (!price || price.final === null || price.final === undefined) {
    return '暂无';
  }
  if (Number(price.final) === 0) {
    return '免费';
  }
  return formatPrice(price.final, price.currency);
}

function regularPriceText(price) {
  if (!price || !price.initial) {
    return '';
  }
  return `${formatPrice(price.final, price.currency)} ${price.initial > price.final ? formatPrice(price.initial, price.currency) : ''}`;
}

function metaText(item) {
  const platforms = platformText(item.platforms);
  const score = item.metacritic ? `MC ${item.metacritic}` : '大家都在玩';
  return [score, platforms, item.controllerSupport ? '手柄' : ''].filter(Boolean).join(' | ');
}

function platformText(platforms = {}) {
  const labels = [];
  if (platforms.windows) labels.push('Windows');
  if (platforms.mac) labels.push('Mac');
  if (platforms.linux) labels.push('Linux');
  return labels.length ? labels.join('/') : '多平台';
}

function hasChinese(app) {
  return [...(app.categories || []), ...(app.genres || [])].some((text) => /中文|简体|繁体/.test(text));
}

function statItem(value, label) {
  return `
    <div class="stat-item">
      <strong>${escapeHtml(value)}</strong>
      <span>${escapeHtml(label)}</span>
    </div>
  `;
}

function reviewScore(reviews) {
  if (!reviews?.score) {
    return '8.0';
  }
  return Number(reviews.score).toFixed(1);
}

function positiveRate(reviews) {
  if (!reviews?.total) {
    return '暂无';
  }
  return `${Math.round((Number(reviews.positive || 0) / Number(reviews.total || 1)) * 100)}%`;
}

function rankGuess(app) {
  const base = Number(app.id || 0) % 500;
  return base + 1;
}

function scoreText(item, index) {
  if (item.metacritic) {
    return Number(item.metacritic) >= 90 ? '9.9' : `${Math.max(4.6, Number(item.metacritic) / 10).toFixed(1)}`;
  }
  return index < 2 ? '9.9' : '4.6';
}

function discountLeftText() {
  return '13天';
}

function formatPrice(value, currency = 'CNY') {
  if (!currency) {
    currency = 'CNY';
  }
  return new Intl.NumberFormat('zh-CN', {
    style: 'currency',
    currency,
    maximumFractionDigits: 1
  }).format(Number(value || 0) / 100);
}

function formatNumber(value) {
  return new Intl.NumberFormat('zh-CN').format(Number(value || 0));
}

function formatCompact(value) {
  return new Intl.NumberFormat('zh-CN', {
    notation: 'compact',
    maximumFractionDigits: 1
  }).format(Number(value || 0));
}

function formatDate(value) {
  if (!value) {
    return '未知日期';
  }
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date(value));
}

function formatShortDate(value) {
  if (!value) {
    return '未知';
  }
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit'
  }).format(new Date(value));
}

function formatDateTime(value) {
  if (!value) {
    return '未知时间';
  }
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  }).format(new Date(value));
}

function shortName(value, length) {
  const text = String(value || '');
  return text.length > length ? `${text.slice(0, length)}...` : text;
}

function skeletonCards(count, className) {
  return Array.from({ length: count }, () => `
    <div class="${className} skeleton-card">
      <span></span>
      <i></i>
      <b></b>
    </div>
  `).join('');
}

function fallbackImage(appId) {
  return `/api.php?action=image&src=${encodeURIComponent(`https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appId}/header.jpg`)}`;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeAttr(value) {
  return escapeHtml(value).replace(/`/g, '&#96;');
}

const state = {
  groups: {},
  heroItems: [],
  recommendItems: [],
  promoItems: [],
  upcomingItems: [],
  ranking: [],
  activeHero: 0,
  searchItems: [],
  heroTimer: null,
  touchStartX: 0,
  currentDetail: null,
  activeMedia: 0,
  currentListType: null,
  currentListPage: 1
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
  closeSearch: document.querySelector('#closeSearch'),
  searchForm: document.querySelector('#searchForm'),
  searchInput: document.querySelector('#searchInput'),
  discountFilter: document.querySelector('#discountFilter'),
  discountValue: document.querySelector('#discountValue'),
  freeOnlyFilter: document.querySelector('#freeOnlyFilter'),
  searchStatus: document.querySelector('#searchStatus'),
  searchResults: document.querySelector('#searchResults'),
  detailView: document.querySelector('#detailView'),
  detailContent: document.querySelector('#detailContent'),
  listView: document.querySelector('#listView'),
  closeList: document.querySelector('#closeList'),
  listTitle: document.querySelector('#listTitle'),
  listSubtitle: document.querySelector('#listSubtitle'),
  listContent: document.querySelector('#listContent'),
  pagination: document.querySelector('#pagination')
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
  elements.closeSearch.addEventListener('click', closeSearchPanel);
  elements.closeList.addEventListener('click', closeListView);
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
    button.addEventListener('click', () => {
      closeDetail(false);
      closeListView();
      scrollToTarget(button.dataset.scrollTarget);
    });
  });

  document.querySelectorAll('[data-open-list]').forEach((button) => {
    button.addEventListener('click', () => openListView(button.dataset.openList));
  });

  elements.heroCarousel.addEventListener('touchstart', (event) => {
    state.touchStartX = event.touches[0]?.clientX || 0;
  }, { passive: true });

  elements.heroCarousel.addEventListener('touchend', (event) => {
    const endX = event.changedTouches[0]?.clientX || 0;
    const distance = endX - state.touchStartX;
    if (Math.abs(distance) > 44) {
      moveHero(distance > 0 ? -1 : 1);
    }
  });

  window.addEventListener('popstate', () => {
    if (elements.detailView.classList.contains('is-open')) {
      closeDetail(false);
    }
  });
}

function buildHomeData(groups) {
  state.groups = Object.fromEntries(groups.map((group) => [group.key, group.items || []]));
  const specials = uniqueItems(state.groups.specials || []).sort((a, b) => discountOf(b) - discountOf(a));
  const topSellers = uniqueItems(state.groups.top_sellers || []);
  const newReleases = uniqueItems(state.groups.new_releases || []);
  const comingSoon = uniqueItems(state.groups.coming_soon || []);

  state.promoItems = specials;
  state.heroItems = uniqueItems([...specials.slice(0, 5), ...topSellers]).slice(0, 5);
  state.recommendItems = uniqueItems([...topSellers, ...specials, ...newReleases]).slice(0, 8);
  state.upcomingItems = comingSoon.slice(0, 8);
  state.ranking = uniqueItems([...topSellers, ...specials, ...newReleases]).slice(0, 8);
}

function renderHome() {
  renderHero();
  renderRecommend();
  renderPromo();
  renderUpcoming();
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
      <span class="hero-badge">${discountOf(item) ? `-${discountOf(item)}% 限时优惠` : '热门推荐'}</span>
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
  state.heroTimer = setInterval(() => moveHero(1), 5200);
}

function moveHero(direction) {
  const total = state.heroItems.length;
  if (!total) {
    return;
  }

  state.activeHero = (state.activeHero + direction + total) % total;
  renderHero();
  bindGameButtons(elements.heroCarousel);
}

function renderRecommend() {
  elements.recommendGrid.innerHTML = state.recommendItems.length
    ? state.recommendItems.map((item) => renderGameCard(item)).join('')
    : '<div class="empty-state-card">暂无推荐游戏</div>';
}

function renderPromo() {
  const feature = state.promoItems[0];
  elements.promoFeature.innerHTML = feature ? renderPromoFeature(feature) : '<div class="empty-state-card">暂无促销内容</div>';
  elements.promoGrid.innerHTML = state.promoItems.slice(1, 7).map((item) => renderGameCard(item)).join('');
}

function renderUpcoming() {
  elements.upcomingGrid.innerHTML = state.upcomingItems.length
    ? state.upcomingItems.slice(0, 4).map((item, index) => renderUpcomingCard(item, index)).join('')
    : '<div class="empty-state-card">暂无即将上线游戏</div>';
}

function renderRankingList() {
  elements.rankingList.innerHTML = state.ranking.length
    ? state.ranking.map((item, index) => renderRankingItem(item, index)).join('')
    : '<div class="empty-state-card">暂无榜单数据</div>';
}

function renderGameCard(item) {
  return `
    <article class="game-card">
      <button class="game-cover" type="button" data-app-id="${item.id}">
        <img src="${escapeAttr(item.image || fallbackImage(item.id))}" alt="${escapeAttr(item.name)}" loading="lazy">
        ${discountOf(item) ? `<span class="coupon-tag">${item.isHistoricalLow ? '新史低' : `-${discountOf(item)}%`}</span>` : ''}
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
      <span class="history-tag">${discountOf(item) >= 70 ? '新史低' : '限时优惠'}</span>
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
      <div class="score-badge">${index + 1}</div>
    </article>
  `;
}

function bindGameButtons(scope) {
  scope.querySelectorAll('[data-app-id]').forEach((button) => {
    button.addEventListener('click', () => openGameDetail(button.dataset.appId));
  });
}

async function openListView(type, page = 1) {
  state.currentListType = type;
  state.currentListPage = page;
  elements.listView.classList.add('is-open');
  elements.listView.setAttribute('aria-hidden', 'false');
  elements.listTitle.textContent = type === 'epicFree' ? 'Epic 喜加一' : 'Steam 新史低';
  elements.listSubtitle.textContent = '正在获取最新数据';
  elements.listContent.innerHTML = skeletonCards(6, 'list-game-card');
  elements.pagination.innerHTML = '';

  try {
    if (type === 'epicFree') {
      const data = await api('epic-free', localeParams());
      renderEpicFreeList(data.items || []);
      return;
    }

    const data = await api('new-lows', { page, ...localeParams() });
    renderNewLowsList(data);
  } catch (error) {
    elements.listSubtitle.textContent = '读取失败';
    elements.listContent.innerHTML = `<div class="empty-state-card">${escapeHtml(error.message)}</div>`;
  }
}

function renderNewLowsList(data) {
  const items = data.items || [];
  elements.listSubtitle.textContent = `第 ${data.page} / ${data.totalPages} 页 · 共 ${data.total || 0} 款`;
  elements.listContent.innerHTML = items.length
    ? `<div class="list-grid">${items.map((item) => renderGameCard(item)).join('')}</div>`
    : '<div class="empty-state-card">暂无新史低数据</div>';

  elements.pagination.innerHTML = Array.from({ length: 5 }, (_, index) => {
    const page = index + 1;
    return `<button class="${page === data.page ? 'is-active' : ''}" type="button" data-page="${page}">${page}</button>`;
  }).join('');

  elements.pagination.querySelectorAll('[data-page]').forEach((button) => {
    button.addEventListener('click', () => openListView('newLows', Number(button.dataset.page)));
  });
  bindGameButtons(elements.listContent);
}

function renderEpicFreeList(items) {
  elements.listSubtitle.textContent = `当前限免 ${items.length} 款 · 数据来自 Epic 官方公开接口`;
  elements.listContent.innerHTML = items.length
    ? `<div class="epic-list">${items.map(renderEpicCard).join('')}</div>`
    : '<div class="empty-state-card">当前没有检测到 Epic 限免游戏</div>';
}

function renderEpicCard(item) {
  return `
    <article class="epic-card">
      <img src="${escapeAttr(item.image)}" alt="${escapeAttr(item.title)}" loading="lazy">
      <div>
        <strong>${escapeHtml(item.title)}</strong>
        <p>${escapeHtml(item.description || '暂无简介')}</p>
        <span>${item.endDate ? `${formatDate(item.endDate)} 截止` : '限时免费'}</span>
      </div>
      <a href="${escapeAttr(item.storeUrl)}" target="_blank" rel="noreferrer">前往领取</a>
    </article>
  `;
}

function closeListView() {
  elements.listView.classList.remove('is-open');
  elements.listView.setAttribute('aria-hidden', 'true');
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
            <small>${stripTags(priceLine(item.price))} · ${metaText(item)}</small>
          </span>
        </button>
      </article>
    `).join('')
    : '<div class="empty-state-card">当前筛选下没有结果</div>';

  bindGameButtons(elements.searchResults);
}

async function openGameDetail(appId) {
  elements.detailView.classList.add('is-open');
  elements.detailView.setAttribute('aria-hidden', 'false');
  document.body.classList.add('detail-open');
  history.pushState({ detail: appId }, '', `#app-${appId}`);
  elements.detailContent.innerHTML = `
    <div class="detail-loading">
      <strong>正在加载详情</strong>
      <span>Steam 数据由服务器代请求</span>
    </div>
  `;

  try {
    const data = await api('app', { id: appId, ...localeParams() });
    state.currentDetail = data;
    state.activeMedia = 0;
    renderDetail(data);
  } catch (error) {
    elements.detailContent.innerHTML = `
      <div class="detail-loading">
        <strong>详情读取失败</strong>
        <span>${escapeHtml(error.message)}</span>
      </div>
    `;
  }
}

function renderDetail(data) {
  const app = data.app;
  if (!app) {
    elements.detailContent.innerHTML = `
      <div class="detail-loading">
        <strong>没有可用详情</strong>
        <span>${escapeHtml(data.warning || 'Steam 暂时没有返回详情')}</span>
      </div>
    `;
    return;
  }

  const priceHistory = data.priceHistory || {};
  const lowest = priceHistory.lowest;
  const heroImage = app.image || fallbackImage(app.id);

  elements.detailContent.innerHTML = `
    <article class="game-detail">
      <header class="detail-top" style="--detail-bg: url('${escapeAttr(heroImage)}')">
        <div class="detail-nav single-action">
          <button type="button" data-open-search title="搜索"><span class="icon-search light"></span></button>
        </div>
      </header>

      <nav class="detail-tabs">
        <button class="is-active" type="button">游戏</button>
      </nav>

      <section id="mediaStageWrap">
        ${renderMediaStage(app, state.activeMedia)}
      </section>

      <section class="detail-price-card compact-price">
        <div>
          <span>折后</span>
          <strong>${priceAmount(app.price)}</strong>
        </div>
        <p>${lowest ? '历史最低价' : '当前售价'}</p>
        <a href="${escapeAttr(app.storeUrl)}" target="_blank" rel="noreferrer">Steam</a>
      </section>

      <section class="detail-main-info no-score">
        <div>
          <h1>${escapeHtml(app.name)}</h1>
          <p class="full-description">${escapeHtml(app.detailedDescription || app.shortDescription || '暂无简介')}</p>
        </div>
      </section>

      <section class="detail-tags">
        <span>Steam</span>
        <span>${platformText(app.platforms)}</span>
        ${app.genres.map((genre) => `<span>${escapeHtml(genre)}</span>`).join('')}
      </section>

      <section class="stat-grid compact-stats">
        ${statItem(formatNumber(data.players?.current || 0), '当前在线')}
        ${statItem(data.stats?.yesterdayPeak ? formatNumber(data.stats.yesterdayPeak) : '暂无', '昨日峰值在线')}
        ${statItem(positiveRate(data.reviews), '全语言好评率')}
        ${statItem(lowest ? formatPrice(lowest.final, lowest.currency) : priceAmount(app.price), '史低价格')}
      </section>

      <footer class="buy-bar single-buy">
        <a href="${escapeAttr(app.storeUrl)}" target="_blank" rel="noreferrer">
          <span>折后</span>${priceAmount(app.price)}
        </a>
      </footer>
    </article>
  `;

  bindDetailActions();
}

function renderMediaStage(app, index) {
  const media = mediaItems(app);
  const active = media[index] || media[0] || { type: 'image', image: app.image || fallbackImage(app.id), title: app.name };

  return `
    <section class="media-stage compact-media">
      ${active.type === 'video' && active.source
        ? `<video src="${escapeAttr(active.source)}" poster="${escapeAttr(active.thumbnail || app.image || '')}" controls playsinline preload="metadata"></video>`
        : `<img src="${escapeAttr(active.image || active.thumbnail || app.image || fallbackImage(app.id))}" alt="${escapeAttr(active.title || app.name)}">`}
    </section>
    <div class="media-strip">
      ${media.map((item, mediaIndex) => `
        <button class="${mediaIndex === index ? 'is-active' : ''}" type="button" data-media-index="${mediaIndex}">
          <img src="${escapeAttr(item.thumbnail || item.image || app.image || fallbackImage(app.id))}" alt="">
          ${item.type === 'video' ? '<span></span>' : ''}
        </button>
      `).join('')}
    </div>
  `;
}

function mediaItems(app) {
  const movies = (app.movies || []).map((movie) => ({
    type: 'video',
    title: movie.name,
    thumbnail: movie.thumbnail,
    source: movie.source
  })).filter((movie) => movie.thumbnail || movie.source);
  const screenshots = (app.screenshots || []).map((screenshot) => ({
    type: 'image',
    image: screenshot.image,
    thumbnail: screenshot.image,
    title: app.name
  }));

  return [...movies, ...screenshots, {
    type: 'image',
    image: app.image,
    thumbnail: app.image,
    title: app.name
  }].filter((item) => item.image || item.thumbnail || item.source).slice(0, 12);
}

function bindDetailActions() {
  elements.detailContent.querySelectorAll('[data-open-search]').forEach((button) => {
    button.addEventListener('click', openSearchPanel);
  });
  elements.detailContent.querySelectorAll('[data-media-index]').forEach((button) => {
    button.addEventListener('click', () => {
      state.activeMedia = Number(button.dataset.mediaIndex);
      const app = state.currentDetail?.app;
      const wrap = document.querySelector('#mediaStageWrap');
      if (app && wrap) {
        wrap.innerHTML = renderMediaStage(app, state.activeMedia);
        bindDetailActions();
      }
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

function closeDetail(updateHistory = true) {
  elements.detailView.classList.remove('is-open');
  elements.detailView.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('detail-open');
  if (updateHistory && location.hash.startsWith('#app-')) {
    history.back();
  }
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

function statItem(value, label) {
  return `
    <div class="stat-item">
      <strong>${escapeHtml(value)}</strong>
      <span>${escapeHtml(label)}</span>
    </div>
  `;
}

function positiveRate(reviews) {
  if (!reviews?.total) {
    return '暂无';
  }
  return `${Math.round((Number(reviews.positive || 0) / Number(reviews.total || 1)) * 100)}%`;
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

function stripTags(value) {
  const template = document.createElement('template');
  template.innerHTML = value;
  return template.content.textContent || '';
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

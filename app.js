const state = {
  config: null,
  selectedAppId: null,
  searchItems: [],
  dealGroups: [],
  activeDealGroup: 0
};

const elements = {
  country: document.querySelector('#countrySelect'),
  language: document.querySelector('#languageSelect'),
  searchForm: document.querySelector('#searchForm'),
  searchInput: document.querySelector('#searchInput'),
  discountFilter: document.querySelector('#discountFilter'),
  discountValue: document.querySelector('#discountValue'),
  freeOnlyFilter: document.querySelector('#freeOnlyFilter'),
  searchStatus: document.querySelector('#searchStatus'),
  searchResults: document.querySelector('#searchResults'),
  detailPanel: document.querySelector('#detailPanel'),
  refreshDeals: document.querySelector('#refreshDeals'),
  dealTabs: document.querySelector('#dealTabs'),
  dealGrid: document.querySelector('#dealGrid')
};

init();

async function init() {
  bindEvents();
  await loadConfig();
  await Promise.all([loadFeatured(), runSearch()]);
}

function bindEvents() {
  elements.searchForm.addEventListener('submit', (event) => {
    event.preventDefault();
    runSearch();
  });

  elements.discountFilter.addEventListener('input', () => {
    elements.discountValue.textContent = `${elements.discountFilter.value}%`;
    renderSearchResults();
  });

  elements.freeOnlyFilter.addEventListener('change', renderSearchResults);
  elements.country.addEventListener('change', () => {
    loadFeatured();
    runSearch();
  });
  elements.language.addEventListener('change', () => {
    loadFeatured();
    runSearch();
  });
  elements.refreshDeals.addEventListener('click', loadFeatured);
}

async function loadConfig() {
  try {
    state.config = await api('config');
  } catch {
    state.config = { hasItadKey: false };
  }
}

async function runSearch() {
  const query = elements.searchInput.value.trim();
  if (!query) {
    elements.searchStatus.textContent = '请输入游戏名或 AppID。';
    elements.searchResults.innerHTML = '';
    return;
  }

  elements.searchStatus.textContent = '正在查询 Steam...';
  elements.searchResults.innerHTML = skeletonRows(4);

  try {
    const data = await api('search', { q: query, ...localeParams() });
    state.searchItems = data.items || [];
    elements.searchStatus.textContent = data.warning
      ? data.warning
      : data.total
      ? `找到 ${data.total} 个结果，已展示 ${state.searchItems.length} 个。`
      : '没有找到匹配的游戏。';
    renderSearchResults();

    const firstApp = state.searchItems.find((item) => item.type === 'app');
    if (firstApp) {
      selectApp(firstApp.id);
    }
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

  if (!items.length) {
    elements.searchResults.innerHTML = '<div class="empty-inline">当前筛选下没有结果。</div>';
    return;
  }

  elements.searchResults.innerHTML = items.map(renderResultCard).join('');
  elements.searchResults.querySelectorAll('[data-app-id]').forEach((button) => {
    button.addEventListener('click', () => selectApp(button.dataset.appId));
  });
}

function renderResultCard(item) {
  const activeClass = String(state.selectedAppId) === String(item.id) ? ' is-active' : '';
  return `
    <article class="result-card${activeClass}">
      <button class="cover-button" type="button" data-app-id="${item.id}" title="查看详情">
        <img src="${escapeAttr(item.image || fallbackImage(item.id))}" alt="${escapeAttr(item.name)}" loading="lazy">
      </button>
      <div class="result-body">
        <div class="result-title">${escapeHtml(item.name)}</div>
        <div class="meta-row">
          <span class="pill">AppID ${item.id}</span>
          ${pricePill(item.price)}
          ${platformPills(item.platforms)}
          ${item.metacritic ? `<span class="pill">MC ${escapeHtml(item.metacritic)}</span>` : ''}
        </div>
      </div>
      <button class="open-button" type="button" data-app-id="${item.id}" title="查看详情">›</button>
    </article>
  `;
}

async function selectApp(appId) {
  state.selectedAppId = appId;
  renderSearchResults();
  elements.detailPanel.innerHTML = '<div class="empty-state"><strong>正在加载详情</strong><span>请求由服务器完成。</span></div>';

  try {
    const data = await api('app', { id: appId, ...localeParams() });
    renderAppDetail(data);
  } catch (error) {
    elements.detailPanel.innerHTML = `<div class="empty-state"><strong>详情读取失败</strong><span>${escapeHtml(error.message)}</span></div>`;
  }
}

function renderAppDetail(data) {
  const app = data.app;
  if (!app) {
    elements.detailPanel.innerHTML = `<div class="empty-state"><strong>没有可用详情</strong><span>${escapeHtml(data.warning || 'Steam 商店暂时没有返回这个 AppID 的详情。')}</span></div>`;
    return;
  }

  elements.detailPanel.innerHTML = `
    <article>
      <div class="detail-hero">
        <img src="${escapeAttr(app.image || fallbackImage(app.id))}" alt="${escapeAttr(app.name)}">
      </div>
      <div class="detail-content">
        <div class="detail-title-row">
          <div>
            <p class="eyebrow">AppID ${app.id}</p>
            <h2>${escapeHtml(app.name)}</h2>
          </div>
          <a class="open-button" href="${escapeAttr(app.storeUrl)}" target="_blank" rel="noreferrer" title="打开 Steam 商店">↗</a>
        </div>
        <p class="detail-description">${escapeHtml(app.shortDescription || '暂无简介。')}</p>
        <div class="meta-row">
          ${pricePill(app.price, app.isFree)}
          ${platformPills(app.platforms)}
          ${app.genres.map((genre) => `<span class="pill">${escapeHtml(genre)}</span>`).join('')}
        </div>
        ${data.warning ? `<div class="empty-inline warning-inline">${escapeHtml(data.warning)}</div>` : ''}
        <div class="metric-grid">
          <div class="metric"><span>当前在线</span><strong>${formatNumber(data.players?.current || 0)}</strong></div>
          <div class="metric"><span>总体评价</span><strong>${escapeHtml(data.reviews?.description || '暂无')}</strong></div>
          <div class="metric" id="history"><span>历史最低</span><strong>${formatLowest(data.priceHistory)}</strong></div>
        </div>
        ${renderPriceHistory(data.priceHistory, app.price)}
        ${renderAchievements(data.achievements || [])}
        ${renderNews(data.news || [])}
      </div>
    </article>
  `;
}

function renderPriceHistory(history, currentPrice) {
  const points = history?.points || [];
  const sourceLabel = history?.label || '暂无价格历史';

  if (!points.length) {
    return `
      <section class="detail-block">
        <div class="block-title-row">
          <h3>价格波动</h3>
          <span>${escapeHtml(sourceLabel)}</span>
        </div>
        <div class="empty-inline">暂无可展示的价格记录。</div>
      </section>
    `;
  }

  const max = Math.max(...points.map((point) => Number(point.final || 0)), Number(currentPrice?.final || 0), 1);
  return `
    <section class="detail-block">
      <div class="block-title-row">
        <h3>价格波动</h3>
        <span>${escapeHtml(sourceLabel)}</span>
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
    <section class="detail-block">
      <h3>全球热门成就</h3>
      <div class="bar-list">
        ${items.map((item) => `
          <div class="bar-item">
            <div class="bar-top">
              <span>${escapeHtml(item.name)}</span>
              <strong>${Number(item.percent || 0).toFixed(1)}%</strong>
            </div>
            <div class="bar-track"><div class="bar-fill" style="width: ${Math.min(Number(item.percent || 0), 100)}%"></div></div>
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
    <section class="detail-block">
      <h3>最近新闻</h3>
      <div class="news-list">
        ${items.map((item) => `
          <a class="news-link" href="${escapeAttr(item.url)}" target="_blank" rel="noreferrer">
            <strong>${escapeHtml(item.title)}</strong>
            <span>${formatDate(item.date)} · ${escapeHtml(item.contents || '')}</span>
          </a>
        `).join('')}
      </div>
    </section>
  `;
}

async function loadFeatured() {
  elements.dealGrid.innerHTML = skeletonCards(8);
  elements.dealTabs.innerHTML = '';

  try {
    const data = await api('featured', localeParams());
    state.dealGroups = data.groups || [];
    state.activeDealGroup = 0;
    renderDealTabs();
    renderDeals();
  } catch (error) {
    elements.dealGrid.innerHTML = `<div class="empty-inline">${escapeHtml(error.message)}</div>`;
  }
}

function renderDealTabs() {
  elements.dealTabs.innerHTML = state.dealGroups.map((group, index) => `
    <button class="deal-tab${index === state.activeDealGroup ? ' is-active' : ''}" type="button" data-index="${index}">
      ${escapeHtml(group.title)}
    </button>
  `).join('');

  elements.dealTabs.querySelectorAll('[data-index]').forEach((button) => {
    button.addEventListener('click', () => {
      state.activeDealGroup = Number(button.dataset.index);
      renderDealTabs();
      renderDeals();
    });
  });
}

function renderDeals() {
  const group = state.dealGroups[state.activeDealGroup];
  if (!group) {
    elements.dealGrid.innerHTML = '<div class="empty-inline">暂时没有列表数据。</div>';
    return;
  }

  elements.dealGrid.innerHTML = group.items.map((item) => `
    <article class="deal-card">
      <button class="deal-cover-button" type="button" data-app-id="${item.id}" title="查看详情">
        <img src="${escapeAttr(item.image || fallbackImage(item.id))}" alt="${escapeAttr(item.name)}" loading="lazy">
      </button>
      <div class="deal-card-body">
        <strong>${escapeHtml(item.name)}</strong>
        <div class="meta-row">${pricePill(item.price)}${platformPills(item.platforms)}</div>
      </div>
    </article>
  `).join('');

  elements.dealGrid.querySelectorAll('[data-app-id]').forEach((button) => {
    button.addEventListener('click', () => {
      selectApp(button.dataset.appId);
      document.querySelector('#app-tool').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
}

function localeParams() {
  return {
    cc: elements.country.value,
    lang: elements.language.value
  };
}

async function api(action, params = {}) {
  const searchParams = new URLSearchParams({ action, ...params });
  const response = await fetch(`/api.php?${searchParams.toString()}`, {
    headers: { Accept: 'application/json' }
  });
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || '请求失败。');
  }

  return data;
}

function pricePill(price, isFree = false) {
  if (isFree || price?.final === 0) {
    return '<span class="pill free">免费</span>';
  }

  if (!price || price.final === null || price.final === undefined) {
    return '<span class="pill">暂无价格</span>';
  }

  const discount = Number(price.discountPercent || 0);
  const discountPill = discount > 0 ? `<span class="pill discount">-${discount}%</span>` : '';
  return `${discountPill}<span class="pill">${formatPrice(price.final, price.currency)}</span>`;
}

function platformPills(platforms = {}) {
  const labels = [
    ['windows', 'Win'],
    ['mac', 'Mac'],
    ['linux', 'Linux']
  ];

  return labels
    .filter(([key]) => platforms[key])
    .map(([, label]) => `<span class="pill">${label}</span>`)
    .join('');
}

function formatLowest(history) {
  const lowest = history?.lowest;
  if (!lowest) {
    return '暂无';
  }

  return `${formatPrice(lowest.final, lowest.currency)} · ${formatShortDate(lowest.time)}`;
}

function formatPrice(value, currency = 'CNY') {
  const safeCurrency = currency || 'CNY';
  return new Intl.NumberFormat('zh-CN', {
    style: 'currency',
    currency: safeCurrency,
    maximumFractionDigits: 2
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

function skeletonRows(count) {
  return Array.from({ length: count }, () => `
    <article class="result-card">
      <div class="skeleton image"></div>
      <div class="result-body">
        <div class="skeleton line wide"></div>
        <div class="skeleton line"></div>
      </div>
      <div class="skeleton button"></div>
    </article>
  `).join('');
}

function skeletonCards(count) {
  return Array.from({ length: count }, () => `
    <div class="deal-card">
      <div class="skeleton image"></div>
      <div class="deal-card-body">
        <div class="skeleton line wide"></div>
        <div class="skeleton line"></div>
      </div>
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

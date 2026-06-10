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
  steamIdForm: document.querySelector('#steamIdForm'),
  steamIdInput: document.querySelector('#steamIdInput'),
  steamIdResult: document.querySelector('#steamIdResult'),
  apiKeyBadge: document.querySelector('#apiKeyBadge'),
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

  elements.steamIdForm.addEventListener('submit', (event) => {
    event.preventDefault();
    resolveSteamId();
  });

  elements.refreshDeals.addEventListener('click', loadFeatured);
}

async function loadConfig() {
  try {
    state.config = await api('/api/config');
    elements.apiKeyBadge.textContent = state.config.hasSteamApiKey ? '已启用 API Key' : '未配置 API Key';
  } catch {
    elements.apiKeyBadge.textContent = '配置读取失败';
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
    const data = await api(`/api/search?q=${encodeURIComponent(query)}&${localeQuery()}`);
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
      <img src="${escapeAttr(item.image || fallbackImage(item.id))}" alt="${escapeAttr(item.name)}" loading="lazy">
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
  elements.detailPanel.innerHTML = '<div class="empty-state"><strong>正在加载详情</strong><span>正在聚合价格、在线人数、新闻和评价。</span></div>';

  try {
    const data = await api(`/api/app/${appId}?${localeQuery()}`);
    renderAppDetail(data);
  } catch (error) {
    elements.detailPanel.innerHTML = `<div class="empty-state"><strong>详情读取失败</strong><span>${escapeHtml(error.message)}</span></div>`;
  }
}

function renderAppDetail(data) {
  const app = data.app;
  if (!app) {
    elements.detailPanel.innerHTML = '<div class="empty-state"><strong>没有可用详情</strong><span>Steam 商店暂时没有返回这个 AppID 的详情。</span></div>';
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
        <div class="metric-grid">
          <div class="metric"><span>当前在线</span><strong>${formatNumber(data.players?.current || 0)}</strong></div>
          <div class="metric"><span>总体评价</span><strong>${escapeHtml(data.reviews?.description || '暂无')}</strong></div>
          <div class="metric"><span>发行日期</span><strong>${escapeHtml(app.releaseDate || '未知')}</strong></div>
        </div>
        ${renderAchievements(data.achievements || [])}
        ${renderNews(data.news || [])}
      </div>
    </article>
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
              <strong>${item.percent.toFixed(1)}%</strong>
            </div>
            <div class="bar-track"><div class="bar-fill" style="width: ${Math.min(item.percent, 100)}%"></div></div>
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

async function resolveSteamId() {
  const input = elements.steamIdInput.value.trim();
  if (!input) {
    elements.steamIdResult.innerHTML = '<div class="id-item"><span>提示</span><code>请输入需要解析的 SteamID。</code></div>';
    return;
  }

  elements.steamIdResult.innerHTML = '<div class="id-item"><span>状态</span><code>正在解析...</code></div>';

  try {
    const data = await api(`/api/steamid/resolve?input=${encodeURIComponent(input)}`);
    renderSteamId(data);
  } catch (error) {
    elements.steamIdResult.innerHTML = `<div class="id-item"><span>错误</span><code>${escapeHtml(error.message)}</code></div>`;
  }
}

function renderSteamId(data) {
  if (!data.resolved) {
    elements.steamIdResult.innerHTML = `<div class="id-item"><span>结果</span><code>${escapeHtml(data.message || '解析失败')}</code></div>`;
    return;
  }

  const rows = [
    ['SteamID64', data.steamId64],
    ['Account ID', data.accountId],
    ['Steam2', data.steam2],
    ['Steam3', data.steam3],
    ['个人主页', `<a href="${escapeAttr(data.profileUrl)}" target="_blank" rel="noreferrer">${escapeHtml(data.profileUrl)}</a>`],
    ['Steam 协议', data.steamUrl]
  ];

  if (data.profile?.personaName) {
    rows.unshift(['昵称', data.profile.personaName]);
  }

  elements.steamIdResult.innerHTML = rows.map(([label, value]) => `
    <div class="id-item">
      <span>${escapeHtml(label)}</span>
      <code>${String(value).startsWith('<a') ? value : escapeHtml(value)}</code>
    </div>
  `).join('');
}

async function loadFeatured() {
  elements.dealGrid.innerHTML = skeletonCards(8);
  elements.dealTabs.innerHTML = '';

  try {
    const data = await api(`/api/featured?${localeQuery()}`);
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
    <a class="deal-card" href="${escapeAttr(item.storeUrl)}" target="_blank" rel="noreferrer">
      <img src="${escapeAttr(item.image || fallbackImage(item.id))}" alt="${escapeAttr(item.name)}" loading="lazy">
      <div class="deal-card-body">
        <strong>${escapeHtml(item.name)}</strong>
        <div class="meta-row">${pricePill(item.price)}${platformPills(item.platforms)}</div>
      </div>
    </a>
  `).join('');
}

function localeQuery() {
  return `cc=${encodeURIComponent(elements.country.value)}&lang=${encodeURIComponent(elements.language.value)}`;
}

async function api(path) {
  const response = await fetch(path, { headers: { Accept: 'application/json' } });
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

function formatPrice(value, currency = 'CNY') {
  return new Intl.NumberFormat('zh-CN', {
    style: 'currency',
    currency,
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
  return `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appId}/header.jpg`;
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

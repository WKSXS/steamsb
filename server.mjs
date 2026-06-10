import { createServer, request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { readFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const publicDir = resolve(__dirname, 'public');
const steamIdBase = 76561197960265728n;
const defaultPort = 3000;
const defaultHost = '0.0.0.0';
const requestTimeoutMs = 10000;
const maxCacheEntries = 250;

loadEnv();

const port = Number(process.env.PORT || defaultPort);
const host = process.env.HOST || defaultHost;
const cacheTtlMs = Number(process.env.CACHE_TTL_MS || 300000);
const steamApiKey = process.env.STEAM_WEB_API_KEY || process.env.STEAM_API_KEY || '';
const siteOrigin = process.env.SITE_ORIGIN || `http://localhost:${port}`;
const cache = new Map();

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.ico': 'image/x-icon'
};

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', siteOrigin);

    if (req.method !== 'GET') {
      sendJson(res, 405, { error: 'Method not allowed' });
      return;
    }

    if (url.pathname.startsWith('/api/')) {
      await handleApi(url, res);
      return;
    }

    await serveStatic(url.pathname, res);
  } catch (error) {
    console.error(error);
    sendJson(res, 500, { error: '服务暂时不可用，请稍后重试。' });
  }
});

server.listen(port, host, () => {
  console.log(`SteamSB is running at http://${host}:${port}`);
});

async function handleApi(url, res) {
  if (url.pathname === '/api/health') {
    sendJson(res, 200, { ok: true, hasSteamApiKey: Boolean(steamApiKey) });
    return;
  }

  if (url.pathname === '/api/config') {
    sendJson(res, 200, {
      hasSteamApiKey: Boolean(steamApiKey),
      defaultCountry: 'CN',
      defaultLanguage: 'schinese'
    });
    return;
  }

  if (url.pathname === '/api/featured') {
    const country = normalizeCountry(url.searchParams.get('cc'));
    const language = normalizeLanguage(url.searchParams.get('lang'));
    const data = await getFeatured(country, language);
    sendJson(res, 200, data);
    return;
  }

  if (url.pathname === '/api/search') {
    const query = normalizeText(url.searchParams.get('q'), 80);
    if (!query) {
      sendJson(res, 400, { error: '请输入游戏名或 AppID。' });
      return;
    }

    const country = normalizeCountry(url.searchParams.get('cc'));
    const language = normalizeLanguage(url.searchParams.get('lang'));
    const data = await searchStore(query, country, language);
    sendJson(res, 200, data);
    return;
  }

  const appMatch = url.pathname.match(/^\/api\/app\/(\d{1,10})$/);
  if (appMatch) {
    const appId = appMatch[1];
    const country = normalizeCountry(url.searchParams.get('cc'));
    const language = normalizeLanguage(url.searchParams.get('lang'));
    const data = await getAppBundle(appId, country, language);
    sendJson(res, 200, data);
    return;
  }

  if (url.pathname === '/api/steamid/resolve') {
    const input = normalizeText(url.searchParams.get('input'), 140);
    if (!input) {
      sendJson(res, 400, { error: '请输入 SteamID、个人主页链接或自定义 ID。' });
      return;
    }

    const data = await resolveSteamIdentity(input);
    sendJson(res, 200, data);
    return;
  }

  sendJson(res, 404, { error: '接口不存在。' });
}

async function getFeatured(country, language) {
  let payload = null;

  try {
    payload = await cachedJson(
      `featured:${country}:${language}`,
      `https://store.steampowered.com/api/featuredcategories?cc=${country}&l=${language}`,
      cacheTtlMs
    );
  } catch {
    return {
      updatedAt: new Date().toISOString(),
      country,
      language,
      warning: 'Steam 商店列表暂时不可用，已展示常用 AppID 入口。',
      groups: fallbackFeaturedGroups()
    };
  }

  const sections = ['specials', 'top_sellers', 'new_releases', 'coming_soon'];
  const groups = sections
    .map((key) => ({
      key,
      title: sectionTitle(key),
      items: normalizeStoreItems(payload?.[key]?.items || []).slice(0, 12)
    }))
    .filter((group) => group.items.length > 0);

  return {
    updatedAt: new Date().toISOString(),
    country,
    language,
    groups
  };
}

async function searchStore(query, country, language) {
  if (/^\d{1,10}$/.test(query)) {
    const bundle = await getAppBundle(query, country, language);
    return {
      query,
      country,
      language,
      total: bundle.app ? 1 : 0,
      items: bundle.app ? [bundle.app] : []
    };
  }

  const params = new URLSearchParams({
    term: query,
    cc: country,
    l: language
  });

  let payload = null;

  try {
    payload = await cachedJson(
      `search:${country}:${language}:${query.toLowerCase()}`,
      `https://store.steampowered.com/api/storesearch/?${params.toString()}`,
      cacheTtlMs
    );
  } catch {
    return {
      query,
      country,
      language,
      warning: 'Steam 商店搜索暂时不可用，请稍后重试或直接输入 AppID。',
      total: 0,
      items: []
    };
  }

  return {
    query,
    country,
    language,
    total: Number(payload?.total || 0),
    items: normalizeStoreItems(payload?.items || []).slice(0, 20)
  };
}

async function getAppBundle(appId, country, language) {
  const [detailsResult, playersResult, achievementsResult, newsResult, reviewsResult] = await Promise.allSettled([
    getAppDetails(appId, country, language),
    getCurrentPlayers(appId),
    getAchievements(appId),
    getNews(appId),
    getReviewSummary(appId)
  ]);

  const details = valueOrNull(detailsResult);
  const app = details ? normalizeAppDetails(appId, details) : null;

  return {
    app,
    players: valueOrNull(playersResult),
    achievements: valueOrDefault(achievementsResult, []),
    news: valueOrDefault(newsResult, []),
    reviews: valueOrNull(reviewsResult)
  };
}

async function getAppDetails(appId, country, language) {
  const params = new URLSearchParams({
    appids: appId,
    cc: country,
    l: language
  });

  const payload = await cachedJson(
    `app:${appId}:${country}:${language}`,
    `https://store.steampowered.com/api/appdetails?${params.toString()}`,
    cacheTtlMs
  );

  const entry = payload?.[appId];
  if (!entry?.success) {
    return null;
  }

  return entry.data;
}

async function getCurrentPlayers(appId) {
  const payload = await cachedJson(
    `players:${appId}`,
    `http://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=${appId}`,
    60000
  );

  return {
    current: Number(payload?.response?.player_count || 0),
    result: payload?.response?.result || 0
  };
}

async function getAchievements(appId) {
  const payload = await cachedJson(
    `achievements:${appId}`,
    `http://api.steampowered.com/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v0002/?gameid=${appId}&format=json`,
    cacheTtlMs
  );

  return (payload?.achievementpercentages?.achievements || [])
    .map((item) => ({
      name: item.name,
      percent: Number(item.percent || 0)
    }))
    .sort((a, b) => b.percent - a.percent)
    .slice(0, 8);
}

async function getNews(appId) {
  const params = new URLSearchParams({
    appid: appId,
    count: '4',
    maxlength: '220',
    format: 'json'
  });

  const payload = await cachedJson(
    `news:${appId}`,
    `http://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?${params.toString()}`,
    cacheTtlMs
  );

  return (payload?.appnews?.newsitems || []).map((item) => ({
    gid: item.gid,
    title: item.title,
    url: item.url,
    date: item.date ? new Date(item.date * 1000).toISOString() : null,
    contents: stripHtml(item.contents || '')
  }));
}

async function getReviewSummary(appId) {
  const params = new URLSearchParams({
    json: '1',
    language: 'all',
    purchase_type: 'all',
    num_per_page: '0'
  });

  const payload = await cachedJson(
    `reviews:${appId}`,
    `https://store.steampowered.com/appreviews/${appId}?${params.toString()}`,
    cacheTtlMs
  );

  const summary = payload?.query_summary;
  if (!summary) {
    return null;
  }

  return {
    total: Number(summary.total_reviews || 0),
    positive: Number(summary.total_positive || 0),
    negative: Number(summary.total_negative || 0),
    score: Number(summary.review_score || 0),
    description: summary.review_score_desc || ''
  };
}

async function resolveSteamIdentity(input) {
  const parsed = parseSteamIdentity(input);
  let steamId64 = parsed.steamId64;
  let profile = null;
  let vanity = parsed.vanity;
  let needsApiKey = false;

  if (!steamId64 && vanity) {
    if (!steamApiKey) {
      needsApiKey = true;
    } else {
      steamId64 = await resolveVanity(vanity);
    }
  }

  if (steamId64 && steamApiKey) {
    profile = await getPlayerSummary(steamId64);
  }

  if (!steamId64) {
    return {
      input,
      vanity,
      needsApiKey,
      resolved: false,
      message: needsApiKey ? '解析自定义 ID 需要在 .env 中配置 STEAM_WEB_API_KEY。' : '没有识别到有效 SteamID。'
    };
  }

  const ids = buildSteamIds(steamId64);
  return {
    input,
    vanity,
    needsApiKey,
    resolved: true,
    ...ids,
    profile
  };
}

function parseSteamIdentity(rawInput) {
  const input = rawInput.trim();
  const profileMatch = input.match(/steamcommunity\.com\/profiles\/(\d{17})/i);
  if (profileMatch) {
    return { steamId64: profileMatch[1], vanity: null };
  }

  const vanityMatch = input.match(/steamcommunity\.com\/id\/([^/?#\s]+)/i);
  if (vanityMatch) {
    return { steamId64: null, vanity: decodeURIComponent(vanityMatch[1]) };
  }

  const steam3Match = input.match(/^\[U:1:(\d+)]$/i);
  if (steam3Match) {
    const accountId = BigInt(steam3Match[1]);
    return { steamId64: (steamIdBase + accountId).toString(), vanity: null };
  }

  const steam2Match = input.match(/^STEAM_[0-5]:([01]):(\d+)$/i);
  if (steam2Match) {
    const accountId = BigInt(steam2Match[2]) * 2n + BigInt(steam2Match[1]);
    return { steamId64: (steamIdBase + accountId).toString(), vanity: null };
  }

  if (/^\d{17}$/.test(input)) {
    return { steamId64: input, vanity: null };
  }

  return { steamId64: null, vanity: input.replace(/^@/, '') };
}

function buildSteamIds(steamId64) {
  const id = BigInt(steamId64);
  const accountId = id - steamIdBase;
  const y = accountId / 2n;
  const x = accountId % 2n;

  return {
    steamId64,
    accountId: accountId.toString(),
    steam2: `STEAM_0:${x.toString()}:${y.toString()}`,
    steam3: `[U:1:${accountId.toString()}]`,
    profileUrl: `https://steamcommunity.com/profiles/${steamId64}`,
    steamUrl: `steam://url/SteamIDPage/${steamId64}`
  };
}

async function resolveVanity(vanity) {
  const params = new URLSearchParams({
    key: steamApiKey,
    vanityurl: vanity
  });

  const payload = await cachedJson(
    `vanity:${vanity.toLowerCase()}`,
    `https://api.steampowered.com/ISteamUser/ResolveVanityURL/v1/?${params.toString()}`,
    cacheTtlMs
  );

  return payload?.response?.success === 1 ? payload.response.steamid : null;
}

async function getPlayerSummary(steamId64) {
  const params = new URLSearchParams({
    key: steamApiKey,
    steamids: steamId64
  });

  const payload = await cachedJson(
    `profile:${steamId64}`,
    `https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/?${params.toString()}`,
    60000
  );

  const player = payload?.response?.players?.[0];
  if (!player) {
    return null;
  }

  return {
    personaName: player.personaname,
    avatar: player.avatarfull || player.avatarmedium || player.avatar,
    profileUrl: player.profileurl,
    countryCode: player.loccountrycode || '',
    stateCode: player.locstatecode || '',
    lastLogoff: player.lastlogoff ? new Date(player.lastlogoff * 1000).toISOString() : null,
    visibilityState: player.communityvisibilitystate,
    personaState: player.personastate
  };
}

function normalizeAppDetails(appId, details) {
  const price = details.price_overview
    ? {
        currency: details.price_overview.currency,
        initial: details.price_overview.initial,
        final: details.price_overview.final,
        discountPercent: details.price_overview.discount_percent
      }
    : null;

  return {
    id: Number(appId),
    type: 'app',
    name: details.name,
    shortDescription: stripHtml(details.short_description || ''),
    image: details.header_image || `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appId}/header.jpg`,
    capsule: `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appId}/capsule_616x353.jpg`,
    price,
    isFree: Boolean(details.is_free),
    platforms: details.platforms || {},
    genres: (details.genres || []).map((genre) => genre.description).slice(0, 5),
    categories: (details.categories || []).map((category) => category.description).slice(0, 6),
    developers: details.developers || [],
    publishers: details.publishers || [],
    releaseDate: details.release_date?.date || '',
    metacritic: details.metacritic?.score || null,
    storeUrl: `https://store.steampowered.com/app/${appId}`
  };
}

function normalizeStoreItems(items) {
  const seen = new Set();
  return items
    .map((item) => normalizeStoreItem(item))
    .filter((item) => {
      if (!item?.id || seen.has(item.id)) {
        return false;
      }
      seen.add(item.id);
      return true;
    });
}

function fallbackFeaturedGroups() {
  const items = [
    fallbackStoreItem(730, 'Counter-Strike 2', true),
    fallbackStoreItem(570, 'Dota 2', true),
    fallbackStoreItem(1172470, 'Apex Legends', true),
    fallbackStoreItem(578080, 'PUBG: BATTLEGROUNDS', true),
    fallbackStoreItem(620, 'Portal 2', false),
    fallbackStoreItem(1245620, 'ELDEN RING', false),
    fallbackStoreItem(1091500, 'Cyberpunk 2077', false),
    fallbackStoreItem(2358720, '黑神话：悟空', false)
  ];

  return [
    {
      key: 'fallback',
      title: '常用 AppID',
      items
    }
  ];
}

function fallbackStoreItem(id, name, isFree) {
  return {
    id,
    type: 'app',
    name,
    image: `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/capsule_616x353.jpg`,
    price: isFree
      ? {
          currency: 'CNY',
          initial: 0,
          final: 0,
          discountPercent: 0
        }
      : null,
    metacritic: '',
    platforms: {},
    controllerSupport: '',
    storeUrl: `https://store.steampowered.com/app/${id}`
  };
}

function normalizeStoreItem(item) {
  const price = item.price
    ? item.price
    : {
        currency: item.currency,
        initial: item.original_price,
        final: item.final_price,
        discountPercent: item.discount_percent
      };

  const finalPrice = price?.final ?? item.final_price ?? null;
  const initialPrice = price?.initial ?? item.original_price ?? null;
  const discountPercent = price?.discountPercent ?? item.discount_percent ?? discountFromPrice(initialPrice, finalPrice);

  return {
    id: Number(item.id),
    type: item.type === 1 || item.type === 'sub' ? 'sub' : 'app',
    name: item.name,
    image: item.large_capsule_image || item.header_image || item.tiny_image,
    price: finalPrice === null || finalPrice === undefined
      ? null
      : {
          currency: price?.currency || item.currency || 'CNY',
          initial: initialPrice,
          final: finalPrice,
          discountPercent: Number(discountPercent || 0)
        },
    metacritic: item.metascore || item.metacritic || '',
    platforms: item.platforms || {
      windows: Boolean(item.windows_available),
      mac: Boolean(item.mac_available),
      linux: Boolean(item.linux_available)
    },
    controllerSupport: item.controller_support || '',
    storeUrl: item.type === 1 || item.type === 'sub'
      ? `https://store.steampowered.com/sub/${item.id}`
      : `https://store.steampowered.com/app/${item.id}`
  };
}

function discountFromPrice(initialPrice, finalPrice) {
  if (!initialPrice || !finalPrice || initialPrice <= finalPrice) {
    return 0;
  }

  return Math.round((1 - finalPrice / initialPrice) * 100);
}

async function cachedJson(key, url, ttlMs) {
  const now = Date.now();
  const cached = cache.get(key);

  if (cached && cached.expiresAt > now) {
    return cached.value;
  }

  const value = await fetchJson(url);
  cache.set(key, {
    value,
    expiresAt: now + ttlMs
  });

  if (cache.size > maxCacheEntries) {
    const firstKey = cache.keys().next().value;
    cache.delete(firstKey);
  }

  return value;
}

async function fetchJson(url) {
  let lastError = null;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const body = await requestText(url);
      return JSON.parse(body);
    } catch (error) {
      lastError = error;
      await delay(250 * (attempt + 1));
    }
  }

  throw lastError;
}

function requestText(url, redirectCount = 0) {
  return new Promise((resolvePromise, reject) => {
    const target = new URL(url);
    const client = target.protocol === 'https:' ? httpsRequest : httpRequest;
    const request = client(
      {
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port,
        path: `${target.pathname}${target.search}`,
        method: 'GET',
        family: 4,
        timeout: requestTimeoutMs,
        headers: {
          'Accept': 'application/json',
          'Accept-Encoding': 'identity',
          'User-Agent': 'SteamSB/1.0 (+https://steamsb.com)'
        }
      },
      (response) => {
        const statusCode = response.statusCode || 0;

        if ([301, 302, 303, 307, 308].includes(statusCode) && response.headers.location) {
          response.resume();
          if (redirectCount >= 3) {
            reject(new Error('Steam upstream redirected too many times'));
            return;
          }

          resolvePromise(requestText(new URL(response.headers.location, target).toString(), redirectCount + 1));
          return;
        }

        const chunks = [];
        response.on('data', (chunk) => chunks.push(chunk));
        response.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8');
          if (statusCode < 200 || statusCode >= 300) {
            reject(new Error(`Steam upstream failed: ${statusCode}`));
            return;
          }

          resolvePromise(body);
        });
      }
    );

    request.on('timeout', () => {
      request.destroy(new Error('Steam upstream timeout'));
    });
    request.on('error', reject);
    request.end();
  });
}

function delay(ms) {
  return new Promise((resolveDelay) => {
    setTimeout(resolveDelay, ms);
  });
}

async function serveStatic(pathname, res) {
  const cleanPath = pathname === '/' ? '/index.html' : pathname;
  const requestedPath = normalize(cleanPath).replace(/^(\.\.[/\\])+/, '');
  const filePath = resolve(join(publicDir, requestedPath));

  if (!filePath.startsWith(publicDir)) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }

  try {
    const content = await readFile(filePath);
    const ext = extname(filePath);
    res.writeHead(200, {
      'Content-Type': mimeTypes[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=3600'
    });
    res.end(content);
  } catch {
    const index = await readFile(join(publicDir, 'index.html'));
    res.writeHead(200, {
      'Content-Type': mimeTypes['.html'],
      'Cache-Control': 'no-store'
    });
    res.end(index);
  }
}

function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(data));
}

function loadEnv() {
  const envPath = resolve(__dirname, '.env');
  if (!existsSync(envPath)) {
    return;
  }

  const lines = readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const separator = trimmed.indexOf('=');
    if (separator === -1) {
      continue;
    }

    const key = trimmed.slice(0, separator).trim();
    const value = trimmed.slice(separator + 1).trim().replace(/^["']|["']$/g, '');
    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

function normalizeCountry(value) {
  const country = (value || 'CN').trim().toUpperCase();
  return /^[A-Z]{2}$/.test(country) ? country : 'CN';
}

function normalizeLanguage(value) {
  const language = (value || 'schinese').trim().toLowerCase();
  return /^[a-z_]{2,20}$/.test(language) ? language : 'schinese';
}

function normalizeText(value, maxLength) {
  return (value || '').trim().slice(0, maxLength);
}

function stripHtml(value) {
  return value
    .replace(/<[^>]*>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function sectionTitle(key) {
  const titles = {
    specials: '正在打折',
    top_sellers: '热销游戏',
    new_releases: '新品上架',
    coming_soon: '即将推出'
  };
  return titles[key] || key;
}

function valueOrNull(result) {
  return result.status === 'fulfilled' ? result.value : null;
}

function valueOrDefault(result, fallback) {
  return result.status === 'fulfilled' ? result.value : fallback;
}

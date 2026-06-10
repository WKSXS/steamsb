<?php

declare(strict_types=1);

ini_set('display_errors', '0');

load_env(__DIR__ . '/.env');

$action = param('action', '');

try {
    if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
        json_response(405, ['error' => 'Method not allowed']);
    }

    switch ($action) {
        case 'config':
            json_response(200, [
                'ok' => true,
                'hasItadKey' => env_value('ITAD_API_KEY') !== '',
                'defaultCountry' => 'CN',
                'defaultLanguage' => 'schinese',
            ]);
            break;

        case 'health':
            json_response(200, get_health(false));
            break;

        case 'diagnose':
            json_response(200, get_health(true));
            break;

        case 'featured':
            json_response(200, get_featured());
            break;

        case 'search':
            json_response(200, search_store());
            break;

        case 'app':
            json_response(200, get_app_bundle());
            break;

        case 'image':
            proxy_image();
            break;

        default:
            json_response(404, ['error' => '接口不存在']);
    }
} catch (Throwable $error) {
    $payload = ['error' => '服务暂时不可用，请稍后重试'];
    if (env_value('DEBUG') === '1') {
        $payload['detail'] = $error->getMessage();
    }
    json_response(500, $payload);
}

function get_health(bool $withUpstream): array
{
    $dataDir = __DIR__ . '/data/price-history';
    ensure_directory($dataDir);

    $payload = [
        'ok' => true,
        'phpVersion' => PHP_VERSION,
        'curlLoaded' => function_exists('curl_init'),
        'dataDir' => $dataDir,
        'dataWritable' => is_writable($dataDir),
        'hasItadKey' => env_value('ITAD_API_KEY') !== '',
        'debug' => env_value('DEBUG') === '1',
    ];

    if ($withUpstream) {
        $payload['upstream'] = [
            'steamStoreSearch' => http_probe('https://store.steampowered.com/api/storesearch/?term=portal&cc=CN&l=schinese'),
            'steamAppDetails' => http_probe('https://store.steampowered.com/api/appdetails?appids=730&cc=CN&l=schinese'),
            'steamWebApiPlayers' => http_probe('http://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=730'),
        ];
    }

    return $payload;
}

function get_featured(): array
{
    $country = normalize_country(param('cc', 'CN'));
    $language = normalize_language(param('lang', 'schinese'));
    $url = 'https://store.steampowered.com/api/featuredcategories?cc=' . rawurlencode($country) . '&l=' . rawurlencode($language);

    try {
        $payload = http_json($url);
    } catch (Throwable $error) {
        return [
            'updatedAt' => gmdate('c'),
            'country' => $country,
            'language' => $language,
            'warning' => 'Steam 商店列表暂时不可用，已展示常用 AppID 入口。',
            'groups' => fallback_featured_groups(),
        ];
    }

    $sections = ['specials', 'top_sellers', 'new_releases', 'coming_soon'];
    $groups = [];

    foreach ($sections as $key) {
        $items = $payload[$key]['items'] ?? [];
        $normalized = array_slice(normalize_store_items($items), 0, 12);

        if (count($normalized) > 0) {
            $groups[] = [
                'key' => $key,
                'title' => section_title($key),
                'items' => $normalized,
            ];
        }
    }

    return [
        'updatedAt' => gmdate('c'),
        'country' => $country,
        'language' => $language,
        'groups' => $groups,
    ];
}

function search_store(): array
{
    $query = trim(substr(param('q', ''), 0, 80));
    $country = normalize_country(param('cc', 'CN'));
    $language = normalize_language(param('lang', 'schinese'));

    if ($query === '') {
        json_response(400, ['error' => '请输入游戏名或 AppID']);
    }

    if (preg_match('/^\d{1,10}$/', $query) === 1) {
        $bundle = get_app_bundle((int) $query, $country, $language, false);
        return [
            'query' => $query,
            'country' => $country,
            'language' => $language,
            'total' => $bundle['app'] === null ? 0 : 1,
            'items' => $bundle['app'] === null ? [] : [$bundle['app']],
        ];
    }

    $params = http_build_query([
        'term' => $query,
        'cc' => $country,
        'l' => $language,
    ]);

    try {
        $payload = http_json('https://store.steampowered.com/api/storesearch/?' . $params);
    } catch (Throwable $error) {
        return [
            'query' => $query,
            'country' => $country,
            'language' => $language,
            'warning' => 'Steam 商店搜索暂时不可用，请稍后重试或直接输入 AppID。',
            'total' => 0,
            'items' => [],
        ];
    }

    return [
        'query' => $query,
        'country' => $country,
        'language' => $language,
        'total' => (int) ($payload['total'] ?? 0),
        'items' => array_slice(normalize_store_items($payload['items'] ?? []), 0, 20),
    ];
}

function get_app_bundle(?int $directAppId = null, ?string $directCountry = null, ?string $directLanguage = null, bool $trackPrice = true): array
{
    $appId = $directAppId ?? (int) param('id', '0');
    $country = $directCountry ?? normalize_country(param('cc', 'CN'));
    $language = $directLanguage ?? normalize_language(param('lang', 'schinese'));

    if ($appId <= 0) {
        json_response(400, ['error' => '请输入有效 AppID']);
    }

    $warning = null;
    try {
        $details = get_app_details($appId, $country, $language);
    } catch (Throwable $error) {
        $details = null;
        $warning = env_value('DEBUG') === '1'
            ? 'Steam 商店详情请求失败：' . $error->getMessage()
            : 'Steam 商店详情请求失败，请检查服务器到 Steam 的网络连通性。';
    }

    $app = $details === null ? null : normalize_app_details($appId, $details);
    $priceHistory = $app === null ? empty_price_history() : build_price_history($app, $country, $trackPrice);

    return [
        'warning' => $warning,
        'app' => $app,
        'players' => safe_call(function () use ($appId) {
            return get_current_players($appId);
        }, null),
        'reviews' => safe_call(function () use ($appId) {
            return get_review_summary($appId);
        }, null),
        'achievements' => safe_call(function () use ($appId) {
            return get_achievements($appId);
        }, []),
        'news' => safe_call(function () use ($appId) {
            return get_news($appId);
        }, []),
        'priceHistory' => $priceHistory,
    ];
}

function get_app_details(int $appId, string $country, string $language): ?array
{
    $params = http_build_query([
        'appids' => (string) $appId,
        'cc' => $country,
        'l' => $language,
    ]);
    $payload = http_json('https://store.steampowered.com/api/appdetails?' . $params);
    $entry = $payload[(string) $appId] ?? null;

    if (!is_array($entry) || empty($entry['success'])) {
        return null;
    }

    return $entry['data'] ?? null;
}

function get_current_players(int $appId): array
{
    $payload = http_json('http://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=' . $appId);

    return [
        'current' => (int) ($payload['response']['player_count'] ?? 0),
        'result' => (int) ($payload['response']['result'] ?? 0),
    ];
}

function get_review_summary(int $appId): ?array
{
    $params = http_build_query([
        'json' => '1',
        'language' => 'all',
        'purchase_type' => 'all',
        'num_per_page' => '0',
    ]);
    $payload = http_json('https://store.steampowered.com/appreviews/' . $appId . '?' . $params);
    $summary = $payload['query_summary'] ?? null;

    if (!is_array($summary)) {
        return null;
    }

    return [
        'total' => (int) ($summary['total_reviews'] ?? 0),
        'positive' => (int) ($summary['total_positive'] ?? 0),
        'negative' => (int) ($summary['total_negative'] ?? 0),
        'score' => (int) ($summary['review_score'] ?? 0),
        'description' => (string) ($summary['review_score_desc'] ?? ''),
    ];
}

function get_achievements(int $appId): array
{
    $url = 'http://api.steampowered.com/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v0002/?gameid=' . $appId . '&format=json';
    $payload = http_json($url);
    $items = $payload['achievementpercentages']['achievements'] ?? [];
    $result = [];

    foreach ($items as $item) {
        $result[] = [
            'name' => (string) ($item['name'] ?? ''),
            'percent' => (float) ($item['percent'] ?? 0),
        ];
    }

    usort($result, function ($a, $b) {
        return $b['percent'] <=> $a['percent'];
    });
    return array_slice($result, 0, 8);
}

function get_news(int $appId): array
{
    $params = http_build_query([
        'appid' => (string) $appId,
        'count' => '4',
        'maxlength' => '220',
        'format' => 'json',
    ]);
    $payload = http_json('http://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?' . $params);
    $items = $payload['appnews']['newsitems'] ?? [];
    $result = [];

    foreach ($items as $item) {
        $result[] = [
            'gid' => (string) ($item['gid'] ?? ''),
            'title' => (string) ($item['title'] ?? ''),
            'url' => (string) ($item['url'] ?? ''),
            'date' => empty($item['date']) ? null : gmdate('c', (int) $item['date']),
            'contents' => strip_html_text((string) ($item['contents'] ?? '')),
        ];
    }

    return $result;
}

function build_price_history(array $app, string $country, bool $trackPrice): array
{
    $local = local_price_history($app, $trackPrice);
    $external = safe_call(function () use ($app, $country) {
        return itad_price_history((int) $app['id'], $country);
    }, null);

    if (is_array($external) && isset($external['lowest'])) {
        return [
            'source' => 'itad',
            'label' => 'IsThereAnyDeal 历史价格',
            'lowest' => $external['lowest'],
            'points' => count($external['points']) > 0 ? $external['points'] : $local['points'],
            'local' => $local,
        ];
    }

    $local['source'] = 'local';
    $local['label'] = '本站记录价格';
    return $local;
}

function local_price_history(array $app, bool $trackPrice): array
{
    $price = $app['price'] ?? null;

    if (!is_array($price) || !isset($price['final'])) {
        return empty_price_history();
    }

    $dir = __DIR__ . '/data/price-history';
    ensure_directory($dir);
    $file = $dir . '/' . (int) $app['id'] . '.json';
    $history = read_json_file($file);

    if (!is_array($history)) {
        $history = [];
    }

    $entry = [
        'time' => gmdate('c'),
        'currency' => (string) ($price['currency'] ?? 'CNY'),
        'initial' => (int) ($price['initial'] ?? $price['final']),
        'final' => (int) $price['final'],
        'discountPercent' => (int) ($price['discountPercent'] ?? 0),
    ];

    $last = count($history) > 0 ? $history[count($history) - 1] : null;
    $changed = !is_array($last)
        || (int) ($last['final'] ?? -1) !== $entry['final']
        || (int) ($last['initial'] ?? -1) !== $entry['initial']
        || (string) ($last['currency'] ?? '') !== $entry['currency'];

    if ($trackPrice && $changed) {
        $history[] = $entry;
        write_json_file($file, $history);
    }

    return summarize_price_points($history, 'local');
}

function itad_price_history(int $appId, string $country): ?array
{
    $key = env_value('ITAD_API_KEY');
    if ($key === '') {
        return null;
    }

    $lookupUrl = 'https://api.isthereanydeal.com/games/lookup/v1?' . http_build_query([
        'key' => $key,
        'appid' => (string) $appId,
    ]);
    $lookup = http_json($lookupUrl);

    if (empty($lookup['found']) || empty($lookup['game']['id'])) {
        return null;
    }

    $gameId = (string) $lookup['game']['id'];
    $lowestPayload = http_json_post(
        'https://api.isthereanydeal.com/games/historylow/v1?' . http_build_query([
            'key' => $key,
            'country' => $country,
        ]),
        [$gameId]
    );

    $lowest = null;
    foreach ($lowestPayload as $item) {
        if (($item['id'] ?? '') !== $gameId || empty($item['low'])) {
            continue;
        }

        $low = $item['low'];
        $lowest = [
            'final' => (int) ($low['price']['amountInt'] ?? 0),
            'currency' => (string) ($low['price']['currency'] ?? ''),
            'time' => (string) ($low['timestamp'] ?? ''),
            'discountPercent' => null,
        ];
        break;
    }

    $historyUrl = 'https://api.isthereanydeal.com/games/history/v2?' . http_build_query([
        'key' => $key,
        'id' => $gameId,
        'country' => $country,
        'shops' => '61',
    ]);
    $historyPayload = http_json($historyUrl);
    $points = [];

    foreach ($historyPayload as $item) {
        $price = $item['deal']['price'] ?? $item['price'] ?? null;
        if (!is_array($price) || !isset($price['amountInt'])) {
            continue;
        }

        $points[] = [
            'time' => (string) ($item['timestamp'] ?? $item['added'] ?? ''),
            'currency' => (string) ($price['currency'] ?? ''),
            'initial' => (int) ($item['deal']['regular']['amountInt'] ?? $price['amountInt']),
            'final' => (int) $price['amountInt'],
            'discountPercent' => null,
        ];
    }

    return [
        'lowest' => $lowest,
        'points' => array_slice($points, -24),
    ];
}

function summarize_price_points(array $points, string $source): array
{
    $lowest = null;

    foreach ($points as $point) {
        if (!isset($point['final'])) {
            continue;
        }

        if ($lowest === null || (int) $point['final'] < (int) $lowest['final']) {
            $lowest = [
                'final' => (int) $point['final'],
                'currency' => (string) ($point['currency'] ?? 'CNY'),
                'time' => (string) ($point['time'] ?? ''),
                'discountPercent' => isset($point['discountPercent']) ? (int) $point['discountPercent'] : null,
            ];
        }
    }

    return [
        'source' => $source,
        'label' => $source === 'local' ? '本站记录价格' : '价格历史',
        'lowest' => $lowest,
        'points' => array_slice($points, -24),
    ];
}

function empty_price_history(): array
{
    return [
        'source' => 'none',
        'label' => '暂无价格历史',
        'lowest' => null,
        'points' => [],
    ];
}

function normalize_app_details(int $appId, array $details): array
{
    $price = null;
    if (isset($details['price_overview']) && is_array($details['price_overview'])) {
        $overview = $details['price_overview'];
        $price = [
            'currency' => (string) ($overview['currency'] ?? 'CNY'),
            'initial' => (int) ($overview['initial'] ?? 0),
            'final' => (int) ($overview['final'] ?? 0),
            'discountPercent' => (int) ($overview['discount_percent'] ?? 0),
        ];
    }

    return [
        'id' => $appId,
        'type' => 'app',
        'name' => (string) ($details['name'] ?? ''),
        'shortDescription' => strip_html_text((string) ($details['short_description'] ?? '')),
        'image' => proxy_image_url((string) ($details['header_image'] ?? fallback_image_url($appId))),
        'rawImage' => (string) ($details['header_image'] ?? fallback_image_url($appId)),
        'price' => $price,
        'isFree' => !empty($details['is_free']),
        'platforms' => $details['platforms'] ?? [],
        'genres' => array_slice(array_map(function ($genre) {
            return (string) ($genre['description'] ?? '');
        }, $details['genres'] ?? []), 0, 5),
        'categories' => array_slice(array_map(function ($category) {
            return (string) ($category['description'] ?? '');
        }, $details['categories'] ?? []), 0, 6),
        'developers' => $details['developers'] ?? [],
        'publishers' => $details['publishers'] ?? [],
        'releaseDate' => (string) ($details['release_date']['date'] ?? ''),
        'metacritic' => $details['metacritic']['score'] ?? null,
        'storeUrl' => 'https://store.steampowered.com/app/' . $appId,
    ];
}

function normalize_store_items(array $items): array
{
    $result = [];
    $seen = [];

    foreach ($items as $item) {
        $normalized = normalize_store_item($item);
        if ($normalized === null || isset($seen[$normalized['id']])) {
            continue;
        }

        $seen[$normalized['id']] = true;
        $result[] = $normalized;
    }

    return $result;
}

function normalize_store_item(array $item): ?array
{
    if (empty($item['id'])) {
        return null;
    }

    $id = (int) $item['id'];
    $rawPrice = $item['price'] ?? null;
    $initial = is_array($rawPrice) ? ($rawPrice['initial'] ?? null) : ($item['original_price'] ?? null);
    $final = is_array($rawPrice) ? ($rawPrice['final'] ?? null) : ($item['final_price'] ?? null);
    $currency = is_array($rawPrice) ? ($rawPrice['currency'] ?? 'CNY') : ($item['currency'] ?? 'CNY');
    $discount = is_array($rawPrice) && isset($rawPrice['discountPercent'])
        ? $rawPrice['discountPercent']
        : ($item['discount_percent'] ?? discount_from_price($initial, $final));

    $image = (string) ($item['large_capsule_image'] ?? $item['header_image'] ?? $item['tiny_image'] ?? fallback_image_url($id));
    $type = ((int) ($item['type'] ?? 0)) === 1 ? 'sub' : 'app';

    return [
        'id' => $id,
        'type' => $type,
        'name' => (string) ($item['name'] ?? ''),
        'image' => proxy_image_url($image),
        'rawImage' => $image,
        'price' => $final === null ? null : [
            'currency' => (string) $currency,
            'initial' => $initial === null ? null : (int) $initial,
            'final' => (int) $final,
            'discountPercent' => (int) $discount,
        ],
        'metacritic' => (string) ($item['metascore'] ?? $item['metacritic'] ?? ''),
        'platforms' => $item['platforms'] ?? [
            'windows' => !empty($item['windows_available']),
            'mac' => !empty($item['mac_available']),
            'linux' => !empty($item['linux_available']),
        ],
        'controllerSupport' => (string) ($item['controller_support'] ?? ''),
        'storeUrl' => $type === 'sub'
            ? 'https://store.steampowered.com/sub/' . $id
            : 'https://store.steampowered.com/app/' . $id,
    ];
}

function fallback_featured_groups(): array
{
    return [[
        'key' => 'fallback',
        'title' => '常用 AppID',
        'items' => [
            fallback_store_item(730, 'Counter-Strike 2', true),
            fallback_store_item(570, 'Dota 2', true),
            fallback_store_item(1172470, 'Apex Legends', true),
            fallback_store_item(578080, 'PUBG: BATTLEGROUNDS', true),
            fallback_store_item(620, 'Portal 2', false),
            fallback_store_item(1245620, 'ELDEN RING', false),
            fallback_store_item(1091500, 'Cyberpunk 2077', false),
            fallback_store_item(2358720, '黑神话：悟空', false),
        ],
    ]];
}

function fallback_store_item(int $id, string $name, bool $isFree): array
{
    return [
        'id' => $id,
        'type' => 'app',
        'name' => $name,
        'image' => proxy_image_url(fallback_image_url($id)),
        'rawImage' => fallback_image_url($id),
        'price' => $isFree ? [
            'currency' => 'CNY',
            'initial' => 0,
            'final' => 0,
            'discountPercent' => 0,
        ] : null,
        'metacritic' => '',
        'platforms' => [],
        'controllerSupport' => '',
        'storeUrl' => 'https://store.steampowered.com/app/' . $id,
    ];
}

function proxy_image(): void
{
    $src = param('src', '');
    if (!is_allowed_image_url($src)) {
        http_response_code(400);
        echo 'Invalid image source';
        exit;
    }

    $response = http_request($src, true);
    $contentType = $response['contentType'] ?: 'image/jpeg';

    header('Content-Type: ' . $contentType);
    header('Cache-Control: public, max-age=86400');
    echo $response['body'];
    exit;
}

function proxy_image_url(string $url): string
{
    if (!is_allowed_image_url($url)) {
        return $url;
    }

    return '/api.php?action=image&src=' . rawurlencode($url);
}

function is_allowed_image_url(string $url): bool
{
    if ($url === '') {
        return false;
    }

    $host = strtolower((string) parse_url($url, PHP_URL_HOST));
    $allowed = [
        'shared.akamai.steamstatic.com',
        'cdn.akamai.steamstatic.com',
        'cdn.cloudflare.steamstatic.com',
        'steamcdn-a.akamaihd.net',
    ];

    return in_array($host, $allowed, true);
}

function http_json(string $url): array
{
    $response = http_request($url, false);
    $decoded = json_decode($response['body'], true);

    if (!is_array($decoded)) {
        throw new RuntimeException('Invalid JSON response');
    }

    return $decoded;
}

function http_json_post(string $url, array $payload): array
{
    $response = http_request($url, false, json_encode($payload, JSON_UNESCAPED_UNICODE));
    $decoded = json_decode($response['body'], true);

    if (!is_array($decoded)) {
        throw new RuntimeException('Invalid JSON response');
    }

    return $decoded;
}

function http_request(string $url, bool $binary = false, ?string $postBody = null): array
{
    if (!function_exists('curl_init')) {
        throw new RuntimeException('PHP cURL extension is required');
    }

    $ch = curl_init($url);
    $headers = [
        'Accept: ' . ($binary ? '*/*' : 'application/json'),
        'Accept-Encoding: identity',
        'User-Agent: SteamSB/2.0 (+https://steamsb.com)',
    ];

    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_MAXREDIRS => 3,
        CURLOPT_CONNECTTIMEOUT => 8,
        CURLOPT_TIMEOUT => 15,
        CURLOPT_IPRESOLVE => CURL_IPRESOLVE_V4,
        CURLOPT_HTTPHEADER => $headers,
    ]);

    if ($postBody !== null) {
        curl_setopt($ch, CURLOPT_POST, true);
        curl_setopt($ch, CURLOPT_POSTFIELDS, $postBody);
        curl_setopt($ch, CURLOPT_HTTPHEADER, array_merge($headers, ['Content-Type: application/json']));
    }

    $body = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $contentType = (string) curl_getinfo($ch, CURLINFO_CONTENT_TYPE);
    $error = curl_error($ch);
    curl_close($ch);

    if ($body === false || $status < 200 || $status >= 300) {
        throw new RuntimeException($error !== '' ? $error : 'Upstream request failed: ' . $status);
    }

    return [
        'body' => (string) $body,
        'contentType' => $contentType,
    ];
}

function http_probe(string $url): array
{
    if (!function_exists('curl_init')) {
        return [
            'ok' => false,
            'status' => 0,
            'error' => 'PHP cURL extension is not enabled',
        ];
    }

    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_MAXREDIRS => 2,
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_TIMEOUT => 8,
        CURLOPT_IPRESOLVE => CURL_IPRESOLVE_V4,
        CURLOPT_HTTPHEADER => [
            'Accept: application/json',
            'Accept-Encoding: identity',
            'User-Agent: SteamSB/2.1 (+https://steamsb.com)',
        ],
    ]);

    $body = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $error = curl_error($ch);
    curl_close($ch);

    return [
        'ok' => $body !== false && $status >= 200 && $status < 300,
        'status' => $status,
        'error' => $error,
        'bytes' => is_string($body) ? strlen($body) : 0,
    ];
}

function read_json_file(string $file): array
{
    if (!is_file($file)) {
        return [];
    }

    $content = file_get_contents($file);
    if ($content === false) {
        return [];
    }

    $decoded = json_decode($content, true);
    return is_array($decoded) ? $decoded : [];
}

function write_json_file(string $file, array $data): void
{
    file_put_contents($file, json_encode($data, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT), LOCK_EX);
}

function ensure_directory(string $dir): void
{
    if (!is_dir($dir)) {
        mkdir($dir, 0755, true);
    }
}

function safe_call(callable $callback, $fallback)
{
    try {
        return $callback();
    } catch (Throwable $error) {
        return $fallback;
    }
}

function load_env(string $file): void
{
    if (!is_file($file)) {
        return;
    }

    $lines = file($file, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
    if ($lines === false) {
        return;
    }

    foreach ($lines as $line) {
        $trimmed = trim($line);
        if ($trimmed === '' || strpos($trimmed, '#') === 0 || strpos($trimmed, '=') === false) {
            continue;
        }

        [$key, $value] = explode('=', $trimmed, 2);
        $key = trim($key);
        $value = trim($value, " \t\n\r\0\x0B\"'");

        if ($key !== '' && env_value($key) === '') {
            $_ENV[$key] = $value;
            $_SERVER[$key] = $value;

            if (!is_function_disabled('putenv')) {
                putenv($key . '=' . $value);
            }
        }
    }
}

function env_value(string $key): string
{
    if (isset($_ENV[$key])) {
        return (string) $_ENV[$key];
    }

    if (isset($_SERVER[$key])) {
        return (string) $_SERVER[$key];
    }

    $value = getenv($key);
    return $value === false ? '' : (string) $value;
}

function is_function_disabled(string $functionName): bool
{
    $disabled = ini_get('disable_functions');
    if (!is_string($disabled) || $disabled === '') {
        return false;
    }

    $functions = array_map('trim', explode(',', strtolower($disabled)));
    return in_array(strtolower($functionName), $functions, true);
}

function json_response(int $status, array $payload): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE);
    exit;
}

function param(string $key, string $default): string
{
    return isset($_GET[$key]) ? (string) $_GET[$key] : $default;
}

function normalize_country(string $value): string
{
    $country = strtoupper(trim($value));
    return preg_match('/^[A-Z]{2}$/', $country) === 1 ? $country : 'CN';
}

function normalize_language(string $value): string
{
    $language = strtolower(trim($value));
    return preg_match('/^[a-z_]{2,20}$/', $language) === 1 ? $language : 'schinese';
}

function strip_html_text(string $value): string
{
    $decoded = html_entity_decode(strip_tags($value), ENT_QUOTES | ENT_HTML5, 'UTF-8');
    return trim(preg_replace('/\s+/', ' ', $decoded) ?? '');
}

function discount_from_price($initial, $final): int
{
    if ($initial === null || $final === null || (int) $initial <= 0 || (int) $initial <= (int) $final) {
        return 0;
    }

    return (int) round((1 - ((int) $final / (int) $initial)) * 100);
}

function fallback_image_url(int $appId): string
{
    return 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/' . $appId . '/capsule_616x353.jpg';
}

function section_title(string $key): string
{
    $titles = [
        'specials' => '正在打折',
        'top_sellers' => '热销游戏',
        'new_releases' => '新品上架',
        'coming_soon' => '即将推出',
    ];

    return $titles[$key] ?? $key;
}

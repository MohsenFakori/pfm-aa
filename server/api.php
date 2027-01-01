<?php
declare(strict_types=1);

$configPath = __DIR__ . '/config.local.php';
if (!is_file($configPath)) {
    http_response_code(503);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['ok' => false, 'error' => 'Application is not configured. Run the installer.']);
    exit;
}
$config = require $configPath;

$isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
    || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
session_name($config['session_name'] ?? 'PFMSESSID');
session_set_cookie_params([
    'lifetime' => 0,
    'path' => '/',
    'secure' => $isHttps,
    'httponly' => true,
    'samesite' => 'Strict',
]);
session_start();

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('Pragma: no-cache');
header('X-Content-Type-Options: nosniff');

function respond(array $body, int $status = 200): never {
    http_response_code($status);
    echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}
function input(): array {
    $raw = file_get_contents('php://input');
    if (!$raw) return [];
    $data = json_decode($raw, true);
    if (!is_array($data)) respond(['ok' => false, 'error' => 'Invalid JSON'], 400);
    return $data;
}
function requireAuth(): void {
    if (empty($_SESSION['pfm_authenticated'])) respond(['ok' => false, 'error' => 'Unauthorized'], 401);
}
function pdo(array $config): PDO {
    static $connection = null;
    if ($connection instanceof PDO) return $connection;
    $db = $config['db'];
    $dsn = 'mysql:host=' . $db['host'] . ';dbname=' . $db['name'] . ';charset=' . ($db['charset'] ?? 'utf8mb4');
    $connection = new PDO($dsn, $db['user'], $db['pass'], [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
    return $connection;
}
function validStore(string $store): bool {
    static $allowed = ['employers','partners','projects','projectShares','receipts','receiptAllocations','employerCredits','expenses','partnerTransfers','dailyActivities','equipment','tags'];
    return in_array($store, $allowed, true);
}

$action = $_GET['action'] ?? '';
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

try {
    if ($action === 'auth.status') {
        respond(['ok' => true, 'authenticated' => !empty($_SESSION['pfm_authenticated'])]);
    }
    if ($action === 'auth.login' && $method === 'POST') {
        $data = input();
        $now = time();
        if (!isset($_SESSION['pfm_login_window']) || $now - (int)$_SESSION['pfm_login_window'] > 900) {
            $_SESSION['pfm_login_window'] = $now;
            $_SESSION['pfm_login_failures'] = 0;
        }
        if ((int)($_SESSION['pfm_login_failures'] ?? 0) >= 5) {
            respond(['ok' => false, 'error' => 'تلاش‌های ورود بیش از حد مجاز است؛ ۱۵ دقیقه دیگر تلاش کنید.'], 429);
        }
        $password = (string)($data['password'] ?? '');
        if (!password_verify($password, (string)$config['password_hash'])) {
            $_SESSION['pfm_login_failures'] = (int)($_SESSION['pfm_login_failures'] ?? 0) + 1;
            usleep(500000);
            respond(['ok' => false, 'error' => 'رمز عبور نادرست است'], 401);
        }
        unset($_SESSION['pfm_login_failures'], $_SESSION['pfm_login_window']);
        session_regenerate_id(true);
        $_SESSION['pfm_authenticated'] = true;
        $_SESSION['pfm_login_at'] = time();
        respond(['ok' => true]);
    }
    if ($action === 'auth.logout' && $method === 'POST') {
        $_SESSION = [];
        if (ini_get('session.use_cookies')) {
            $p = session_get_cookie_params();
            setcookie(session_name(), '', time() - 42000, $p['path'], $p['domain'], $p['secure'], $p['httponly']);
        }
        session_destroy();
        respond(['ok' => true]);
    }

    requireAuth();
    $db = pdo($config);

    if ($action === 'data.list' && $method === 'GET') {
        $store = (string)($_GET['store'] ?? '');
        if (!validStore($store)) respond(['ok' => false, 'error' => 'Unknown store'], 400);
        $stmt = $db->prepare('SELECT payload FROM pfm_records WHERE store_name = ? ORDER BY created_at ASC');
        $stmt->execute([$store]);
        $items = [];
        while ($row = $stmt->fetch()) {
            $record = json_decode($row['payload'], true);
            if (is_array($record)) $items[] = $record;
        }
        respond(['ok' => true, 'items' => $items]);
    }
    if ($action === 'data.get' && $method === 'GET') {
        $store = (string)($_GET['store'] ?? '');
        $id = (string)($_GET['id'] ?? '');
        if (!validStore($store) || $id === '') respond(['ok' => false, 'error' => 'Invalid record'], 400);
        $stmt = $db->prepare('SELECT payload FROM pfm_records WHERE store_name = ? AND record_id = ?');
        $stmt->execute([$store, $id]);
        $row = $stmt->fetch();
        respond(['ok' => true, 'item' => $row ? json_decode($row['payload'], true) : null]);
    }
    if ($action === 'data.save' && $method === 'POST') {
        $data = input();
        $store = (string)($data['store'] ?? '');
        $record = $data['record'] ?? null;
        if (!validStore($store) || !is_array($record) || empty($record['id'])) respond(['ok' => false, 'error' => 'Invalid record'], 400);
        $payload = json_encode($record, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
        $id = (string)$record['id'];

        // Optimistic concurrency is enabled for offline-sync clients. Legacy clients
        // that omit expectedUpdatedAt retain the original save behavior.
        if (array_key_exists('expectedUpdatedAt', $data)) {
            $db->beginTransaction();
            try {
                $check = $db->prepare('SELECT payload FROM pfm_records WHERE store_name = ? AND record_id = ? FOR UPDATE');
                $check->execute([$store, $id]);
                $row = $check->fetch();
                $current = $row ? json_decode($row['payload'], true) : null;
                $expected = $data['expectedUpdatedAt'];
                $expectedRecord = $data['expectedRecord'] ?? null;
                $currentStamp = is_array($current) ? ($current['updatedAt'] ?? null) : null;

                // A retry after a lost network response is idempotent.
                if ($row && hash_equals((string)$row['payload'], $payload)) {
                    $db->commit();
                    respond(['ok' => true, 'item' => $record, 'idempotent' => true]);
                }
                if (($expected === null && $row) || ($expected !== null && (!$row || (string)$currentStamp !== (string)$expected || (is_array($expectedRecord) && $current != $expectedRecord)))) {
                    $db->rollBack();
                    respond(['ok' => false, 'conflict' => true, 'current' => $current], 409);
                }
                $save = $db->prepare('INSERT INTO pfm_records (store_name, record_id, payload) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE payload = VALUES(payload), updated_at = CURRENT_TIMESTAMP');
                $save->execute([$store, $id, $payload]);
                $db->commit();
            } catch (Throwable $e) {
                if ($db->inTransaction()) $db->rollBack();
                throw $e;
            }
        } else {
            $stmt = $db->prepare('INSERT INTO pfm_records (store_name, record_id, payload) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE payload = VALUES(payload), updated_at = CURRENT_TIMESTAMP');
            $stmt->execute([$store, $id, $payload]);
        }
        respond(['ok' => true, 'item' => $record]);
    }
    if ($action === 'data.delete' && $method === 'POST') {
        $data = input();
        $store = (string)($data['store'] ?? '');
        $id = (string)($data['id'] ?? '');
        if (!validStore($store) || $id === '') respond(['ok' => false, 'error' => 'Invalid record'], 400);
        if (array_key_exists('expectedUpdatedAt', $data)) {
            $db->beginTransaction();
            try {
                $check = $db->prepare('SELECT payload FROM pfm_records WHERE store_name = ? AND record_id = ? FOR UPDATE');
                $check->execute([$store, $id]);
                $row = $check->fetch();
                $current = $row ? json_decode($row['payload'], true) : null;
                $stamp = is_array($current) ? ($current['updatedAt'] ?? null) : null;
                $expectedRecord = $data['expectedRecord'] ?? null;
                if (($data['expectedUpdatedAt'] === null && $row) || ($data['expectedUpdatedAt'] !== null && (!$row || (string)$stamp !== (string)$data['expectedUpdatedAt'] || (is_array($expectedRecord) && $current != $expectedRecord)))) {
                    $db->rollBack();
                    respond(['ok' => false, 'conflict' => true, 'current' => $current], 409);
                }
                $delete = $db->prepare('DELETE FROM pfm_records WHERE store_name = ? AND record_id = ?');
                $delete->execute([$store, $id]);
                $db->commit();
            } catch (Throwable $e) {
                if ($db->inTransaction()) $db->rollBack();
                throw $e;
            }
        } else {
            $stmt = $db->prepare('DELETE FROM pfm_records WHERE store_name = ? AND record_id = ?');
            $stmt->execute([$store, $id]);
        }
        respond(['ok' => true]);
    }
    if ($action === 'data.bulk' && $method === 'POST') {
        $data = input();
        $store = (string)($data['store'] ?? '');
        $records = $data['records'] ?? null;
        if (!validStore($store) || !is_array($records)) respond(['ok' => false, 'error' => 'Invalid records'], 400);
        $db->beginTransaction();
        try {
            $stmt = $db->prepare('INSERT INTO pfm_records (store_name, record_id, payload) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE payload = VALUES(payload), updated_at = CURRENT_TIMESTAMP');
            foreach ($records as $record) {
                if (!is_array($record) || empty($record['id'])) throw new RuntimeException('Invalid record in batch');
                $stmt->execute([$store, (string)$record['id'], json_encode($record, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR)]);
            }
            $db->commit();
        } catch (Throwable $e) {
            $db->rollBack();
            throw $e;
        }
        respond(['ok' => true, 'count' => count($records)]);
    }
    if ($action === 'data.clear' && $method === 'POST') {
        $data = input();
        $store = (string)($data['store'] ?? '');
        if ($store !== '*' && !validStore($store)) respond(['ok' => false, 'error' => 'Unknown store'], 400);
        if ($store === '*') $db->exec('DELETE FROM pfm_records');
        else {
            $stmt = $db->prepare('DELETE FROM pfm_records WHERE store_name = ?');
            $stmt->execute([$store]);
        }
        respond(['ok' => true]);
    }
    if ($action === 'settings.get' && $method === 'GET') {
        $stmt = $db->query('SELECT setting_key, payload FROM pfm_settings');
        $settings = [];
        foreach ($stmt as $row) $settings[$row['setting_key']] = json_decode($row['payload'], true);
        respond(['ok' => true, 'settings' => $settings]);
    }
    if ($action === 'settings.save' && $method === 'POST') {
        $data = input();
        $key = (string)($data['key'] ?? '');
        if (!in_array($key, ['settings','customOrders','onboarding','dashboardShortcuts','autoBackup','templates'], true)) respond(['ok' => false, 'error' => 'Unknown setting'], 400);
        $payload = json_encode($data['value'] ?? null, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
        $stmt = $db->prepare('INSERT INTO pfm_settings (setting_key, payload) VALUES (?, ?) ON DUPLICATE KEY UPDATE payload = VALUES(payload), updated_at = CURRENT_TIMESTAMP');
        $stmt->execute([$key, $payload]);
        respond(['ok' => true]);
    }
    if ($action === 'settings.clear' && $method === 'POST') {
        $db->exec('DELETE FROM pfm_settings');
        respond(['ok' => true]);
    }

    respond(['ok' => false, 'error' => 'Unknown action'], 404);
} catch (Throwable $e) {
    error_log('[PFM] API error: ' . $e->getMessage());
    respond(['ok' => false, 'error' => 'خطای سرور در پردازش درخواست'], 500);
}

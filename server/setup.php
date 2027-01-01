<?php
declare(strict_types=1);

$configPath = __DIR__ . '/config.local.php';
if (is_file($configPath)) {
    http_response_code(403);
    exit('Application is already configured. Delete setup.php now.');
}
$message = '';
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $host = trim((string)($_POST['db_host'] ?? 'localhost'));
    $name = trim((string)($_POST['db_name'] ?? ''));
    $user = trim((string)($_POST['db_user'] ?? ''));
    $pass = (string)($_POST['db_pass'] ?? '');
    $password = (string)($_POST['app_password'] ?? '');
    if ($name === '' || $user === '' || strlen($password) < 12) {
        $message = 'نام دیتابیس، نام کاربری و رمز حداقل ۱۲ کاراکتری الزامی است.';
    } else {
        try {
            $pdo = new PDO("mysql:host={$host};dbname={$name};charset=utf8mb4", $user, $pass, [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_EMULATE_PREPARES => false,
            ]);
            $schema = file_get_contents(__DIR__ . '/schema.sql');
            foreach (array_filter(array_map('trim', explode(';', $schema))) as $statement) {
                $pdo->exec($statement);
            }
            $config = [
                'db' => ['host'=>$host, 'name'=>$name, 'user'=>$user, 'pass'=>$pass, 'charset'=>'utf8mb4'],
                'password_hash' => password_hash($password, PASSWORD_DEFAULT),
                'session_name' => 'PFMSESSID',
            ];
            $php = "<?php
declare(strict_types=1);
return " . var_export($config, true) . ";
";
            if (file_put_contents($configPath, $php, LOCK_EX) === false) throw new RuntimeException('Cannot write config.local.php');
            @chmod($configPath, 0600);
            $message = 'نصب با موفقیت انجام شد. اکنون فایل setup.php را از هاست حذف کنید و صفحه برنامه را باز کنید.';
        } catch (Throwable $e) {
            $message = 'نصب انجام نشد: اتصال دیتابیس یا دسترسی نوشتن را بررسی کنید.';
            error_log('[PFM setup] ' . $e->getMessage());
        }
    }
}
?><!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>راه‌اندازی PFM</title>
<style>body{font-family:Tahoma,sans-serif;background:#101827;color:#eef2ff;margin:0;padding:32px}.wrap{max-width:520px;margin:auto;background:#1b2940;padding:24px;border-radius:16px}label{display:block;margin:14px 0 6px}input{box-sizing:border-box;width:100%;padding:12px;border-radius:8px;border:1px solid #52627a;background:#0f1a2b;color:white}button{margin-top:20px;padding:13px 20px;border:0;border-radius:8px;background:#3976db;color:white;font-weight:bold}.msg{padding:12px;background:#263a58;border-radius:8px;line-height:1.8}</style>
<div class="wrap"><h2>راه‌اندازی همراه مالی پروژه‌ها</h2><p>اطلاعات اتصال MySQL و رمز ورود را وارد کنید. رمز فقط به‌صورت هش ذخیره می‌شود.</p><?php if($message!==''): ?><p class="msg"><?=htmlspecialchars($message, ENT_QUOTES, 'UTF-8')?></p><?php endif; ?><form method="post" autocomplete="off"><label>هاست دیتابیس</label><input name="db_host" value="localhost" required><label>نام دیتابیس</label><input name="db_name" required><label>نام کاربری دیتابیس</label><input name="db_user" required><label>رمز دیتابیس</label><input name="db_pass" type="password"><label>رمز ورود برنامه (حداقل ۱۲ کاراکتر)</label><input name="app_password" type="password" minlength="12" required><button type="submit">راه‌اندازی برنامه</button></form></div></html>

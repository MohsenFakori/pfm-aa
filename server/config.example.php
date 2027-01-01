<?php
declare(strict_types=1);

/*
 * Copy this file to config.local.php and fill in your cPanel database details.
 * Keep config.local.php private and never commit it.
 */
return [
    'db' => [
        'host' => 'localhost',
        'name' => 'CPANEL_DATABASE_NAME',
        'user' => 'CPANEL_DATABASE_USER',
        'pass' => 'CHANGE_ME',
        'charset' => 'utf8mb4',
    ],
    'password_hash' => 'REPLACE_WITH_PASSWORD_HASH',
    'session_name' => 'PFMSESSID',
];

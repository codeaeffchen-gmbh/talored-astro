<?php

/**
 * Test helper: calls functions of php/submit.php in library mode. Reads
 * `{ "call": "validate" | "altcha_challenge" | "altcha_verify" | "build_mail" | "redirect_path" | "find_config", "args": [...] }`
 * (or a list of them) as JSON from stdin and prints the results as JSON.
 */

declare(strict_types=1);

const TALORED_FORMS_LIBRARY = true;

require __DIR__ . '/../../php/submit.php';

$input = json_decode((string) stream_get_contents(STDIN), true, 512, JSON_THROW_ON_ERROR);
$calls = array_is_list($input) ? $input : [$input];
$results = [];

foreach ($calls as $call) {
    try {
        $result = ('Talored\\Forms\\' . $call['call'])(...$call['args']);
        // json_encode turns an empty array into [], the tests expect objects.
        $results[] = ['ok' => true, 'result' => is_array($result) && array_key_exists('errors', $result) ? ['errors' => (object) $result['errors'], 'values' => (object) $result['values']] : $result];
    } catch (Throwable $error) {
        $results[] = ['ok' => false, 'error' => $error->getMessage()];
    }
}

echo json_encode(array_is_list($input) ? $results : $results[0], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);

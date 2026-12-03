import { randomBytes } from 'node:crypto';

/**
 * `talored forms config`: the config file of the PHP form handler
 * (docs/forms.md). It holds secrets, so it lives on the server above the web
 * root, never in the repo or the build.
 */
export function formsConfig(altchaKey: string = randomBytes(32).toString('hex')): string {
    return `<?php

// Config of the Talored form handler (/_forms/submit.php). Keep this file on the
// server ABOVE the web root (e.g. next to public_html), never in the repo.
// The handler looks for talored-forms.php in the parent folder of the web root;
// elsewhere: set TALORED_FORMS_CONFIG or talored({ forms: { configPath } }).

return [
    // 'smtp' (recommended) or 'mail' (PHP mail(), if the host has no SMTP access).
    'transport' => 'smtp',
    'smtp' => [
        'host' => 'smtp.example.com',
        'port' => 587,
        // 'tls' (STARTTLS, port 587), 'ssl' (port 465) or 'none'.
        'encryption' => 'tls',
        'username' => 'website@example.com',
        'password' => '',
    ],
    // Sender of the mails; most SMTP servers only accept their own addresses.
    'from' => ['email' => 'website@example.com', 'name' => 'Website'],
    // Spam protection "altcha": the key signing challenges. Keep it secret.
    'altcha_key' => '${altchaKey}',
    // Spam protection "recaptcha": the secret key of your own reCAPTCHA v3 keys.
    'recaptcha_secret' => null,
    // Used ALTCHA challenges; default: talored-forms-cache next to this file.
    'cache_dir' => null,
];
`;
}

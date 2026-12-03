# Forms

Clients build contact forms in the CMS: fields, labels, the privacy checkbox, who gets the mails and the success message. The site decides which field types are allowed and how forms look. Submissions are mailed by a small PHP script on the client's hosting (default; nothing passes through the CMS) or, for hosts without PHP, by the CMS form endpoint.

The contract (schema, validation rules, responses) is `docs/forms.md` in the Talored app repo; `openapi/forms-conformance.json` holds the test cases the browser, the PHP handler and the CMS all pass.

## In the site

1. **Form type** (`talored.config.ts` → `contentTypes`):

   ```ts
   // src/content-types/form.ts
   import { defineForm } from '@talored/astro/schema';

   export default defineForm({
       // Default: all nine. The CMS offers them in this order.
       fieldTypes: ['text', 'email', 'phone', 'textarea', 'select', 'checkbox', 'radio', 'date', 'number'],
       // Optional own fields (before the form builder's), e.g. intro: f.textarea(),
   });
   ```

   The CMS adds the form builder's fields itself (`content.fields`, `privacy`, `recipients`, `subject`, `submitLabel`, `successMessage`); they are typed in `InferEntry<typeof form>`. Only one form type per site; it is never routable.

2. **Block** that places a form on a page (`npx talored init` scaffolds it for new sites):

   ```ts
   // src/blocks/contact-form/contact-form.schema.ts
   import { defineBlock, f } from '@talored/astro/schema';
   import form from '../../content-types/form';

   export default defineBlock({
       name: 'contactForm',
       label: 'Contact form',
       fields: {
           heading: f.text({ label: 'Heading' }),
           form: f.reference({ label: 'Form', to: [form.name], required: true }),
       },
   });
   ```

   ```astro
   ---
   // src/blocks/contact-form/ContactForm.astro
   import { getEntry } from 'astro:content';
   import type { InferBlock } from '@talored/astro';
   import { TaloredForm } from '@talored/astro/components';
   import type contactForm from './contact-form.schema';

   type Props = InferBlock<typeof contactForm>;

   const { heading, form } = Astro.props;
   const entry = form ? await getEntry(form.collection, form.id) : undefined;
   ---

   <section>
       {heading && <h2>{heading}</h2>}
       {entry && <TaloredForm form={entry.data} />}
   </section>
   ```

3. Add the block to the `allowed` blocks of your pages and to the components of `<Blocks>`, push the schema (`npx talored schema push`).

### `<TaloredForm>`

| Prop | |
|---|---|
| `form` | `entry.data` of a form entry |
| `messages` | Override any message (`required`, `invalid.email`, `spam`, `privacyLink`, …; see `FormMessages`). Built in: German for `de*` forms, otherwise English. |
| `components` | Your own component per field type, e.g. `{ select: MySelect }`. It gets `field` (`key`, `label`, `required`, `placeholder`, `help`, `options`, `inputId`, `helpId`, `describedBy`) and `messages`. Keep `name={field.key}`, `id={field.inputId}` and `aria-describedby={field.describedBy}`: the script finds fields and errors by them. |
| `class` | Extra class of the `<form>` |

What it renders: one `<div class="talored-form__field">` per field with the field component and an error `<p class="talored-form__error">`, a honeypot (visually hidden, `aria-hidden`), the privacy checkbox with a link to the privacy page, the ALTCHA widget (spam protection `altcha`), a status line (`role="status"`) and the submit button. Style it with the `talored-form__*` classes; the component only sets layout basics.

The script (bundled by Astro, no CDN) validates with the same rules as the server, measures how long the form was shown (time check), sends with `fetch` and shows the success message or the errors. Without JavaScript the browser posts the form normally and comes back with `?talored-form=sent|error` (the time check needs JavaScript, so such submissions count as spam: say so in your `messages.error` if that matters for your audience).

`formRules()`, `validateSubmission()`, `formView()` and `formMessages()` are exported from `@talored/astro` if you build your own form markup.

## Delivery

*Space settings → Forms* in the CMS (delivered with the space, read at build time):

### PHP handler (default)

The `talored()` integration writes into `dist/_forms/` (production and preview builds, only when the build has forms):

| File | |
|---|---|
| `submit.php` | The handler: validates, checks spam, mails through SMTP (or PHP `mail()`), stores nothing. Same file in every site; updated with `@talored/astro`. |
| `challenge.php` | ALTCHA challenges |
| `forms.php` | Rules, recipients and texts of every form of this build |
| `.htaccess` | Denies `forms.php` |

On the server, once: create the config file **above the web root**:

```sh
npx talored forms config > talored-forms.php   # then fill in SMTP and copy it to the server, e.g. next to public_html/
```

```php
<?php
return [
    'transport' => 'smtp',                 // or 'mail' (PHP mail())
    'smtp' => ['host' => 'smtp.example.com', 'port' => 587, 'encryption' => 'tls', 'username' => '…', 'password' => '…'],
    'from' => ['email' => 'website@example.com', 'name' => 'Website'],
    'altcha_key' => '…',                   // generated; spam protection "altcha"
    'recaptcha_secret' => null,            // spam protection "recaptcha"
    'cache_dir' => null,                   // used ALTCHA challenges; default: talored-forms-cache next to this file
];
```

The handler looks for it in this order: env `TALORED_FORMS_CONFIG`, `talored({ forms: { configPath: '/home/user/talored-forms.php' } })` in `astro.config.mjs`, `talored-forms.php` in the parent folder of the document root, then up to three folders above `_forms/` (covers `/_preview/_forms/`). A config inside the document root is refused (it could be downloaded). `smtp.encryption`: `tls` (STARTTLS, port 587), `ssl` (port 465) or `none`; `smtp.verify_peer: false` only for servers with self-signed certificates.

Problems (no config, SMTP refused) are answered with *“could not be sent”* to the visitor and written to PHP's error log with the reason.

`talored({ forms: false })` writes no handler (e.g. when the site sends forms some other way).

### CMS form endpoint

For hosts without PHP: forms post to `https://<cms>/v1/forms/<id>/submit`. The CMS stores submissions for the retention set in the space and mails them. Nothing is written to `dist/_forms/`. Preview builds don't send in this mode (the endpoint knows only published forms); the form shows a note instead.

## Spam protection

- **Honeypot + time check** (default, always on): a hidden field bots fill in, and at least 3 seconds between showing and sending the form.
- **ALTCHA**: a proof of work solved by the visitor's browser; verified by the handler (key in the config file) or the CMS. No third party, no cookies, no consent needed. The `altcha` widget is bundled with the site and only loaded on pages with such a form.
- **reCAPTCHA v3** with the client's own Google keys (site key in the CMS; secret in the config file, or in the CMS for the endpoint). Google's script loads **only after consent**; without it the form is checked by honeypot + time only. Tell the form about consent from your cookie banner:

  ```js
  window.taloredConsent = ['recaptcha']; // before the form's script runs, or later:
  document.dispatchEvent(new CustomEvent('talored:consent', { detail: ['recaptcha'] }));
  ```

## Testing locally

```sh
npm run build
cat > ../talored-forms.php <<'EOF'
<?php return ['smtp' => ['host' => '127.0.0.1', 'port' => 1025, 'encryption' => 'none'], 'from' => ['email' => 'website@example.test', 'name' => 'Test'], 'altcha_key' => 'dev'];
EOF
TALORED_FORMS_CONFIG=$PWD/../talored-forms.php php -S 127.0.0.1:8080 -t dist
```

Open http://127.0.0.1:8080 and send the form; mails land in Mailpit (`ddev mailpit` in the Talored app, SMTP on port 1025, or any local Mailpit). The test site's `npm run build:mock` does the same with a fake SMTP server.

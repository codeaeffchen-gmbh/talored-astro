# Building and deploying with GitHub Actions

`npx talored init` writes `.github/workflows/talored.yml`. The Talored CMS starts it after a publish (through the Talored GitHub App, `workflow_dispatch`); a push to `main` runs it too. It has two jobs:

1. **`build`**: our reusable workflow [`build.yml`](../.github/workflows/build.yml): checkout → `npm ci` → `talored schema push` (default branch, production builds only) → `astro build` pinned to the content version → `dist/` uploaded as the artifact `site`.
2. **`deploy`**: **yours**. It downloads the artifact and puts it on your hosting. Our responsibility ends at "site built" (concept 3).

The CMS shows *Building… → Deploying… → Live* (or *Failed* with a link to the run). "Deploying" starts when the job named **Talored build** has finished; "Live" when the whole workflow has.

## Inputs, variables, secrets

| | Name | Purpose |
|---|---|---|
| input | `target` | `production` (published content, web root) or `preview` (drafts, `/_preview/`) |
| input | `content_version` | release number (production) or space revision (preview); empty = current state |
| input | `build_id` | set by the CMS; part of the `run-name`, which is how the CMS finds the run. Keep the `run-name`. |
| variable | `TALORED_API_URL` | base URL of the CMS |
| secret | `TALORED_TOKEN` | delivery token |
| secret | `TALORED_PREVIEW_TOKEN` | preview token |
| secret | `TALORED_MANAGEMENT_TOKEN` | management token for the schema push (optional: without it the push is skipped) |

Options of the reusable workflow (`with:`): `working-directory` (Astro project in a subfolder), `node-version` (default 24), `schema-push` (default true), `cache-content` (default true: keeps `.astro/data-store.json` between runs so the loader only fetches what changed), `cache-images` (default true: keeps Astro's optimised images, `node_modules/.astro/assets`, between runs; image optimisation is the slowest part of a build), `artifact-name` (default `site`).

**Concurrency:** production builds queue up, never cancelling a running deploy; a newer preview build cancels an older one.

**Schema push:** only non-breaking changes are applied. A breaking change fails the build; a developer runs `npx talored schema push --force` after checking the impact report.

## Preview builds (`/_preview/`)

Editors check drafts in a **static preview**: the same build with `target: preview`, deployed to `/_preview/` on the site's own hosting (concept 4). The CMS starts preview builds after changes (debounced, can be turned off per space) and with "Update preview", and shows the preview in an iframe that reloads when the build is live.

1. **CMS:** *Space settings → Build & deploy → Preview URL*, e.g. `https://www.example.com/_preview/`. Without it, no preview builds are started.
2. **Secret** `TALORED_PREVIEW_TOKEN` (a preview token of the space) in the repo.
3. **Astro:** the `talored()` integration (`npx talored init` adds it to `astro.config.mjs`). For `TALORED_TARGET=preview` (set by the reusable workflow) it builds with `base: '/_preview'`, so pages, assets and links of the CMS work inside the folder, sets `import.meta.env.TALORED_PREVIEW` (the scaffolded layout adds `<meta name="robots" content="noindex">` with it) and writes `X-Robots-Tag: noindex` headers into `dist/.htaccess` (Apache) and `dist/_headers` (Netlify, Cloudflare).
4. **Deploy job:** copy `dist/` to `<web root>/_preview/` for preview builds and **exclude `/_preview/` from production deploys** (the examples below do both). The workflow's `concurrency` cancels an older preview build when a newer one starts.
5. **Protect the folder.** The preview shows unpublished content; `noindex` only keeps search engines out.

**Basic auth (Apache).** Create the password file once, outside the web root (`htpasswd -c /home/user/.htpasswd-preview editor`), and let the deploy job add the auth lines to the preview's `.htaccess` before uploading:

```yaml
      - name: Protect the preview
        if: ${{ inputs.target == 'preview' }}
        env:
          HTPASSWD_PATH: ${{ vars.PREVIEW_HTPASSWD_PATH }}   # e.g. /home/user/.htpasswd-preview
        run: |
          cat >> dist/.htaccess <<EOF
          AuthType Basic
          AuthName "Preview"
          AuthUserFile $HTPASSWD_PATH
          Require valid-user
          EOF
```

The CMS shows the preview in an iframe on another domain: browsers ask for the basic auth password once per session there as well.

**PHP token check (hosts without `.htpasswd`).** A small gate that lets a visitor in once they opened the preview with `?token=…` (a long random secret, stored as repo secret `PREVIEW_ACCESS_TOKEN`), using a cookie afterwards. Write it in the deploy job for preview builds only:

```yaml
      - name: Protect the preview (PHP)
        if: ${{ inputs.target == 'preview' }}
        env:
          PREVIEW_ACCESS_TOKEN: ${{ secrets.PREVIEW_ACCESS_TOKEN }}
        run: |
          php_token=$(printf '%s' "$PREVIEW_ACCESS_TOKEN" | sha256sum | cut -d' ' -f1)
          cat > dist/_gate.php <<EOF
          <?php
          \$hash = '$php_token';
          if (isset(\$_GET['token']) && hash_equals(\$hash, hash('sha256', \$_GET['token']))) {
              setcookie('talored_preview', \$hash, ['path' => '/_preview/', 'secure' => true, 'httponly' => true, 'samesite' => 'None']);
          } elseif (!hash_equals(\$hash, \$_COOKIE['talored_preview'] ?? '')) {
              http_response_code(403); exit('Preview: access denied');
          }
          \$path = parse_url(\$_SERVER['REQUEST_URI'], PHP_URL_PATH) ?: '/';
          \$file = realpath(__DIR__ . '/' . substr(\$path, strlen('/_preview/')));
          if (\$file !== false && is_dir(\$file)) \$file .= '/index.html';
          if (\$file === false || !str_starts_with(\$file, __DIR__ . '/') || !is_file(\$file)) { http_response_code(404); exit; }
          header('X-Robots-Tag: noindex, nofollow');
          header('Content-Type: ' . (mime_content_type(\$file) ?: 'application/octet-stream'));
          readfile(\$file);
          EOF
          cat >> dist/.htaccess <<'EOF'
          RewriteEngine On
          RewriteCond %{REQUEST_URI} !/_gate\.php$
          RewriteRule ^ _gate.php [L]
          EOF
```

Then set the preview URL in the CMS to `https://www.example.com/_preview/?token=<secret>`, so the editor's iframe opens it with the token (the CMS keeps the query when it adds a page path). Static files are served through PHP this way: fine for a preview, not for production. Browsers that block third-party cookies forget the cookie inside the CMS iframe; links within the preview then need the token again, or open the preview in its own tab. Basic auth is the more robust choice where the host supports it.

## Example deploy jobs

> **Examples, not supported.** Every host is different; adapt and test them yourself. `npx talored init --deploy=rsync|ftp|hook` writes one into a new workflow file. They deploy `target: preview` to `/_preview/` and exclude that folder from production deploys.

### rsync over SSH

Best option when you have SSH: fast, deletes removed files.

```yaml
  deploy:
    needs: build
    runs-on: ubuntu-latest
    steps:
      - uses: actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333 # v8.0.2
        with:
          name: ${{ needs.build.outputs.artifact-name }}
          path: dist
      - name: Deploy with rsync
        env:
          SSH_KEY: ${{ secrets.DEPLOY_SSH_KEY }}
          HOST_KEYS: ${{ secrets.DEPLOY_SSH_HOST_KEYS }}   # output of `ssh-keyscan your-host`
          SSH_TARGET: ${{ vars.DEPLOY_SSH_TARGET }}        # user@host
          DEPLOY_PATH: ${{ vars.DEPLOY_PATH }}             # web root
          TARGET: ${{ inputs.target || 'production' }}
        run: |
          install -m 700 -d ~/.ssh
          printf '%s\n' "$SSH_KEY" > ~/.ssh/id_deploy && chmod 600 ~/.ssh/id_deploy
          printf '%s\n' "$HOST_KEYS" > ~/.ssh/deploy_host_keys
          if [ "$TARGET" = preview ]; then DEST="$DEPLOY_PATH/_preview/"; EXCLUDE=""; else DEST="$DEPLOY_PATH/"; EXCLUDE="--exclude=/_preview/"; fi
          rsync -az --delete $EXCLUDE -e "ssh -i ~/.ssh/id_deploy -o UserKnownHostsFile=~/.ssh/deploy_host_keys" dist/ "$SSH_TARGET:$DEST"
```

### FTP(S) (shared hosting)

No atomic switch: visitors may briefly see a half-updated site. Prefer FTPS (`ftp:ssl-force`).

```yaml
      - name: Deploy with lftp (FTPS)
        env:
          FTP_SERVER: ${{ vars.FTP_SERVER }}
          FTP_USERNAME: ${{ vars.FTP_USERNAME }}
          FTP_PASSWORD: ${{ secrets.FTP_PASSWORD }}
          FTP_DIR: ${{ vars.FTP_DIR }}          # web root, ending in /
          TARGET: ${{ inputs.target || 'production' }}
        run: |
          sudo apt-get install -y -qq lftp
          if [ "$TARGET" = preview ]; then DEST="${FTP_DIR}_preview/"; EXCLUDE=""; else DEST="$FTP_DIR"; EXCLUDE="--exclude ^_preview/"; fi
          lftp -u "$FTP_USERNAME,$FTP_PASSWORD" -e "set ftp:ssl-force true; mirror -R --delete --parallel=4 $EXCLUDE dist/ $DEST; quit" "$FTP_SERVER"
```

(Same download step as above.)

### Deploy hook (Ploi, Coolify, Forge, …)

The host builds or pulls the site itself. The CMS shows *Live* when the hook was accepted, not when the host has finished.

```yaml
  deploy:
    needs: build
    runs-on: ubuntu-latest
    if: ${{ (inputs.target || 'production') == 'production' }}
    steps:
      - name: Call the deploy hook
        env:
          DEPLOY_HOOK_URL: ${{ secrets.DEPLOY_HOOK_URL }}
        run: curl --fail --silent --show-error -X POST "$DEPLOY_HOOK_URL"
```

## Redirects and 404 pages on the host

Static sites can't send a 301 or a 404 status themselves; the host has to. The `talored()` integration writes the files for it into `dist/` on every build (set the host type in the CMS: *Space settings → Hosting*, or `talored({ hosting })`):

| Hosting | What the build writes | What you do |
|---|---|---|
| **Apache** (typical shared hosting, default) | `/.htaccess` with `ErrorDocument 404 /404.html` and the redirects as `mod_rewrite` rules (real 301/302), `/<locale>/.htaccess` with the 404 page of that language | Nothing, if `.htaccess` files are allowed (`AllowOverride All`, or at least `FileInfo`). The deploy must upload dotfiles (rsync and lftp do). |
| **Netlify, Cloudflare Pages** | `_redirects` with the redirects and a 404 rule per language folder | Nothing. Cloudflare Pages finds the nearest `404.html` itself and ignores the 404 rules. |
| **nginx** (VPS, `other`) | only `404.html` per language and redirect pages | Add the 404 pages to the server config (below). Redirects work as meta refresh pages (search engines follow them, but a real 301 is better: add them as `return 301` rules if you can). |

`.htaccess` / `_redirects` keep your own lines: ours are in a block between `# BEGIN Talored` and `# END Talored` (put first, so the redirects run before your own rewrite rules) and are replaced on every build. Every build also writes a redirect page (meta refresh, `noindex`) for each redirect, so a redirect works on any host; on Apache and Netlify the server rule answers first.

Prefix wildcards from the CMS (`/kategorie/*`: everything below `/kategorie/` that is not a page) come after the exact redirects, longest prefix first. On Apache they skip files and folders that exist (`RewriteCond %{REQUEST_FILENAME} !-f` / `!-d`), on Netlify and Cloudflare existing files win anyway. They get no redirect page (a meta refresh page can't stand for many URLs), so on nginx add them as `location ^~ /kategorie/ { … }` rules yourself. Sources with a query string (`/?p=123`, from a WordPress import) only work on Apache and Netlify.

nginx example:

```nginx
location /en/ { error_page 404 /en/404.html; }
error_page 404 /404.html;
```

Production builds also get `sitemap.xml` (with `hreflang`) and `robots.txt`; preview builds get a `robots.txt` with `Disallow: /`. A `robots.txt` or `sitemap.xml` of your own (in `public/`) is kept.

## Without GitHub Actions

Hosts that build themselves (Netlify, Cloudflare Pages, Coolify, …) can be connected in the CMS with a **build hook URL** instead of the GitHub App. The CMS posts `target`, `content_version`, `build_id` and a signed `callback_url`; set `TALORED_RELEASE` / `TALORED_REVISION` from `content_version` in the build, and call the callback at the end (`curl -X POST "$CALLBACK_URL"`, optional `-d status=failed`). Details: `docs/builds.md` in the app repo.

## Forms on the host

With the default form delivery (PHP handler), every build has `/_forms/submit.php`, `challenge.php`, `forms.php` and an `.htaccess`. The examples above upload them like any file (rsync and lftp include dotfiles; the reusable workflow's artifact keeps hidden files). What the host needs, once:

- PHP 8.1 or newer for `/_forms/` (also inside `/_preview/`).
- `talored-forms.php` with the SMTP settings **above the web root**, e.g. next to `public_html` (`npx talored forms config > talored-forms.php`, then fill it in on the server). Never in the repo, never in `dist/`: the handler refuses a config inside the document root. Production deploys with `--delete` don't touch it, since it is outside the deploy folder.
- `.htaccess` in `/_forms/` denies `forms.php` (it holds the recipients); that needs `AllowOverride AuthConfig` or `All`. Where a host forbids it, Apache answers 500 for `/_forms/`: delete that `.htaccess` in the deploy job (PHP still never serves `forms.php` as text).

Details, ALTCHA, reCAPTCHA and testing: [forms.md](forms.md).

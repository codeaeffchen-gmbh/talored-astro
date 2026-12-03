# Building and deploying with GitHub Actions

`npx talored init` writes `.github/workflows/talored.yml`. The Talored CMS starts it after a publish (through the Talored GitHub App, `workflow_dispatch`); a push to `main` runs it too. It has two jobs:

1. **`build`**: our reusable workflow [`build.yml`](../.github/workflows/build.yml): checkout → `npm ci` → `talored schema push` (default branch, production builds only) → `astro build` pinned to the content version → `dist/` uploaded as the artifact `site`.
2. **`deploy`**: **yours**. It downloads the artifact and puts it on your hosting. Our responsibility ends at "site built" (concept 3).

The CMS shows *Building… → Deploying… → Live* (or *Failed* with a link to the run). "Deploying" starts when the job named **Talored build** has finished; "Live" when the whole workflow has.

## Inputs, variables, secrets

| | Name | Purpose |
|---|---|---|
| input | `target` | `production` (published content, web root) or `preview` (drafts, `/_preview/`, from M3) |
| input | `content_version` | release number (production) or space revision (preview); empty = current state |
| input | `build_id` | set by the CMS; part of the `run-name`, which is how the CMS finds the run. Keep the `run-name`. |
| variable | `TALORED_API_URL` | base URL of the CMS |
| secret | `TALORED_TOKEN` | delivery token |
| secret | `TALORED_PREVIEW_TOKEN` | preview token |
| secret | `TALORED_MANAGEMENT_TOKEN` | management token for the schema push (optional: without it the push is skipped) |

Options of the reusable workflow (`with:`): `working-directory` (Astro project in a subfolder), `node-version` (default 24), `schema-push` (default true), `cache-content` (default true: keeps `.astro/data-store.json` between runs so the loader only fetches what changed), `artifact-name` (default `site`).

**Concurrency:** production builds queue up, never cancelling a running deploy; a newer preview build cancels an older one.

**Schema push:** only non-breaking changes are applied. A breaking change fails the build; a developer runs `npx talored schema push --force` after checking the impact report.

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

## Without GitHub Actions

Hosts that build themselves (Netlify, Cloudflare Pages, Coolify, …) can be connected in the CMS with a **build hook URL** instead of the GitHub App. The CMS posts `target`, `content_version`, `build_id` and a signed `callback_url`; set `TALORED_RELEASE` / `TALORED_REVISION` from `content_version` in the build, and call the callback at the end (`curl -X POST "$CALLBACK_URL"`, optional `-d status=failed`). Details: `docs/builds.md` in the app repo.

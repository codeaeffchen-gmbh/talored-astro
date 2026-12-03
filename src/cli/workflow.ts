/**
 * The client repo's workflow, written by `talored init` to
 * .github/workflows/talored.yml. The Talored GitHub App starts it with
 * workflow_dispatch (inputs target, content_version, build_id); it calls our
 * reusable build workflow and, optionally, the client's own deploy job.
 */

/** The reusable workflow (this repo). Pin a release tag in client repos. */
export const REUSABLE_WORKFLOW = 'codeaeffchen-gmbh/talored-astro/.github/workflows/build.yml@v1';

export const DEPLOY_EXAMPLES = ['rsync', 'ftp', 'hook'] as const;
export type DeployExample = (typeof DEPLOY_EXAMPLES)[number];

const HEADER = `# Talored: builds the site when content is published in the CMS.
# Written by \`npx talored init\`; edit freely, but keep the inputs and the run-name:
# the CMS starts this workflow with them and recognises its runs by the run-name.
#
# Repository settings → Secrets and variables → Actions:
#   variable TALORED_API_URL           e.g. https://app.talored.ai
#   secret   TALORED_TOKEN             delivery token (published content)
#   secret   TALORED_PREVIEW_TOKEN     preview token (drafts, for preview builds)
#   secret   TALORED_MANAGEMENT_TOKEN  management token (schema push before production builds)
name: Talored

run-name: >-
  \${{ inputs.build_id && format('Talored {0} build {1} [talored:{2}]', inputs.target, inputs.content_version, inputs.build_id)
  || format('Talored build ({0})', github.event_name) }}

on:
  workflow_dispatch:
    inputs:
      target:
        description: production or preview
        type: choice
        options: [production, preview]
        default: production
      content_version:
        description: Release number (production) or revision (preview); empty = current
        type: string
        required: false
      build_id:
        description: Set by the CMS
        type: string
        required: false
  # Code changes on the main branch: push the schema and rebuild the current release.
  push:
    branches: [main]

permissions:
  contents: read

# Production builds queue up (never cancel a running deploy); a newer preview build replaces an older one.
concurrency:
  group: talored-\${{ inputs.target || 'production' }}
  cancel-in-progress: \${{ inputs.target == 'preview' }}

jobs:
  build:
    uses: ${REUSABLE_WORKFLOW}
    with:
      target: \${{ inputs.target || 'production' }}
      content_version: \${{ inputs.content_version }}
      api-url: \${{ vars.TALORED_API_URL }}
    secrets:
      TALORED_TOKEN: \${{ secrets.TALORED_TOKEN }}
      TALORED_PREVIEW_TOKEN: \${{ secrets.TALORED_PREVIEW_TOKEN }}
      TALORED_MANAGEMENT_TOKEN: \${{ secrets.TALORED_MANAGEMENT_TOKEN }}
`;

const NO_DEPLOY = `
  # Deploy: add your own job here (needs: build). Examples for rsync/SSH, FTP and
  # deploy hooks: \`npx talored init --deploy=rsync|ftp|hook\` or the @talored/astro docs.
  # Without a deploy job, the CMS shows the build as "Live" when the build is done.
`;

const DOWNLOAD = `    steps:
      - name: Download site
        uses: actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333 # v8.0.2
        with:
          name: \${{ needs.build.outputs.artifact-name }}
          path: dist
`;

const DEPLOY: Record<DeployExample, string> = {
    rsync: `
  # EXAMPLE, NOT SUPPORTED: adapt to your hosting. Secrets: DEPLOY_SSH_KEY (private key),
  # DEPLOY_SSH_HOST_KEYS (output of \`ssh-keyscan your-host\`); variables DEPLOY_SSH_TARGET
  # (user@host), DEPLOY_PATH (web root, e.g. /var/www/site/public).
  deploy:
    needs: build
    runs-on: ubuntu-latest
${DOWNLOAD}
      - name: Deploy with rsync
        env:
          SSH_KEY: \${{ secrets.DEPLOY_SSH_KEY }}
          HOST_KEYS: \${{ secrets.DEPLOY_SSH_HOST_KEYS }}
          SSH_TARGET: \${{ vars.DEPLOY_SSH_TARGET }}
          DEPLOY_PATH: \${{ vars.DEPLOY_PATH }}
          TARGET: \${{ inputs.target || 'production' }}
        run: |
          install -m 700 -d ~/.ssh
          printf '%s\\n' "$SSH_KEY" > ~/.ssh/id_deploy && chmod 600 ~/.ssh/id_deploy
          printf '%s\\n' "$HOST_KEYS" > ~/.ssh/deploy_host_keys
          # Preview builds go to /_preview/ (protect it, see the docs); production to the web root.
          if [ "$TARGET" = preview ]; then DEST="$DEPLOY_PATH/_preview/"; EXCLUDE=""; else DEST="$DEPLOY_PATH/"; EXCLUDE="--exclude=/_preview/"; fi
          rsync -az --delete $EXCLUDE -e "ssh -i ~/.ssh/id_deploy -o UserKnownHostsFile=~/.ssh/deploy_host_keys" dist/ "$SSH_TARGET:$DEST"
`,
    ftp: `
  # EXAMPLE, NOT SUPPORTED: adapt to your hosting. FTP has no atomic switch, visitors can
  # briefly see a half-updated site. Secrets: FTP_PASSWORD; variables FTP_SERVER, FTP_USERNAME,
  # FTP_DIR (web root, ending in /).
  deploy:
    needs: build
    runs-on: ubuntu-latest
${DOWNLOAD}
      - name: Deploy with lftp (FTPS)
        env:
          FTP_SERVER: \${{ vars.FTP_SERVER }}
          FTP_USERNAME: \${{ vars.FTP_USERNAME }}
          FTP_PASSWORD: \${{ secrets.FTP_PASSWORD }}
          FTP_DIR: \${{ vars.FTP_DIR }}
          TARGET: \${{ inputs.target || 'production' }}
        run: |
          sudo apt-get install -y -qq lftp
          if [ "$TARGET" = preview ]; then DEST="\${FTP_DIR}_preview/"; EXCLUDE=""; else DEST="$FTP_DIR"; EXCLUDE="--exclude ^_preview/"; fi
          lftp -u "$FTP_USERNAME,$FTP_PASSWORD" -e "set ftp:ssl-force true; mirror -R --delete --parallel=4 $EXCLUDE dist/ $DEST; quit" "$FTP_SERVER"
`,
    hook: `
  # EXAMPLE, NOT SUPPORTED: the host pulls and deploys the site itself (e.g. Ploi,
  # Coolify, Forge deploy hooks). Secret: DEPLOY_HOOK_URL. The CMS shows "Live" once
  # this workflow is done, i.e. when the host accepted the hook, not when it finished.
  deploy:
    needs: build
    runs-on: ubuntu-latest
    if: \${{ (inputs.target || 'production') == 'production' }}
    steps:
      - name: Call the deploy hook
        env:
          DEPLOY_HOOK_URL: \${{ secrets.DEPLOY_HOOK_URL }}
        run: curl --fail --silent --show-error -X POST "$DEPLOY_HOOK_URL"
`,
};

export function workflowFile(deploy?: DeployExample): string {
    return HEADER + (deploy ? DEPLOY[deploy] : NO_DEPLOY);
}

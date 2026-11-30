# Keep Up With AI

The short list of AI newsletters, YouTube channels, podcasts and X accounts worth following for software engineers, plus a hand-picked feed of the posts that matter. A static Astro site, curated locally in the studio.

## How it fits together

1. **Studio** (`studio/`, local only, http://127.0.0.1:4330) checks every source every 15 minutes and puts new posts in an inbox. You approve or skip them, optionally with a one-line note, and manage the source list.
2. **Publish** in the studio writes approved posts to `src/data/picks.json`, commits it together with any source edits (`src/data/sources.yaml`), and pushes.
3. **Netlify** rebuilds the site from the repo on every push. The site only changes when you publish (or push code).

The public home page shows only your published picks. Until you publish any, it falls back to the automatic stream of everything.

## Studio

    npm run studio          # run in the foreground

It's installed as a user service that starts at login:

    systemctl --user status keep-up-with-ai-studio
    systemctl --user restart keep-up-with-ai-studio     # after editing studio code
    journalctl --user -u keep-up-with-ai-studio -f      # logs

The unit file template is `studio/keep-up-with-ai-studio.service`: set `WorkingDirectory` to this folder, copy it to `~/.config/systemd/user/`, then run `systemctl --user enable --now keep-up-with-ai-studio`. Data lives in `studio/data/studio.db` (git-ignored). A desktop notification appears when new posts arrive.

Inbox keys: `j`/`k` move, `a` approve, `s` skip, `n` note (Enter approves with it), `o` open, `u` undo.

### How X accounts are read

X has no free API for this. The studio reads each account's free RSS from FxTwitter (`fxtwitter.com/<handle>/feed.xml`, with `fixupx.com` as a mirror). It retries because those feeds intermittently return 404. If both fail, it falls back to loading the profile logged out in headless Chromium (`studio/x-headless.mjs`, needs `/usr/bin/chromium` or `CHROMIUM_PATH`). Both are unofficial and can break. The paid fallback is the official X API (pay-per-use, roughly $3–15/month at this volume); `studio/x-source.mjs` is the only file to change.

## Site

    npm run dev       # http://localhost:4321
    npm run build     # output in dist/

Branding is in `src/site.config.ts`. Generated: `/`, `/s/<id>/` per source with a feed, `/feed.xml` (picks), `/keep-up-with-ai.opml` (all feeds), sitemap and robots.txt. The share image `public/og.png` is rendered from `scripts/og.svg` with `rsvg-convert -w 1200 -h 630 scripts/og.svg -o public/og.png`.

## Deploy (Netlify)

Connect the repo once: in Netlify, Add new site → Import an existing project → GitHub → `keep-up-with-ai`. The build settings come from `netlify.toml` (`npm run build`, publish `dist`). Netlify passes the site's primary URL to the build, so canonical links and the sitemap follow your custom domain once you add it under Domain management.

`.github/workflows/deploy.yml` still deploys to GitHub Pages as a stopgap; delete it and turn off Pages once Netlify is live.

# Keep Up With AI

**The short list for software engineers who want to keep up with AI.** A curated set of newsletters, YouTube channels, podcasts and X accounts worth your attention, plus a hand-picked feed of the posts that matter from them.

**→ [keep-up-with-ai.pages.dev](https://keep-up-with-ai.pages.dev/)**

These are my personal picks. Plenty of people would choose differently, and that's fine. These are the sources that have given me the best alpha and the most up-to-the-minute information: what I need to stay on the cutting edge while AI moves this fast. ([@shiftynick](https://x.com/shiftynick))

- **Subscribe** to the hand-picked posts by RSS: [`/feed.xml`](https://keep-up-with-ai.pages.dev/feed.xml)
- **Import every source** into your RSS reader in one step: [`/keep-up-with-ai.opml`](https://keep-up-with-ai.pages.dev/keep-up-with-ai.opml)
- **Suggest a source** or report a broken one: [open an issue](https://github.com/shiftynick/keep-up-with-ai/issues/new/choose)

## The sources

The list is short on purpose, and it's opinionated: these are the sources I actually rely on.

<!-- sources:start -->

### Newsletters & blogs

- **[TLDR AI](https://tldr.tech/ai)** · TLDR: A daily five-minute roundup of the AI launches, research and tools that matter to engineers.
- **[Latent Space](https://www.latent.space)** · swyx & Alessio Fanelli: The newsletter and podcast that named the "AI engineer". Deep interviews with the people building the tools you use.
- **[Interconnects](https://www.interconnects.ai)** · Nathan Lambert: How models are actually trained and post-trained, with a close eye on open models.
- **[Ahead of AI](https://magazine.sebastianraschka.com)** · Sebastian Raschka: Clear explanations of new LLM research and architectures, written for engineers rather than reviewers.
- **[Don't Worry About the Vase](https://thezvi.substack.com)** · Zvi Mowshowitz: Exhaustive weekly AI roundups covering every release, paper and argument, with sharp takes.

### YouTube

- **[Theo - t3.gg](https://www.youtube.com/channel/UCbRP3c757lWg9M-U7TyEkXA)** · Theo Browne: Fast, opinionated takes on new models and AI dev tools from a working web developer.
- **[AI Engineer](https://www.youtube.com/@aiDotEngineer)**: Talks from the AI Engineer conferences. Practitioners showing what works in production.
- **[AI Explained](https://www.youtube.com/@aiexplained-official)**: Careful breakdowns of each major model release, benchmarks read critically.
- **[Dwarkesh Patel](https://www.youtube.com/@DwarkeshPatel)**: Long, well-researched interviews with lab leaders and researchers about where this is all going.

### Podcasts

- **[The AI Daily Brief](https://podcasts.apple.com/us/podcast/the-ai-daily-brief-artificial-intelligence-news/id1680633614)** · Nathaniel Whittemore: A daily 20-minute rundown of the biggest AI news and what it means. The easiest way to stay current on a commute.
- **[Latent Space Podcast](https://podcasts.apple.com/us/podcast/latent-space-the-ai-engineer-podcast/id1674008350)** · swyx & Alessio Fanelli: Long technical interviews with the people building AI tools and infrastructure. The podcast for AI engineers.
- **[Practical AI](https://practicalai.fm)** · Daniel Whitenack & Chris Benson: Grounded conversations about putting AI to work in real products, light on hype.
- **[The Cognitive Revolution](https://www.cognitiverevolution.ai)** · Nathan Labenz: Deep, well-prepared interviews with founders and researchers across the whole AI stack.
- **[Machine Gods](https://www.npr.org/podcasts/g-s1-143588/machine-gods)** · NPR: News, analysis and interviews with the people building the AI future, twice a week.

### X accounts

- **[Chubby (@kimmonismus)](https://x.com/kimmonismus)**: Posts AI news and model releases as they happen, all day.
- **[Andrej Karpathy (@karpathy)](https://x.com/karpathy)**: Founding member of OpenAI, ex-Tesla AI. Sets the vocabulary ("vibe coding", "Software 2.0").
- **[Simon Willison (@simonw)](https://x.com/simonw)**: Live reactions to new releases, with links to the long-form writeup.
- **[swyx (@swyx)](https://x.com/swyx)**: Tracks the AI engineering ecosystem as it forms.
- **[Nathan Lambert (@natolambert)](https://x.com/natolambert)**: Post-training and open-model news from inside the work.
- **[Sebastian Raschka (@rasbt)](https://x.com/rasbt)**: Short, clear summaries of new architectures and papers.
- **[Logan Kilpatrick (@OfficialLoganK)](https://x.com/OfficialLoganK)**: Google AI Studio and Gemini API. First to post developer-facing launches.
- **[Artificial Analysis (@ArtificialAnlys)](https://x.com/ArtificialAnlys)**: Independent benchmarks of new models on intelligence, speed and price, posted as soon as they launch.

<!-- sources:end -->

## Suggest a source

Know a newsletter, channel, podcast or account that belongs here? [Suggest it](https://github.com/shiftynick/keep-up-with-ai/issues/new?template=suggest-source.yml). Good suggestions:

- publish regularly, and were active in the last month;
- are useful to engineers building with AI, not just AI news in general;
- add something the list doesn't already cover.

You can also open a pull request that edits [`src/data/sources.yaml`](src/data/sources.yaml); see [CONTRIBUTING.md](CONTRIBUTING.md).

## How it works

The site is a static [Astro](https://astro.build) build hosted on Cloudflare Pages. The source list lives in `src/data/sources.yaml`, and the hand-picked posts in `src/data/picks.json`.

Picks are chosen in a small local app, the studio (`studio/`). It checks every source every 15 minutes, collects new posts in an inbox, and lets the curator approve or skip each one and add a note. Publishing commits the picks, pushes, builds the site and uploads it to Cloudflare Pages.

Newsletters, blogs, YouTube and podcasts are read from their RSS feeds. X accounts come from FxTwitter's free per-profile feeds, with a logged-out headless browser as a fallback.

## Run your own

Fork it to make your own list for another topic.

    npm install
    npm run dev       # the site, at http://localhost:4321
    npm run studio    # the curation studio, at http://127.0.0.1:4330
    npm run check     # validate sources.yaml and test each feed
    npm run deploy    # build and upload to Cloudflare Pages (uses the Cloudflare CLI's login)

Edit `src/site.config.ts` for the name, tagline and curator, and `src/data/sources.yaml` for the list.

For push notifications when new posts arrive, create `studio/data/settings.json` with `{"ntfyTopic": "<a long random name>", "studioUrl": "<where you open the studio>"}` and subscribe to that topic in the [ntfy](https://ntfy.sh) app. To curate from your phone, expose the studio on a private network only, for example `tailscale serve --bg --https=4330 http://127.0.0.1:4330`. The studio has no login of its own, so never expose it publicly. The studio keeps its local database in `studio/data/` (git-ignored). To run it in the background on Linux, see `studio/keep-up-with-ai-studio.service`. The X fallback needs Chromium (`/usr/bin/chromium`, or set `CHROMIUM_PATH`).

## License

Code: [MIT](LICENSE). Curated content (the source list, notes and picks): [CC BY 4.0](LICENSE-CONTENT.md). Post titles and excerpts quoted from sources belong to their authors.

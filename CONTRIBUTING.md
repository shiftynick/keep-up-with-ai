# Contributing

Thanks for helping keep the list sharp. The most useful contributions are suggestions for sources, and reports about sources that have gone quiet, moved or stopped being useful.

## Suggest a source

The easiest way is the [suggestion form](https://github.com/shiftynick/keep-up-with-ai/issues/new?template=suggest-source.yml). A link and a sentence on why it's worth following are enough.

What makes a good fit:

- **Useful to engineers building with AI.** Practical, technical or genuinely insightful. Not general AI hype.
- **Active.** It posts regularly and has posted in the last month.
- **Adds something.** It covers a topic, format or perspective the list doesn't already have.
- **Has a feed.** Newsletters, blogs, YouTube channels and podcasts need RSS (most have it). X accounts are fine without one.

The list is deliberately short, so not every good source will make it in. That's not a judgment on the source.

## Report a problem

Use the [report form](https://github.com/shiftynick/keep-up-with-ai/issues/new?template=report-source.yml) for a broken link, a dead feed, or a source that no longer belongs. For anything else about the site, open a [general issue](https://github.com/shiftynick/keep-up-with-ai/issues/new?template=idea-or-bug.yml).

## Open a pull request

To add or change a source yourself, edit [`src/data/sources.yaml`](src/data/sources.yaml). Each entry looks like this:

```yaml
- id: latent-space            # lowercase letters, digits and dashes; unique
  name: Latent Space
  kind: newsletter            # newsletter | blog | youtube | podcast | x
  author: swyx & Alessio Fanelli   # optional
  url: https://www.latent.space
  feed: https://www.latent.space/feed     # RSS/Atom; not used for X
  note: One line on why an engineer should follow it.
```

For an X account, use `kind: x` and add `handle:` (without the @) instead of `feed`. For YouTube, the feed URL is `https://www.youtube.com/feeds/videos.xml?channel_id=<channel ID>`.

Before opening the PR, run:

    npm install
    npm run check

This validates the file and fetches the feed of every new or changed source. The same check runs on your pull request, and Netlify posts a preview of the site with your change. Please don't edit `src/data/picks.json` or the source list in `README.md`; both are generated.

## Code changes

Bug fixes and small improvements are welcome. For anything larger, open an issue first so we can agree on the approach. Run `npm run build` to make sure the site still builds.

By contributing, you agree that your code is released under the [MIT License](LICENSE) and your source descriptions under [CC BY 4.0](LICENSE-CONTENT.md). Please follow the [Code of Conduct](CODE_OF_CONDUCT.md).

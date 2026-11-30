// Branding lives here so a rename is a one-file change.
export const site = {
  name: 'Keep Up With AI',
  shortName: 'Keep Up With AI',
  tagline: 'The short list for software engineers: the newsletters, YouTube channels, podcasts and X accounts worth following, and a hand-picked feed of what matters from them.',
  description:
    'How to keep up with AI as a software engineer: a short, curated list of the best AI newsletters, YouTube channels, podcasts and X accounts, plus a hand-picked feed of the posts worth your time.',
  curator: { name: 'shiftynick', url: 'https://x.com/shiftynick' },
  repo: 'https://github.com/shiftynick/keep-up-with-ai',
  suggestUrl: 'https://github.com/shiftynick/keep-up-with-ai/issues/new?template=suggest-source.yml',
  reportUrl: 'https://github.com/shiftynick/keep-up-with-ai/issues/new?template=report-source.yml',
  // How many recent items to keep per source, and in the combined stream.
  perSource: 6,
  streamLimit: 60,
};

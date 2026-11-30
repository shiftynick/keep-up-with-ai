// Top-story tags per day, written by the studio (studio/stories.mjs) when you publish.
interface Story { tag: string; ids: string[] }
const files = import.meta.glob<{ default: { days?: Record<string, { stories: Story[] }> } }>('../data/stories.json', { eager: true });
const data = Object.values(files)[0]?.default ?? {};

export const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Stories for a day, keeping only posts still in the given list. */
export function storiesFor(day: string, ids: Set<string>) {
  return (data.days?.[day]?.stories ?? [])
    .map((s) => ({ tag: s.tag, slug: slugify(s.tag), ids: s.ids.filter((id) => ids.has(id)) }))
    .filter((s) => s.ids.length);
}


// Top-story tags per day, written by the studio (studio/stories.mjs) when you publish.
interface Story { tag: string; ids: string[] }
const files = import.meta.glob<{ default: { days?: Record<string, { stories: Story[]; labels?: Record<string, string> }> } }>('../data/stories.json', { eager: true });
const data = Object.values(files)[0]?.default ?? {};

export const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Stories for a day, keeping only posts still in the given list. */
export function storiesFor(day: string, ids: Set<string>) {
  return (data.days?.[day]?.stories ?? [])
    .map((s) => ({ tag: s.tag, slug: slugify(s.tag), ids: s.ids.filter((id) => ids.has(id)) }))
    .filter((s) => s.ids.length);
}


const labels = new Map<string, string>();
for (const d of Object.values(data.days ?? {})) for (const [id, label] of Object.entries(d.labels ?? {})) labels.set(id, label);

/** A few words saying what a post is (written by Haiku on Publish), if it has one. */
export const labelFor = (id: string) => labels.get(id);

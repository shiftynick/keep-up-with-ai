// Detects thread continuations: X posts that reply to a post by the same author. FxTwitter's
// per-post API reports what each post replies to. Only posts we haven't seen are looked up.
const API = 'https://api.fxtwitter.com';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const statusParts = (url) => {
  const m = url.match(/x\.com\/([^/]+)\/status\/(\d+)/i);
  return m ? { author: m[1], id: m[2] } : null;
};

/** @returns {Promise<{replyingTo: string|null, parentId: string|null} | null>} null if the lookup failed */
export async function lookupReply(url) {
  const p = statusParts(url);
  if (!p) return null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(`${API}/${p.author}/status/${p.id}`, { signal: AbortSignal.timeout(15_000), headers: { 'user-agent': 'feed-reader/1.0' } });
      if (res.ok) {
        const t = (await res.json()).tweet;
        if (t) return { replyingTo: t.replying_to ?? null, parentId: t.replying_to_status ?? null };
      }
    } catch {}
    await sleep(1500);
  }
  return null;
}

/**
 * Marks self-replies as thread parts (status "thread", hidden from the inbox) and records the
 * thread's first post in extra.threadRoot. `findRoot(statusId)` returns a known parent's root.
 * If the lookup fails, the post is kept as a normal post (fail open) and rechecked later.
 */
export async function classifyThreads(items, findRoot) {
  for (const i of items) {
    const p = statusParts(i.url);
    if (!p) continue;
    i.extra = { ...(i.extra ?? {}), statusId: p.id };
    if (Date.now() - new Date(i.date).getTime() > 3 * 864e5) continue; // goes to "old" anyway; skip the lookup
    const info = await lookupReply(i.url);
    if (!info) continue;
    i.extra.replyChecked = true;
    if (info.replyingTo && info.parentId && info.replyingTo.toLowerCase() === p.author.toLowerCase()) {
      i.status = 'thread';
      i.extra.threadRoot = findRoot(info.parentId) ?? info.parentId;
    }
    await sleep(250);
  }
  return items;
}

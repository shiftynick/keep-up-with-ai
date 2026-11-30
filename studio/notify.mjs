// Tells you when new posts reach the inbox: a desktop notification on this machine, and a
// push notification through ntfy (https://ntfy.sh) to your phone or any device subscribed
// to your private topic. Tapping it opens the studio.
import { execFile } from 'node:child_process';
import { settings } from './settings.mjs';

export async function notifyNew(fresh, sources) {
  const n = fresh.length;
  if (!n) return;
  const names = [...new Set(fresh.map((i) => sources.find((s) => s.id === i.sourceId)?.name).filter(Boolean))];
  const from = names.slice(0, 4).join(', ') + (names.length > 4 ? ` and ${names.length - 4} more` : '');
  const title = `${n} new post${n === 1 ? '' : 's'} to review`;
  const cfg = settings();
  const url = cfg.studioUrl || 'http://127.0.0.1:4330/';

  execFile('notify-send', ['-a', 'Keep Up With AI', title, `From ${from}`], () => {});

  if (cfg.ntfyTopic) {
    try {
      const res = await fetch(`${(cfg.ntfyServer || 'https://ntfy.sh').replace(/\/$/, '')}/${cfg.ntfyTopic}`, {
        method: 'POST',
        headers: { Title: title, Click: url, Tags: 'newspaper', Priority: 'default' },
        body: `From ${from}`,
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) console.warn(`[notify] ntfy returned HTTP ${res.status}`);
    } catch (err) {
      console.warn(`[notify] ntfy failed: ${err.message}`);
    }
  }
}

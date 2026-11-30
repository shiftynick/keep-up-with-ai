// A tiny file the pages poll to learn whether new picks have been published.
import { newestPick } from '../lib/feeds';

export function GET() {
  return new Response(JSON.stringify({ updated: newestPick ?? '' }), { headers: { 'content-type': 'application/json' } });
}

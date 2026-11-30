export function decode(s: string): string;
export function excerpt(html: string, max?: number): string;
type ParseOpts = { dedupe?: boolean; excerptMax?: number };
export function parseFeed(xml: string, source: { id: string; url: string }, opts?: ParseOpts): any[];
export function fetchFeed(source: { id: string; url: string; feed?: string }, limit?: number, opts?: ParseOpts): Promise<any[]>;

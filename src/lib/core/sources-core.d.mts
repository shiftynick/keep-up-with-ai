export const KINDS: string[];
export const kindLabel: Record<string, string>;
export function groupOf(kind: string): 'read' | 'watch' | 'listen' | 'follow';
export function validateSources(raw: unknown): any[];
export function serializeSources(list: any[]): string;
export function slugify(s: string): string;

// Local, git-ignored settings (studio/data/settings.json): notification topic, studio URL.
import { readFileSync } from 'node:fs';

const PATH = new URL('./data/settings.json', import.meta.url);
export function settings() {
  try {
    return JSON.parse(readFileSync(PATH, 'utf8'));
  } catch {
    return {};
  }
}

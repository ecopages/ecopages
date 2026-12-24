import { readFileSync } from 'node:fs';

export function formatYear(date: Date): string {
	return `formatted-year ${date.getFullYear()}`;
}

/** Server only: no Page renders it, so the browser must not receive it. */
export function readServerSecret(): string {
	return readFileSync('server-secret.txt', 'utf8');
}

import { dynamic, type ValidComponent } from '@solidjs/web';

/**
 * Turns intrinsic tag strings in an MDX `_components` or `MDXLayout` map into Solid 2 static `dynamic()` components so
 * member-expression JSX tags like `<_components.h1>` render with paired SSR and DOM hydration while function components
 * pass through unchanged.
 */
export function resolveMdxComponents<T extends Record<string, unknown>>(entries: T): T {
	const resolved: Record<string, unknown> = {};
	for (const key in entries) {
		if (!Object.hasOwn(entries, key)) continue;
		const value = entries[key];
		resolved[key] = typeof value === 'string' ? dynamic(() => value as ValidComponent, { static: true }) : value;
	}
	return resolved as T;
}

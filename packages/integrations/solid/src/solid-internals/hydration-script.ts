import { generateHydrationScript } from '@solidjs/web';
import { UnsupportedSolidError } from './unsupported-solid-error.ts';

/**
 * The content of Solid's own script, which defines `_$HY` and records events until the roots hydrate.
 *
 * @remarks
 * Solid writes it as markup. Core writes the tag instead, so the script carries the nonce of the request.
 */
export function readHydrationScript(markup: string = generateHydrationScript()): string {
	const content = /^<script>([\s\S]*?)<\/script>(?:<!--xs-->)?$/.exec(markup)?.[1];
	if (!content?.includes('window._$HY')) {
		throw new UnsupportedSolidError('wrote a hydration script @ecopages/solid cannot read');
	}
	return content;
}

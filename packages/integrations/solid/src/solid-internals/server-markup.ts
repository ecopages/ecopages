import { ssr } from '@solidjs/web';

/** Puts HTML in a Solid tree as it is, where Solid would escape a string. */
export function markup(html: string): unknown {
	return ssr(html as unknown as Parameters<typeof ssr>[0]);
}

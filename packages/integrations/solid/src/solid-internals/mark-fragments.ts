import { randomUUID } from 'node:crypto';
import { sharedConfig } from 'solid-js/internal';
import { UnsupportedSolidError } from './unsupported-solid-error.ts';

type SettleFragment = (value: string | undefined, error?: unknown, escaped?: unknown, failed?: boolean) => unknown;

/** The part of Solid's render context a `<Loading>` hands its content to. */
type FragmentContext = { registerFragment?: (key: string, options?: unknown) => SettleFragment };

/** The comments that stand at the start and the end of the content of a `<Loading>`. */
export type FragmentMarks = { start: string; end: string };

/** Marks no content can hold, because they are random and never leave the server. */
export function createFragmentMarks(): FragmentMarks {
	const id = randomUUID();
	return { start: `<!--eco-fragment-${id}-->`, end: `<!--/eco-fragment-${id}-->` };
}

/**
 * A view in which the content of each `<Loading>` stands between `marks` in the text Solid writes.
 *
 * @remarks
 * Solid writes late content as text between other text. Content can hold any HTML, so where it ends could only be
 * found by parsing as a browser does. Solid hands the content over before it writes it, which is where the marks go.
 */
export function markFragments(view: () => unknown, { start, end }: FragmentMarks): () => unknown {
	return () => {
		const context = sharedConfig.context as FragmentContext | undefined;
		const register = context?.registerFragment;
		if (!register) throw new UnsupportedSolidError('has no registerFragment in its render context');
		context.registerFragment = (key, options) => {
			const settle = register.call(context, key, options);
			return (value, error, escaped, failed = !!error) =>
				settle(value === undefined ? value : `${start}${value}${end}`, error, escaped, failed);
		};
		return view();
	};
}

/** Takes the marks off content, which Solid also writes into the shell or into other content. */
export function removeMarks(text: string, { start, end }: FragmentMarks): string {
	return text.replaceAll(start, '').replaceAll(end, '');
}

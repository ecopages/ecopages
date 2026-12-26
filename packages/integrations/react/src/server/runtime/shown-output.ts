import type { ReactNode } from 'react';

/** What a part shows: the output for its props and page, and the number of the request that asked for it. */
export type ShownOutput = {
	root: PromiseLike<ReactNode>;
	partKey: string;
	/** The document of the page the output belongs to. */
	from: Document | undefined;
	request: number;
};

let lastRequest = 0;

/** Numbers what a part shows in the order it was asked for. */
export const nextRequest = (): number => (lastRequest += 1);

/**
 * Puts the answer of a refresh in place of what a part shows, unless the part has moved on.
 *
 * @remarks
 * Answers may arrive in any order. One for other props, another page or an earlier request than the one on show would
 * take newer content back.
 */
export function showRefreshed(current: ShownOutput, answer: ShownOutput): ShownOutput {
	const isCurrent =
		answer.partKey === current.partKey && answer.from === current.from && answer.request > current.request;
	return isCurrent ? answer : current;
}

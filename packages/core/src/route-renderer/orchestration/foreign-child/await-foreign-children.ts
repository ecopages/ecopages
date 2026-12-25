import type { ForeignChildInterceptionInput } from '../../../eco/component-render-context.ts';
import { isThenable } from '../../../eco/component-render-output.ts';
import { shouldDelegateForeignChild } from './foreign-subtree-execution.service.ts';

/**
 * Waits for promises in the children passed to a Foreign Child, before it is queued.
 *
 * @remarks
 * A `normalizeForeignChildProps` hook for an Integration whose markup may be a promise, such as Kita: the owning
 * renderer would print one as text. The Foreign Child is then a promise in the host's own render, so the host waits
 * for it, or suspends on it, where it waits for its own async components.
 */
export function awaitForeignChildren(
	input: ForeignChildInterceptionInput,
): Record<string, unknown> | Promise<Record<string, unknown>> {
	const { children } = input.props;
	if (!shouldDelegateForeignChild(input) || !hasPromise(children)) return input.props;
	return settle(children).then((settled) => ({ ...input.props, children: settled }));
}

function hasPromise(value: unknown): boolean {
	return Array.isArray(value) ? value.some(hasPromise) : isThenable(value);
}

async function settle(value: unknown): Promise<unknown> {
	const settled = await value;
	return Array.isArray(settled) ? Promise.all(settled.map(settle)) : settled;
}

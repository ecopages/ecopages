import { findLostInJson, type LostInJson } from '@ecopages/core/integration';

/** Finds the first value JSON would drop or change, and calls an element of React by its name. */
export function findUnsendable(value: unknown, path: string): LostInJson | undefined {
	const lost = findLostInJson(value, path);
	const element = lost && /^(.*)\.\$\$typeof$/.exec(lost.path)?.[1];
	return element ? { what: 'a React element', path: element } : lost;
}

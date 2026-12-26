import { flush } from 'solid-js';

/**
 * Applies what each event did before the next one runs, for the events held while a root loaded.
 *
 * @remarks
 * They are replayed one after the other as soon as the root is hydrated. Solid applies updates in a microtask, so
 * without this the second click of `setCount(count() + 1)` would read the old count. The listeners capture, since not
 * every event bubbles, and they leave in the next task, when the replay is over.
 *
 * @param trigger - The trigger of the root as JSON.
 */
export function flushBetweenReplays(trigger: string): void {
	const { 'on:interaction': interaction = '' } = JSON.parse(trigger) as { 'on:interaction'?: string };
	const types = ['click', 'submit', ...interaction.split(',').map((type) => type.trim())];
	const apply = () => flush();
	for (const type of types) window.addEventListener(type, apply, true);
	setTimeout(() => {
		for (const type of types) window.removeEventListener(type, apply, true);
	});
}

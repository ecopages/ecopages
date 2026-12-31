import { describe, expect, test } from 'vitest';
import { buildResolvedLazyTriggers, type ResolvedLazyGroup } from './lazy-trigger-planning.ts';

const config = { identity: { id: 'cards', file: 'src/cards.tsx', integration: 'react' } };

const triggerId = (groups: ResolvedLazyGroup[]) => buildResolvedLazyTriggers(config, groups)[0]?.triggerId;

describe('buildResolvedLazyTriggers', () => {
	test('gives components of one file that load a script on different triggers their own ids', () => {
		const visible = triggerId([{ lazy: { 'on:visible': true }, scripts: ['/card.js'] }]);
		const clicked = triggerId([{ lazy: { 'on:interaction': 'click' }, scripts: ['/card.js'] }]);

		expect(visible).not.toBe(clicked);
	});

	test('tells apart which of two triggers loads which script', () => {
		const first = triggerId([
			{ lazy: { 'on:idle': true }, scripts: ['/a.js'] },
			{ lazy: { 'on:visible': true }, scripts: ['/b.js'] },
		]);
		const swapped = triggerId([
			{ lazy: { 'on:idle': true }, scripts: ['/b.js'] },
			{ lazy: { 'on:visible': true }, scripts: ['/a.js'] },
		]);

		expect(first).not.toBe(swapped);
	});

	test('keeps the id when the declaration order changes', () => {
		const idle: ResolvedLazyGroup = { lazy: { 'on:idle': true }, scripts: ['/a.js', '/b.js'] };
		const visible: ResolvedLazyGroup = { lazy: { 'on:visible': true }, scripts: ['/c.js'] };

		expect(triggerId([idle, visible])).toBe(triggerId([visible, { ...idle, scripts: ['/b.js', '/a.js'] }]));
	});
});

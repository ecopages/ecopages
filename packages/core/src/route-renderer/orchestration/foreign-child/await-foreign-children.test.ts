import { describe, expect, it } from 'vitest';
import type { EcoComponent } from '../../../types/contracts.ts';
import { awaitForeignChildren } from './await-foreign-children.ts';

const input = (children: unknown, targetIntegration = 'lit') => ({
	currentIntegration: 'kitajs',
	targetIntegration,
	component: (() => '') as unknown as EcoComponent,
	props: { title: 'Card', children },
});

describe('awaitForeignChildren', () => {
	it('waits for a promise, also in a list and in the content of another promise', async () => {
		const children = ['<h2>Title</h2>', [Promise.resolve('<p>a</p>')], Promise.resolve([Promise.resolve('b')])];

		await expect(awaitForeignChildren(input(children))).resolves.toEqual({
			title: 'Card',
			children: ['<h2>Title</h2>', ['<p>a</p>'], ['b']],
		});
	});

	it.each([['markup'], [['<p>a</p>', 7]], [undefined], [{ nodeType: 1 }]])(
		'returns the same props at once for children without a promise',
		(children) => {
			const given = input(children);

			expect(awaitForeignChildren(given)).toBe(given.props);
		},
	);

	it('leaves the children of a component of the same Integration alone', () => {
		const given = input(Promise.resolve('a'), 'kitajs');

		expect(awaitForeignChildren(given)).toBe(given.props);
	});
});

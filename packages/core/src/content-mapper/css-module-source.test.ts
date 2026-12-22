import { describe, expect, it } from 'vitest';
import { toCssModuleSource } from './css-module-source.ts';

/** Each mapped name as the pair of texts its mapping joins: the module's and the stylesheet's. */
function mappedNames(css: string, names: string[]): [string, string, number][] {
	const { text, mappings } = toCssModuleSource(css, Object.fromEntries(names.map((name) => [name, `x_${name}`])));
	return mappings.map(([start, length, original, originalLength]) => [
		text.slice(start, start + length),
		css.slice(original, original + originalLength),
		original,
	]);
}

describe('toCssModuleSource', () => {
	it('types each class on the default export and each identifier as a named export', () => {
		const { text } = toCssModuleSource('', { card: 'x_card', 'is-active': 'x_is-active', styles: 'x_styles' });

		expect(text).toBe(
			[
				'declare const _styles: {',
				'\treadonly "card": string;',
				'\treadonly "is-active": string;',
				'\treadonly "styles": string;',
				'};',
				'export default _styles;',
				'export declare const card: string;',
				'export declare const styles: string;',
				'',
			].join('\n'),
		);
	});

	it('maps both places a class is typed to its first selector', () => {
		const css = '.card { color: red; }\n.card:hover { color: blue; }\n';

		expect(mappedNames(css, ['card'])).toEqual([
			['"card"', 'card', 1],
			['card', 'card', 1],
		]);
	});

	it('skips a class name inside a comment or a string', () => {
		const css = '/* .card */\n.icon::after { content: ".card"; }\n.card { color: red; }\n';

		expect(mappedNames(css, ['card'])[0]).toEqual(['"card"', 'card', css.lastIndexOf('.card') + 1]);
	});

	it('finds an escaped class name', () => {
		expect(mappedNames('.w-1\\/2 { width: 50%; }\n', ['w-1/2'])).toEqual([['"w-1/2"', 'w-1\\/2', 1]]);
		expect(mappedNames('.\\31 0 { width: 10%; }\n', ['10'])).toEqual([['"10"', '\\31 0', 1]]);
	});

	it('types a class the stylesheet does not spell, without a mapping', () => {
		const css = '.button { &--primary { color: red; } }\n';

		expect(toCssModuleSource(css, { 'button--primary': 'x' }).text).toContain(
			'readonly "button--primary": string;',
		);
		expect(mappedNames(css, ['button--primary'])).toEqual([]);
	});
});

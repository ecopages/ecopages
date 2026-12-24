import { describe, expect, it } from 'vitest';
import { copyFieldValues } from './field-values.ts';

function render(html: string): HTMLElement {
	const root = document.createElement('main');
	root.innerHTML = html;
	return root;
}

/** The values of the fields in `to` once those of `from`, filled in with `typed` in document order, were copied. */
function copy(from: string, typed: readonly string[], to: string): string[] {
	const source = render(from);
	source.querySelectorAll('input').forEach((field, index) => (field.value = typed[index]!));
	const target = render(to);
	copyFieldValues([source], [target]);
	return Array.from(target.querySelectorAll('input'), (field) => field.value);
}

const q = '<input name="q">';

describe('copyFieldValues', () => {
	it('gives each form its own value when two hold a field with the same name', () => {
		const forms = `<form id="site">${q}</form><form id="orders">${q}</form>`;
		const swapped = `<form id="orders">${q}</form><form id="site">${q}</form>`;

		expect(copy(forms, ['a', 'b'], forms)).toEqual(['a', 'b']);
		expect(copy(forms, ['a', 'b'], swapped)).toEqual(['b', 'a']);
	});

	it('leaves the fields of a form that only one copy has empty', () => {
		const orders = `<form id="orders">${q}</form>`;

		expect(copy(`<form id="site">${q}</form>${orders}`, ['a', 'b'], orders)).toEqual(['b']);
		expect(copy(orders, ['b'], `<form id="site">${q}</form>${orders}`)).toEqual(['', 'b']);
	});

	it('leaves the fields with one name empty when a row was added or removed', () => {
		const row = '<input name="amount">';
		const title = '<input name="title">';

		expect(copy(`${title}${row}${row}`, ['t', '1', '2'], `${title}${row}`)).toEqual(['t', '']);
		expect(copy(`${title}${row}`, ['t', '1'], `${title}${row}${row}`)).toEqual(['t', '', '']);
	});

	it('leaves the fields of forms without a name empty when the number of forms changed', () => {
		const form = `<form>${q}</form>`;

		expect(copy(form, ['a'], form)).toEqual(['a']);
		expect(copy(`${form}${form}`, ['a', 'b'], form)).toEqual(['']);
	});

	it('keeps the value of a hidden input, such as a new token of the server', () => {
		const form = (token: string) => `<form><input type="hidden" name="token" value="${token}">${q}</form>`;

		expect(copy(form('old'), ['old', 'a'], form('new'))).toEqual(['new', 'a']);
	});

	it('does not take a field outside every form for one inside a form', () => {
		expect(copy(`${q}<form>${q}</form>`, ['a', 'b'], `<form>${q}</form>${q}`)).toEqual(['b', 'a']);
	});
});

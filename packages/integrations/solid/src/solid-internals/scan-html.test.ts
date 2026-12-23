import { describe, expect, it } from 'vitest';
import { readTags } from './scan-html.ts';

const names = (html: string) => [...readTags(html)].map(({ name, isEnd }) => `${isEnd ? '/' : ''}${name}`);

describe('readTags', () => {
	it.each([
		['quoted values', `<p title="</b>" data-a='>'><b>`, ['p', 'b']],
		['a value without quotes that holds one', '<a href=/find?q="x><b>', ['a', 'b']],
		['spaces around the sign', '<p title = "a > b"><b>', ['p', 'b']],
		['a comment', '<!-- <i> --><b>', ['b']],
		['an empty comment', '<!--><b>', ['b']],
		['the text of a script', '<script>"<i></b>"</SCRIPT ><b>', ['script', 'b']],
		['the text of a title', '<title><i></title><b>', ['title', 'b']],
		['a sign that starts no tag', '1 < 2 <3 </ <b>', ['b']],
		['a self-closing tag', '<br/><b/>', ['br', 'b']],
		['capital letters', '<TEMPLATE></Template>', ['template', '/template']],
		['a tag without an end', '<b><p title="', ['b']],
		['a script without an end', '<b><script>1<i>', ['b', 'script']],
	])('reads past %s', (_name, html, expected) => {
		expect(names(html)).toEqual(expected);
	});
});

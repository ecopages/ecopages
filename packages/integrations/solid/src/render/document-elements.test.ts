import { expect, it } from 'vitest';
import { findDocumentElement } from './document-elements.ts';

it.each([
	['<body _hk=1><main></main></body>', 'body'],
	['<header _hk=1></header><!--!$--><BODY class="a">x</BODY>', 'body'],
	['<html><head></head></html>', 'html'],
	['<p title="a > b">x</p><head></head>', 'head'],
])('finds the document element in %s', (html, element) => {
	expect(findDocumentElement(html)).toBe(element);
});

it.each([
	'<header></header><thead></thead><body-map></body-map>',
	'<p title="<body>">&lt;body></p>',
	`<p title='"<body class="a">'></p>`,
	'<!-- <body> --><p></p>',
	'<script type="module">const text = "<body>";</script>',
	'<textarea><body></textarea>',
])('finds none in %s', (html) => {
	expect(findDocumentElement(html)).toBeUndefined();
});

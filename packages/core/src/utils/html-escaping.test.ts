import { describe, expect, it } from 'vitest';
import { escapeHtml, escapeHtmlAttribute, escapeInlineScript, escapeXmlText } from './html-escaping.ts';

describe('markup escaping', () => {
	it('preserves context-specific escaping through the shared implementation', () => {
		const value = `&<>"'`;

		expect(escapeHtml(value)).toBe('&amp;&lt;&gt;&quot;&#39;');
		expect(escapeHtmlAttribute(value)).toBe("&amp;&lt;&gt;&quot;'");
		expect(escapeXmlText(value)).toBe('&amp;&lt;&gt;&quot;&apos;');
	});
});

describe('escapeInlineScript', () => {
	it('keeps a script from ending its element or entering the double-escaped state', () => {
		expect(escapeInlineScript(`a('</script>'); b('</SCRIPT >'); c('<!--');`)).toBe(
			`a('<\\/script>'); b('<\\/SCRIPT >'); c('<\\!--');`,
		);
	});

	it('leaves other markup characters as they are', () => {
		expect(escapeInlineScript(`if (a < b && c > "d") {}`)).toBe(`if (a < b && c > "d") {}`);
	});
});

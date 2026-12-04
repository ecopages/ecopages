function escapeMarkupContent(value: string, apostropheReference?: string): string {
	return value.replace(/[&<>"']/g, (character) => {
		switch (character) {
			case '&':
				return '&amp;';
			case '<':
				return '&lt;';
			case '>':
				return '&gt;';
			case '"':
				return '&quot;';
			default:
				return apostropheReference ?? character;
		}
	});
}

/**
 * Escapes a string for HTML text while retaining the numeric apostrophe reference.
 *
 * @param value Raw HTML text.
 * @returns Escaped HTML content.
 */
export function escapeHtml(value: string): string {
	return escapeMarkupContent(value, '&#39;');
}

/**
 * Escapes a string for safe use inside a double-quoted HTML attribute value.
 *
 * @param value Raw attribute value.
 * @returns Escaped attribute-safe string.
 */
export function escapeHtmlAttribute(value: string): string {
	return escapeMarkupContent(value);
}

/**
 * Escapes `</script` in the text of an inline `<script>`, so the text cannot end its element.
 *
 * @remarks
 * `<\/script` reads as the same characters inside a JavaScript string, a comment, a template literal or a regular
 * expression, and inside a JSON string.
 *
 * @param value Script or data text.
 * @returns Text safe to place between `<script>` and `</script>`.
 */
export function escapeScriptEnd(value: string): string {
	return value.replace(/<(\/script)/gi, '<\\$1');
}

/**
 * Escapes the text of an inline classic script so no sequence in it can end the element or enter the
 * double-escaped state of the HTML script data parser.
 *
 * @remarks
 * `<!--` reads as the same characters inside a JavaScript string or comment once a backslash is inserted. It is
 * not valid in JSON, so a data script takes {@link escapeScriptEnd} alone.
 */
export function escapeInlineScript(value: string): string {
	return escapeScriptEnd(value).replace(/<!--/g, '<\\!--');
}

/**
 * Escapes a string for safe use as XML text content (e.g. `<loc>` values).
 *
 * @param value Raw text node value.
 * @returns Escaped XML-safe string.
 */
export function escapeXmlText(value: string): string {
	return escapeMarkupContent(value, '&apos;');
}

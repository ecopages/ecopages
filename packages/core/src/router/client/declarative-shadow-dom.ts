/**
 * Attaches the declarative shadow roots of parsed markup, which the browser does only while it loads a document.
 */
export function attachDeclarativeShadowRoots(root: Element | Document | ShadowRoot): void {
	const templates = root.querySelectorAll<HTMLTemplateElement>('template[shadowrootmode], template[shadowroot]');

	for (const template of templates) {
		const mode = (template.getAttribute('shadowrootmode') || template.getAttribute('shadowroot')) as ShadowRootMode;
		const parent = template.parentElement;

		if (parent && !parent.shadowRoot) {
			const shadowRoot = parent.attachShadow({ mode });
			shadowRoot.appendChild(template.content);
			template.remove();

			attachDeclarativeShadowRoots(shadowRoot);
		}
	}
}

import { eco, type HtmlTemplateProps } from '@ecopages/core';

export default eco.html({
	render: ({ children, metadata, headContent }: HtmlTemplateProps) =>
		`<html lang="en"><head><title>${metadata.title}</title>${String(headContent ?? '')}</head><body>${String(children)}</body></html>`,
});

import type { JsxRenderable } from '@ecopages/jsx';

/** The frame of a plain text page, such as About: a heading and prose at a readable width. */
export function TextPage({ title, children }: { title: string; children: JsxRenderable }): JsxRenderable {
	return (
		<article class="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-8 md:px-8 md:py-12">
			<h1 class="text-3xl font-semibold tracking-tight">{title}</h1>
			{children}
		</article>
	);
}

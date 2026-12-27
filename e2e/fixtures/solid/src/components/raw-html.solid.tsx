/** @jsxImportSource @solidjs/web */
import { createMemo, createSignal, For, Loading } from 'solid-js';

/** Valid HTML in which a tag does not mean what it means elsewhere. */
export const RAW_HTML = [
	'<svg><title/></svg><b>after</b>',
	'<svg><style><b>x</b></style></svg><b>after</b>',
	'<svg><template><circle/></template></svg><b>after</b>',
	'<svg><foreignObject><title>a <b> b</title><style>p > a { color: red }</style></foreignObject></svg><b>after</b>',
	'<svg><![CDATA[</template>]]></svg><b>after</b>',
	'<svg><g><circle>',
	'<template id="eco-1-9"><b>x</b></template><b>after</b>',
];

function Raw(props: { html: string }) {
	const html = createMemo(async () => {
		await new Promise((resolve) => setTimeout(resolve, 100));
		return props.html;
	});
	const [count, setCount] = createSignal(0);
	return (
		<section>
			<div data-testid="raw" innerHTML={html()} />
			<button type="button" data-testid="raw-counter" onClick={() => setCount(count() + 1)}>
				{count()}
			</button>
		</section>
	);
}

export const RawHtml = () => (
	<For each={RAW_HTML}>
		{(html) => (
			<Loading fallback={<p>Loading</p>}>
				<Raw html={html} />
			</Loading>
		)}
	</For>
);

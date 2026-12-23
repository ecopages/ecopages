import { isServer } from '@solidjs/web';
import { createMemo, Loading } from 'solid-js';

/** The server has the content after a while; the browser reads it from the document. */
function Content() {
	const text = createMemo(async () => {
		await new Promise((resolve) => setTimeout(resolve, 300));
		return `from ${isServer ? 'server' : 'browser'}`;
	});
	return <p data-testid="late">{text()}</p>;
}

export function Late() {
	return (
		<Loading fallback={<p data-testid="late-fallback">Loading</p>}>
			<Content />
		</Loading>
	);
}

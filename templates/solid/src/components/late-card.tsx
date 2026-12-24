import type { JSX } from '@solidjs/web';
import { createMemo, Loading } from 'solid-js';

type LateCardProps = {
	title: string;
	/** Runs on the server while the Page renders. The browser gets the result with the HTML and does not run it. */
	load: () => Promise<string>;
	children?: JSX.Element;
};

function LateText(props: Pick<LateCardProps, 'load'>) {
	const text = createMemo(() => props.load());
	return <p class="section-desc">{text()}</p>;
}

/** A card that is sent with a fallback at once, and with its text and children when `load` is done. */
export function LateCard(props: LateCardProps) {
	return (
		<article class="showcase-card" aria-label={props.title}>
			<div class="card-body">
				<h2 class="section-title">{props.title}</h2>
				<Loading fallback={<p class="late-fallback">Loading {props.title.toLowerCase()}</p>}>
					<LateText load={props.load} />
					{props.children}
				</Loading>
			</div>
		</article>
	);
}

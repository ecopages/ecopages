import type { JSX } from '@solidjs/web';
import { createMemo, Errored, Loading } from 'solid-js';

type LateCardProps = {
	title: string;
	/** Runs on the server and in the browser, so its module holds nothing private. The browser shows the server's result. */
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
				<Errored fallback={<p class="section-desc">{props.title} did not load.</p>}>
					<Loading fallback={<p class="late-fallback">Loading {props.title.toLowerCase()}</p>}>
						<LateText load={props.load} />
						{props.children}
					</Loading>
				</Errored>
			</div>
		</article>
	);
}

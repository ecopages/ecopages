import { eco, type ErrorPageTemplateProps, isDevelopmentRuntime, withBasePath } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { BaseLayout } from '@/layouts/base-layout';
import './500.css';

const COPY_LABELS = { idle: 'Copy error', copied: 'Copied', failed: 'Copy failed' } as const;

function ErrorDiagnostics(props: Pick<ErrorPageTemplateProps, 'message' | 'stack'>) {
	const [copyState, setCopyState] = createSignal<keyof typeof COPY_LABELS>('idle');

	const copyDetails = async () => {
		const details = [props.message && `Message: ${props.message}`, props.stack && `Stack:\n${props.stack}`];
		try {
			await navigator.clipboard.writeText(details.filter(Boolean).join('\n\n'));
			setCopyState('copied');
		} catch {
			setCopyState('failed');
		}
		window.setTimeout(() => setCopyState('idle'), 2000);
	};

	return (
		<section class="error500__diagnostics" aria-label="Error diagnostics">
			<div class="error500__diagnostics-header">
				<span>Stack trace</span>
				<button type="button" onClick={copyDetails} aria-live="polite">
					{COPY_LABELS[copyState()]}
				</button>
			</div>
			<Show when={props.message}>
				<p class="error500__error-message">{props.message}</p>
			</Show>
			<Show when={props.stack}>
				<pre class="error500__stack">{props.stack}</pre>
			</Show>
		</section>
	);
}

export default eco.page<ErrorPageTemplateProps, JSX.Element>({
	layout: BaseLayout,
	metadata: () => ({ title: 'Something went wrong', description: 'The server hit an unexpected error.' }),

	render: (props) => (
		<div class="error500">
			<p class="error500__status">ERROR 500</p>
			<h1>Something went wrong</h1>
			<p>Our server hit an unexpected error. Please try again in a moment.</p>
			<a href={withBasePath('/')}>Back to the home page</a>
			<Show when={isDevelopmentRuntime() && (props.message || props.stack)}>
				<ErrorDiagnostics message={props.message} stack={props.stack} />
			</Show>
		</div>
	),
});

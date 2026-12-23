import { eco } from '@ecopages/core';

type ErrorMessageProps = {
	status: number;
	title: string;
	message: string;
};

/** The content the client error Pages share. */
export const ErrorMessage = eco.component<ErrorMessageProps>({
	render: ({ status, title, message }) => (
		<section class="page" data-testid={`error-page-${status}`}>
			<h1 class="page-title" safe>
				{title}
			</h1>
			<p class="page-lead max-w-2xl" safe>
				{message}
			</p>
			<p class="page-lead max-w-2xl">
				This is <span class="font-mono">{status}.kita.tsx</span> from the pages folder.
			</p>
			<div class="flex flex-wrap gap-3">
				<a href="/" class="button button--primary">
					Go back home
				</a>
				<a href="/patterns/guards/" class="button button--secondary">
					Back to the guards
				</a>
			</div>
		</section>
	),
});

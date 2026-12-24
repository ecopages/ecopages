import { eco, isDevelopmentRuntime } from '@ecopages/core';
import type { ErrorPageTemplateProps } from '@ecopages/core';
import { BaseLayout } from '@/layouts/base-layout';
import './500.css';

export default eco.page({
	layout: BaseLayout,
	metadata: () => ({ title: 'Something went wrong', description: 'The server hit an unexpected error.' }),
	dependencies: {
		scripts: [{ src: './500.script.ts' }],
	},

	render: ({ message, stack }: ErrorPageTemplateProps) => {
		const showDiagnostics = isDevelopmentRuntime() && Boolean(message || stack);
		return (
			<div class="error500">
				<p class="error500__status">ERROR 500</p>
				<h1>Something went wrong</h1>
				<p>Our server hit an unexpected error. Please try again in a moment.</p>
				{showDiagnostics ? (
					<radiant-error-details>
						<pre hidden>
							{[message ? `Message: ${message}` : '', stack ? `Stack:\n${stack}` : '']
								.filter(Boolean)
								.join('\n\n')}
						</pre>
						<div class="error500__diagnostics">
							<div class="error500__diagnostics-header">
								<span>Stack trace</span>
								<button type="button">Copy error</button>
							</div>
							{message ? <p class="error500__error-message">{message}</p> : null}
							{stack ? <pre class="error500__stack">{stack}</pre> : null}
						</div>
					</radiant-error-details>
				) : null}
			</div>
		);
	},
});

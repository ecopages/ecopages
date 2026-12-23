import { eco } from '@ecopages/core';
import { BaseLayout } from '@/layouts/base-layout';
import { getPageTestId } from '@/data/primary-links';

const commands = [
	{
		body: null,
		description: 'Checks the request middleware path and returns the request locals attached on the server.',
		headers: {},
		label: 'Ping with locals',
		method: 'GET',
		path: '/api/v1/ping',
	},
	{
		body: { message: 'hello kitchen sink', source: 'api-lab' },
		description: 'Posts JSON to the echo endpoint and confirms request parsing plus response serialization.',
		headers: {
			'content-type': 'application/json',
		},
		label: 'Echo payload',
		method: 'POST',
		path: '/api/v1/echo',
	},
	{
		body: null,
		description:
			'Fetches the same semantic-shell catalog record that powers the static route under /catalog/[slug].',
		headers: {},
		label: 'Catalog lookup',
		method: 'GET',
		path: '/api/v1/catalog/semantic-html',
	},
	{
		body: { text: 'request' },
		description: 'Searches the pattern titles with the HTTP QUERY method, a read whose search is in the body.',
		headers: {
			'content-type': 'application/json',
		},
		label: 'Catalog search',
		method: 'QUERY',
		path: '/api/v1/catalog/search',
	},
	{
		body: null,
		description: 'Exercises the grouped admin route with the role header needed by the admin middleware.',
		headers: {
			'x-kitchen-role': 'admin',
		},
		label: 'Admin list',
		method: 'GET',
		path: '/api/v1/admin/announcements',
	},
	{
		body: {
			message: 'Grouped handler mutation path exercised',
			title: 'Fresh deploy',
		},
		description: 'Creates a new announcement through the grouped admin handler so you can see mutable JSON output.',
		headers: {
			'content-type': 'application/json',
			'x-kitchen-role': 'admin',
		},
		label: 'Admin create',
		method: 'POST',
		path: '/api/v1/admin/announcements',
	},
] as const;

const initialCommand = commands[0];

export default eco.page({
	dependencies: {
		scripts: [
			{
				src: './api-lab.script.ts',
				attributes: {
					'data-eco-rerun': 'true',
				},
			},
		],
		stylesheets: ['./api-lab.css'],
	},
	layout: BaseLayout,
	metadata: () => ({
		title: 'API lab',
		description: 'Manual entry points for the explicit API handlers and grouped admin routes.',
	}),
	render: () => (
		<div class="page" data-testid={getPageTestId('/api-lab')}>
			<header class="page-header">
				<h1 class="page-title">API lab</h1>
				<p class="page-lead">
					JSON handlers registered in <span class="font-mono">app.ts</span>, two of them in a group guarded by
					admin middleware. Select a request to send it.
				</p>
			</header>
			<div class="api-lab__workspace-grid">
				<div class="api-lab__commands" data-api-command-list>
					{commands.map((command, index) => (
						<button
							type="button"
							class="api-lab__command"
							data-api-command="true"
							data-body={command.body ? JSON.stringify(command.body) : ''}
							data-description={command.description}
							data-headers={JSON.stringify(command.headers)}
							data-label={command.label}
							data-method={command.method}
							data-path={command.path}
							aria-pressed={index === 0 ? 'true' : 'false'}
						>
							<span class="api-lab__command-method">{command.method}</span>
							<span class="api-lab__command-title">{command.label}</span>
							<span class="api-lab__command-path">{command.path}</span>
						</button>
					))}
				</div>
				<section class="api-lab__viewer card" data-api-response-viewer data-api-lab-runtime="server">
					<div class="space-y-1">
						<h2 class="section-title" data-response-label>
							{initialCommand.label}
						</h2>
						<p class="page-lead" data-response-description>
							{initialCommand.description}
						</p>
					</div>
					<pre class="api-lab__code">
						<code data-response-request></code>
					</pre>
					<div class="flex flex-wrap gap-4 border-t border-border pt-3 text-sm">
						<p>
							<span class="label">Status </span>
							<span data-response-status>Ready</span>
						</p>
						<p>
							<span class="label">Time </span>
							<span data-response-time>0 ms</span>
						</p>
					</div>
					<pre class="api-lab__code api-lab__code--body">
						<code data-response-body>Select a request to send it.</code>
					</pre>
					<details>
						<summary class="label cursor-pointer">Response headers</summary>
						<pre class="api-lab__code mt-2">
							<code data-response-headers>No response yet.</code>
						</pre>
					</details>
					<p class="sr-only" aria-live="polite" data-response-announcement></p>
				</section>
			</div>
		</div>
	),
});

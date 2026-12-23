/** @jsxImportSource @ecopages/jsx */
import { eco } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import { BaseLayout } from '@/layouts/base-layout';
import { ReactScriptApp } from '@/components/react-script-app/react-script-app.eco';

export default eco.page<{}, JsxRenderable>({
	layout: BaseLayout,
	metadata: () => ({
		title: 'React App From A Script',
		description: 'A React counter that a client script mounts with createRoot on an Ecopages JSX Page.',
	}),
	render: () => (
		<div class="page" data-testid="page-react-script-app">
			<header class="page-header">
				<h1 class="page-title">React script</h1>
				<p class="page-lead">
					No React Page or island: a <code>.script.tsx</code> file mounts the React counter in the browser.
				</p>
			</header>
			<section class="card max-w-md">
				<ReactScriptApp />
			</section>
		</div>
	),
});

import { eco } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import { insetControls } from '../lib/settings';

export default eco.html<JsxRenderable>({
	render: ({ children, metadata, headContent }) => (
		<html lang="en" data-rui-theme="zed" data-inset-controls={insetControls ? 'true' : undefined}>
			<head>
				<meta charset="utf-8" />
				<meta name="viewport" content="width=device-width, initial-scale=1" />
				<meta name="color-scheme" content="light dark" />
				<title>{metadata.title}</title>
				{headContent}
			</head>
			{children}
		</html>
	),
});

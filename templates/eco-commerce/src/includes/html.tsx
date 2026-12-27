import { eco } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import { Head } from '@/includes/head';

export default eco.html<JsxRenderable>({
	render: ({ children, metadata }) => (
		<html lang="en">
			<Head metadata={metadata} />
			{children as 'safe'}
		</html>
	),
});

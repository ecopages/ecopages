/** @jsxImportSource @ecopages/jsx */
import { eco } from '@ecopages/core';

/**
 * A mount point for a React app that a client script starts, with no React Page or island around it.
 *
 * @remarks
 * The browser runs a module once per document, so `data-eco-rerun` makes the script mount again when a client navigation
 * comes back to the page.
 */
export const ReactScriptApp = eco.component({
	dependencies: {
		scripts: [{ src: './react-script-app.script.tsx', attributes: { 'data-eco-rerun': 'true' } }],
	},
	render: () => <div data-testid="react-script-app" data-react-script-app />,
});

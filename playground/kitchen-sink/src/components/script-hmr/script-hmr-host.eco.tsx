/** @jsxImportSource @ecopages/jsx */
import { eco } from '@ecopages/core';

export const ScriptHmrHost = eco.component({
	dependencies: {
		scripts: ['./script-hmr-marker.eco.tsx', './script-hmr-widget.script.tsx'],
	},
	render: () => (
		<>
			<script-hmr-marker />
			<script-hmr-widget />
		</>
	),
});

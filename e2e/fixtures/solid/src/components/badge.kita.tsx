import { eco } from '@ecopages/core';
import type { Children } from '@kitajs/html';

export const Badge = eco.component<{ label: string; children?: Children }>({
	render: ({ label, children }) => (
		<div data-testid={`badge-${label}`} data-kita>
			<b safe>{label}</b>
			{children as 'safe'}
		</div>
	),
});

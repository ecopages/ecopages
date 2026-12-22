import { eco } from '@ecopages/core';

export const KitaBadge = eco.component<{ label: string }>({
	render: ({ label }) => (
		<b data-kita={label} safe>
			{label}
		</b>
	),
});

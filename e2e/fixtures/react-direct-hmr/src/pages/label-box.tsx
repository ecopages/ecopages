import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { LabelBox } from '@/components/label-box.kita';

export default eco.page<{}, ReactNode>({
	metadata: () => ({ title: 'Label box', description: 'A React Page with a Kita Component that prints a constant' }),
	render: () => (
		<main>
			<LabelBox />
		</main>
	),
});

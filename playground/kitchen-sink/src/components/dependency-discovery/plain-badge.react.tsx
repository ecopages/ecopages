/** @jsxImportSource react */

import { eco } from '@ecopages/core';
import './plain-badge.css';
import { PlainCard } from './plain-card.react';

export const PlainBadge = eco.component({
	render: () => (
		<div className="discovery-plain-badge">
			<PlainCard label="Badge card" />
		</div>
	),
});

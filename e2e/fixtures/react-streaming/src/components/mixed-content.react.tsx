/** @jsxImportSource react */
import type { PageQuery } from '@ecopages/core';
import { useContext } from 'react';
import { SiteName } from '../layouts/outer.layout.react.tsx';
import { waitFor } from '../lib/gates.ts';
import { Counter } from './counter.react.tsx';
import { GeneratedId } from './generated-id.react.tsx';
import { KitaBadge } from './kita-badge.kita.tsx';
import { Slow } from './slow.react.tsx';

/** React content with Kita Components in the shell and in a boundary. */
export function MixedContent({ query }: { query?: PageQuery }) {
	return (
		<section>
			<h1>{useContext(SiteName)}</h1>
			<GeneratedId name="page" />
			<KitaBadge label="page" />
			<Counter name="page-counter" />
			<Slow name="mixed" after={waitFor(query?.gate, 'mixed')}>
				<KitaBadge label="late" />
				<GeneratedId name="late" />
				<Counter name="late-counter" />
			</Slow>
		</section>
	);
}

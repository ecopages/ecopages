/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { REPORT_TITLE } from '../lib/titles.ts';
import { ReactFrameTitle } from './react-frame-title.react.tsx';

/** With children it is static HTML on a Page of another Integration. */
export const ReactFrame = eco.component<{ children?: ReactNode }, ReactNode>({
	render: ({ children }) => (
		<section data-testid="frame" aria-label={REPORT_TITLE}>
			<ReactFrameTitle />
			{children}
		</section>
	),
});

export const FRAME_NAME = 'frame';

/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { Toggle } from './toggle.react.tsx';

/** The island of a third module. */
export const ThirdExtra = eco.component<{ name: string }, ReactNode>({
	render: ({ name }) => <Toggle name={`${name}-third-extra`} />,
});

/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { Toggle } from './toggle.react.tsx';

/** Two islands of one module. */
export const FirstExtra = eco.component<{ name: string }, ReactNode>({
	render: ({ name }) => <Toggle name={`${name}-first-extra`} />,
});

export const SecondExtra = eco.component<{ name: string }, ReactNode>({
	render: ({ name }) => <Toggle name={`${name}-second-extra`} />,
});

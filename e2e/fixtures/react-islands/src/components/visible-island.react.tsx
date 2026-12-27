/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { Counter, type CounterProps } from './counter.react.tsx';

export const VisibleIsland = eco.component<CounterProps, ReactNode>({
	island: { 'on:visible': true },
	render: ({ name }) => <Counter name={name} />,
});

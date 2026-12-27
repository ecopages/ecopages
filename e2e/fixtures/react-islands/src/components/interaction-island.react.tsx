/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { Counter, type CounterProps } from './counter.react.tsx';

export const InteractionIsland = eco.component<CounterProps, ReactNode>({
	island: { 'on:interaction': 'mouseenter,focusin' },
	render: ({ name }) => <Counter name={name} />,
});

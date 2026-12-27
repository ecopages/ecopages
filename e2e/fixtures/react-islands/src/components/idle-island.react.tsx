/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { Counter, type CounterProps } from './counter.react.tsx';

export const IdleIsland = eco.component<CounterProps, ReactNode>({
	island: { 'on:idle': true },
	render: ({ name }) => <Counter name={name} />,
});

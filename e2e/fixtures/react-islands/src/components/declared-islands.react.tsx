/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { Counter, type CounterProps } from './counter.react.tsx';

const render = ({ name }: CounterProps) => <Counter name={name} />;

export const LoadIsland = eco.component<CounterProps, ReactNode>({ island: true, render });
export const NoIsland = eco.component<CounterProps, ReactNode>({ render });

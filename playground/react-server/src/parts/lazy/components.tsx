import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { Stepper } from '../../controls/stepper';

/**
 * Components whose lazy script loads when the visitor clicks what they rendered. Each has a script of its own.
 */
const onClick = (name: string) => ({
	scripts: [{ src: `./${name}.script.ts`, lazy: { 'on:interaction': 'click' } }],
});

const Box = ({ name }: { name: string }) => <p data-testid={`lazy-${name}`}>{name}</p>;

/** Its root is another component. */
export const WrappedCard = eco.component<object, ReactNode>({
	dependencies: onClick('wrapped'),
	render: () => <Box name="wrapped" />,
});

/** Its root is an element. */
export const ElementCard = eco.component<object, ReactNode>({
	dependencies: onClick('element'),
	render: () => <p data-testid="lazy-element">element</p>,
});

/** Only a refresh shows it. */
export const LateCard = eco.component<object, ReactNode>({
	dependencies: onClick('late'),
	render: () => <Box name="late" />,
});

/** Its root is a client component. */
export const ClientCard = eco.component<object, ReactNode>({
	dependencies: onClick('client'),
	render: () => <Stepper label="lazy-client" />,
});

export const FunctionStepper = eco.component<object, ReactNode>({
	dependencies: onClick('stepper'),
	render: () => <Stepper label="lazy-function" />,
});

export const FunctionCard = eco.component<object, ReactNode>({
	dependencies: onClick('card'),
	render: () => <Box name="card" />,
});

export const FunctionPanel = eco.component<object, ReactNode>({
	dependencies: onClick('panel'),
	render: () => <p data-testid="lazy-panel">panel</p>,
});

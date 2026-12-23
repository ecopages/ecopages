/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';

export const FailingCounter = eco.component<object, ReactNode>({
	render: () => {
		throw new Error('The counter service is down');
	},
});

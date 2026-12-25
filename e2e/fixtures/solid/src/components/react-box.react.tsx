/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';

export const ReactBox = eco.component<{ children?: ReactNode }, ReactNode>({
	render: ({ children }) => <div data-testid="box">{children}</div>,
});

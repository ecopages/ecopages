import type { EcoPagesElement, LayoutProps } from '@ecopages/core';
import { html } from 'lit';
import { recordEvaluation } from '../lib/evaluation-log';

recordEvaluation('lit-layout');

export function LitLayout({ children }: LayoutProps<EcoPagesElement>) {
	return html`<div data-layout="lit">${children}</div>` as unknown as EcoPagesElement;
}

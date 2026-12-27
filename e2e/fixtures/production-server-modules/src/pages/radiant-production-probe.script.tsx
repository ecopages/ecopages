/** @jsxImportSource @ecopages/jsx */
import { RadiantElement, customElement } from '@ecopages/radiant';
import HelloSsrDefault, { HelloSsr } from './hello.script.ts';
import LitPage from './lit.lit.tsx';
import { LitLayout } from '../layouts/lit-layout.lit.tsx';
import { countEvaluations } from '../lib/evaluation-log.ts';

if (HelloSsrDefault !== HelloSsr) {
	throw new Error('The SSR script shared module did not preserve its exports.');
}

const layoutEvaluations = countEvaluations('lit-layout');
if (LitPage.config?.layouts?.[0] !== LitLayout || layoutEvaluations > 1) {
	throw new Error(
		`The SSR script did not reuse the collected Lit Page and layout module instances (layout match: ${LitPage.config?.layouts?.[0] === LitLayout}, layout evaluations: ${layoutEvaluations}).`,
	);
}

class RadiantProductionProbe extends RadiantElement {
	override render() {
		return <span data-radiant-production-probe="true">radiant-production-probe</span>;
	}
}

customElement('radiant-production-probe')(RadiantProductionProbe);

import type { JsxCustomElementAttributes, JsxRenderable } from '@ecopages/jsx';
import type {} from '../elements/code-tabs.tsx';
import { highlightCodeTab } from './highlight-code-tab.ts';
import type { RadiantCodeTabsProps } from './types.ts';

export type CodeTabsProps = JsxCustomElementAttributes<HTMLElement, RadiantCodeTabsProps>;

/**
 * Tabs of code with a Copy button each. A page or an MDX file passes inline `{ id, label, code }` tabs, which the
 * server highlights with the themes of fenced blocks.
 *
 * @remarks
 * It renders the `radiant-code-tabs` element, which the site's Browser Script registers by importing
 * `@ecopages/docs-kit/elements/code-tabs`; its styles are `@ecopages/docs-kit/css/code-tabs.css`. Extraction writes
 * each tab as a fenced block in the Markdown twin through the kit's built-in rule for this module, so a site
 * registers nothing for it.
 */
export function CodeTabs(props: CodeTabsProps): JsxRenderable {
	const className = props.class ? `unstyled ${props.class}` : 'unstyled';
	const tabs = props.tabs?.map((tab) => ('html' in tab ? tab : highlightCodeTab(tab)));

	return (
		<radiant-code-tabs
			class={className}
			name={props.name}
			prop:label={props.label}
			prop:tabs={tabs}
			prop:copyLabel={props.copyLabel}
			prop:defaultSelectedKey={props.defaultSelectedKey}
			prop:selectedKey={props.selectedKey}
		/>
	);
}

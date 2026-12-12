import type { JsxRenderable } from '@ecopages/jsx';
import type { DocsCopyForLlmProps } from '../elements/copy-for-llm.tsx';

export type CopyForLlmProps = DocsCopyForLlmProps;

/**
 * The Copy for LLM button `docsLayout()` puts beside the breadcrumb of a page with a Markdown twin.
 *
 * @remarks
 * It renders the `docs-copy-for-llm` element, which `@ecopages/docs-kit/elements` registers.
 */
export function CopyForLlm({ llmUrl, label = 'Copy for LLM' }: CopyForLlmProps): JsxRenderable {
	return <docs-copy-for-llm prop:llmUrl={llmUrl} prop:label={label} />;
}

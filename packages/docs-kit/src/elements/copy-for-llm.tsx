import type { JsxCustomElementAttributes, JsxRenderable } from '@ecopages/jsx';
import { RadiantElement } from '@ecopages/radiant/core/radiant-element';
import { customElement } from '@ecopages/radiant/decorators/custom-element';
import { onEvent } from '@ecopages/radiant/decorators/on-event';
import { prop } from '@ecopages/radiant/decorators/prop';
import { state } from '@ecopages/radiant/decorators/state';
import { RuiButton } from '@ecopages/radiant-ui/button';
import { COPY_FEEDBACK_MS, copyTextToClipboard } from '@ecopages/docs-kit/components';

export type DocsCopyForLlmProps = {
	/** The URL of the page's Markdown twin, under the app's `basePath`. */
	llmUrl: string;
	label?: string;
};

const ICON_ATTRIBUTES = {
	xmlns: 'http://www.w3.org/2000/svg',
	width: '16',
	height: '16',
	viewBox: '0 0 24 24',
	fill: 'none',
	stroke: 'currentColor',
	'stroke-width': '2',
	'stroke-linecap': 'round',
	'stroke-linejoin': 'round',
	'aria-hidden': 'true',
} as const;

const sparkleIcon = (
	<svg {...ICON_ATTRIBUTES}>
		<path d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z" />
		<path d="M20 2v4" />
		<path d="M22 4h-4" />
		<circle cx="4" cy="20" r="2" />
	</svg>
);

const checkIcon = (
	<svg {...ICON_ATTRIBUTES}>
		<path d="M5 12l5 5l10 -10" />
	</svg>
);

/**
 * The Copy for LLM button: fetches the page's Markdown twin and copies it to the clipboard.
 *
 * @remarks
 * The result shows on the button as `data-copied` or `data-copy-error` for `copy-for-llm.css`, and in its own live
 * region, for `COPY_FEEDBACK_MS`. A client navigation resets it, since `data-eco-persist` is not set and the router
 * may keep the element when the next page renders the same button.
 *
 * While it copies the button is `aria-disabled`, not `disabled`: a browser drops focus from a button that becomes
 * `disabled`, so a keyboard user would lose their place. `handleCopy` ignores a second activation.
 */
@customElement('docs-copy-for-llm')
export class DocsCopyForLlmElement extends RadiantElement {
	@prop({ type: String, attribute: 'llm-url' }) llmUrl = '';
	@prop({ type: String }) label = 'Copy for LLM';
	@state copyState: 'idle' | 'copied' | 'error' = 'idle';
	@state copying = false;

	private resetTimeoutId: number | undefined;

	override disconnectedCallback(): void {
		window.clearTimeout(this.resetTimeoutId);
		super.disconnectedCallback();
	}

	@onEvent({ document: true, type: 'eco:after-swap' })
	onAfterSwap(): void {
		window.clearTimeout(this.resetTimeoutId);
		this.copyState = 'idle';
	}

	handleCopy = async (event: Event): Promise<void> => {
		if (!this.llmUrl || this.copying) return;
		const trigger = event.currentTarget as HTMLElement;
		this.copying = true;
		this.copyState = 'idle';
		try {
			const response = await fetch(this.llmUrl);
			if (!response.ok) {
				this.copyState = 'error';
				return;
			}
			await copyTextToClipboard(await response.text(), trigger);
			this.copyState = 'copied';
		} catch {
			this.copyState = 'error';
		} finally {
			this.copying = false;
			window.clearTimeout(this.resetTimeoutId);
			this.resetTimeoutId = window.setTimeout(() => {
				this.copyState = 'idle';
			}, COPY_FEEDBACK_MS);
		}
	};

	private statusMessage(): string {
		if (this.copyState === 'copied') return 'Page copied for LLM';
		return this.copyState === 'error' ? 'Could not copy page' : '';
	}

	override render(): JsxRenderable {
		return (
			<>
				<RuiButton
					type="button"
					size="sm"
					variant="outline"
					class="docs-copy-for-llm"
					aria-label={this.label}
					data-testid="copy-for-llm"
					data-copied={this.copyState === 'copied' ? 'true' : 'false'}
					data-copy-error={this.copyState === 'error' ? 'true' : 'false'}
					aria-disabled={this.copying ? 'true' : undefined}
					on:click={this.handleCopy}
				>
					<span class="docs-copy-for-llm__icon docs-copy-for-llm__icon--sparkle" aria-hidden="true">
						{sparkleIcon}
					</span>
					<span class="docs-copy-for-llm__icon docs-copy-for-llm__icon--check" aria-hidden="true">
						{checkIcon}
					</span>
					<span class="docs-copy-for-llm__label">{this.label}</span>
				</RuiButton>
				<span class="docs-copy-for-llm__status" aria-live="polite">
					{this.statusMessage()}
				</span>
			</>
		);
	}
}

declare module '@ecopages/jsx' {
	interface JsxCustomIntrinsicElements {
		'docs-copy-for-llm': JsxCustomElementAttributes<DocsCopyForLlmElement, Partial<DocsCopyForLlmProps>>;
	}
}

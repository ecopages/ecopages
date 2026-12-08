import type { JsxCustomElementAttributes } from '@ecopages/jsx';
import { unsafeHtml } from '@ecopages/jsx/jsx-runtime';
import { RuiButton } from '@ecopages/radiant-ui/button';
import { RuiTab, RuiTabList, RuiTabPanel, RuiTabPanels, RuiTabs } from '@ecopages/radiant-ui/tabs';
import { RadiantElement, customElement, onEvent, prop, state } from '@ecopages/radiant';
import { COPY_ICON_ATTRIBUTES, COPY_ICON_SHAPES } from '@ecopages/docs-kit/components';
import { renderTabLabel } from './code-tab-icons';

/**
 * Plain-text tabs escape `code`; the docs `CodeTabs` wrapper turns them into rich tabs on the server. Rich tabs pass highlighted HTML in `html` and
 * clipboard text in `content` — strings survive host-attribute JSON round-trips;
 * JSX/`unsafeHtml` brands do not.
 */
export type RadiantCodeTabItem =
	| {
			id: string;
			label: string;
			code: string;
			/** Pierre language of `code`. Inferred from the label and the source when omitted. */
			lang?: string;
	  }
	| {
			id: string;
			label: string;
			html: string;
			content: string;
	  };

export type RadiantCodeTabsProps = {
	name?: string;
	label?: string;
	tabs?: RadiantCodeTabItem[];
	copyLabel?: string;
	defaultSelectedKey?: string;
	selectedKey?: string;
};

/** How long a copy result stays in the live region before it is cleared, so a repeated copy is announced again. */
const COPY_STATUS_TIMEOUT_MS = 2000;

function CopyIcons() {
	return (
		<>
			{(Object.keys(COPY_ICON_SHAPES) as (keyof typeof COPY_ICON_SHAPES)[]).map((kind) => (
				<svg {...COPY_ICON_ATTRIBUTES} data-copy-icon={kind}>
					{COPY_ICON_SHAPES[kind].map((shape) =>
						shape.tag === 'rect' ? <rect {...shape.attributes} /> : <path {...shape.attributes} />,
					)}
				</svg>
			))}
		</>
	);
}

function isRichTab(tab: RadiantCodeTabItem): tab is Extract<RadiantCodeTabItem, { html: string; content: string }> {
	return 'html' in tab;
}

function tabClipboardText(tab: RadiantCodeTabItem): string {
	return isRichTab(tab) ? tab.content : tab.code;
}

/**
 * Docs-specific code presentation that delegates tab selection and keyboard
 * interaction to `RuiTabs` while retaining code-copying behavior.
 */
@customElement('radiant-code-tabs')
export class RadiantCodeTabs extends RadiantElement {
	@prop({ type: String, reflect: true }) name = '';
	@prop({ type: Array }) tabs: RadiantCodeTabItem[] = [];
	@prop({ type: String }) label = '';
	@prop({ type: String }) copyLabel = 'Copy code';
	@prop({ type: String }) defaultSelectedKey = '';
	@prop({ type: String, reflect: true }) selectedKey = '';
	@state copyStatus = '';
	@state copyState: '' | 'copied' | 'error' = '';
	@state copyTab = '';

	private copyStatusTimer: ReturnType<typeof setTimeout> | undefined;

	private static nextInstanceId = 0;
	private readonly instanceId = `radiant-code-tabs-${++RadiantCodeTabs.nextInstanceId}`;

	private resolveTabs(): RadiantCodeTabItem[] {
		if (Array.isArray(this.tabs) && this.tabs.length > 0) {
			return this.tabs;
		}

		const tabsAttribute = this.getAttribute('tabs');
		if (!tabsAttribute) {
			return [];
		}

		try {
			const parsed = JSON.parse(tabsAttribute) as unknown;
			return Array.isArray(parsed) ? (parsed as RadiantCodeTabItem[]) : [];
		} catch {
			return [];
		}
	}

	/**
	 * Shows the result on the tab's copy button and in the live region until the timeout clears both.
	 *
	 * @remarks
	 * A repeated result for the same tab clears the state, waits for that render and forces a reflow before setting
	 * it again, so the one-shot animation in `copy-button.css` runs again.
	 */
	private async announce(message: string, tab: string, state: 'copied' | 'error'): Promise<void> {
		clearTimeout(this.copyStatusTimer);
		if (this.copyState === state && this.copyTab === tab) {
			this.copyState = '';
			await this.updateComplete;
			void this.offsetWidth;
		}
		this.copyStatus = message;
		this.copyTab = tab;
		this.copyState = state;
		this.copyStatusTimer = setTimeout(() => {
			this.copyStatus = '';
			this.copyState = '';
			this.copyTab = '';
		}, COPY_STATUS_TIMEOUT_MS);
	}

	private handleCopy = async (tab: RadiantCodeTabItem): Promise<void> => {
		try {
			await navigator.clipboard.writeText(tabClipboardText(tab));
			await this.announce(`${tab.label} copied to clipboard`, tab.id, 'copied');
		} catch {
			await this.announce(`Failed to copy ${tab.label}`, tab.id, 'error');
		}
	};

	override disconnectedCallback(): void {
		clearTimeout(this.copyStatusTimer);
		super.disconnectedCallback();
	}

	private getIdBase(): string {
		const normalizedName = this.name
			.trim()
			.toLowerCase()
			.replace(/[^a-z0-9_-]+/g, '-');
		return normalizedName ? `radiant-code-tabs-${normalizedName}` : this.instanceId;
	}

	/**
	 * @remarks `RuiTab` uses this as both `data-tab-value` and the HTML id suffix.
	 * Prefixing keeps multiple code-tab hosts on one page from colliding.
	 */
	private tabDomId(tabId: string): string {
		return `${this.getIdBase()}--${tabId}`;
	}

	private tabIdFromDomId(domId: string): string {
		const prefix = `${this.getIdBase()}--`;
		return domId.startsWith(prefix) ? domId.slice(prefix.length) : domId;
	}

	@onEvent({ selector: 'rui-tabs', type: 'rui-change' })
	onTabChange(event: Event): void {
		const detail = (event as CustomEvent<{ value?: string }>).detail;
		if (!detail?.value) {
			return;
		}

		this.selectedKey = this.tabIdFromDomId(detail.value);
		this.dispatchEvent(new CustomEvent('change', { detail: { selectedKey: this.selectedKey }, bubbles: true }));
	}

	override render() {
		const tabs = this.resolveTabs();
		if (tabs.length === 0) {
			return null;
		}

		const requestedSelectedKey = this.selectedKey || this.defaultSelectedKey;
		const selectedKey = tabs.some((tab) => tab.id === requestedSelectedKey) ? requestedSelectedKey : tabs[0]?.id;
		const tabListLabel = this.label || 'Code examples';

		return (
			<RuiTabs variant="boxed" value={this.tabDomId(selectedKey)} label={tabListLabel}>
				<RuiTabList aria-label={tabListLabel}>
					{tabs.map((tab) => (
						<RuiTab id={this.tabDomId(tab.id)} selected={tab.id === selectedKey}>
							{renderTabLabel({
								id: tab.id,
								label: tab.label,
								code: tabClipboardText(tab),
							})}
						</RuiTab>
					))}
				</RuiTabList>
				<RuiTabPanels>
					{tabs.map((tab) => (
						<RuiTabPanel id={this.tabDomId(tab.id)} selected={tab.id === selectedKey}>
							<div class="code-tabs__body">
								<span class="code-tabs__code">{isRichTab(tab) ? unsafeHtml(tab.html) : tab.code}</span>
								<RuiButton
									size="sm"
									variant="ghost"
									class="code-tabs__copy"
									aria-label={`${this.copyLabel}: ${tab.label}`}
									data-copy-button=""
									data-copy-state={tab.id === this.copyTab ? this.copyState || undefined : undefined}
									on:click={() => void this.handleCopy(tab)}
								>
									<CopyIcons />
								</RuiButton>
							</div>
						</RuiTabPanel>
					))}
				</RuiTabPanels>
				<span class="code-tabs__status" aria-live="polite">
					{this.copyStatus}
				</span>
			</RuiTabs>
		);
	}
}

declare module '@ecopages/jsx' {
	interface JsxCustomIntrinsicElements {
		'radiant-code-tabs': JsxCustomElementAttributes<RadiantCodeTabs, RadiantCodeTabsProps>;
	}
}

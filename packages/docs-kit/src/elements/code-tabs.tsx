import type { JsxCustomElementAttributes, JsxRenderable } from '@ecopages/jsx';
import { unsafeHtml } from '@ecopages/jsx/jsx-runtime';
import { RuiButton } from '@ecopages/radiant-ui/button';
import { RuiTab, RuiTabList, RuiTabPanel, RuiTabPanels, RuiTabs } from '@ecopages/radiant-ui/tabs';
import { COPY_STATE_ATTRIBUTE, createCopyController } from '@ecopages/radiant-ui/controllers';
import { RadiantElement, customElement, onEvent, prop, state } from '@ecopages/radiant';
import { COPY_ICON_ATTRIBUTES, COPY_ICON_SHAPES } from '@ecopages/docs-kit/components';
import type { RadiantCodeTabItem, RadiantCodeTabsProps } from '../code-tabs/types.ts';
import { renderTabLabel } from './code-tab-icons.tsx';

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
 * Tabs of highlighted code with a Copy button each. `RuiTabs` handles selection and the keyboard, and radiant-ui's
 * `CopyController` the copy and its feedback.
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

	private copiedTab: RadiantCodeTabItem | undefined;
	private copyStatusTimer: ReturnType<typeof setTimeout> | undefined;

	/**
	 * Copies the tab whose button was clicked and reports the result on the button and in the live region.
	 *
	 * @remarks
	 * `getFeedbackTarget` runs just before the controller writes `data-copy-state`: it removes the previous state and
	 * forces a reflow, so the one-shot animation in `copy-button.css` runs again on a repeated result. `announce`
	 * names the copied tab in the live region and clears it after the same period, so a repeated copy is announced
	 * again.
	 */
	private readonly copy = createCopyController(this, {
		getRoot: () => this,
		selector: '[data-copy-button]',
		resetDelay: COPY_STATUS_TIMEOUT_MS,
		getText: (trigger) => {
			const tab = this.resolveTabs().find((item) => item.id === trigger?.dataset.copyTab);
			this.copiedTab = tab;
			return tab ? tabClipboardText(tab) : '';
		},
		getFeedbackTarget: (trigger) => {
			trigger?.removeAttribute(COPY_STATE_ATTRIBUTE);
			void trigger?.offsetWidth;
			return trigger;
		},
		announce: (message) => {
			const label = this.copiedTab?.label ?? '';
			clearTimeout(this.copyStatusTimer);
			this.copyStatus = message === 'Copied' ? `${label} copied to clipboard` : `Failed to copy ${label}`;
			this.copyStatusTimer = setTimeout(() => {
				this.copyStatus = '';
			}, COPY_STATUS_TIMEOUT_MS);
		},
	});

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

	override render(): JsxRenderable {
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
									data-copy-tab={tab.id}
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

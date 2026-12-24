import '@ecopages/radiant-ui/checkbox-group';
import '@ecopages/radiant-ui/radio-group';
import { RadiantElement, customElement, debounce, onEvent, ref } from '@ecopages/radiant';
import { agentTool } from '@ecopages/radiant/decorators/agent-tool';
import type { AgentToolExecuteOptions } from '@ecopages/radiant/helpers/register-agent-tool';
import { navigate } from '@/lib/browser/navigation';
import type { ProductListJson } from '@/lib/storefront/json';
import {
	listingApiUrl,
	listingUrl,
	parseListingQuery,
	type ListingFilters,
	type QueryValue,
} from '@/lib/storefront/listing-query';
import { getJson, isStoreError } from '@/lib/browser/store-api';
import { readToolInput } from '@/lib/webmcp/catalog-tools';
import { filterProductsTool } from '@/lib/webmcp/definitions';

function readForm(form: HTMLFormElement): ListingFilters {
	const data = new FormData(form);
	const query: Record<string, QueryValue> = {};
	for (const key of new Set(data.keys())) {
		query[key] = data.getAll(key).filter((value): value is string => typeof value === 'string');
	}
	return parseListingQuery(query);
}

/**
 * The dropdown that was open, and the control that had focus, when a change submitted the form.
 *
 * @remarks
 * The submit starts a client navigation that renders the bar again from the server, closed. The module outlives
 * the navigation, so the next `<product-filters>` reads this to open the same dropdown, and focus the same control,
 * while the shopper picks several values in a row.
 */
let restore: { menu: string; control?: string } | null = null;

function controlKey(element: Element | null): string | undefined {
	return element instanceof HTMLInputElement || element instanceof HTMLSelectElement
		? `${element.name}=${element.value}`
		: undefined;
}

/**
 * `<product-filters>`: submits the filter form on each change, which browser-router turns into a client navigation.
 *
 * @remarks
 * The form inside is a plain `GET /search`, so filters work without JavaScript and every filtered listing has a
 * shareable URL. A change and Enter submit that form, so each gives the URL the browser builds from it. Each
 * filter is a `<details>` dropdown: one is open at a time, and a click outside or Escape closes it. A navigation can
 * render the bar again between a change and its submit; the form is then off the page and cannot be submitted, so the
 * change opens its URL directly. The `filter_products` agent tool changes the same filters and returns the first page.
 */
@customElement('product-filters')
export class ProductFiltersElement extends RadiantElement {
	@ref() form!: HTMLFormElement | null;

	protected override onConnected(): void {
		const pending = restore;
		restore = null;
		if (!pending) return;
		const menu = this.menus().find((details) => details.dataset.menu === pending.menu);
		if (!menu) return;
		menu.open = true;
		const control = Array.from(menu.querySelectorAll('input, select')).find(
			(element) => controlKey(element) === pending.control,
		);
		(control instanceof HTMLElement ? control : menu.querySelector('summary'))?.focus();
	}

	private menus(): HTMLDetailsElement[] {
		return Array.from(this.querySelectorAll<HTMLDetailsElement>('details[data-menu]'));
	}

	private closeMenus(except?: Element | null): void {
		for (const menu of this.menus()) if (menu !== except) menu.open = false;
	}

	@onEvent({ ref: 'form', type: 'change' })
	@debounce(250)
	onChange(): void {
		const open = this.menus().find((menu) => menu.open);
		restore = open?.dataset.menu ? { menu: open.dataset.menu, control: controlKey(document.activeElement) } : null;
		if (this.form?.isConnected) this.form.requestSubmit();
		else if (this.form && document.querySelector('product-filters')) void navigate(listingUrl(readForm(this.form)));
	}

	@onEvent({ selector: 'summary', type: 'click' })
	onMenuToggle(event: Event): void {
		const target = event.target instanceof Element ? event.target.closest('details') : null;
		this.closeMenus(target);
	}

	@onEvent({ document: true, type: 'click' })
	onDocumentClick(event: MouseEvent): void {
		const target = event.target instanceof Node ? event.target : null;
		if (!target || !this.menus().some((menu) => menu.contains(target))) this.closeMenus();
	}

	@onEvent({ selector: 'details', type: 'keydown' })
	onMenuKeydown(event: KeyboardEvent): void {
		if (event.key !== 'Escape') return;
		const menu = event.target instanceof Element ? event.target.closest('details') : null;
		if (!menu?.open) return;
		menu.open = false;
		menu.querySelector('summary')?.focus();
	}

	@agentTool(filterProductsTool)
	async filterProducts(input: unknown, { signal }: AgentToolExecuteOptions) {
		const values = readToolInput(filterProductsTool, input);
		if (isStoreError(values)) return values;
		if (!this.form) return { error: 'The filters are not on this page.' };
		const current = readForm(this.form);
		const next: ListingFilters = {
			...current,
			material: values.materials ?? current.material,
			finish: values.finishes ?? current.finish,
			min: values.minPrice ?? current.min,
			max: values.maxPrice ?? current.max,
			sort: values.sort ?? current.sort,
			page: 1,
		};
		await navigate(listingUrl(next));
		return getJson<ProductListJson>(listingApiUrl(next), { signal });
	}
}

declare global {
	interface HTMLElementTagNameMap {
		'product-filters': ProductFiltersElement;
	}
}

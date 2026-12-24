import '@ecopages/radiant-ui/checkbox-group';
import '@ecopages/radiant-ui/radio-group';
import { RadiantElement, customElement, onEvent, ref } from '@ecopages/radiant';
import { agentTool } from '@ecopages/radiant/decorators/agent-tool';
import type { AgentToolExecuteOptions } from '@ecopages/radiant/helpers/register-agent-tool';
import type { EcoNavigationEvent } from '@ecopages/core/client';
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

/** The query of the page a browser opens when it submits `form`. */
function queryOf(form: HTMLFormElement): string {
	return new URLSearchParams(Array.from(new FormData(form), ([name, value]) => [name, String(value)])).toString();
}

/** A name for a control of the bar that its counterpart in the next bar has too. */
function controlKey(control: Element): string | undefined {
	if (control instanceof HTMLInputElement && control.type === 'checkbox') return `${control.name}=${control.value}`;
	if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) return control.name;
	return control.closest('details')?.dataset.menu;
}

/**
 * The bar whose submit brings the next page, and the control that had focus when that page arrived.
 *
 * @remarks
 * The module outlives the navigation, so the next `<product-filters>` reads what the shopper did in the bar it
 * replaces, up to the moment it takes its place.
 */
let outgoing: { bar: ProductFiltersElement; focused?: string } | null = null;

/**
 * `<product-filters>`: submits the filter form as the shopper changes it, which browser-router turns into a client
 * navigation.
 *
 * @remarks
 * The form inside is a plain `GET /search`, so filters work without JavaScript and every filtered listing has a
 * shareable URL. A checkbox and the sort submit at once: the router drops the navigation of the change before it, whose
 * choice the form still holds. A price is typed key by key, so prices wait until the shopper leaves their dropdown,
 * closes it or presses Enter.
 *
 * Each navigation renders the bar again from the server. The new one takes over the open dropdown, the focus and the
 * prices not applied yet, so a shopper picks several values in a row. Each filter is a `<details>` dropdown: one is
 * open at a time, and a click outside or Escape closes it. The `filter_products` agent tool changes the same filters
 * and returns the first page.
 */
@customElement('product-filters')
export class ProductFiltersElement extends RadiantElement {
	@ref() form!: HTMLFormElement | null;

	/** The query of the last submit, whose page may still be on its way. */
	private submitted: string | undefined;
	/** A choice the form holds but could not submit, as a price was invalid. */
	private choiceWaits = false;
	private mouseIsDown = false;

	protected override onConnected(): void {
		const previous = outgoing;
		outgoing = null;
		if (!previous) return;
		const open = previous.bar.menus().find((menu) => menu.open)?.dataset.menu;
		for (const menu of this.menus()) menu.open = menu.dataset.menu === open;
		const applied = new URLSearchParams(previous.bar.submitted);
		for (const [index, typed] of previous.bar.prices().entries()) {
			const price = this.prices()[index];
			if (!price) continue;
			price.value = '';
			price.value = typed.value === applied.get(typed.name) ? price.defaultValue : typed.value;
		}
		if (previous.focused === undefined) return;
		const controls = Array.from(this.querySelectorAll<HTMLElement>('summary, input, select'));
		controls.find((control) => controlKey(control) === previous.focused)?.focus();
	}

	menus(): HTMLDetailsElement[] {
		return Array.from(this.querySelectorAll<HTMLDetailsElement>('details[data-menu]'));
	}

	prices(): HTMLInputElement[] {
		return Array.from(this.querySelectorAll<HTMLInputElement>('[data-menu="price"] input'));
	}

	private closeMenus(except?: Element | null): void {
		for (const menu of this.menus()) if (menu !== except) menu.open = false;
	}

	/**
	 * Submits the form, or shows the price it cannot submit.
	 *
	 * @remarks
	 * The browser reports nothing for an invalid field it cannot focus, such as one in a closed dropdown.
	 */
	private submit(): void {
		const price = this.prices().find((input) => !input.validity.valid);
		const menu = price?.closest('details');
		if (menu) {
			this.closeMenus(menu);
			menu.open = true;
		}
		this.form?.requestSubmit();
	}

	private applyPrices(): void {
		if (!this.form) return;
		if (!this.form.checkValidity()) return this.submit();
		const applied =
			this.submitted === undefined
				? this.prices().every((price) => price.value === price.defaultValue)
				: this.submitted === queryOf(this.form);
		if (!applied || this.choiceWaits) this.submit();
	}

	@onEvent({ ref: 'form', type: 'submit' })
	onSubmit(): void {
		this.choiceWaits = false;
		if (this.form) this.submitted = queryOf(this.form);
	}

	@onEvent({ document: true, type: 'eco:before-swap' })
	onBeforeSwap({ detail }: CustomEvent<EcoNavigationEvent>): void {
		if (detail.url.searchParams.toString() !== this.submitted) return;
		const { activeElement } = document;
		outgoing = {
			bar: this,
			focused: activeElement && this.contains(activeElement) ? controlKey(activeElement) : undefined,
		};
	}

	@onEvent({ ref: 'form', type: 'change' })
	onChange(event: Event): void {
		if (this.prices().some((price) => price === event.target)) return;
		this.choiceWaits = true;
		this.submit();
	}

	/**
	 * Applies the prices when focus leaves them, also for nowhere, as "Done" on a phone keyboard does.
	 *
	 * @remarks
	 * A mouse button that is still down waits for its click, as the next page could replace the element under it. A
	 * switch to another window and the swap of this bar take the focus away too, but the shopper has not moved on. An
	 * invalid price does not take the focus back from the control it moved to; the next change shows it.
	 */
	@onEvent({ selector: '[data-menu="price"]', type: 'focusout' })
	onPricesLeft({ target, relatedTarget }: FocusEvent): void {
		if (this.mouseIsDown || !document.hasFocus() || outgoing?.bar === this || !(target instanceof Element)) return;
		if (relatedTarget instanceof Node) {
			if (target.closest('details')?.contains(relatedTarget) || !this.form?.checkValidity()) return;
		}
		this.applyPrices();
	}

	@onEvent({ document: true, type: 'mousedown' })
	onMouseDown(): void {
		this.mouseIsDown = true;
	}

	@onEvent({ document: true, type: 'mouseup' })
	onMouseUp(): void {
		this.mouseIsDown = false;
	}

	@onEvent({ selector: 'summary', type: 'click' })
	onMenuToggle(event: Event): void {
		const target = event.target instanceof Element ? event.target.closest('details') : null;
		this.closeMenus(target);
		if (!target?.open || target.dataset.menu !== 'price') return;
		if (!this.form?.checkValidity()) event.preventDefault();
		this.applyPrices();
	}

	/**
	 * Closes the dropdowns and applies the prices, unless the click has a purpose of its own: a link leaves the
	 * listing, and a control of the bar submits the prices with it. Enter in a price clicks the hidden Apply button, which
	 * leaves the dropdown open.
	 */
	@onEvent({ document: true, type: 'click' })
	onDocumentClick({ target }: MouseEvent): void {
		if (!(target instanceof Element) || target.closest('.product-filters__apply')) return;
		const menu = this.menus().find((details) => details.contains(target));
		if (!menu) this.closeMenus();
		if (menu?.dataset.menu === 'price' || target.closest('a, button, input, select')) return;
		if (!menu || this.form?.checkValidity()) this.applyPrices();
	}

	@onEvent({ selector: 'details', type: 'keydown' })
	onMenuKeydown(event: KeyboardEvent): void {
		if (event.key !== 'Escape') return;
		const menu = event.target instanceof Element ? event.target.closest('details') : null;
		if (!menu?.open) return;
		menu.open = false;
		menu.querySelector('summary')?.focus();
		this.applyPrices();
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

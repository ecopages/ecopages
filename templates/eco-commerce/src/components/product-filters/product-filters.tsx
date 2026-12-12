import { eco } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import { RuiButton } from '@ecopages/radiant-ui/button';
import { RuiCheckbox } from '@ecopages/radiant-ui/checkbox';
import { RuiCheckboxGroup, RuiCheckboxGroupControl } from '@ecopages/radiant-ui/checkbox-group';
import { RuiChip } from '@ecopages/radiant-ui/chip';
import { listingUrl, SORTS, type ListingFilters } from '@/lib/storefront/listing-query';
import { searchUrl } from '@/lib/storefront/urls';
import './product-filters.css';

export type ProductFiltersProps = {
	filters: ListingFilters;
	facets: { materials: string[]; finishes: string[] };
	/** How many products match the filters, shown at the start of the bar. */
	total: number;
};

/**
 * One dropdown of the filter bar.
 *
 * @remarks
 * A native `<details>`, so it opens and closes without JavaScript and its controls submit with the form while it
 * is closed. `data-menu` names it for `<product-filters>`, which keeps it open across the navigation a change
 * starts.
 */
function FilterMenu({
	name,
	label,
	selected,
	children,
}: {
	name: string;
	label: string;
	/** How many of its values are set, shown on the button. */
	selected: number;
	children?: JsxRenderable;
}): JsxRenderable {
	return (
		<details class="filter-menu" data-menu={name}>
			<summary class="filter-menu__button" data-active={selected > 0 ? '' : undefined}>
				{label}
				{selected > 0 ? <span class="filter-menu__count">{selected}</span> : null}
				<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" class="filter-menu__chevron">
					<path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" />
				</svg>
			</summary>
			<div class="filter-menu__panel">{children}</div>
		</details>
	);
}

/**
 * @remarks
 * The group names its checkboxes and checks the ones in `value` in the server markup, so the form submits the
 * selection without JavaScript; its script does the same in the browser.
 */
function OptionMenu({
	name,
	label,
	options,
	selected,
}: {
	name: string;
	label: string;
	options: string[];
	selected: string[];
}): JsxRenderable {
	return (
		<FilterMenu name={name} label={label} selected={selected.length}>
			<RuiCheckboxGroup name={name} label={label} value={selected}>
				<RuiCheckboxGroupControl class="filter-menu__options">
					{options.map((option) => (
						<RuiCheckbox value={option}>{option}</RuiCheckbox>
					))}
				</RuiCheckboxGroupControl>
			</RuiCheckboxGroup>
		</FilterMenu>
	);
}

function PriceInput({ name, label, value }: { name: string; label: string; value?: number }): JsxRenderable {
	return (
		<label class="price-input">
			<span class="price-input__label">{label}</span>
			<span class="price-input__field">
				<span aria-hidden="true">$</span>
				<input
					type="number"
					name={name}
					min="0"
					step="1"
					inputmode="numeric"
					placeholder="Any"
					value={value === undefined ? '' : String(value)}
				/>
			</span>
		</label>
	);
}

function ActiveFilters({ filters }: { filters: ListingFilters }): JsxRenderable {
	const chips = [
		...filters.material.map((value) => ({
			label: value,
			next: { ...filters, material: filters.material.filter((item) => item !== value) },
		})),
		...filters.finish.map((value) => ({
			label: value,
			next: { ...filters, finish: filters.finish.filter((item) => item !== value) },
		})),
		...(filters.min !== undefined ? [{ label: `from $${filters.min}`, next: { ...filters, min: undefined } }] : []),
		...(filters.max !== undefined
			? [{ label: `up to $${filters.max}`, next: { ...filters, max: undefined } }]
			: []),
	];
	if (chips.length === 0) return null;
	const cleared: ListingFilters = { ...filters, material: [], finish: [], min: undefined, max: undefined, page: 1 };
	return (
		<ul class="product-filters__active" aria-label="Active filters">
			{chips.map((chip) => (
				<li>
					<a href={listingUrl({ ...chip.next, page: 1 })} aria-label={`Remove filter ${chip.label}`}>
						<RuiChip variant="primary">{chip.label} ×</RuiChip>
					</a>
				</li>
			))}
			<li>
				<a href={listingUrl(cleared)} class="product-filters__clear">
					Clear all
				</a>
			</li>
		</ul>
	);
}

/**
 * The filter bar above a listing: the number of matching products, a dropdown per filter, the sort and the active
 * filters. It is a plain `GET /search` form.
 *
 * @remarks
 * Without JavaScript the Apply button submits it. With JavaScript `<product-filters>` applies each change as a
 * client navigation, the stylesheet hides Apply, and the element offers the `filter_products` agent tool.
 */
export const ProductFilters = eco.component<ProductFiltersProps, JsxRenderable>({
	dependencies: {
		scripts: ['./product-filters.script.ts'],
	},
	render: ({ filters, facets, total }) => (
		<product-filters class="product-filters">
			<form action={searchUrl()} method="get" data-ref="form" aria-label="Filter products">
				{filters.q ? <input type="hidden" name="q" value={filters.q} /> : null}
				{filters.in ? <input type="hidden" name="in" value={filters.in} /> : null}
				<div class="product-filters__bar">
					<p class="product-filters__total" role="status">
						{total} product{total === 1 ? '' : 's'}
					</p>
					<div class="product-filters__menus">
						<FilterMenu
							name="price"
							label="Price"
							selected={Number(filters.min !== undefined) + Number(filters.max !== undefined)}
						>
							<div class="product-filters__price">
								<PriceInput name="min" label="Min" value={filters.min} />
								<PriceInput name="max" label="Max" value={filters.max} />
							</div>
						</FilterMenu>
						<OptionMenu
							name="material"
							label="Material"
							options={facets.materials}
							selected={filters.material}
						/>
						<OptionMenu name="finish" label="Finish" options={facets.finishes} selected={filters.finish} />
						<label class="product-filters__sort">
							<span>Sort by</span>
							<select name="sort">
								{SORTS.map((sort) => (
									<option value={sort.value} selected={sort.value === filters.sort}>
										{sort.label}
									</option>
								))}
							</select>
						</label>
						<RuiButton type="submit" variant="filled" size="sm" class="product-filters__apply">
							Apply
						</RuiButton>
					</div>
				</div>
				<ActiveFilters filters={filters} />
			</form>
		</product-filters>
	),
});

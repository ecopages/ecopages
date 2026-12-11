import type { JsxCustomElementAttributes } from '@ecopages/jsx';
import { customElement, onEvent } from '@ecopages/radiant';
import { createColorSchemeController } from '@ecopages/radiant-ui/controllers';
import { RuiCycleToggleElement, type RuiCycleToggleProps } from '@ecopages/radiant-ui/cycle-toggle';
import { COLOR_SCHEME_PREFERENCES, type ColorSchemePreference } from '@ecopages/radiant-ui/helpers';
import { DOCS_COLOR_SCHEME_OPTIONS } from '../layouts/color-scheme.ts';

const THEME_TOGGLE_TAG = 'docs-theme-toggle';

/** Tells the other toggles on the page that one of them changed the colour scheme. */
const SCHEME_CHANGE_EVENT = 'docs-color-scheme-change';

type SchemeChangeDetail = { source: DocsThemeToggleElement; value: ColorSchemePreference };

/**
 * Cycles the colour scheme through `system`, `light` and `dark`.
 *
 * @remarks
 * radiant-ui's `ColorSchemeController` saves the choice, applies it to `<html>`, follows `prefers-color-scheme` while
 * `system` is chosen and picks up another tab's choice. The layout's boot script has already applied the saved
 * scheme before first paint, and a client navigation keeps `<html>`, so this only keeps the toggle in step. The
 * controller hears only another tab's save, so a toggle announces its change on `document` for the other toggles on
 * the same page, such as the header's and the mobile drawer's.
 */
@customElement(THEME_TOGGLE_TAG)
export class DocsThemeToggleElement extends RuiCycleToggleElement {
	private readonly scheme = createColorSchemeController(this, {
		...DOCS_COLOR_SCHEME_OPTIONS,
		onChange: ({ value }) => {
			this.value = value;
			this.resync();
		},
	});

	/**
	 * @remarks
	 * First-connect attribute catch-up is deferred to a microtask, so setting the saved preference synchronously in
	 * `connectedCallback` would be overwritten by the server-rendered attribute. `onConnected` runs after catch-up.
	 */
	protected override onConnected(): void {
		this.value = this.scheme.get().value;
		this.resync();
	}

	@onEvent({ selector: THEME_TOGGLE_TAG, type: 'rui-change' })
	onCycleChange(): void {
		const preference = COLOR_SCHEME_PREFERENCES.find((candidate) => candidate === this.value);
		if (!preference) return;
		this.scheme.set(preference);
		document.dispatchEvent(
			new CustomEvent<SchemeChangeDetail>(SCHEME_CHANGE_EVENT, { detail: { source: this, value: preference } }),
		);
	}

	/**
	 * @remarks
	 * Each toggle's controller holds its own copy of the choice, so another toggle's change is set here too, without
	 * saving it again; `onChange` then moves this toggle.
	 */
	@onEvent({ document: true, type: SCHEME_CHANGE_EVENT })
	onSchemeChangeElsewhere(event: CustomEvent<SchemeChangeDetail>): void {
		if (event.detail.source === this) return;
		this.scheme.set(event.detail.value, { reason: 'restore', save: false });
	}
}

export type DocsThemeToggleProps = RuiCycleToggleProps & { id?: string };

declare module '@ecopages/jsx' {
	interface JsxCustomIntrinsicElements {
		'docs-theme-toggle': JsxCustomElementAttributes<DocsThemeToggleElement, DocsThemeToggleProps>;
	}
}

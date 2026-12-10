import type { JsxCustomElementAttributes } from '@ecopages/jsx';
import { customElement, onEvent } from '@ecopages/radiant';
import { createColorSchemeController } from '@ecopages/radiant-ui/controllers';
import { RuiCycleToggleElement, type RuiCycleToggleProps } from '@ecopages/radiant-ui/cycle-toggle';
import { COLOR_SCHEME_PREFERENCES } from '@ecopages/radiant-ui/helpers';
import { DOCS_COLOR_SCHEME_OPTIONS } from '../layouts/color-scheme.ts';

const THEME_TOGGLE_TAG = 'docs-theme-toggle';

/**
 * Cycles the colour scheme through `system`, `light` and `dark`.
 *
 * @remarks
 * radiant-ui's `ColorSchemeController` saves the choice, applies it to `<html>`, follows `prefers-color-scheme` while
 * `system` is chosen and picks up another tab's choice. The layout's boot script has already applied the saved
 * scheme before first paint, and a client navigation keeps `<html>`, so this only keeps the toggle in step.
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
		if (preference) this.scheme.set(preference);
	}
}

export type DocsThemeToggleProps = RuiCycleToggleProps & { id?: string };

declare module '@ecopages/jsx' {
	interface JsxCustomIntrinsicElements {
		'docs-theme-toggle': JsxCustomElementAttributes<DocsThemeToggleElement, DocsThemeToggleProps>;
	}
}

import { createSignal, Match, onSettled, Switch } from 'solid-js';
import { Monitor, Moon, Sun } from './icons';
import './theme-toggle.css';

const LABELS = { system: 'System', light: 'Light', dark: 'Dark' } as const;
type ThemePreference = keyof typeof LABELS;

const NEXT: Record<ThemePreference, ThemePreference> = { system: 'light', light: 'dark', dark: 'system' };
const DARK_THEME_QUERY = '(prefers-color-scheme: dark)';
const STORAGE_KEY = 'theme';

function readPreference(): ThemePreference {
	const stored = localStorage.getItem(STORAGE_KEY);
	return stored === 'light' || stored === 'dark' ? stored : 'system';
}

function applyTheme(preference: ThemePreference): void {
	const isDark = preference === 'system' ? window.matchMedia(DARK_THEME_QUERY).matches : preference === 'dark';
	document.documentElement.classList.toggle('dark', isDark);
	document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
}

/**
 * Cycles `system`, `light` and `dark`.
 *
 * @remarks
 * The server does not know the visitor's choice, so the button starts as `system` and reads it once the Page has
 * hydrated. While `system` is selected, a change of `prefers-color-scheme` changes the theme.
 */
export function ThemeToggle() {
	const [preference, setPreference] = createSignal<ThemePreference>('system');

	onSettled(() => {
		setPreference(readPreference());
		const media = window.matchMedia(DARK_THEME_QUERY);
		const onChange = () => applyTheme(readPreference());
		media.addEventListener('change', onChange);
		return () => media.removeEventListener('change', onChange);
	});

	const cycle = () => {
		const next = NEXT[preference()];
		localStorage.setItem(STORAGE_KEY, next);
		applyTheme(next);
		setPreference(next);
	};

	return (
		<button type="button" onClick={cycle} aria-label={`Theme: ${LABELS[preference()]}`} class="theme-toggle">
			<Switch fallback={<Monitor size={18} />}>
				<Match when={preference() === 'light'}>
					<Sun size={18} />
				</Match>
				<Match when={preference() === 'dark'}>
					<Moon size={18} />
				</Match>
			</Switch>
			<span class="theme-toggle__label">{LABELS[preference()]}</span>
		</button>
	);
}

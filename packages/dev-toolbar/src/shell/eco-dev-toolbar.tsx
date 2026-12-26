/** @jsxImportSource @ecopages/jsx */
import '@ecopages/radiant/client/install-hydrator';
import { ECO_NAVIGATION_LIFECYCLE_EVENTS, ECO_PERSIST_ATTRIBUTE } from '@ecopages/core/client';
import { subscribeToBuildErrors } from '@ecopages/core/dev-client';
import { RadiantElement } from '@ecopages/radiant';
import { customElement } from '@ecopages/radiant/decorators/custom-element';
import { state } from '@ecopages/radiant/decorators/state';
import '../apps/a11y-panel.tsx';
import '../apps/deps-panel.tsx';
import '../apps/islands-panel.tsx';
import '../apps/navigation-panel.tsx';
import '../apps/settings-panel.tsx';
import type { EcoDevManifest } from '../api/manifest-contract.ts';
import { readDevManifestFromDocument, updateDevManifestInDocument } from '../api/dev-manifest.ts';
import type { BuildErrorSnapshot } from '@ecopages/core/dev-client';
import type { DevToolbarBadge } from '../api/types.ts';
import { DEV_TOOLBAR_ELEMENT_NAME, DEV_TOOLBAR_PERSIST_KEY } from '../runtime/constants.ts';
import {
	readDevToolbarPreferences,
	writeDevToolbarPreferences,
	type DevToolbarPlacement,
} from '../runtime/preferences.ts';
import { A11yIcon, DepsIcon, IslandsIcon, NavigationIcon, SettingsIcon } from './icons.tsx';
import { badgesEqual } from './badges.ts';
import { DevToolbarNavigationLoading } from './navigation-loading.ts';
import { DevToolbarStealthController, type StealthPhase } from './stealth-controller.ts';
import type { EcoDevToolbarNavigation } from '../apps/navigation-panel.tsx';
import { subscribeToNavigationEvents } from '../runtime/navigation-events.ts';

const BUILT_IN_APPS = [
	{ id: 'build-errors', label: 'Build errors' },
	{ id: 'navigation', label: 'Navigation' },
	{ id: 'deps', label: 'Deps' },
	{ id: 'islands', label: 'Islands' },
	{ id: 'a11y', label: 'A11y' },
	{ id: 'settings', label: 'Settings' },
] as const;

@customElement(DEV_TOOLBAR_ELEMENT_NAME)
export class EcoDevToolbar extends RadiantElement {
	@state placement: DevToolbarPlacement = readDevToolbarPreferences().placement;
	@state stealthEnabled = readDevToolbarPreferences().stealth;
	@state stealthPhase: StealthPhase = readDevToolbarPreferences().stealth ? 'hidden' : 'visible';
	@state hovered = false;
	@state panelOpen = false;
	@state activeAppId: string | null = null;
	@state badges: Record<string, DevToolbarBadge | undefined> = {};
	@state loadingApps: Record<string, boolean> = {};
	@state mountedAppIds: string[] = [];
	@state buildErrors: string[] = [];
	private documentListenersWired = false;
	private unsubscribeNavigationEvents: (() => void) | undefined;
	private unsubscribeBuildErrors: (() => void) | undefined;
	private incomingManifest: EcoDevManifest | undefined;
	private readonly stealthController: DevToolbarStealthController;
	private readonly navigationLoading: DevToolbarNavigationLoading;

	constructor() {
		super();

		this.stealthController = new DevToolbarStealthController({
			onPhaseChange: (phase) => {
				this.stealthPhase = phase;
			},
			isPanelOpen: () => this.panelOpen,
			isEnabled: () => this.stealthEnabled,
			getShellElement: () => this.getRef('shell') as HTMLElement | null,
			getPlacement: () => this.placement,
		});

		this.navigationLoading = new DevToolbarNavigationLoading({
			onLoadingChange: (appId, loading) => {
				if (!loading) {
					if (!this.loadingApps[appId]) {
						return;
					}

					const next = { ...this.loadingApps };
					delete next[appId];
					this.loadingApps = next;
					return;
				}

				this.loadingApps = { ...this.loadingApps, [appId]: true };
			},
		});
	}

	static mount(): EcoDevToolbar {
		let host = document.querySelector<EcoDevToolbar>(DEV_TOOLBAR_ELEMENT_NAME);
		if (!host) {
			host = document.createElement(DEV_TOOLBAR_ELEMENT_NAME) as EcoDevToolbar;
			host.setAttribute(ECO_PERSIST_ATTRIBUTE, DEV_TOOLBAR_PERSIST_KEY);
			document.documentElement.append(host);
		}

		return host;
	}

	override connectedCallback(): void {
		super.connectedCallback();
		const panelShell = this.querySelector('.eco-dev-toolbar__panel-shell');
		if (panelShell instanceof HTMLElement) {
			panelShell.removeAttribute('style');
		}

		this.wireDocumentListeners();

		if (this.stealthEnabled) {
			this.stealthController.setPhase('hidden');
		}
		this.showBuildErrors([]);
		this.unsubscribeBuildErrors?.();
		this.unsubscribeBuildErrors = subscribeToBuildErrors(this.handleBuildErrors);
	}

	override disconnectedCallback(): void {
		this.unsubscribeBuildErrors?.();
		this.unsubscribeBuildErrors = undefined;
		this.unwireDocumentListeners();
		this.stealthController.clearTimers();
		this.navigationLoading.clear();
		super.disconnectedCallback();
	}

	setAppBadge(appId: string, badge: DevToolbarBadge | undefined): void {
		const current = this.badges[appId];
		if (badgesEqual(current, badge)) {
			return;
		}

		if (badge === undefined) {
			const next = { ...this.badges };
			delete next[appId];
			this.badges = next;
			return;
		}

		this.badges = { ...this.badges, [appId]: badge };
	}

	/**
	 * Brings the toolbar up to date with the shown page and closes the open panel.
	 *
	 * @remarks
	 * The Build errors panel stays open while there are errors. An edit can both reload the page and fail to build,
	 * and the reload may finish after the error arrived; closing the panel then would hide an error nobody has read.
	 */
	notifyRouteChange(manifest?: EcoDevManifest): void {
		if (manifest) {
			updateDevManifestInDocument(manifest);
		}

		this.navigationLoading.end();
		if (this.activeAppId !== 'build-errors' || this.buildErrors.length === 0) this.closePanel();

		this.querySelector<EcoDevToolbarNavigation>('eco-dev-toolbar-navigation')?.refreshSnapshot();
	}

	applyPreferences(partial: { placement?: DevToolbarPlacement; stealth?: boolean }): void {
		const next = writeDevToolbarPreferences(partial);
		this.placement = next.placement;
		this.stealthEnabled = next.stealth;

		if (!next.stealth) {
			this.stealthController.clearTimers();
			this.stealthController.setPhase('visible');
			return;
		}

		if (!this.panelOpen) {
			this.stealthController.schedule();
		}
	}

	private handleShellEnter(): void {
		this.hovered = true;
		this.stealthController.reveal();
	}

	private handleShellLeave(event: MouseEvent): void {
		this.handlePointerLeave(event);
	}

	private handleShellClick(): void {
		if (!this.stealthEnabled || this.panelOpen || this.stealthPhase !== 'hidden') {
			return;
		}

		this.hovered = true;
		this.stealthController.reveal();
	}

	private handlePointerLeave(event: MouseEvent): void {
		const related = event.relatedTarget;
		if (related instanceof Node && this.contains(related)) {
			return;
		}

		this.hovered = false;
		if (!this.panelOpen) {
			this.stealthController.schedule();
		}
	}

	private wireDocumentListeners(): void {
		if (this.documentListenersWired) {
			return;
		}

		document.addEventListener('click', this.handleOutsideClick, true);
		this.unsubscribeNavigationEvents = subscribeToNavigationEvents(
			document,
			[ECO_NAVIGATION_LIFECYCLE_EVENTS.BEFORE_SWAP],
			this.handleNavigationStart,
		);
		const unsubscribeNavigationEnd = subscribeToNavigationEvents(
			document,
			[ECO_NAVIGATION_LIFECYCLE_EVENTS.AFTER_SWAP, ECO_NAVIGATION_LIFECYCLE_EVENTS.PAGE_LOAD],
			this.handleNavigationEnd,
		);
		const unsubscribeRouteChange = subscribeToNavigationEvents(
			document,
			[ECO_NAVIGATION_LIFECYCLE_EVENTS.AFTER_SWAP, ECO_NAVIGATION_LIFECYCLE_EVENTS.PAGE_LOAD],
			this.handleRouteChange,
		);
		const unsubscribeExisting = this.unsubscribeNavigationEvents;
		this.unsubscribeNavigationEvents = () => {
			unsubscribeExisting();
			unsubscribeNavigationEnd();
			unsubscribeRouteChange();
		};
		this.documentListenersWired = true;
	}

	private unwireDocumentListeners(): void {
		if (!this.documentListenersWired) {
			return;
		}

		document.removeEventListener('click', this.handleOutsideClick, true);
		this.unsubscribeNavigationEvents?.();
		this.unsubscribeNavigationEvents = undefined;
		this.documentListenersWired = false;
	}

	private readonly handleBuildErrors = (snapshot: BuildErrorSnapshot) => {
		snapshot.claim();
		this.showBuildErrors(snapshot.messages);
	};

	private showBuildErrors(messages: readonly string[]): void {
		this.buildErrors = [...messages];
		if (messages.length === 0) {
			this.setAppBadge('build-errors', undefined);
			if (this.activeAppId === 'build-errors') this.closePanel();
			return;
		}
		this.setAppBadge('build-errors', { count: messages.length, severity: 'error' });
		this.openApp('build-errors');
	}

	private readonly handleOutsideClick = (event: MouseEvent) => {
		if (!this.panelOpen || event.composedPath().includes(this)) {
			return;
		}

		this.closePanel();
	};

	private readonly handleNavigationStart = (event: Event) => {
		const { newDocument } = (event as CustomEvent<{ newDocument: Document }>).detail;
		this.incomingManifest = readDevManifestFromDocument(newDocument);
		this.navigationLoading.begin();
	};

	private readonly handleNavigationEnd = () => {
		this.navigationLoading.end();
	};

	/**
	 * @remarks
	 * Only `eco:after-swap` writes the manifest of the incoming document: an `eco:page-load` can belong to the
	 * navigation before a pending one.
	 */
	private readonly handleRouteChange = (event: Event) => {
		const swapped = event.type === ECO_NAVIGATION_LIFECYCLE_EVENTS.AFTER_SWAP;
		this.notifyRouteChange(swapped ? this.incomingManifest : undefined);
	};

	private toggleApp(appId: string): void {
		if (this.activeAppId === appId) {
			this.closePanel();
			return;
		}

		this.openApp(appId);
	}

	private openApp(appId: string): void {
		if (!this.mountedAppIds.includes(appId)) {
			this.mountedAppIds = [...this.mountedAppIds, appId];
		}
		this.activeAppId = appId;
		this.panelOpen = true;
		this.stealthController.reveal();
	}

	private closePanel(): void {
		if (!this.panelOpen) {
			return;
		}

		this.activeAppId = null;
		this.panelOpen = false;
		this.stealthController.schedule();
	}

	private renderAppIcon(appId: string) {
		const loading = this.loadingApps[appId] === true;
		switch (appId) {
			case 'build-errors':
				return (
					<span class="eco-dev-toolbar__icon-text" aria-hidden="true">
						!
					</span>
				);
			case 'navigation':
				return <NavigationIcon loading={loading} />;
			case 'deps':
				return <DepsIcon />;
			case 'islands':
				return <IslandsIcon />;
			case 'a11y':
				return <A11yIcon />;
			case 'settings':
				return <SettingsIcon />;
			default:
				return <span class="eco-dev-toolbar__icon-text">{appId.slice(0, 1).toUpperCase()}</span>;
		}
	}

	private renderDockButton(app: { id: string; label: string }) {
		const pressed = this.activeAppId === app.id;
		const loading = this.loadingApps[app.id] === true;
		const badge = this.badges[app.id];

		return (
			<button
				key={app.id}
				type="button"
				class="eco-dev-toolbar__button"
				title={app.label}
				aria-label={app.label}
				aria-pressed={pressed}
				aria-busy={loading}
				data-loading={loading ? 'true' : undefined}
				on:click={() => this.toggleApp(app.id)}
			>
				{this.renderAppIcon(app.id)}
				{badge?.count ? (
					<span class="eco-dev-toolbar__badge" data-severity={badge.severity}>
						{badge.count}
					</span>
				) : null}
			</button>
		);
	}

	private renderRadiantPanelSlot(appId: string) {
		const visible = this.panelOpen && this.activeAppId === appId;

		switch (appId) {
			case 'build-errors':
				return (
					<div key={appId} class="eco-dev-toolbar__panel-slot" hidden={!visible}>
						<section class="eco-dev-toolbar__panel" aria-label="Build errors">
							<h2>Build errors</h2>
							<div role="alert">
								{this.buildErrors.map((message) => (
									<pre key={message} class="eco-dev-toolbar__build-error">
										{message}
									</pre>
								))}
							</div>
							{this.buildErrors.length === 0 ? (
								<p class="eco-dev-toolbar__muted">No build errors.</p>
							) : null}
						</section>
					</div>
				);
			case 'navigation':
				return (
					<div key={appId} class="eco-dev-toolbar__panel-slot" hidden={!visible}>
						<eco-dev-toolbar-navigation />
					</div>
				);
			case 'deps':
				return (
					<div key={appId} class="eco-dev-toolbar__panel-slot" hidden={!visible}>
						<eco-dev-toolbar-deps />
					</div>
				);
			case 'islands':
				return (
					<div key={appId} class="eco-dev-toolbar__panel-slot" hidden={!visible}>
						<eco-dev-toolbar-islands />
					</div>
				);
			case 'a11y':
				return (
					<div key={appId} class="eco-dev-toolbar__panel-slot" hidden={!visible}>
						<eco-dev-toolbar-a11y />
					</div>
				);
			case 'settings':
				return (
					<div key={appId} class="eco-dev-toolbar__panel-slot" hidden={!visible}>
						<eco-dev-toolbar-settings />
					</div>
				);
			default:
				return null;
		}
	}

	private renderActivePanel() {
		if (this.mountedAppIds.length === 0) {
			return null;
		}

		return <>{this.mountedAppIds.map((appId) => this.renderRadiantPanelSlot(appId))}</>;
	}

	override render() {
		this.dataset.placement = this.placement;
		this.dataset.panelOpen = this.panelOpen ? 'true' : undefined;
		const dockEmphasized = this.hovered || this.panelOpen;

		return (
			<>
				<div
					data-ref="panelShell"
					class="eco-dev-toolbar__panel-shell"
					on:mouseenter={() => this.handleShellEnter()}
					on:mouseleave={(event) => this.handlePointerLeave(event)}
				>
					{this.renderActivePanel()}
				</div>
				{this.panelOpen ? (
					<div
						class="eco-dev-toolbar__hit-bridge"
						data-placement={this.placement}
						aria-hidden="true"
						on:mouseenter={() => this.handleShellEnter()}
						on:mouseleave={(event) => this.handlePointerLeave(event)}
					/>
				) : null}
				<div
					data-ref="shell"
					class="eco-dev-toolbar__shell"
					data-placement={this.placement}
					data-open={this.panelOpen ? 'true' : undefined}
					data-stealth={this.stealthPhase === 'hidden' ? 'true' : undefined}
					data-stealth-phase={
						this.stealthPhase === 'dwell' || this.stealthPhase === 'fade' ? this.stealthPhase : undefined
					}
					data-hover={dockEmphasized ? 'true' : undefined}
					on:mouseenter={() => this.handleShellEnter()}
					on:mouseleave={(event) => this.handleShellLeave(event)}
					on:click={() => this.handleShellClick()}
				>
					<div class="eco-dev-toolbar__dock" role="toolbar" aria-label="Ecopages dev toolbar">
						{BUILT_IN_APPS.map((app) => this.renderDockButton(app))}
					</div>
				</div>
			</>
		);
	}
}

export { DEV_TOOLBAR_ELEMENT_NAME };

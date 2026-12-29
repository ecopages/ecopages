import { ECO_ISLAND_HOST_ATTRIBUTE } from '../islands/island-host.ts';

type IslandAdapter = {
	selector: string;
	/**
	 * Mounts the hosts of one batch. When it rejects, the next mount tries all of them again.
	 *
	 * @param isCurrent - Checks whether a host still belongs to this mount attempt after loading its code.
	 * @param markFailed - Has the next mount try one host again, for an adapter that mounts the others without it.
	 */
	mount(
		hosts: HTMLElement[],
		isCurrent: (host: HTMLElement) => boolean,
		markFailed: (host: HTMLElement) => void,
	): Promise<void>;
	unmount(host: HTMLElement): void;
};

type MountAttempt = { done: Promise<void>; failed: Set<HTMLElement> };
type HostMounts = Map<IslandAdapter, MountAttempt>;

function findHosts(root: ParentNode, selector: string): HTMLElement[] {
	const hosts = [...root.querySelectorAll<HTMLElement>(selector)];
	if (root instanceof HTMLElement && root.matches(selector)) hosts.unshift(root);
	return hosts;
}

function createIslandLifecycle(doc: Document) {
	const adapters = new Set<IslandAdapter>();
	const mounted = new Map<HTMLElement, HostMounts>();
	const owners = new WeakMap<HTMLElement, HTMLElement>();
	const explicitlyUnmounted = new WeakSet<HTMLElement>();
	const added = new Set<Element>();
	let deferred = 0;
	let scheduled = false;

	/** Captures the owner chain while it is still possible to walk the live DOM. */
	function rememberOwner(host: HTMLElement, ownerSelector: string): void {
		let child = host;
		let owner = child.parentElement?.closest<HTMLElement>(ownerSelector);
		while (owner) {
			owners.set(child, owner);
			child = owner;
			owner = child.parentElement?.closest<HTMLElement>(ownerSelector);
		}
		owners.delete(child);
	}

	function* ownerChain(host: HTMLElement): Iterable<HTMLElement> {
		for (let element: HTMLElement | undefined = host; element; element = owners.get(element)) yield element;
	}

	function isRetained(host: HTMLElement): boolean {
		for (const element of ownerChain(host)) if (element.isConnected) return true;
		return false;
	}

	function mountBatch(adapter: IslandAdapter, hosts: HTMLElement[]): Promise<void> {
		const pending = new Set<Promise<void>>();
		const batch: HTMLElement[] = [];
		let resolve = () => {};
		let reject = (_error: unknown) => {};
		const attempt = {
			done: new Promise<void>((complete, fail) => {
				resolve = complete;
				reject = fail;
			}),
			failed: new Set<HTMLElement>(),
		};
		for (const host of hosts) {
			const mounts = mounted.get(host) ?? new Map();
			const previous = mounts.get(adapter);
			if (previous && !previous.failed.has(host)) {
				pending.add(previous.done);
				continue;
			}
			mounts.set(adapter, attempt);
			mounted.set(host, mounts);
			batch.push(host);
		}
		if (batch.length > 0) {
			pending.add(attempt.done);
			const isCurrent = (host: HTMLElement) => mounted.get(host)?.get(adapter) === attempt && isRetained(host);
			void (async () => {
				try {
					await adapter.mount(batch, isCurrent, (host) => attempt.failed.add(host));
					resolve();
				} catch (error) {
					for (const host of batch) attempt.failed.add(host);
					reject(error);
				}
			})();
		}
		return Promise.all(pending).then(() => undefined);
	}

	async function mount(
		roots: Iterable<ParentNode>,
		registrations: Iterable<IslandAdapter>,
		explicit: boolean,
		includeDescendants = true,
	): Promise<void> {
		const ownerSelector = [
			`[${ECO_ISLAND_HOST_ATTRIBUTE}]`,
			...Array.from(adapters, ({ selector }) => selector),
		].join(',');
		const mounts = [];
		for (const adapter of registrations) {
			const hosts = new Set<HTMLElement>();
			for (const root of roots) {
				const candidates = includeDescendants
					? findHosts(root, adapter.selector)
					: root instanceof HTMLElement && root.matches(adapter.selector)
						? [root]
						: [];
				for (const host of candidates) {
					if (!isRetained(host) || (!explicit && explicitlyUnmounted.has(host))) continue;
					if (explicit) explicitlyUnmounted.delete(host);
					if (host.isConnected) rememberOwner(host, ownerSelector);
					hosts.add(host);
				}
			}
			mounts.push(mountBatch(adapter, [...hosts]));
		}
		await Promise.all(mounts);
	}

	function unmountAdapter(host: HTMLElement, mounts: HostMounts, adapter: IslandAdapter): void {
		mounts.delete(adapter);
		try {
			adapter.unmount(host);
		} catch (error) {
			console.error('[ecopages] An island failed to unmount:', host, error);
		}
	}

	/** Selects descendants before invoking teardown, which may change the subtree. */
	function unmountWhere(predicate: (chain: HTMLElement[]) => boolean): void {
		const selected = [];
		for (const [host, mounts] of mounted) {
			const chain = [...ownerChain(host)];
			if (predicate(chain)) selected.push({ host, mounts, depth: chain.length });
		}
		selected.sort((left, right) => right.depth - left.depth);
		for (const { host, mounts } of selected) {
			mounted.delete(host);
			for (const adapter of mounts.keys()) unmountAdapter(host, mounts, adapter);
		}
	}

	function scheduleMount(): void {
		if (scheduled || deferred > 0 || added.size === 0) return;
		scheduled = true;
		queueMicrotask(() => {
			scheduled = false;
			if (deferred > 0) return;
			const roots = [...added];
			added.clear();
			void mount(roots, adapters, false).catch((error) =>
				console.error('[ecopages] Island hydration failed:', error),
			);
		});
	}

	const observer = new MutationObserver((mutations) => {
		if (mutations.some(({ removedNodes }) => removedNodes.length > 0)) {
			unmountWhere((chain) => chain.every((host) => !host.isConnected));
		}
		for (const { addedNodes } of mutations) {
			for (const node of addedNodes) if (node instanceof Element) added.add(node);
		}
		scheduleMount();
	});

	return {
		register(adapter: IslandAdapter) {
			if (adapters.size === 0) observer.observe(doc, { childList: true, subtree: true });
			adapters.add(adapter);
			return {
				/** Mounts what waits, for a bootstrap that starts or reruns. A host the app unmounted stays unmounted. */
				mount: (root: ParentNode = doc) => mount([root], [adapter], false),
				mountHost: (host: HTMLElement) => mount([host], [adapter], true, false),
				dispose() {
					if (!adapters.delete(adapter)) return;
					for (const [host, mounts] of mounted) {
						if (!mounts.has(adapter)) continue;
						unmountAdapter(host, mounts, adapter);
						if (mounts.size === 0) mounted.delete(host);
					}
					if (adapters.size === 0) {
						observer.disconnect();
						added.clear();
					}
				},
			};
		},
		mount: (roots: Iterable<ParentNode>) => mount(roots, adapters, true),
		unmount(root: ParentNode) {
			for (const { selector } of adapters) {
				for (const host of findHosts(root, selector)) explicitlyUnmounted.add(host);
			}
			unmountWhere((chain) => {
				if (!chain.some((host) => root === host || root.contains(host))) return false;
				explicitlyUnmounted.add(chain[0]!);
				return true;
			});
		},
		defer() {
			deferred++;
			return () => {
				deferred--;
				scheduleMount();
			};
		},
	};
}

let lifecycle: ReturnType<typeof createIslandLifecycle> | undefined;

function getLifecycle() {
	return (lifecycle ??= createIslandLifecycle(document));
}

export function registerIslandAdapter(adapter: IslandAdapter) {
	return getLifecycle().register(adapter);
}

/** Mounts eager Island Hosts and binds lazy triggers in the given DOM subtree, including its root element. */
export function mountIslands(root: ParentNode = document): Promise<void> {
	return mountIslandSubtrees([root]);
}

/** Mounts sibling subtrees as one batch after a fragment swap. */
export function mountIslandSubtrees(roots: Iterable<ParentNode>): Promise<void> {
	return getLifecycle().mount(roots);
}

/** Tears down the Island Hosts in a DOM subtree, including detached hosts owned by its islands. */
export function unmountIslands(root: ParentNode): void {
	getLifecycle().unmount(root);
}

/** Delays automatic mounting while a swap readies its scripts. The return value resumes mounting. */
export function deferAutomaticIslandMounts(): () => void {
	return getLifecycle().defer();
}

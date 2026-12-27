import type { EcoComponent } from '@ecopages/core';
import { type ComponentRenderInput, isDevelopmentRuntime } from '@ecopages/core/integration';
import { Logger } from '@ecopages/logger';

const appLogger = new Logger('[Solid]');
const warned = new Set<string>();

/**
 * Says once, in development, that `island` does nothing on a Component that hydrates with the tree around it.
 *
 * @remarks
 * Inside another Island only a trigger is lost: the Component is interactive when the app expects it otherwise.
 */
export function warnIslandInPlace({ config }: EcoComponent, around: ComponentRenderInput): void {
	const isOnPage = around.documentPart === 'page';
	if (!config?.island || !isDevelopmentRuntime() || (!isOnPage && config.island === true)) return;
	const declared = `${config.identity?.file} has island: ${JSON.stringify(config.island)}, which does nothing`;
	const message = isOnPage
		? `${declared} on a Page that hydrates as a whole. Set \`solidPlugin({ hydratePages: false })\` to hydrate only islands.`
		: `${declared} inside another island: both load and hydrate together.`;
	if (warned.has(message)) return;
	warned.add(message);
	appLogger.warn(message);
}

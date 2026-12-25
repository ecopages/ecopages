import { getComponentIdentity } from '../eco/component-identity.ts';
import { appLogger } from '../global/app-logger.ts';
import type { EcoComponent } from '../types/contracts.ts';
import { isDevelopmentRuntime } from '../utils/runtime.ts';

const warned = new Set<string>();

/** Says once, in development, that the trigger of an Island does nothing where it renders. */
export function warnUnusedTrigger(component: EcoComponent, place: string): void {
	const { island } = component.config ?? {};
	if (typeof island !== 'object' || !isDevelopmentRuntime()) return;
	const message = `${getComponentIdentity(component)?.file} has island: ${JSON.stringify(island)}, which does nothing ${place}: the component loads and hydrates together with what is around it.`;
	if (warned.has(message)) return;
	warned.add(message);
	appLogger.warn(message);
}

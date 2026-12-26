import { createContext, useContext, type ReactNode } from 'react';
import { createClientReference } from './client-reference.ts';

export type PartRefresh = {
	/** Renders the part around this control again on the server. The state of its client components stays. */
	refresh: () => Promise<void>;
	pending: boolean;
};

export const PartRefreshContext = createContext<PartRefresh | undefined>(undefined);
export const PartSlotsContext = createContext<Readonly<Record<string, ReactNode>>>({});

/** Stands in the server's output for what the Page passed to the part, which stays with the Page. */
export function Slot({ name }: { name: string }): ReactNode {
	return useContext(PartSlotsContext)[name];
}

/** The id and export React writes for {@link Slot}. */
export const SLOT_MODULE_ID = 'eco-slot';

/** What a server component holds in place of {@link Slot}. */
export const SlotReference = createClientReference<{ name: string }>(SLOT_MODULE_ID, 'Slot');

/** The module id of the client reference around a Component with a lazy script (`lazy-trigger.ts`). */
export const LAZY_TRIGGER_MODULE_ID = 'eco-lazy-trigger';

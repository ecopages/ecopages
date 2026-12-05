import type { ComponentType } from 'react';

export const warnedKeys = new Set<string>();
export const boundaries = new WeakMap<object, ComponentType<Record<string, unknown>>>();
export const references = new Map<string, ComponentType<Record<string, unknown>>>();

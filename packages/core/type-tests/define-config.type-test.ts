import { defineConfig } from '../src/config/define-config.ts';

// a literal option keeps its type in the object and in a factory
defineConfig({ build: { standalone: false } });
defineConfig(() => ({ build: { standalone: false } }));

// @ts-expect-error `true` is not an option: a standalone build is the default
defineConfig({ build: { standalone: true } });
// @ts-expect-error nor in a factory
defineConfig(() => ({ build: { standalone: true } }));

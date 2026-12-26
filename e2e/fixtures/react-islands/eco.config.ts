import { defineConfig } from '@ecopages/core/config';
import { kitajsPlugin } from '@ecopages/kitajs';
import { reactPlugin } from '@ecopages/react';
import { ecoRouter } from '@ecopages/react-router';

const router = process.env.ECOPAGES_E2E_REACT_ROUTER === 'true' ? ecoRouter() : undefined;

export default defineConfig({
	rootDir: import.meta.dirname,
	includesDir: process.env.ECOPAGES_E2E_REACT_HTML === 'true' ? 'includes-react' : 'includes',
	integrations: [kitajsPlugin(), reactPlugin({ extensions: ['.react.tsx'], router })],
});

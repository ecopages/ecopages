# @ecopages/image-processor

Image processing pipeline for responsive, optimized images in Ecopages.

It provides automatic image processing (e.g. converting and compressing to WebP) and virtual module integration, allowing you to import your optimized images safely and directly via `ecopages:images`.

## Features

Build contributions use one `plugins(app)` method with server and browser environment declarations. Image processing and the cache restore run in `setup()`. After it, core reads the image types from `appTypes()` into the app's types entry, also in `ecopages types`. The virtual image module resolves through the implementation for the requested environment. In a process where `setup()` has not run, such as the Lit static render worker, the first load of `ecopages:images` restores the image map from the outputs already on disk.

- **Automatic Image Optimization**: Converts and compresses images to modern formats at build time. Each variant is named from a hash of its encoded bytes, so a quality or format change gets a new URL.
- **Responsive Image Generation**: Creates multiple variants for different screen sizes.
- **Virtual Module Integration**: Type-safe imports through `ecopages:images`.
- **Ecopages Components**: Ready-to-use HTML, Ecopages JSX, and React (`EcoImage`) components.
- **Multiple Layout Options**: Fixed, constrained, and full-width layouts built-in.

## Installation

```bash
bun add @ecopages/image-processor
```

## Configuration

Import and register the processor in your `eco.config.ts`:

```typescript
import path from 'node:path';
import { defineConfig } from '@ecopages/core/config';
import { imageProcessorPlugin } from '@ecopages/image-processor';

const imageProcessor = imageProcessorPlugin({
	options: {
		sourceDir: path.resolve(process.cwd(), 'src/images'),
		outputDir: path.resolve(process.cwd(), 'dist/client/images'),
		publicPath: '/images',
		acceptedFormats: ['jpg', 'jpeg', 'png', 'webp'],
		quality: 80,
		format: 'webp',
		sizes: [
			{ width: 320, label: 'sm' },
			{ width: 768, label: 'md' },
			{ width: 1024, label: 'lg' },
			{ width: 1920, label: 'xl' },
		],
	},
});

export default defineConfig({ processors: [imageProcessor] });
```

## Usage

### Virtual Module System

The `ecopages:images` virtual module provides a type-safe way to import processed images:

```typescript
// Imports from your source directory are resolved automatically and camelCased
import { heroImage, profilePicture } from 'ecopages:images';
```

> [!TIP]
> **No manual dependencies required.**
> Ecopages automatically detects these virtual module imports and processes them during the build, enabling effective tree-shaking for only the required images.

## TypeScript Setup

The types come from the app's types entry, `.eco/types.d.ts`, which your `tsconfig.json` includes:

```json
{
	"include": [".eco/types.d.ts", "**/*"]
}
```

`ecopages dev`, `ecopages build` and `ecopages types` write it from `eco.config.ts`, with one named export of `ecopages:images` per image. Run `ecopages types` before the type checker on a fresh checkout.

### Components

The plugin provides ready-to-use components for string HTML (KitaJS), Ecopages JSX, and React.

**HTML Component** (returns a markup string; use as a function, or in string-based JSX runtimes like KitaJS):

```typescript
import { EcoImage } from '@ecopages/image-processor/component/html';

EcoImage({
	...heroImage,
	layout: 'constrained',
	alt: 'Hero banner',
	priority: true,
});
```

**Ecopages JSX Component:**

```jsx
import { EcoImage } from '@ecopages/image-processor/component/jsx';

<EcoImage {...heroImage} alt="Hero banner" layout="constrained" priority />;
```

**React Component:**

```jsx
import { EcoImage } from '@ecopages/image-processor/component/react';

<EcoImage {...heroImage} alt="Hero banner" layout="constrained" priority />;
```

**Solid Component:**

```jsx
import { EcoImage } from '@ecopages/image-processor/component/solid';

<EcoImage {...heroImage} alt="Hero banner" layout="constrained" priority />;
```

### Component Props

The components accept standard HTML/React attributes plus these specifics:

| Prop            | Type                                       | Default         |
| :-------------- | :----------------------------------------- | :-------------- |
| `layout`        | `'fixed' \| 'constrained' \| 'full-width'` | `'constrained'` |
| `priority`      | `boolean`                                  | `false`         |
| `width`         | `number`                                   | From metadata   |
| `height`        | `number`                                   | From metadata   |
| `aspectRatio`   | `string`                                   | Natural ratio   |
| `staticVariant` | `string`                                   | -               |
| `unstyled`      | `boolean`                                  | `false`         |

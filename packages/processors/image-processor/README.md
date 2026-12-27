# @ecopages/image-processor

Import an image file in an Ecopages app, and render it at the right size.

```tsx
import { EcoImage } from '@ecopages/image-processor/component/jsx';
import plant from './plant.jpg';

<EcoImage src={plant} alt="A plant" width={600} class="card-image" />;
```

- The build encodes each imported image at several widths and names the files by their content.
- `EcoImage` writes the width, the height and the `srcset`, and loads lazily unless it has `priority`.
- Images no module imports are neither encoded nor deployed.
- Encoded files are kept between builds.

## Installation

```bash
pnpm add @ecopages/image-processor
```

```typescript
import { defineConfig } from '@ecopages/core/config';
import { imageProcessorPlugin } from '@ecopages/image-processor';

export default defineConfig({ processors: [imageProcessorPlugin()] });
```

The options are `widths`, `quality` and `format`, all optional.

There is a component for Ecopages JSX (`/component/jsx`), React (`/component/react`), Solid (`/component/solid`) and HTML strings such as KitaJS (`/component/html`). For a `<picture>`, each of them also exports `imageAttributes` and `sourceAttributes`, with the attribute names of its renderer. For another renderer, `/attributes` has both with HTML names.

Read the [documentation](https://ecopages.app/docs/ecosystem/image-processor).

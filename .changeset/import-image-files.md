---
'@ecopages/image-processor': minor
---

Import an image file, and render it with `EcoImage`. The `ecopages:images` module is gone, with its generated names and its source folder.

```tsx
// Before
import { EcoImage } from '@ecopages/image-processor/component/jsx';
import { plantJpg } from 'ecopages:images';

<EcoImage {...plantJpg} alt="A plant" width={600} layout="constrained" />;

// After
import { EcoImage } from '@ecopages/image-processor/component/jsx';
import plant from '../images/plant.jpg';

<EcoImage src={plant} alt="A plant" width={600} />;
```

Migrate an app with the codemod, whether its config calls `imageProcessorPlugin()` or `new ImageProcessorPlugin()`. It names each place it leaves to you:

```bash
npx @ecopages/codemod migrate-image-imports
```

- `EcoImage` writes no styles. If your CSS has no such rule, add `img { max-width: 100%; height: auto; }`. Replace `layout`, `aspectRatio`, `unstyled` and `staticVariant` with CSS, `width` or `sizes`.
- An image with both `width` and `height` was cropped to that box, and is now stretched to it, as in plain HTML. Give one of the two to show it whole, or add `object-fit: cover` to crop it. The codemod names these images.
- `alt` is required by type. Use `alt=""` for decoration. The other props are the attributes of the renderer's own `<img>`.
- Width and height are always written, and a lazy image lets the browser pick the file by its size on the page.
- For a `<picture>`, or another renderer, use `imageAttributes` and `sourceAttributes`.
- Encoded images are kept between builds, and an image no module imports is neither encoded nor deployed.
- A missing or broken image fails the build, and the error names the image and its importer. So does an animated PNG, of which only the first frame was kept.

The options are now `widths`, `quality` and `format`, all optional. `widths` defaults to `[320, 640, 960, 1280, 1920]`, and its largest is also the width of the largest file, where an app without `sizes` got one file at the width of the image. Add a larger one for images that need more detail. A value that cannot be used, such as `widths: [0]`, fails as the config is read:

```ts
// Before
imageProcessorPlugin({
	options: { sourceDir: 'src/images', quality: 70, sizes: [{ width: 640, label: 'md' }] },
});

// After
imageProcessorPlugin({ quality: 70, widths: [640] });
```

Images are served at `/assets/images`, under the app's `basePath`. `publicPath` is gone, so images can no longer have a host of their own. The `@ecopages/image-processor/types` entry is gone; an imported image is an `ImageSource`.

---
'@ecopages/postcss-processor': patch
---

Plugins added to, replaced in or left out of the `plugins` of a Tailwind preset stay so in development after a template changes. Before, the first change brought the preset's own list back.

When `plugins` and `pluginFactories` are both set, a factory creates the plugin of the same name, and a factory whose name is not in `plugins` runs after them, from the first stylesheet on.

The presets read the Browserslist config from the folder of each stylesheet upwards, not from the folder the command runs in.

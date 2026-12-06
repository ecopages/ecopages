---
'@ecopages/core': patch
---

`ecopages start` now treats stylesheets as the build did when a third-party stylesheet Processor declares extensions such as `.scss`. The build records which files are stylesheets and which are CSS Modules, and a production start, which sets up no Processor, reads that record. Before, a start knew only plain CSS, so it could warn that a Page's `.module.scss` files were never bundled together, though the build never bundles CSS Modules. A build made before this release has no record, so rebuild the app to get the fix.

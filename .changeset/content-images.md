---
'@ecopages/content-processor': minor
---

A collection can hold images. Name the front matter fields in `images`, and each entry has the imported image in place of its path:

```ts
posts: { contentDir: 'content/posts', schema, images: ['cover'] }
```

```yaml
cover: ./plant.jpg
```

In the generated types the field is an `ImageSource`, optional unless the collection's `entryType` declares it as required.

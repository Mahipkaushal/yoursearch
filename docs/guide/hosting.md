# Hosting and caching

The index is a folder of JSON files. Any web host that serves static files can serve it. Build it before the site, so that it is copied with the rest:

```sh
npx yoursearch build
```

```text
public/yoursearch/
  manifest.json                            names the other files; the same name every time
  default.index.48c0d0c3d6596532.json      the index
  default.docs.0000.a0bcdd3aa5efb0e0.json  the texts of the results
```

## Before you go live

- [ ] `manifest.json` opens at the address in `manifestUrl`.
- [ ] A result opens the right page. If not, set [`url`](./content-sources.md#urls) in the sources.
- [ ] The site uses HTTPS. Without it, the browser cannot [verify the files](./troubleshooting.md#integrity-unavailable).
- [ ] The host compresses JSON files (gzip or Brotli). Most do. An index becomes three to four times smaller.
- [ ] You have looked at [what the index makes public](./security.md).

## Cache headers

The names of all files except the manifest contain a hash of their content, so a file never changes under its name.

| File                                  | `Cache-Control`                          |
| ------------------------------------- | ---------------------------------------- |
| `yoursearch/manifest.json`            | `no-cache` (keep, but ask before use)    |
| Every other file in `yoursearch/`     | `public, max-age=31536000, immutable`    |

For example, in nginx:

```nginx
location /yoursearch/ {
  add_header Cache-Control "public, max-age=31536000, immutable";
}
location = /yoursearch/manifest.json {
  add_header Cache-Control "no-cache";
}
```

Without these headers, search still works. The client always asks the host whether the manifest is current. If a CDN holds an old manifest, readers search the old index until it expires, so purge that one file after a deploy if you can.

## During a deploy

A reader who opened the page before a deploy may have the old manifest, whose files are gone afterwards. Search then shows an error with a "Try again" button, and trying again loads the new index. To avoid even that:

- **Upload the manifest last**, after the files that it names.
- **Keep the old files** for a while. `yoursearch build` keeps the files of the previous index when it runs in the same folder. A CI job that starts from an empty folder has nothing to keep.

## A site below a path

If your site is at `https://example.com/project/`, two things need the path: the address of the manifest and the URLs of the results.

```js
createSearchClient({ manifestUrl: '/project/yoursearch/manifest.json' });
```

```json
{ "url": { "base": "/project/docs" } }
```

With Vite, set [`base`](https://vite.dev/config/shared-options.html#base) and write the first as `import.meta.env.BASE_URL + 'yoursearch/manifest.json'`.

## Content-Security-Policy

YourSearch uses no inline scripts, no inline styles, and no `eval`. It works under this strict policy:

```text
default-src 'none'; script-src 'self'; worker-src 'self'; connect-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'
```

If you already have a policy, search needs `script-src 'self'`, `worker-src 'self'`, `connect-src 'self'`, and `style-src 'self'` for its styles. When `worker-src` blocks the Web Worker, search runs on the main thread.

## GitHub Pages

A project site is at `https://<user>.github.io/<repository>/`, so it is [a site below a path](#a-site-below-a-path). Build the index and the site in the workflow that deploys it, and note these limits of the host:

- **No headers of your own.** GitHub Pages caches every file for a short, fixed time. After a deploy, readers may see the old index for some minutes.
- **Old files disappear** with each deploy. An open page then needs one "Try again".
- **A Content-Security-Policy** is possible only as an element of the page. Put it first in the `<head>`. It cannot contain `frame-ancestors`, so it does not stop other sites from showing yours in a frame.

```html
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; ..." />
```

The site in [examples/documentation](https://github.com/Mahipkaushal/yoursearch/tree/main/examples/documentation) is built for GitHub Pages this way.

## An index on another host

The manifest may be on another origin, such as a CDN, if that host allows it with CORS headers (`Access-Control-Allow-Origin`). Two rules stay:

- All files of the index must come from the same origin and folder as the manifest. The client refuses anything else.
- The scripts of `@yoursearch/runtime-browser` belong with your site. A browser does not start a Web Worker from another origin.

Add the other origin to `connect-src` if you have a policy.

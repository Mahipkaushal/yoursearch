# Security and public content

## Everything in the index is public

The index is a set of static files. **Anyone who can open your site can download all of it**, without using the search. That includes:

- the title, URL, description, headings, tags, authors, and dates of every document;
- the text: its first 20,000 characters by default, or all of it with `"content": "full"`;
- the metadata you list in `store.metadata`, and the values of fields in `filters`;
- **every indexed word**, also of text that is not shown. With `"content": "none"` the readable text is gone, but much of it can be put together again from the words.

So do not index anything that not everyone may read. YourSearch has no login and no access control, and v0.1 is not suitable for private content. A page that is hard to find on your site is easy to find in the index.

### Check what you publish

```sh
npx yoursearch inspect --publication
```

This lists every document with its URL and what is published of it, and everything that was left out. With `--format md`, you can add it to a pull request.

### What is left out by default

- Hidden files and `node_modules`.
- Documents with `draft: true`.
- Metadata that you do not list.
- Paths of files on your computer. They are only in `.yoursearch/build-report.json`: do not publish that folder.

## Building content you do not trust

Content is only read, never run. Markdown and MDX are parsed as text, limits stop files that are too large or too complex, and files outside the project are not read.

**A configuration in TypeScript or JavaScript is different: it is a program.** So is everything else in the project of a stranger, such as its dependencies and scripts. For pull requests from people you do not know:

- Build them in a job without secrets and with a read-only token. In GitHub Actions, use the `pull_request` event, never `pull_request_target`, to build their code.
- Do not pass `--allow-code-config`.
- Set a time limit for the job. Every document has a limit on its parsing work, but many documents together can still take long.

## In the browser

- **Text stays text.** The React components show titles and texts from the index as text, never as HTML. If you build your own interface, do the same: use `textContent`, never `innerHTML`.
- **Links are checked.** The components open only `http:`, `https:`, and relative URLs. For your own links, use `safeHref` from `@yoursearch/ui/controller`.
- **Files are verified.** The manifest contains a SHA-256 hash of every other file, and the client refuses a file that does not match. This finds damaged and mixed-up files. It does not help against someone who can change the manifest on your host as well.
- **Nothing is sent anywhere.** The search runs on the reader's device. What they type does not leave it.
- **A strict Content-Security-Policy works.** See [Hosting](./hosting.md#content-security-policy).

## Checking the packages

The packages are published from this project's repository with npm provenance, which shows the commit and the workflow that built them. [SECURITY.md](https://github.com/Mahipkaushal/yoursearch/blob/main/SECURITY.md) says how to check that, and how to report a vulnerability privately.

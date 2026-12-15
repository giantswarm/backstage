# Dependency patches

Patches in this directory are applied to `node_modules` by
[`patch-package`](https://github.com/ds300/patch-package) from the root
`postinstall` script. It runs with `--error-on-fail`, so a patch that no longer
applies **fails the install** — a dependency bump that touches patched code
surfaces immediately instead of silently dropping the fix. (Without that flag
`patch-package` only exits non-zero in CI, so a local `yarn install` would print a
red line and carry on, leaving a developer running without the fix.)

`postinstall` alone is not enough in CI. `node-build` restores `node_modules` and
`.yarn/install-state.gz` from a cache with a prefix fallback, so a lockfile change
reconciles against another branch's tree: `yarn install --immutable` re-extracts
the packages whose resolutions differ — unpatched — and skips the root build step,
leaving no patch applied. `ci:verify` and `ci:build` therefore both run
`ci:patches` first. `patch-package` is idempotent and exits 0 on an already-patched
tree, so the extra pass costs a second and nothing else.

It only ever _adds_ patches, though, so a restored tree can still carry a patch
this branch changes. Deleting a patch leaves the package's resolution untouched,
so the stale patched files survive the install, `ci:patches` finds nothing to
apply and exits 0, and CI goes green against the patch you just removed —
distrust a warm-cache green on a patch-removal PR. Editing a patch instead fails
`ci:patches` outright, because neither the forward apply nor `patch-package`'s
already-applied reverse check matches the old patched files, and a re-run will
not clear it. Both go away once the `node_modules` cache is restored on an exact
key only (giantswarm/devctl#2183).

The version in a patch filename is informational — `patch-package` warns (but
still applies the patch) when the installed version differs. Re-check the patches
below whenever the dependency they target is bumped, and delete a patch as soon as
its upstream fix lands.

> `yarn patch-package --create <pkg>` does not work in this repo: it does a
> pristine temp install with yarn classic, which cannot resolve our `backstage:^`
> specifiers. Edit the file under `node_modules/`, then produce the diff by hand
> in the same format (paths prefixed `a/node_modules/…` and `b/node_modules/…`)
> and verify it with a `yarn patch-package` run against a restored, unpatched
> copy of the file.

## `@apidevtools+json-schema-ref-parser+16.1.1.patch`

Adds `/* webpackIgnore: true */` to the dynamic imports that reach Node-only
modules: `node:http`/`node:https`, `node:stream`, `node:stream/promises` and
`node:zlib` in `dist/lib/resolvers/http.js`, and `node:dns/promises` in
`dist/lib/util/url.js`.

Upstream writes them as `await import(someVariable)` rather than with a string
literal, deliberately, to keep the Node-only modules out of browser module
graphs. webpack cannot statically resolve an expression import, so it reports
`Critical dependency: the request of a dependency is an expression`. The app
bundle is built with `process.env.CI = true`, which promotes warnings to errors,
so the frontend fails to compile and takes `ci/circleci: node-build` with it.
`webpackIgnore` tells webpack to leave the import alone instead of resolving it.

The patch is behaviourally inert. `webpackIgnore` only affects bundling, so under
Node the dynamic import still resolves normally, and none of the call sites is
reachable in a browser: `resolveUrlSafety` returns early when
`typeof window !== "undefined"`, and `pinnedGet` (which alone calls
`readIncomingBody`) runs only when that function returned validated addresses,
which happens on the Node path alone; the browser path uses `fetch`.
That reachability argument — not just the diff context — is what makes the patch
safe, and `patch-package` cannot check it: a bump whose surrounding lines are
untouched still applies cleanly. If upstream ever relaxes those guards, this
patch turns a build-time warning into a browser runtime failure with no
compile-time signal, so re-read the call sites when bumping.

The expression imports arrived with the DNS-rebinding hardening in 15.5.1; 16.0.0
replaced `undici` with Node's own `http`/`https` client and added the stream and
zlib imports. There is no fixed release to bump to, and no upstream issue has been
filed yet. The real fix is for upstream to use literal specifiers or add the magic
comment itself — delete this patch as soon as that lands.

<https://github.com/APIDevTools/json-schema-ref-parser>

## `codemirror-json-schema+0.8.1.patch`

Adds a YAML block-style fallback to schema completion: when typing the first
property name in a block mapping (`ingress:\n  enabl`), the parser sees a literal
value rather than a key, so no completions were offered. Falls back to property
name completions when the schema expects an object at that position.

## `react-vtree+3.0.0.patch`

Adds `require`/`default` conditions to the package's `exports` map so the package
can be consumed outside a pure-ESM import path.

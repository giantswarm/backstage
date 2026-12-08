# Dependency patches

Yarn applies patches in `.yarn/patches/` before dependency build scripts run.
`patch-package` patches in `patches/` run in the root `postinstall` instead.

| Package           | Patch                                                                                                                                        | Upstream                                                                                                                                             | Removal condition                                                                          |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `node-gyp@13.1.0` | `.yarn/patches/node-gyp-npm-13.1.0.patch` adapts downloaded header extraction to tar 8 and drains the download before checksum verification. | [nodejs/node-gyp#3396](https://github.com/nodejs/node-gyp/pull/3396), revision `d2ba4e579a29750fbbc80f3e47d856bb3a6e8f25`, `lib/install.js` changes. | Upgrade to a release containing the upstream fix and remove the Yarn resolution and patch. |

The global `tar@8.0.2` resolution retains the security fixes unavailable in tar 7.
The node-gyp patch must apply before native modules compile, so it uses Yarn's
patch protocol.

The root ESLint dependency stays on 8.57.1 to match the installed Backstage CLI's
lint API. ESLint 10 rejects the `extensions` option that the CLI passes. Upgrade
it together with a Backstage CLI that supports the new ESLint API and the
repository's lint configuration.

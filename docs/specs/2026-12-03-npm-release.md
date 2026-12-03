# Publish mural 0.5.1 to npm

The checkout build uses sibling SDK links, so its package cannot be installed from npm. The first npm release uses the `latest` dist-tag for the published mu and murmur SDKs and ships the built CLI and browser assets. The lockfile records the dependency versions used to test the release. Keep the existing `v0.5.0` tag unchanged.

Install the three CLIs with `npm install -g @mu-crew/mu @mu-crew/murmur @mu-crew/mural`, then run `mural`. Keeping mu and murmur on `PATH` lets the server use the same CLIs and configuration as the terminal. No bootstrap script or bundled CLI lookup is needed. The server still listens only on loopback.

Verify a checkout build and full test suite, then pack and install into a temporary global prefix with no sibling checkouts. Check the installed CLI, page, and assets before publishing the tested tarball. Verify the published version before advertising the npm command in the org profile and install guide.

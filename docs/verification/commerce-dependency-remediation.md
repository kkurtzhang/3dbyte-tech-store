# Commerce dependency remediation review

This candidate is isolated and review-only. It does not activate promotions, deploy to staging, or change production. It keeps Medusa 2.15.5 and moves both Admin apps onto the published React Router 7.18.5. Each incompatible declared dependency/peer is selected at an exact package and version; this is not a supported Strapi v7 combination upstream. Strapi's warning about its declared v6 range remains visible. The Medusa dashboard patch follows the [Router v7 removal notes](https://reactrouter.com/release-next/start/changelog#removed-apis): send the same JSON response and status through `Response.json`, and let the stock loader return its data promise in the existing shape for `Await`. The Strapi data-transfer tar 8 patch incorporates the software-compatibility changes from [Strapi #28996](https://github.com/strapi/strapi/pull/28996) on exact 5.66.0 (upstream patch head `f26a57c16a1fabb12c4382069c4f73df1f8e33f60`). Remove either local compatibility patch only after testing the corresponding upstream release.

## Rehearsal

On Node `22.22.1`, install frozen dependencies and build the CMS in two worktrees: the exact base (`8a34c2f505249d663f1c838ce59cd46336a29f62`) and this candidate. Never run these commands in live deployments or on real data. Supply a directory of trusted local PostgreSQL tools on the verifier. From the candidate:

```sh
PG_BIN=/path/to/pg/bin node scripts/security/rehearse-cms-upgrade.mjs /path/to/base /path/to/candidate
pnpm audit --audit-level=high
```

The first command creates a fresh loopback-only cluster, seeds a published policy and a linked Release action, uploads synthetic media using the local provider, stops PostgreSQL and copies its data directory and matching media. It opens a copy with the new CMS, verifies data and media, then mutates only that copy. It checks that the old CMS can read the independent rollback copy and that the original Release relationship, policy and media hash are unchanged. No existing database or CMS account is used. Run as non-root. At completion, only the narrowly scoped synthetic scratch directory reported by the script can be discarded. Licensed Releases scheduling/UI, object-store integration, and disaster recovery against a live deployment are not tested here.

On a clean Linux ARM64 checkout with Docker and Buildx:

```sh
scripts/security/check-commerce-arm64-images.sh
```

It builds both exact release Dockerfiles to local test-only tags, requires native ARM64 and checks the built Admin/server and Node runtime. It does not push or run application startup. The release step still requires native ARM64 CMS/Medusa runtime and isolated checkout verification; do not substitute build-only checks or publish anything. Review the audit and captured regression outcomes independently before approving a release.

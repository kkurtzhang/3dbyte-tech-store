# Commerce preview: paired database and media rollback

This is a preview gate, not deployment authorization. Use dedicated preview
databases, credentials, object storage and app configuration. Leave AI staging
and production untouched. The database set marker below proves neither media
coverage nor transactional consistency across services.

## Take a recovery set

1. Record the **currently deployed** backend, CMS and storefront immutable image
   digests/config revision, plus exact proposed release identities. Verify that
   the previous images, matching configuration, service secrets and database
   roles/extensions are recoverable. Do not copy credentials into the manifest.
2. Put the preview behind maintenance/access control; pause web/API writes,
   imports, cron/workers, webhooks and object writers. Let in-flight writes
   settle. Keep that same write freeze for both database dumps and the object
   inventory/export. Independently consistent PostgreSQL dumps are not an
   atomic cross-database and S3 snapshot with writers still running.
3. Run `scripts/backup-postgres-to-oci.sh` with that environment’s trusted
   configuration. It takes separate PostgreSQL custom archives
   (`pg_dump --format=custom --no-owner --no-acl`), wrapped in `gzip -9`.
   The run ID is UTC seconds plus a random suffix; OCI retains
   `<prefix>/<database>/<database>-<run-id>.dump.gz`. Only a
   `<prefix>/sets/postgres-<run-id>.manifest.tsv` published **after** all dumps
   makes a complete database set. The TSV contains the format/run ID and one
   database name, exact archive basename and compressed SHA-256 per row.
   Distinct configured Medusa and Strapi databases are mandatory. Partial
   uploads without that marker are not restore inputs. Old unmarked archives
   remain untouched remotely but are not valid for this cutover gate. Before
   adopting the script, check any external filename match or retention policy:
   the timestamp now has a suffix and the set directory must be included.
4. Export each app’s S3-compatible media namespace (currently `medusaUpload/`
   and `strapiUpload/` in Compose defaults) or immutable object versions.
   Enumerate every page, explicitly record both namespace inventories (even
   if legitimate empty), compare against stored file references, preserve
   exact bytes, SHA-256, content type and applicable metadata/visibility.
   Do not rely on an ETag as SHA-256. Record the exact DB marker key/hash and
   media inventory/version/hash together with release identities and the freeze
   window in a distinct access-controlled paired recovery record. Treat
   missing, stale, unreadable or mismatched artifacts as **stop**, not a green
   backup. A checksum verifies integrity against a trusted manifest, not
   the manifest’s origin.
5. Check retrieval from the independent recovery location before changes.
   OCI defaults to Archive; [Oracle’s restore procedure](https://docs.oracle.com/en-us/iaas/Content/Object/Tasks/managingobjects_topic-To_restore_objects_from_Archive_Storage.htm)
   says restoration can take up to an hour. Request retrieval and wait until
   available before downloading, or keep a separately approved and protected
   immediately accessible cutover copy. Do not project local timing onto
   Archive or assume one hour is the complete recovery time.

## Restore and verify, with traffic still blocked

1. Select the paired recovery record matching the previous release. Do not
   independently select the newest entries from each provider. Fetch the
   exact DB marker, both compressed dumps and the complete media artifacts
   into restricted scratch. Verify the paired record hashes, every media
   key/hash and both namespace inventories **before restoring either side**.
   Run the following with actual configured DB names. Both compressed archives
   must verify, decompress and pass `pg_restore --list`; check each TOC header
   identifies the expected database and custom format. Refuse corrupt,
   mislabeled, missing or unreadable artifacts before restoring either side.

   ```sh
   bash scripts/verify-postgres-backup-set.sh "$marker" "$medusa_db" "$strapi_db"
   gzip -dc -- "$medusa_dump" > "$restricted_medusa_archive"
   gzip -dc -- "$strapi_dump" > "$restricted_strapi_archive"
   pg_restore --list "$restricted_medusa_archive"
   pg_restore --list "$restricted_strapi_archive"
   ```

2. Build a fresh isolated recovery target rather than overwriting live state.
   Use PostgreSQL 16 with the role and extension setup that the prior runtime
   expects (custom dumps do not include role definitions or permissions).
   Into the two empty, separate databases, restore using the pinned
   client and verified files: `pg_restore --single-transaction --exit-on-error
   --no-owner --no-acl --dbname="$target_database" "$archive"`. Provision
   expected ownership/access separately. Restore exact media keys into the
   isolated bucket/endpoint and re-read bytes/metadata; preserve expected URL
   resolution and private access. Never switch half a pair. On any failure,
   keep old routing and discard or repair the isolated target; PostgreSQL
   does not commit atomically across two databases.
3. Start the **previous immutable releases** against the recovered dependencies.
   Verify health/Admin, expected schema, Medusa product/file and Strapi
   published content/release/media links. Read actual object content through
   the app path, including a signed private download and denial without
   authorization. Confirm the rebuilt preview retains its disabled offer/AI
   settings and intended service endpoints. Only after both services and media
   pass, cut over together under the separate release approval. Preserve the
   failed candidate state separately for reconciliation rather than erasing it.
   Writes after the original freeze are outside the rollback snapshot; a
   restore is not a substitute for an explicit reconciliation plan.
4. For an application-only rollback when verified schema compatibility allows,
   revert paired application versions first and retain the additive guest
   tables. Do not run destructive down migrations. Rehearse cutover recovery
   separately from the application-only rollback.

## Rehearsal boundary

Local evidence used exact predecessor source `8a34c2f505249d663f1c838ce59cd46336a29f62`
(Medusa 2.15.5 / Strapi 5.52.3) and the reviewed combined app tree
`88aa64d07aaf2271d0107ef4a4ad60a5c356c3d8` (Medusa 2.15.5 / Strapi 5.66.0;
#276 head `16449a691e78ffde6157136d35b50f5bc1f6dd4e` adds test infrastructure
only). Predecessor source is not proof of the currently deployed image digest.
The database transport sink, PostgreSQL 16.16 and S3-compatible media service
are local, with synthetic records. This does not validate real OCI/R2 latency,
production policies, provider credentials, data scale or deployed service
startup against a restored real preview pair. Native ARM image QA is separate.

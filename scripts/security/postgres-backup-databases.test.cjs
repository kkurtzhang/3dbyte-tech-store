const assert = require('node:assert/strict')
const { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, readdirSync, copyFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { spawnSync } = require('node:child_process')
const test = require('node:test')
const script = resolve(__dirname, '../backup-postgres-to-oci.sh')
const verifier = resolve(__dirname, '../verify-postgres-backup-set.sh')

function withBackup(extra, checks, fail = {}) {
  const root = mkdtempSync(join(tmpdir(), 'paired-pg-backup-'))
  try {
    const bin = join(root, 'bin'), dest = join(root, 'dumps'), sink = join(root, 'uploads'), log = join(root, 'calls')
    mkdirSync(bin); mkdirSync(dest); mkdirSync(sink); writeFileSync(log, '')
    const command = join(bin,'docker'), storage = join(bin,'oci')
    writeFileSync(command, `#!/bin/bash
set -eu
for arg in "$@"; do case "$arg" in --dbname=*) db="${'\$'}{arg#*=}";; esac; done
printf 'dump:%s\\n' "$db" >> "$FIXTURE_LOG"
printf 'synthetic %s fixture dump' "$db"
[[ "${'\$'}{FIXTURE_FAIL_DUMP:-}" != "$db" ]]
`, {mode:0o700})
    writeFileSync(storage, `#!/bin/bash
set -eu
while (( $# )); do
 case "$1" in --name) shift; name="$1";; --file) shift; file="$1";; esac
 shift
done
printf 'upload:%s\\n' "$name" >> "$FIXTURE_LOG"
[[ "$name" != postgres/"${'\$'}{FIXTURE_FAIL_UPLOAD:-unexpected}"/* ]]
mkdir -p "$FIXTURE_SINK/$(dirname -- "$name")"
cp -- "$file" "$FIXTURE_SINK/$name"
`, {mode:0o700})
    writeFileSync(join(bin,'date'), '#!/bin/sh\nprintf "20261216T041112Z\\n"\n',{mode:0o700})
    const config = join(root,'fixture.env')
    writeFileSync(config, 'POSTGRES_USER=fixture\nOCI_NAMESPACE=fixture\nOCI_BACKUP_BUCKET=fixture-only\n'+extra)
    function run(failure = {}) {
      const r = spawnSync('bash',[script],{env:{PATH:bin+':'+process.env.PATH,FIXTURE_LOG:log,FIXTURE_SINK:sink,PG_BACKUP_DIR:dest,PG_BACKUP_ENV_FILE:config,...failure},encoding:'utf8'})
      return {status:r.status,error:r.stderr,lines:readFileSync(log,'utf8').trim().split('\n').filter(Boolean),files:readdirSync(dest),uploaded:readdirSync(sink,{recursive:true}).filter(x => /\.(?:gz|tsv)$/.test(x))}
    }
    checks(run(fail),{root,dest,sink,run})
  } finally { rmSync(root,{recursive:true,force:true}); }
}
function assertBoth(out,a,b) {
  assert.equal(out.status,0,out.error)
  assert.equal(out.files.filter(n=>n.endsWith('.dump.gz')).length,2)
  assert.equal(out.files.filter(n=>n.endsWith('.manifest.tsv')).length,1)
  assert.deepEqual(out.lines.filter(x=>x.startsWith('dump:')),['dump:'+a,'dump:'+b])
  assert.deepEqual(out.lines.filter(x=>x.startsWith('upload:')).map(x=>x.split('/')[1]),[a,b,'sets'])
}
test('default backup includes both app databases and publishes its marker last',()=>withBackup('',out=>assertBoth(out,'medusa','strapi')))
test('selected env file supplies non-default DB names',()=>withBackup('POSTGRES_DB=catalogue\nSTRAPI_DATABASE_NAME=cms\n',out=>assertBoth(out,'catalogue','cms')))
test('explicit reordered list from env file is honored',()=>withBackup('POSTGRES_DB=catalogue\nSTRAPI_DATABASE_NAME=cms\nPG_BACKUP_DATABASES="cms, catalogue"\n',out=>assertBoth(out,'cms','catalogue')))
for(const missing of ['medusa','strapi']) test('no dump or upload when ' + missing + ' is omitted',()=>withBackup(
  'PG_BACKUP_DATABASES='+ (missing==='strapi'?'medusa':'strapi')+'\n',out=>{
    assert.equal(out.status,1);assert.match(out.error,new RegExp('missing '+missing));assert.deepEqual(out.lines,[]);assert.deepEqual(out.files,[])
  }
))
test('a failed second dump cannot send any dump or marker',()=>withBackup('',out=>{
  assert.notEqual(out.status,0);assert.deepEqual(out.lines,['dump:medusa','dump:strapi']);assert.deepEqual(out.files,[]);assert.deepEqual(out.uploaded,[])
},{FIXTURE_FAIL_DUMP:'strapi'}))
test('a failed second upload leaves only an uncommitted remote artifact (no marker)',()=>withBackup('',out=>{
  assert.notEqual(out.status,0);assert.equal(out.lines.length,4);assert.deepEqual(out.files,[])
  assert.equal(out.uploaded.length,1);assert.match(out.uploaded[0],/^postgres\/medusa\/medusa-.*\.dump\.gz$/)
},{FIXTURE_FAIL_UPLOAD:'strapi'}))
test('same-second failed retry has a different run ID and cannot inherit a complete marker',()=>withBackup('',(first,{run})=>{
  const second=run({FIXTURE_FAIL_UPLOAD:'strapi'});assert.notEqual(second.status,0)
  assert.equal(second.uploaded.filter(x=>x.endsWith('.tsv')).length,1)
  assert.equal(second.uploaded.filter(x=>x.startsWith('postgres/medusa/')).length,2)
  assert.deepEqual(second.files,first.files)
}))
test('restore preflight rejects missing or corrupt dumps and malformed or mismatched manifests',()=>withBackup('',(out,{dest})=>{
  assertBoth(out,'medusa','strapi')
  const marker=join(dest,out.files.find(f=>f.endsWith('.tsv'))), original=readFileSync(marker,'utf8')
  const verify=(path=marker,med='medusa',cms='strapi')=>spawnSync('bash',[verifier,path,med,cms],{encoding:'utf8'})
  assert.equal(verify().status,0)
  assert.match(verify(marker,'medusa','other').stderr,/required database missing/)
  for(const [changed,error] of [
    [original.replace(/^3dbyte-postgres-backup-v1/,'wrong-version'),/malformed header/],
    [original.replace(/^strapi.*\n/m,''),/required database missing/],
    [original+original.split('\n')[1]+'\n',/duplicate database/],
    [original.replace(/^(strapi\t)strapi-/m,'$1wrong-'),/filename disagree/],
    [original.replace(/^(medusa\t[^\t]+\t)./m,'$1Z'),/malformed row/],
  ]){writeFileSync(marker,changed);const r=verify();assert.notEqual(r.status,0);assert.match(r.stderr,error);}
  writeFileSync(marker,original)
  const moved=join(dest,'postgres-20261216T010203Z-WrongRunIdent.manifest.tsv');copyFileSync(marker,moved)
  assert.match(verify(moved).stderr,/filename disagree/)
  const db=join(dest,out.files.find(f=>f.startsWith('strapi-')))
  writeFileSync(db,'changed');assert.match(verify().stderr,/SHA-256 mismatch/)
  rmSync(db);assert.match(verify().stderr,/file missing/)
}))

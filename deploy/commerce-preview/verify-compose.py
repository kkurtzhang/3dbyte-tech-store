#!/usr/bin/env python3
"""Validate the normalized Compose model without printing variables or secret values."""
import argparse
from datetime import datetime, timedelta, timezone
import hashlib
import json
from pathlib import Path
import re
import sys
from urllib.parse import urlsplit

P = '3dbyte-commerce-preview'
SITE = 'https://commerce-preview.3dbytetech.com.au'
API = 'https://commerce-preview-api.3dbytetech.com.au'
CMS = 'https://commerce-preview-cms.3dbytetech.com.au'
SEARCH = 'https://commerce-preview-search.3dbytetech.com.au'
MEDIA = 'https://commerce-preview-media.3dbytetech.com.au'
DB = 'commerce_preview_medusa'
CMS_DB = 'commerce_preview_strapi'
CARRIER_DB = 'commerce_preview_karrio'
BUCKET = '3dbyte-commerce-preview-media'
HOSTS = {
    urlsplit(x).hostname for x in (SITE, API, CMS, SEARCH, MEDIA)
} | {'commerce-preview-hooks.3dbytetech.com.au'}

EXPECTED_NETWORKS = {
    'storefront': {'preview_apps', 'preview_state'},
    'medusa': {'preview_apps', 'preview_state'},
    'medusa-worker': {'preview_apps', 'preview_state'},
    'cms': {'preview_apps', 'preview_state'},
    'postgres': {'preview_state'},
    'postgres-init': {'preview_state'},
    'redis': {'preview_state'},
}
LAYOUT = {
    'storefront': set(),
    'medusa': set(),
    'medusa-worker': set(),
    'cms': set(),
    'postgres': {('postgres_data', '/var/lib/postgresql/data'), ('postgres_socket', '/var/run/postgresql')},
    'postgres-init': {('postgres_socket', '/var/run/postgresql')},
    'redis': {('redis_data', '/data')},
}

class Reject(Exception):
    """An error includes only a fixed configuration key, never a supplied value."""

def require(ok, name):
    if not ok:
        raise Reject(name)

R2_HOST = r"[a-f0-9]{32}\.r2\.cloudflarestorage\.com"

def r2_key_id_hash(value):
    require(isinstance(value, str) and bool(value), 'R2 preview access key identifier')
    return hashlib.sha256(('r2-access-key-id-v1:' + value).encode()).hexdigest()

def preview_bucket(inv, protected, mode):
    bucket = inv.get('preview_r2_bucket', BUCKET if mode == 'synthetic' else None)
    require(isinstance(bucket, str)
        and re.fullmatch(r'[a-z0-9][a-z0-9-]{1,61}[a-z0-9]', bucket), 'preview bucket name')
    require(bucket not in protected['buckets'], 'bucket overlaps protected environment')
    return bucket


def preview_project(config, inv, protected, mode):
    project = inv.get('coolify_compose_project')
    revision = inv.get('source_commit')
    if project is None and revision is None and mode == 'synthetic':
        project = P
    else:
        require(isinstance(project, str) and re.fullmatch(r'[a-z0-9]{24}', project), 'Coolify Compose project UUID')
        require(isinstance(revision, str) and re.fullmatch(r'[a-f0-9]{40}', revision), 'expected source commit')
        services = config.get('services', {})
        server, worker = services.get('medusa', {}), services.get('medusa-worker', {})
        image = f'{project}_medusa:{revision}'
        require(server.get('image') == image and worker.get('image') == image
            and worker.get('pull_policy') == 'never', 'worker shares verified local build image')
    require(config.get('name') == project and project not in protected['projects'], 'project name')
    return project


def check_r2(ep, key_id, inv, protected, mode, now=None):
    expected_bucket = preview_bucket(inv, protected, mode)
    """Validate a trusted operator scope receipt; never query R2 or read a secret key."""
    require(bool(re.fullmatch(r'https://' + R2_HOST, ep)), 'R2 endpoint')
    host=urlsplit(ep).hostname
    if host not in protected['hosts']:
        return
    key=r2_key_id_hash(key_id)
    scopes=inv.get('protected_r2_bucket_scopes')
    require(isinstance(scopes,dict) and set(scopes)=={'staging','production'}, 'shared R2 protected inventory')
    to_deny=set()
    for env, section in inv['protected'].items():
        bucket_map=scopes[env]
        require(isinstance(bucket_map,dict) and set(bucket_map)==set(section['buckets']), 'shared R2 protected mappings')
        for bucket,v in bucket_map.items():
            require(isinstance(v,dict) and set(v)=={'account_host','key_id_sha256'}, 'shared R2 protected evidence fields')
            endpoint=v['account_host']; hashes=v['key_id_sha256']
            require(isinstance(endpoint,str) and re.fullmatch(R2_HOST,endpoint) and endpoint in section['hosts'], 'shared R2 protected account')
            require(isinstance(hashes,list) and hashes and all(isinstance(x,str) and re.fullmatch('[a-f0-9]{64}',x) for x in hashes), 'shared R2 protected key hashes')
            require(key not in hashes,'shared R2 credential reused by a protected environment')
            if endpoint==host: to_deny.add(bucket)
    require(bool(to_deny), 'shared R2 no known protected bucket in exact account')
    e=inv.get('shared_r2_evidence')
    require(isinstance(e,dict) and set(e)=={'kind','observed_at_utc','account_host','bucket','key_id_sha256',
        'permission','scoped_buckets','operation','preview_result','protected_results'}, 'shared R2 evidence fields')
    require(e['kind']==('synthetic' if mode=='synthetic' else 'provider-verified'), 'shared R2 evidence kind')
    require(e['account_host']==host and e['bucket']==expected_bucket and e['key_id_sha256']==key, 'shared R2 receipt identity')
    require(e['permission']=='Object Read & Write' and e['scoped_buckets']==[expected_bucket], 'shared R2 requires single-bucket scope')
    time=e['observed_at_utc']
    require(isinstance(time,str) and re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z',time), 'shared R2 evidence timestamp')
    try: observed=datetime.fromisoformat(time)
    except ValueError: raise Reject('shared R2 evidence timestamp')
    require(timedelta(0) <= (now or datetime.now(timezone.utc))-observed <= timedelta(hours=24), 'shared R2 evidence stale or future')
    require(e['operation']=='ListObjectsV2-MaxKeys0' and e['preview_result']=='Allowed', 'shared R2 preview read-only probe')
    require(e['protected_results']=={bucket:'AccessDenied' for bucket in to_deny}, 'shared R2 no explicit denial for every protected bucket')


def check(config, inventory, mode, webhook):
    require(inventory.get('classification') == mode, 'inventory.classification')
    require(set(inventory.get('protected', {})) == {'staging', 'production'}, 'inventory.protected')
    expected_types = {'hosts', 'buckets', 'projects', 'networks', 'volumes', 'databases', 'stripe_sandboxes'}
    protected = {key: set() for key in expected_types}
    for section in inventory['protected'].values():
        require(set(section) == expected_types, 'inventory completeness')
        for key in expected_types:
            require(isinstance(section[key], list) and section[key] and all(isinstance(v, str) and v for v in section[key]), 'inventory identifiers')
            protected[key].update(v.lower() for v in section[key])
    project=preview_project(config, inventory, protected, mode)
    require(not (HOSTS & protected['hosts']), 'origin overlaps protected environment')
    bucket=preview_bucket(inventory, protected, mode)
    require(not ({DB,CMS_DB,CARRIER_DB} & protected['databases']), 'databases overlap protected environment')
    preview_id=inventory.get('preview_stripe_sandbox')
    require(isinstance(preview_id,str) and bool(preview_id) and preview_id.lower() not in protected['stripe_sandboxes'], 'Stripe sandbox identity')

    svcs=config.get('services',{})
    nets=dict(EXPECTED_NETWORKS)
    if webhook: nets['stripe-ingress']={'preview_apps'}
    require(set(svcs)==set(nets), 'expected resolved services')
    def val(service, key, expected):
        require(svcs[service].get('environment',{}).get(key,'') == expected, service+'.'+key)
    def values(service, mapping):
        for key, expected in mapping.items(): val(service,key,expected)
    require(set(config.get('networks',{})) == {'preview_apps','preview_state'}, 'project networks')
    for key, spec in config['networks'].items():
        require(spec.get('driver')=='bridge' and spec.get('internal',False)==(key=='preview_state'), key+'.bridge')
        name=spec.get('name')
        require(name==project+'_'+key and not spec.get('external',False) and name not in protected['networks'], key+'.name')
    require(set(config.get('volumes',{})) == {'postgres_data','postgres_socket','redis_data'}, 'project volumes')
    for key,spec in config['volumes'].items():
        name=spec.get('name')
        require(name==project+'_'+key and not spec.get('external',False) and not spec.get('driver_opts') and name not in protected['volumes'], key+'.name')
    for service,v in svcs.items():
        net=v.get('networks',{})
        require(set(net)==nets[service],service+'.networks')
        require(all(not x for x in net.values()), service+'.network-specific options')
        for key in ('ports','network_mode','pid','ipc','extra_hosts','dns','dns_search','privileged','devices','device_cgroup_rules','volumes_from','links','external_links','labels','cap_add','provider'):
            require(not v.get(key),service+'.'+key)
        actual=v.get('volumes',[])
        if service=='stripe-ingress':
            require(len(actual)==1 and actual[0].get('type')=='bind' and actual[0].get('read_only') is True and actual[0].get('target')=='/opt/stripe-ingress.cjs' and not actual[0].get('bind',{}).get('create_host_path',False) and actual[0].get('source','').endswith('/deploy/commerce-preview/stripe-ingress.cjs') and Path(actual[0]['source']).is_file(), 'stripe-ingress read-only script')
            require(v.get('image')=='node:22.22.1-alpine' and v.get('platform')=='linux/arm64' and v.get('read_only') is True and v.get('cap_drop')==['ALL'] and v.get('command')==['node','/opt/stripe-ingress.cjs'] and not v.get('environment'), 'stripe-ingress isolation')
            continue
        require(len(actual)==len(LAYOUT[service]), service+'.mount count')
        require({(x.get('source'),x.get('target')) for x in actual}==LAYOUT[service] and all(x.get('type')=='volume' for x in actual), service+'.mounts')
    BE_FLAGS={
        'APP_ENV':'commerce-preview','NODE_ENV':'production','REQUIRE_MAIL_CONFIGURATION':'true',
        'ORDER_EMAILS_ENABLED':'false','MAILDEV_ENABLED':'false','RESEND_API_KEY':'','RESEND_FROM_EMAIL':'',
        'STORE_CORS':SITE,'ADMIN_CORS':API,'AUTH_CORS':SITE+','+API,
        'STOREFRONT_URL':SITE,'MEDUSA_BACKEND_URL':API,'STRAPI_API_URL':'http://cms:1337',
        'STRIPE_SECRET_KEY':svcs['medusa']['environment'].get('STRIPE_SECRET_KEY'),
        'KARRIO_TEST_MODE':'true','KARRIO_API_URL':'http://127.0.0.1:1','KARRIO_PACKING_PROFILES':'',
        'ADDRESS_REINDEX_ENABLED':'false','ADDRESS_MANUAL_REINDEX_ENABLED':'false',
        'PRODUCT_DOCUMENT_SYNC_ENABLED':'false','KNOWLEDGE_REFERENCE_INDEX_ENABLED':'false',
        'CUSTOMER_ACCOUNT_CONSOLIDATION_MODE':'off','CUSTOMER_GOOGLE_AUTO_LINK_ENABLED':'false',
        'MEILISEARCH_HOST':SEARCH,'MEILISEARCH_ADDRESS_INDEX_NAME':'preview_addresses',
        'MEILISEARCH_LOCALITY_INDEX_NAME':'preview_localities','MEILISEARCH_KNOWLEDGE_REFERENCE_INDEX_NAME':'preview_knowledge_references',
        'FILAMENT_BULK_CATALOG':'','GOOGLE_CALLBACK_URL':SITE+'/auth/google/callback',
        'ORDER_EMAIL_TRACKING_BASE_URL':SITE,'S3_BUCKET':bucket,'S3_FILE_URL':MEDIA,'S3_ROOTPATH':'medusaUpload/',
        'REDIS_URL':'redis://redis:6379/0','RATE_LIMIT_REDIS_URL':'redis://redis:6379/2',
        'OTEL_SDK_DISABLED':'true',
    }
    indexes={'PRODUCT':'products','CATEGORY':'categories','BRAND':'brands','PRODUCT_DOCUMENT':'product_documents_public','BLOG':'blog','BLOG_CATEGORY':'blog_post_categories'}
    for svc in ('medusa','medusa-worker'):
        values(svc,BE_FLAGS)
        for k in ('PRODUCT','CATEGORY','BRAND','PRODUCT_DOCUMENT'):
            val(svc,f'MEILISEARCH_{k}_INDEX_NAME','preview_'+indexes[k])
        key=svcs[svc]['environment'].get('STRIPE_SECRET_KEY','')
        require(bool(re.fullmatch(r'[sr]k_test_[A-Za-z0-9_]+',key)),svc+'.Stripe test key')
        require(bool(re.fullmatch(r'whsec_[A-Za-z0-9_]+',svcs[svc]['environment'].get('STRIPE_WEBHOOK_SECRET',''))),svc+'.Stripe webhook secret form')
    values('cms', {'APP_ENV':'commerce-preview','NODE_ENV':'production','OTEL_SDK_DISABLED':'true',
        'REQUIRE_MAIL_CONFIGURATION':'true','STRAPI_RESEND_API_KEY':'','MEILISEARCH_HOST':SEARCH,
        'DATABASE_HOST':'postgres','DATABASE_PORT':'5432','DATABASE_NAME':CMS_DB,'DATABASE_SSL':'false',
        'AWS_BUCKET':bucket,'AWS_BASE_URL':MEDIA,'AWS_ROOT_PATH':'strapiUpload',
        'MEILISEARCH_BLOG_INDEX_NAME':'preview_blog','MEILISEARCH_BLOG_CATEGORY_INDEX_NAME':'preview_blog_post_categories'})
    for svc,k,db in [('medusa','DATABASE_URL',DB),('medusa-worker','DATABASE_URL',DB),('cms','DATABASE_URL',CMS_DB)]:
        u=urlsplit(svcs[svc]['environment'].get(k,''))
        require(u.scheme=='postgresql' and u.hostname=='postgres' and u.port==5432 and u.path=='/'+db
            and u.query=='sslmode=disable' and not u.fragment,svc+'.database destination')
    values('postgres',{'POSTGRES_DB':DB})
    values('postgres-init',{'POSTGRES_DB':DB,'POSTGRES_HOST':'postgres','STRAPI_DATABASE_NAME':CMS_DB,'KARRIO_DATABASE_NAME':CARRIER_DB})
    values('storefront',{'APP_ENV':'commerce-preview','STRAPI_SERVER_URL':'http://cms:1337','MEDUSA_SERVER_BACKEND_URL':'http://medusa:9000','MEILISEARCH_SERVER_HOST':SEARCH,
        'RATE_LIMIT_REDIS_URL':'redis://redis:6379/2', 'OTEL_SDK_DISABLED':'true'})
    expected_public={'NEXT_PUBLIC_SITE_URL':SITE,'NEXT_PUBLIC_MEDUSA_BACKEND_URL':API,
        'NEXT_PUBLIC_STRAPI_URL':CMS,'NEXT_PUBLIC_MEILISEARCH_HOST':SEARCH,'NEXT_PUBLIC_CDN_SPACE_DOMAIN':urlsplit(MEDIA).hostname,
        'NEXT_PUBLIC_SPACE_DOMAIN':'','NEXT_PUBLIC_SPACE_ENDPOINT':'','NEXT_PUBLIC_STRAPI_READ_TOKEN':'','NEXT_PUBLIC_MEILISEARCH_INDEX_NAME':'preview_products'}
    expected_public.update({f'NEXT_PUBLIC_MEILISEARCH_{k}_INDEX_NAME':'preview_'+indexes[k]
        for k in ('PRODUCT','CATEGORY','BRAND','BLOG','PRODUCT_DOCUMENT')})
    for target in (svcs['storefront']['environment'],svcs['storefront']['build']['args']):
        require(all(target.get(k,'')==v for k,v in expected_public.items()),'storefront runtime/build public values')
        require(bool(re.fullmatch(r'pk_test_[A-Za-z0-9_]+',target.get('NEXT_PUBLIC_STRIPE_KEY',''))),'storefront Stripe publishable test key')
        require(target.get('NEXT_PUBLIC_STRIPE_KEY')==svcs['storefront']['environment'].get('NEXT_PUBLIC_STRIPE_KEY'),'matching storefront Stripe key')
    for svc,v in svcs.items():
        for k in ('DEEPSEEK_API_KEY','LANGFUSE_PUBLIC_KEY','LANGFUSE_SECRET_KEY','OTEL_EXPORTER_OTLP_ENDPOINT','OTEL_EXPORTER_OTLP_TRACES_ENDPOINT'):
            val(svc,k,'')
    ep=svcs['medusa']['environment'].get('S3_ENDPOINT','')
    access_key_id=svcs['medusa']['environment'].get('S3_ACCESS_KEY_ID','')
    check_r2(ep,access_key_id,inventory,protected,mode)
    val('medusa-worker','S3_ENDPOINT',ep)
    val('cms','AWS_ENDPOINT',ep)
    val('medusa-worker','S3_ACCESS_KEY_ID',access_key_id)
    val('cms','AWS_ACCESS_KEY_ID',access_key_id)

def main():
    p=argparse.ArgumentParser()
    p.add_argument('rendered',help='resolved Docker Compose JSON; use stdin (-) to avoid persisting secrets')
    p.add_argument('inventory',type=Path)
    p.add_argument('--fixture',action='store_true')
    p.add_argument('--webhook-profile',action='store_true')
    args=p.parse_args()
    try:
        config=json.load(sys.stdin) if args.rendered=='-' else json.loads(Path(args.rendered).read_text())
        check(config,json.loads(args.inventory.read_text()),'synthetic' if args.fixture else 'verified',args.webhook_profile)
        print('PASS isolated preview model; no configured host ports or provider keys printed.')
    except Reject as e:
        print('BLOCKED preview preflight: '+str(e),file=sys.stderr); return 1
    except (ValueError, KeyError, AttributeError, OSError, TypeError):
        print('BLOCKED preview preflight: unreadable or unsupported inventory/model.',file=sys.stderr); return 1
    return 0

if __name__=='__main__': raise SystemExit(main())

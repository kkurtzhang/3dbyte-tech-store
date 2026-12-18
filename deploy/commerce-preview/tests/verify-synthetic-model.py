"""Use a real Compose renderer on disposable synthetic settings, without a Docker daemon."""
import copy
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from urllib.parse import urlsplit

here = Path(__file__).resolve().parent
root = here.parents[2]
capsule = here.parent
spec = importlib.util.spec_from_file_location('preview', capsule / 'verify-compose.py')
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
compose_file = root / 'docker-compose.yml'
if os.environ.get('COMPOSE_BASE_FILE'):
    # Supports a checked-out exact candidate into which only capsule files were copied.
    compose_file = Path(os.environ['COMPOSE_BASE_FILE']).resolve()
compose = [os.environ['COMPOSE_BINARY']] if os.environ.get('COMPOSE_BINARY') else ['docker', 'compose']


def fixture_values():
    env = {k: 'synthetic-only' for k in sorted(set(re.findall(r'\$\{([A-Z0-9_]+):\?', compose_file.read_text())))}
    env.update({
        'APP_ENV':'commerce-preview','NODE_ENV':'production','COMPOSE_PROJECT_NAME':m.P,'COMPOSE_PROFILES':'',
        'NEXT_PUBLIC_SITE_URL':m.SITE,'NEXT_PUBLIC_MEDUSA_BACKEND_URL':m.API,'NEXT_PUBLIC_STRAPI_URL':m.CMS,'STOREFRONT_URL':m.SITE,
        'STORE_CORS':m.SITE,'ADMIN_CORS':m.API,'AUTH_CORS':m.SITE+','+m.API,'MEDUSA_BACKEND_URL':m.API,
        'NEXT_PUBLIC_CDN_SPACE_DOMAIN':urlsplit(m.MEDIA).hostname,'CLOUDFLARE_R2_PUBLIC_URL':m.MEDIA,
        'CLOUDFLARE_R2_ENDPOINT':'https://'+'a'*32+'.r2.cloudflarestorage.com','CLOUDFLARE_R2_BUCKET_NAME':m.BUCKET,
        'POSTGRES_DB':m.DB,'POSTGRES_USER':'fixture','POSTGRES_PASSWORD':'synthetic-only',
        'STRAPI_DATABASE_NAME':m.CMS_DB,'KARRIO_DATABASE_NAME':m.CARRIER_DB,
        'MEILISEARCH_HOST':m.SEARCH,'MEILISEARCH_SERVER_HOST':m.SEARCH,'NEXT_PUBLIC_MEILISEARCH_HOST':m.SEARCH,
        'MEILISEARCH_ADDRESS_INDEX_NAME':'preview_addresses','MEILISEARCH_LOCALITY_INDEX_NAME':'preview_localities',
        'MEILISEARCH_KNOWLEDGE_REFERENCE_INDEX_NAME':'preview_knowledge_references',
        'NEXT_PUBLIC_MEILISEARCH_INDEX_NAME':'preview_products','ORDER_EMAIL_TRACKING_BASE_URL':m.SITE,
        'STRIPE_SECRET_KEY':'rk_test_synthetic_only','NEXT_PUBLIC_STRIPE_KEY':'pk_test_synthetic_only',
        'STRIPE_WEBHOOK_SECRET':'whsec_synthetic_only','GOOGLE_CALLBACK_URL':m.SITE+'/auth/google/callback',
        'KARRIO_TEST_MODE':'true','KARRIO_API_URL':'http://127.0.0.1:1',
        'ORDER_EMAILS_ENABLED':'false','MAILDEV_ENABLED':'false','OTEL_SDK_DISABLED':'true',
    })
    for k,v in {'PRODUCT':'products','CATEGORY':'categories','BRAND':'brands','PRODUCT_DOCUMENT':'product_documents_public',
                'BLOG':'blog','BLOG_CATEGORY':'blog_post_categories'}.items():
        if k!='BLOG_CATEGORY': env['NEXT_PUBLIC_MEILISEARCH_'+k+'_INDEX_NAME']='preview_'+v
        env['MEILISEARCH_'+k+'_INDEX_NAME']='preview_'+v
    return env


def other_scope(label, r2_hash):
    return {
        'hosts':[label+'.example.invalid',r2_hash+'.r2.cloudflarestorage.com'],
        'buckets':['synthetic-'+label], 'projects':['3dbyte-'+label], 'networks':['synthetic-'+label],
        'volumes':['synthetic-'+label], 'databases':['medusa','strapi','karrio'], 'stripe_sandboxes':['synthetic-'+label],
    }

inv={'classification':'synthetic','preview_stripe_sandbox':'synthetic-preview',
     'protected':{'staging':other_scope('staging','b'*32),'production':other_scope('prod','c'*32)}}


def render(profile=False, overrides=None, project=None):
    with tempfile.TemporaryDirectory() as td:
        envfile=Path(td)/'synthetic.env'
        envfile.write_text(''.join(f'{k}={v}\n' for k,v in (fixture_values() | (overrides or {})).items()))
        run=[*compose,'--project-directory',str(root),'--env-file',str(envfile),'-f',str(compose_file),
             '-f',str(capsule/'compose.preview.yml')]
        if project: run+=['--project-name',project]
        if profile: run+=['--profile','preview-stripe-ingress']
        out=subprocess.run([*run,'config','--format','json'],check=True,stdout=subprocess.PIPE,
            env={'PATH':os.defpath,'HOME':td},text=True)
        return json.loads(out.stdout)

base=render()
active=render(True)

def rejects(label, mutate, model=base, enable=False):
    v=copy.deepcopy(model);i=copy.deepcopy(inv);mutate(v,i)
    try:m.check(v,i,'synthetic',enable)
    except m.Reject: print('PASS rejects '+label)
    else:raise AssertionError(label)

for mode,v in [(False,base),(True,active)]:m.check(v,inv,'synthetic',mode); print('PASS accepts isolated '+('opt-in Stripe' if mode else 'no routes'))
rejects('shared Coolify project',lambda v,i:v.update(name='3dbyte-staging'))
rejects('preview host found in protected origins',lambda v,i:i['protected']['staging']['hosts'].append(urlsplit(m.SITE).hostname))
rejects('preview volume found in protected inventory',lambda v,i:i['protected']['staging']['volumes'].append(m.P+'_postgres_data'))
rejects('shared or external app network',lambda v,i:v['networks']['preview_apps'].update(external=True))
rejects('nonprivate state network',lambda v,i:v['networks']['preview_state'].update(internal=False))
rejects('Postgres attached to proxy-app network',lambda v,i:v['services']['postgres']['networks'].update(preview_apps=None))
rejects('Redis host port',lambda v,i:v['services']['redis'].update(ports=[{'published':'6379'}]))
rejects('unexpected Coolify route',lambda v,i:v['services']['medusa'].update(labels={'traefik.enable':'true'}))
rejects('existing DB name',lambda v,i:v['services']['medusa']['environment'].update(DATABASE_URL='postgresql://fixture:test@postgres:5432/medusa?sslmode=disable'))
rejects('same cluster account endpoint as protected R2',lambda v,i:v['services']['medusa']['environment'].update(S3_ENDPOINT='https://'+'b'*32+'.r2.cloudflarestorage.com'))
rejects('protected bucket',lambda v,i:i['protected']['production']['buckets'].append(m.BUCKET))
rejects('protected Stripe sandbox',lambda v,i:i.update(preview_stripe_sandbox='synthetic-staging'))
rejects('non-test payment settings',lambda v,i:v['services']['medusa']['environment'].update(STRIPE_SECRET_KEY='live-shaped-input'))
rejects('mail key in preview',lambda v,i:v['services']['cms']['environment'].update(STRAPI_RESEND_API_KEY='synthetic-change'))
rejects('missing internal CMS server URL',lambda v,i:v['services']['storefront']['environment'].pop('STRAPI_SERVER_URL'))
rejects('unexpected Stripe gateway in default profile',lambda v,i:v['services'].update({'stripe-ingress':active['services']['stripe-ingress']}))
rejects('future Stripe added host port',lambda v,i:v['services']['stripe-ingress'].update(ports=[{'published':'8091'}]),active,True)
rejects('gateway target executable changed',lambda v,i:v['services']['stripe-ingress'].update(command=['sh']),active,True)

# Use the actual Compose renderer with a simulated Coolify no-domain project
# and build tag. This does not replace validation of the real parser output.
project, sha, bucket = 'p'*24, 'b'*40, 'fresh-preview-fixture'
expected_image = f'{project}_medusa:{sha}'
cool_model=render(overrides={'COMPOSE_PROJECT_NAME':project,'SOURCE_COMMIT':sha,
    'CLOUDFLARE_R2_BUCKET_NAME':bucket},project=project)
assert cool_model['services']['medusa-worker']['image']==expected_image
cool_model['services']['medusa']['image']=expected_image  # Coolify adds this build tag after flattening.
cool_inv=dict(inv,classification='verified',coolify_compose_project=project,source_commit=sha,preview_r2_bucket=bucket)
m.check(cool_model,cool_inv,'verified',False)
print('PASS UUID project, pinned build/worker image and separately inventoried bucket')

def reject_verified(label, mutate):
    model=copy.deepcopy(cool_model); evidence=copy.deepcopy(cool_inv); mutate(model,evidence)
    try: m.check(model,evidence,'verified',False)
    except m.Reject: print('PASS rejects '+label)
    else: raise AssertionError(label)

reject_verified('unproven Coolify project UUID',lambda v,i:i.pop('coolify_compose_project'))
reject_verified('short source commit',lambda v,i:i.update(source_commit=sha[:7]))
reject_verified('protected Coolify project UUID',lambda v,i:i['protected']['staging']['projects'].append(project))
reject_verified('old worker image',lambda v,i:v['services']['medusa-worker'].update(image=f'{project}_medusa:'+('a'*40)))
reject_verified('worker allowed to pull',lambda v,i:v['services']['medusa-worker'].update(pull_policy='always'))
reject_verified('missing preview bucket inventory',lambda v,i:i.pop('preview_r2_bucket'))
reject_verified('configured bucket differs from inventory',lambda v,i:i.update(preview_r2_bucket='other-preview-fixture'))
reject_verified('configured bucket matches a protected environment',lambda v,i:i['protected']['production']['buckets'].append(bucket))

# Same CLI arguments as the v4.7.11 loader, with JSON to preserve only the
# config model through a dependency-free test round-trip. Symfony's separate
# relative bind normalization is reflected before the second render.
wrapper = root / 'docker-compose.commerce-preview.yml'
if wrapper.is_file():
    with tempfile.TemporaryDirectory() as td:
        tmp=Path(td)
        clean_env={'PATH':os.defpath,'HOME':td,'COMPOSE_EXPERIMENTAL_GIT_REMOTE':'0','COMPOSE_EXPERIMENTAL_OCI_REMOTE':'0'}
        command=[*compose,'--project-directory',str(root)]
        envfile=tmp/'synthetic.env'
        envfile.write_text(''.join(f'{k}={v}\n' for k,v in fixture_values().items()))
        flat=json.loads(subprocess.check_output([*command,'-f',str(wrapper),'config','--no-interpolate','--no-path-resolution','--no-normalize','--format','json'],env=clean_env,text=True))
        for service in flat['services'].values():
            for mount in service.get('volumes',[]):
                if isinstance(mount,dict) and mount.get('type')=='bind':
                    src=mount.get('source','')
                    if src and not src.startswith(('.','/','~','$')): mount['source']='./'+src
        generated=tmp/'flattened-compose.json'
        generated.write_text(json.dumps(flat))
        def normalized(model): return {k:v for k,v in model.items() if not k.startswith('x-')}
        for prof, expected in [(False,base),(True,active)]:
            opts=['--profile','preview-stripe-ingress'] if prof else []
            for entry in [wrapper,generated]:
                model=json.loads(subprocess.check_output([*command,'--env-file',str(envfile),'-f',str(entry),*opts,'config','--format','json'],env=clean_env,text=True))
                if normalized(model)!=normalized(expected):
                    raise AssertionError('loader model differs from root+overlay')
                m.check(model,inv,'synthetic',prof)
                print('PASS single entrypoint and no-interpolation round-trip: '+entry.name+' profile='+str(prof))

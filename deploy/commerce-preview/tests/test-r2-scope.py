import copy
from datetime import datetime, timezone
import importlib.util
from pathlib import Path
import unittest

spec=importlib.util.spec_from_file_location('preview',Path(__file__).resolve().parents[1]/'verify-compose.py')
m=importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
preview='unusable-synthetic-preview-id'; protected='unusable-synthetic-protected-id'
host='b'*32+'.r2.cloudflarestorage.com'; other='c'*32+'.r2.cloudflarestorage.com'
now=datetime(2026,12,16,5,0,0,tzinfo=timezone.utc)
scopes={'preview':{m.BUCKET},'staging':{'stage-fixture','stage-other-fixture'},'production':{'production-fixture'}}
def probe(token,bucket):
    # Synthetic authorization model, never sends a request.
    return 'Allowed' if bucket in scopes[token] else 'AccessDenied'

class Check(unittest.TestCase):
    def setUp(self):
        self.i={
          'preview_r2_bucket':m.BUCKET,
          'protected':{'staging':{'hosts':[host],'buckets':['stage-fixture','stage-other-fixture']},
            'production':{'hosts':[other],'buckets':['production-fixture']}},
          'protected_r2_bucket_scopes':{
            'staging':{b:{'account_host':host,'key_id_sha256':[m.r2_key_id_hash(protected)]} for b in scopes['staging']},
            'production':{'production-fixture':{'account_host':other,'key_id_sha256':[m.r2_key_id_hash(protected)]}}},
          'shared_r2_evidence':{'kind':'synthetic','observed_at_utc':'2026-12-16T04:59:00Z','account_host':host,'bucket':m.BUCKET,
            'key_id_sha256':m.r2_key_id_hash(preview),'permission':'Object Read & Write','scoped_buckets':[m.BUCKET],
            'operation':'ListObjectsV2-MaxKeys0','preview_result':probe('preview',m.BUCKET),
            'protected_results':{b:probe('preview',b) for b in scopes['staging']}}}
    def run_guard(self, inv=None, key=preview, mode='synthetic', endpoint='https://'+host):
        return m.check_r2(endpoint,key,self.i if inv is None else inv,{'hosts':{host,other}, 'buckets':scopes['staging']|scopes['production']},mode,now)
    def test_synthetic_probe_denies_both_same_account_protected_buckets(self):
        self.run_guard()
    def test_distinct_account_keeps_existing_path(self):
        self.i.pop('shared_r2_evidence')
        self.run_guard(endpoint='https://'+'a'*32+'.r2.cloudflarestorage.com')
    def test_no_missing_proof_or_mapping(self):
        for k in ('shared_r2_evidence','protected_r2_bucket_scopes'):
            with self.subTest(k=k), self.assertRaises(m.Reject):
                i=copy.deepcopy(self.i);i.pop(k);self.run_guard(i)
    def test_synthetic_cannot_satisfy_verified_mode(self):
        with self.assertRaises(m.Reject): self.run_guard(mode='verified')
    def test_denies_wrong_key_and_protected_key(self):
        for key in ('wrong-preview',protected):
            with self.subTest(k=key), self.assertRaises(m.Reject): self.run_guard(key=key)
    def test_requires_provider_negative_not_network_failure(self):
        for v in ('Allowed','NotFound','NetworkError',None):
            with self.subTest(v=v), self.assertRaises(m.Reject):
                i=copy.deepcopy(self.i);i['shared_r2_evidence']['protected_results']['stage-fixture']=v;self.run_guard(i)
    def test_blocks_missing_second_bucket(self):
        self.i['shared_r2_evidence']['protected_results'].pop('stage-other-fixture')
        with self.assertRaises(m.Reject): self.run_guard()
    def test_rejects_unsafe_scope_wrong_target_stale_and_raw_key_fields(self):
        for fields in ({'permission':'Admin Read & Write'},{'scoped_buckets':[m.BUCKET,'stage-fixture']},
                       {'bucket':'stage-fixture'},{'account_host':other},{'preview_result':'AccessDenied'},
                       {'observed_at_utc':'2026-12-14T00:00:00Z'},{'observed_at_utc':'2026-12-17T00:00:00Z'},
                       {'secret_access_key':'unusable fixture'}):
            with self.subTest(fields=fields), self.assertRaises(m.Reject):
                i=copy.deepcopy(self.i);i['shared_r2_evidence'].update(fields);self.run_guard(i)

if __name__=='__main__': unittest.main(verbosity=2)

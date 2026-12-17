#!/usr/bin/env python3
"""Copy each live deployment's database and blob storage for isolated upgrade tests.
A SQLite store is copied with SQLite's backup API. A Postgres store (Paeonia since 2026-11-25) is
copied with pg_dump, which rehearse.py restores into a Postgres of its own. The dump is taken before
the buckets are copied, so every object it names is in the copy: only the nightly R2 orphan sweep
deletes objects, and it spares anything a revision of the last two days names."""
import hashlib,json,os,pathlib,shutil,sqlite3,subprocess,time
from rehearse import POSTGRES,PROJECTS,ROOT
ROOT.mkdir(exist_ok=True);os.chmod(ROOT,0o700)
for name,(stack,container) in PROJECTS.items():
 info=json.loads(subprocess.check_output(['docker','inspect',container]))[0]
 env=dict(v.split('=',1) for v in info['Config']['Env'] if '=' in v)
 postgres='POSTGRES_URL' in env
 dest=ROOT/name;dest.mkdir(exist_ok=True);os.chmod(dest,0o700)
 source=pathlib.Path(stack)/'data';data=dest/'data';data.mkdir(exist_ok=True)
 if (dest/'prepared.json').exists():
  prepared=json.loads((dest/'prepared.json').read_text())
  if postgres!=('postgres_dump_sha256' in prepared):raise SystemExit(str(dest)+' holds a copy of the other kind of database. Delete it and prepare again.')
  print(name,'already prepared');continue
 if postgres:
  db=POSTGRES[name];dump=dest/'postgres.dump'
  with dump.open('wb') as out:subprocess.run(['docker','exec',db['container'],'pg_dump','-U',db['user'],'-d',db['database'],'-Fc'],stdout=out,check=True)
  with dump.open('rb') as stream:subprocess.run(['docker','exec','-i',db['container'],'pg_restore','--list'],stdin=stream,stdout=subprocess.DEVNULL,check=True)
  os.chmod(dump,0o600)
  database={'postgres_dump_sha256':hashlib.sha256(dump.read_bytes()).hexdigest()}
 else:
  with sqlite3.connect('file:'+str(source/'db.sqlite3')+'?mode=ro',uri=True) as src,sqlite3.connect(data/'db.sqlite3') as target:
   src.backup(target);assert target.execute('PRAGMA integrity_check').fetchone()[0]=='ok'
  database={'sqlite_sha256':hashlib.sha256((data/'db.sqlite3').read_bytes()).hexdigest()}
 shutil.copytree(source/'credentials',data/'credentials',dirs_exist_ok=True)
 if 'S3_STORAGE_MODULES_BUCKET' not in env:
  for category in ['modules','files','search']:
   shutil.copytree(source/'storage'/category,data/'storage'/category,dirs_exist_ok=True)
 else:
  r_env=os.environ.copy()
  for k,v in {'TYPE':'s3','PROVIDER':'Cloudflare','ACCESS_KEY_ID':env['AWS_ACCESS_KEY_ID'],'SECRET_ACCESS_KEY':env['AWS_SECRET_ACCESS_KEY'],'ENDPOINT':env['S3_ENDPOINT_URL'],'REGION':'auto','FORCE_PATH_STYLE':'true'}.items():r_env['RCLONE_CONFIG_CLONE_'+k]=v
  with (dest/'blob-copy.log').open('w') as log:
   for category in ['modules','files','search']:
    target=data/'storage'/category;target.mkdir(parents=True,exist_ok=True)
    bucket=env['S3_STORAGE_'+category.upper()+'_BUCKET']
    subprocess.run(['rclone','copy','clone:'+bucket,str(target),'--s3-no-check-bucket','--transfers','2'],env=r_env,check=True,stdout=log,stderr=log)
    subprocess.run(['rclone','check','clone:'+bucket,str(target),'--one-way','--download','--s3-no-check-bucket'],env=r_env,check=True,stdout=log,stderr=log)
 blob_count=sum(1 for p in (data/'storage').rglob('*') if p.is_file())
 record={'prepared':True,'ts':time.time(),**database,'blob_files':blob_count,'source_image':info['Image'],'source_reference':info['Config']['Image']}
 (dest/'prepared.json').write_text(json.dumps(record));print(name,json.dumps(record),flush=True)

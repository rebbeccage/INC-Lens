const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),zlib=require('node:zlib'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'),read=n=>fs.readFileSync(path.join(root,n));
test('the compressed reading library, filenames and lightweight home index agree with the originals',()=>{
 const docs=require(path.join(root,'source-documents.js'));
 const file=read('workspace-loader.js').toString().match(/assets\/library-([a-f0-9]+)\.json\.gz/);
 assert.ok(file);const bytes=read(file[0]);
 assert.ok(crypto.createHash('sha256').update(bytes).digest('hex').startsWith(file[1]));
 assert.deepEqual(JSON.parse(zlib.gunzipSync(bytes)),docs);
 assert.ok(read('sw.js').toString().includes(file[0]));
 const scope={window:{}};vm.runInNewContext(read('home-catalog.js').toString(),scope);
 const catalog=JSON.parse(JSON.stringify(scope.window.HomeCatalog));assert.equal(catalog.length,docs.length);
 for(const [i,d] of catalog.entries()){
  assert.equal(d.id,docs[i].id);assert.equal('text' in d,false);
  for(const [key,value] of Object.entries(d))assert.deepEqual(value,docs[i][key]);
  assert.ok(read(d.previewUrl.replace('/previews/','/covers/').replace(/\.jpg$/,'.webp')).length<130000);
 }
});

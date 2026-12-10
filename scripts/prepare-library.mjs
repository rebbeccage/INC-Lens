// Refresh the published metadata and compressed reading package after editing the sources.
import {createRequire} from 'node:module';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
const root=new URL('../',import.meta.url), file=name=>new URL(name,root);
const docs=createRequire(import.meta.url)('../source-documents.js');
const fields='id name shortTitle meetingId relatedMeetingIds meetingOrder publication publishedDate publishedTime documentSymbol language bilingualGroup textReady bundledSource originalUrl previewUrl previewWidth previewHeight fileType pageCount extractionNote sourceInformationUrl'.split(' ');
const metadata=docs.map(d=>Object.fromEntries(fields.filter(k=>k in d).map(k=>[k,d[k]])));
writeFileSync(file('home-catalog.js'),'window.HomeCatalog='+JSON.stringify(metadata)+';\n');
const compressed=gzipSync(JSON.stringify(docs),{level:9});
const digest=createHash('sha256').update(compressed).digest('hex').slice(0,12);
const name='assets/library-'+digest+'.json.gz';
writeFileSync(file(name),compressed);
for(const script of ['workspace-loader.js','sw.js']){
 const s=readFileSync(file(script),'utf8');writeFileSync(file(script),s.replace(/assets\/library-[a-f0-9]+\.json\.gz/g,name));
}

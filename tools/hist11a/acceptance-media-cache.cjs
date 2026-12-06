'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {createHash, randomUUID} = require('node:crypto');
const {execFile} = require('node:child_process');
const {promisify} = require('node:util');
const {Readable, Transform} = require('node:stream');
const {pipeline} = require('node:stream/promises');
const run = promisify(execFile);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const sourcePath = /^\/api\/platform\/archive\/campaigns\/[a-f0-9-]{36}\/preview\/[a-f0-9-]{36}\/(?:media|v2-media)\/(?:hero|logo|gallery|video|partner_logo)\/\d{1,5}$/;
const maxImageBytes = 15 * 1024 * 1024;
const maxVideoBytes = 128 * 1024 * 1024;

function createAcceptanceCache(root, origin) {
  const pending = new Map();
  const failed = new Map();
  const workers = Array.from({length:3},()=>Promise.resolve());
  let worker = 0;
  const manifestPath = id => path.join(root,id,'authorized-assets.json');
  function read(id) {
    try { return JSON.parse(fs.readFileSync(manifestPath(id),'utf8')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; return {}; }
  }
  async function stage(id, handle, candidate, authorization) {
    const folder = path.join(root,id);
    const source = path.join(folder,randomUUID() + '.input');
    const output = path.join(folder,randomUUID() + '.webp');
    try {
      const url = new URL(candidate.url,origin);
      const response = await fetch(url,{headers:{Authorization:authorization},redirect:'error',signal:AbortSignal.timeout(18_000)});
      const mime = response.headers.get('content-type')?.split(';',1)[0].toLowerCase() ?? '';
      const video = /^video\/(mp4|webm)$/.exec(mime);
      if (!response.ok || !(/^image\/(jpeg|png|webp|gif|avif)$/.test(mime) || video)) {
        await response.body?.cancel();
        return false;
      }
      let bytes = 0;
      const limit = video ? maxVideoBytes : maxImageBytes;
      const hash = createHash('sha256');
      await pipeline(Readable.fromWeb(response.body),new Transform({
        transform(chunk,encoding,callback) {
          bytes += chunk.length;
          if (bytes > limit) return callback(new Error('Archive asset exceeds local cache limit'));
          hash.update(chunk);
          callback(null,chunk);
        },
      }),fs.createWriteStream(source));
      let file, digest, packagedBytes;
      if (video) {
        const handle = fs.openSync(source,'r');
        const header = Buffer.alloc(12);
        try { fs.readSync(handle,header); } finally { fs.closeSync(handle); }
        if (bytes <= 12 || (video[1] === 'mp4'
          ? header.toString('ascii',4,8)!=='ftyp' : header.subarray(0,4).toString('hex')!=='1a45dfa3')) return false;
        digest = hash.digest('hex');
        file = digest + '.' + video[1];
        packagedBytes = bytes;
        fs.renameSync(source,path.join(folder,file));
      } else {
        await run('python',['-B',path.join(__dirname,'acceptance-image.py'),source,output,candidate.cover ? 'cover' : 'image'],
          {windowsHide:true,timeout:25_000});
        const compressed = fs.readFileSync(output);
        digest = sha(compressed);
        file = digest + '.webp';
        packagedBytes = compressed.length;
        fs.renameSync(output,path.join(folder,file));
      }
      const entries = read(id);
      const asset = {file,sha256:digest,bytes:packagedBytes,sourceUrl:candidate.url};
      entries[handle] = asset;
      const temporary = path.join(folder,randomUUID() + '.json.tmp');
      fs.writeFileSync(temporary,JSON.stringify(entries));
      fs.renameSync(temporary,manifestPath(id));
      return true;
    } finally {
      fs.rmSync(source,{force:true});
      fs.rmSync(output,{force:true});
    }
  }
  function schedule(id, candidates, authorization) {
    if (pending.has(id) || !fs.existsSync(path.join(root,id,'source-manifest.json'))) return;
    const cached = read(id);
    for (const [url,expiry] of failed) if (expiry < Date.now()) failed.delete(url);
    const active = new Map(candidates.map(({handle,url})=>[handle,url]));
    const revoked = Object.keys(cached).filter(handle=>cached[handle].sourceUrl !== active.get(handle));
    if (revoked.length) {
      revoked.forEach(handle=>delete cached[handle]);
      const temporary = manifestPath(id) + '.tmp';
      fs.writeFileSync(temporary,JSON.stringify(cached));
      fs.renameSync(temporary,manifestPath(id));
    }
    const work = candidates.filter(({handle,url}) => sourcePath.test(url) && cached[handle]?.sourceUrl !== url &&
      (failed.get(url) ?? 0) < Date.now());
    if (!work.length) return;
    const lane = worker++ % workers.length;
    const job = workers[lane].then(async () => {
      for (const item of work) {
        try {
          if (await stage(id,item.handle,item,authorization)) continue;
        } catch (error) {
          process.stderr.write(`[archive-package] ${id} image unavailable (${error.code ?? 'decode-error'})\n`);
        }
        failed.set(item.url,Date.now()+60_000);
      }
    });
    workers[lane] = job.catch(()=>{});
    pending.set(id,job);
    void job.finally(()=>pending.delete(id));
  }
  return {read,schedule};
}

module.exports = {createAcceptanceCache};

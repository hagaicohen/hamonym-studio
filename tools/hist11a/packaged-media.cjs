'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const mediaTypes = {'.webp':'image/webp','.mp4':'video/mp4','.webm':'video/webm'};

function byteRange(value,size) {
  const parts = /^bytes=(\d*)-(\d*)$/i.exec(value);
  if (!parts || (!parts[1] && !parts[2]) || size === 0) return null;
  if (!parts[1]) {
    const suffix = Number(parts[2]);
    return suffix > 0 ? {start:Math.max(0,size-suffix),end:size-1} : null;
  }
  const start = Number(parts[1]);
  const end = parts[2] ? Math.min(Number(parts[2]),size-1) : size-1;
  return start < size && start <= end ? {start,end} : null;
}

function createPackagedMedia() {
  const checked = new Map();
  return async function send(req,res,file,asset) {
    const mime = mediaTypes[path.extname(file)];
    const stats = await fs.promises.stat(file);
    if (!mime || !stats.isFile() || stats.size !== asset.bytes) return res.writeHead(503).end();
    const verifier = `${asset.sha256}:${stats.mtimeMs}:${stats.ctimeMs}`;
    if (checked.get(file) !== verifier) {
      const hash = createHash('sha256');
      for await (const part of fs.createReadStream(file)) hash.update(part);
      if (hash.digest('hex') !== asset.sha256) return res.writeHead(503).end();
      checked.set(file,verifier);
    }
    const tag = `"${asset.sha256}"`;
    const headers = {'Content-Type':mime,'X-Content-Type-Options':'nosniff','Accept-Ranges':'bytes',ETag:tag};
    const requestRange = req.method === 'GET' && req.headers.range &&
      (!req.headers['if-range'] || req.headers['if-range'] === tag);
    const range = requestRange ? byteRange(req.headers.range,stats.size) : undefined;
    if (requestRange && !range) return res.writeHead(416,{...headers,'Content-Range':`bytes */${stats.size}`}).end();
    if (range) {
      headers['Content-Range'] = `bytes ${range.start}-${range.end}/${stats.size}`;
      headers['Content-Length'] = range.end-range.start+1;
    } else headers['Content-Length'] = stats.size;
    res.writeHead(range ? 206 : 200,headers);
    if (req.method === 'HEAD') return res.end();
    const stream = fs.createReadStream(file,range);
    res.on('close',()=>stream.destroy());
    stream.on('error',error=>res.destroy(error));
    stream.pipe(res);
  };
}

module.exports = { createPackagedMedia };

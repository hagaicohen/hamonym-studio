'use strict';
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { fail } = require('./model');
const maximum = 25 * 1024 * 1024;
const types={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',
  avif:'image/avif',mp4:'video/mp4',webm:'video/webm'};

function selectRange(header,size,isVideo){
  if(!header)return null;
  const parsed=/^bytes=(\d+)-(\d*)$/.exec(header);
  if(!isVideo||!parsed)fail(416,'Unsupported range');
  const first=Number(parsed[1]), last=parsed[2]?Math.min(Number(parsed[2]),size-1):size-1;
  if(!Number.isSafeInteger(first)||!Number.isSafeInteger(last)||first>=size||last<first)fail(416,'Invalid range');
  return {first,last};
}

function openArchiveAsset({baseUrl,key,fetcher=fetch}) {
  return async function stream(ref,rangeHeader,res) {
    if(!/^archive\/[a-zA-Z0-9/_-]+\.(?:jpe?g|png|webp|avif|mp4|webm)$/.test(ref))fail(404,'Not found');
    const mime=types[ref.split('.').at(-1)], isVideo=mime.startsWith('video/');
    const objectUrl=new URL('/storage/v1/object/authenticated/campaign-archive-media/'+ref.split('/').map(encodeURIComponent).join('/'),baseUrl);
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),20000);
    const close=()=>controller.abort();
    res.on('close',close);
    const headers={apikey:key,Authorization:'Bearer '+key,'Accept-Encoding':'identity'};
    try{
      const head=await fetcher(objectUrl,{method:'HEAD',headers,signal:controller.signal,redirect:'error'});
      if(!head.ok)fail(404,'Not found');
      const size=Number(head.headers.get('content-length'));
      if(!Number.isSafeInteger(size)||size<=0||size>maximum)fail(413,'Unsupported archive media size');
      if(head.headers.get('content-type')!==mime)fail(415,'Unsupported archive media type');
      const range=selectRange(rangeHeader,size,isVideo);
      const expected=range?range.last-range.first+1:size;
      const reply=await fetcher(objectUrl,{headers:range?{...headers,Range:'bytes='+range.first+'-'+range.last}:headers,
        signal:controller.signal,redirect:'error'});
      if(reply.status!==(range?206:200)||!reply.body||reply.headers.get('content-type')!==mime
        ||Number(reply.headers.get('content-length'))!==expected
        ||(range&&reply.headers.get('content-range')!==`bytes ${range.first}-${range.last}/${size}`)){
        await reply.body?.cancel();
        fail(502,'Unexpected archive media response');
      }
      res.status(range?206:200);
      res.set({'Content-Type':mime,'Content-Length':String(expected),'Accept-Ranges':isVideo?'bytes':'none'});
      if(range)res.set('Content-Range',`bytes ${range.first}-${range.last}/${size}`);
      let written=0;
      const bound=new Transform({transform(chunk,_,callback){
        written+=chunk.length;callback(written>expected?new Error('Archive stream exceeded declared size'):null,chunk);
      },flush(callback){callback(written===expected?null:new Error('Incomplete archive stream'));}});
      await pipeline(Readable.fromWeb(reply.body),bound,res);
    }finally{clearTimeout(timer);res.off('close',close);}
  };
}
module.exports={openArchiveAsset,selectRange};

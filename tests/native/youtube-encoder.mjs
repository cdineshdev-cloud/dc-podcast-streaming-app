import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import ts from "typescript";
const source=await readFile("src/lib/youtube-audio-video.ts","utf8");
const transpiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const html='<html><head><script type="importmap">{"imports":{"@ffmpeg/ffmpeg":"/pod-encoder-v013/index.js"}}</script></head><body><script type="module">import {prepareYoutubeVideo} from "/encoder.js"; window.prepareYoutubeVideo=prepareYoutubeVideo;</script></body></html>';
const server=createServer(async(req,res)=>{
 try {
   if(req.url==="/favicon.ico"){res.statusCode=204;res.end();return}
   if(req.url==="/"){res.setHeader("Content-Type","text/html");res.end(html);return}
   if(req.url==="/encoder.js"){res.setHeader("Content-Type","text/javascript");res.end(transpiled);return}
   const match=/^\/pod-encoder-v013\/([\w-]+\.(?:js|wasm))$/.exec(req.url??"");
   if(!match){res.statusCode=404;res.end();return}
   res.setHeader("Content-Type",match[1].endsWith(".wasm")?"application/wasm":"text/javascript");
   res.end(await readFile(resolve("public/pod-encoder-v013",match[1])));
 }catch{res.statusCode=500;res.end()}
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const browser=await chromium.launch({headless:true,...(process.env.POD_TEST_CHROMIUM?{executablePath:process.env.POD_TEST_CHROMIUM}:{}),args:["--no-sandbox"]});
try {
 const page=await browser.newPage({viewport:{width:390,height:844}});
 const errors=[];page.on("pageerror",e=>errors.push(e.message));page.on("console",m=>{if(m.type()==="error")errors.push(m.text())});
 await page.goto("http://127.0.0.1:"+server.address().port);
 await page.waitForFunction(()=>typeof window.prepareYoutubeVideo==="function");
 const result=await page.evaluate(async()=>{
   const rate=8000,frames=rate*2,bytes=new Uint8Array(44+frames*2),d=new DataView(bytes.buffer);
   const str=(n,s)=>[...s].forEach((c,i)=>d.setUint8(n+i,c.charCodeAt(0)));
   str(0,"RIFF");d.setUint32(4,bytes.length-8,true);str(8,"WAVE");str(12,"fmt ");d.setUint32(16,16,true);d.setUint16(20,1,true);d.setUint16(22,1,true);d.setUint32(24,rate,true);d.setUint32(28,rate*2,true);d.setUint16(32,2,true);d.setUint16(34,16,true);str(36,"data");d.setUint32(40,frames*2,true);
   const file=new File([bytes],"synthetic-silence.wav",{type:"audio/wav"});
   const progress=[];
   const video=await window.prepareYoutubeVideo(file,"Synthetic Pod test",undefined,new AbortController().signal,p=>progress.push(p));
   const url=URL.createObjectURL(video);
   const player=document.createElement("video");
   const media=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error("Browser metadata timed out")),5000);player.onloadedmetadata=()=>{clearTimeout(timer);resolve({width:player.videoWidth,height:player.videoHeight,duration:player.duration});};player.onerror=()=>{clearTimeout(timer);reject(Error("Browser could not decode the generated MP4"));};player.src=url;player.preload="metadata";});
   URL.revokeObjectURL(url);
   return {bytes:Array.from(new Uint8Array(await video.arrayBuffer())),type:video.type,progress,media};
 });
 const buffer=Buffer.from(result.bytes);
 // Independently parse container track/sample-entry boxes; the browser must
 // also decode dimensions and duration. No external system ffprobe dependency.
 function boxes(start,end){
   const list=[];for(let offset=start;offset+8<=end;){
     const length=buffer.readUInt32BE(offset),type=buffer.toString("ascii",offset+4,offset+8);
     const header=length===1?16:8,size=length===0?end-offset:length===1?Number(buffer.readBigUInt64BE(offset+8)):length;
     assert.ok(Number.isSafeInteger(size)&&size>=header&&offset+size<=end,"Invalid MP4 box size");
     list.push({type,start:offset+header,end:offset+size});offset+=size;
   }return list;
 }
 const child=(parent,name)=>boxes(parent.start,parent.end).find(b=>b.type===name);
 const moov=boxes(0,buffer.length).find(b=>b.type==="moov");assert.ok(moov);
 const tracks=boxes(moov.start,moov.end).filter(b=>b.type==="trak").map(track=>{
   const mdia=child(track,"mdia"),hdlr=child(mdia,"hdlr"),minf=child(mdia,"minf"),stbl=child(minf,"stbl"),stsd=child(stbl,"stsd");
   return {kind:buffer.toString("ascii",hdlr.start+8,hdlr.start+12),codec:buffer.toString("ascii",stsd.start+12,stsd.start+16)};
 });
 assert.equal(result.type,"video/mp4");assert.equal(result.progress.at(-1),100);
 assert.ok(tracks.some(s=>s.kind==="vide"&&s.codec==="avc1"));
 assert.ok(tracks.some(s=>s.kind==="soun"&&s.codec==="mp4a"));
 assert.equal(result.media.width,1280);assert.equal(result.media.height,720);
 assert.ok(result.media.duration>=1.9&&result.media.duration<=2.1);
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({test:"actual-browser-wasm-audio-conversion",type:result.type,progress:result.progress.at(-1),media:result.media,tracks,byteSize:buffer.length,errors,pass:true},null,2));
}finally{await browser.close();server.close()}

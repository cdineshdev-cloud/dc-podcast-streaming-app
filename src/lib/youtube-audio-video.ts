/** Local, lazy-loaded encoding for the admin's own audio. No media leaves the
 * device during conversion. The worker is terminated on success or cancel. */
export const maxYoutubeAudioBytes = 150 * 1024 * 1024;
export const maxYoutubeVideoBytes = 1024 * 1024 * 1024;
const corePath = "/pod-encoder-v013";
export function isYoutubeVideo(file: Pick<File,"type"|"name">) {
  return file.type.startsWith("video/") || /\.(mp4|mov|m4v|webm|mkv|avi)$/i.test(file.name) && !file.type.startsWith("audio/");
}
export function assertYoutubeFile(file: Pick<File,"type"|"name"|"size">) {
  if (file.size <= 0) throw new Error("Choose an audio or video file.");
  if (!isYoutubeVideo(file) && !file.type.startsWith("audio/") && !/\.(mp3|m4a|aac|wav|ogg|opus|flac|weba)$/i.test(file.name)) throw new Error("Choose a supported audio or video file.");
  if (file.size > (isYoutubeVideo(file) ? maxYoutubeVideoBytes : maxYoutubeAudioBytes)) throw new Error("This file exceeds Pod’s browser upload limit. Use a smaller audio file, an MP4 up to 1 GB, or upload through YouTube Studio.");
}
async function makeCover(title: string, cover?: File) {
  const canvas = document.createElement("canvas"); canvas.width=1280; canvas.height=720;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Cover creation is not supported by this browser.");
  const gradient=ctx.createLinearGradient(0,0,1280,720);gradient.addColorStop(0,"#271c35");gradient.addColorStop(1,"#8d4264");
  ctx.fillStyle=gradient;ctx.fillRect(0,0,1280,720);
  if (cover?.size) {
    const image=await createImageBitmap(cover);
    try {const scale=Math.min(1280/image.width,720/image.height);ctx.drawImage(image,(1280-image.width*scale)/2,(720-image.height*scale)/2,image.width*scale,image.height*scale);}
    finally{image.close();}
  } else {
    ctx.strokeStyle="#fff6db";ctx.lineWidth=24;ctx.lineCap="round";
    ctx.beginPath();ctx.arc(640,275,104,Math.PI,0);ctx.stroke();
    ctx.beginPath();ctx.roundRect(516,273,55,101,20);ctx.roundRect(709,273,55,101,20);ctx.stroke();
    ctx.fillStyle="#fff6db";ctx.textAlign="center";ctx.font="bold 72px sans-serif";ctx.fillText("Pod",640,475);
    ctx.font="36px sans-serif";ctx.fillText(Array.from(title).slice(0,80).join(""),640,550,1100);
  }
  const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error("Could not create the cover.")),"image/png"));
  return new Uint8Array(await blob.arrayBuffer());
}
export const youtubeAudioEncodingArgs = ["-loop","1","-framerate","2","-i","cover.png","-i","pod-audio","-map","0:v:0","-map","1:a:0","-c:v","libx264","-preset","ultrafast","-tune","stillimage","-pix_fmt","yuv420p","-c:a","aac","-b:a","96k","-shortest","-movflags","+faststart","pod-video.mp4"];
export async function prepareYoutubeVideo(file:File,title:string,cover:File|undefined,signal:AbortSignal,progress:(percent:number)=>void) {
  assertYoutubeFile(file);signal.throwIfAborted();
  if(isYoutubeVideo(file))return file;
  const {FFmpeg}=await import("@ffmpeg/ffmpeg");
  signal.throwIfAborted();
  const encoder=new FFmpeg();
  const cancel=()=>encoder.terminate();signal.addEventListener("abort",cancel,{once:true});
  try {
    await encoder.load({coreURL:location.origin+corePath+"/ffmpeg-core.js",wasmURL:location.origin+corePath+"/ffmpeg-core.wasm",classWorkerURL:corePath+"/worker.js",threads:1});
    signal.throwIfAborted();
    encoder.on("progress",({progress:value})=>progress(Math.min(98,Math.max(0,Math.floor(value*100)))));
    await encoder.writeFile("cover.png",await makeCover(title,cover));
    await encoder.writeFile("pod-audio",new Uint8Array(await file.arrayBuffer()));
    const probe=await encoder.ffprobe(["-v","error","-show_entries","format=duration","-of","default=noprint_wrappers=1:nokey=1","pod-audio","-o","duration.txt"]);
    const raw=await encoder.readFile("duration.txt","utf8");
    const duration=typeof raw==="string"?Number(raw.trim()):0;
    if(probe!==0||!Number.isFinite(duration)||duration<=0||duration>43_200)throw Error("Could not verify a supported audio duration (up to 12 hours).");
    const code=await encoder.exec([...youtubeAudioEncodingArgs.slice(0,-1),"-t",duration.toFixed(3),"pod-video.mp4"]);
    signal.throwIfAborted();
    if(code!==0)throw Error("Audio encoding failed. Try another audio format or a prepared MP4.");
    const output=await encoder.readFile("pod-video.mp4");
    if(typeof output==="string"||!output.length)throw Error("The video encoder produced no output.");
    progress(100);
    return new File([new Uint8Array(output)],"pod-video.mp4",{type:"video/mp4"});
  } finally {signal.removeEventListener("abort",cancel);encoder.terminate();}
}

import { mkdir, copyFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
const dest=resolve("public/pod-encoder-v013");
await mkdir(dest,{recursive:true});
for(const name of ["ffmpeg-core.js","ffmpeg-core.wasm"]) await copyFile(resolve("node_modules/@ffmpeg/core/dist/esm",name),resolve(dest,name));
for(const name of await readdir("node_modules/@ffmpeg/ffmpeg/dist/esm")) {
  if(name.endsWith(".js")) await copyFile(resolve("node_modules/@ffmpeg/ffmpeg/dist/esm",name),resolve(dest,name));
}

await copyFile("node_modules/@ffmpeg/core/LICENSE",resolve(dest,"CORE-LICENSE.txt"));
await copyFile("node_modules/@ffmpeg/ffmpeg/LICENSE",resolve(dest,"WRAPPER-LICENSE.txt"));
await import("node:fs/promises").then(({writeFile})=>writeFile(resolve(dest,"SOURCE-NOTICE.txt"),"FFmpeg WebAssembly core @ffmpeg/core 0.13.0 (package license GPL-2.0-or-later); wrapper @ffmpeg/ffmpeg 0.13.0 (MIT). Upstream source and build information: https://github.com/ffmpegwasm/ffmpeg.wasm and https://ffmpegwasm.netlify.app/docs/faq/ . Packages: https://www.npmjs.com/package/@ffmpeg/core/v/0.13.0 and https://www.npmjs.com/package/@ffmpeg/ffmpeg/v/0.13.0 .\n"));

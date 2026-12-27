"use client";

import { GoogleAuthProvider, reauthenticateWithPopup } from "firebase/auth";
import { getFirebaseClient } from "@/lib/firebase/client";
import { youtubeVideoId } from "@/lib/youtube-link";

export async function authorizeYoutubeUpload(email:string) {
  const {auth}=getFirebaseClient();
  await auth.authStateReady();
  const user=auth.currentUser;
  if(!user||user.email?.toLowerCase()!==email.toLowerCase()||!user.emailVerified)throw Error("Sign in to Pod Admin with the approved Google account first.");
  const provider=new GoogleAuthProvider();
  provider.addScope("https://www.googleapis.com/auth/youtube.upload");
  provider.setCustomParameters({login_hint:email,prompt:"consent"});
  const result=await reauthenticateWithPopup(user,provider);
  if(result.user.uid!==user.uid||result.user.email?.toLowerCase()!==email.toLowerCase())throw Error("Use the same approved Google account.");
  const token=GoogleAuthProvider.credentialFromResult(result)?.accessToken;
  if(!token)throw Error("Google did not authorize YouTube uploads. Try Connect YouTube again.");
  return token;
}
const uploadEndpoint="https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status";
const chunkSize=4*1024*1024;
export function validateYoutubeUploadSession(location:string|null){
  if(!location)throw Error("YouTube did not return an upload session. Check YouTube Studio before retrying.");
  const url=new URL(location);
  if(url.protocol!=="https:"||!["www.googleapis.com","youtube.googleapis.com"].includes(url.hostname)||url.username||url.password||url.port||url.pathname!=="/upload/youtube/v3/videos"||!url.searchParams.has("upload_id"))throw Error("YouTube returned an unexpected upload session.");
  return url.toString();
}
export function resumeOffset(range:string|null,total:number){
  if(range===null)return 0;
  const match=/^bytes=0-(\d+)$/.exec(range);
  const result=match?Number(match[1])+1:NaN;
  if(!Number.isSafeInteger(result)||result<0||result>total)throw Error("YouTube returned an invalid upload position.");
  return result;
}
function getUploadedId(data:unknown){
  const id=(data as {id?:unknown}|null)?.id;
  if(typeof id!=="string"||!youtubeVideoId.test(id))throw Error("YouTube may have finished uploading. Check Studio before creating another upload.");
  return id;
}
export type YoutubeUploadSession={url:string;file:File;offset:number};
type UploadOptions={file:File;title:string;description:string;token:string;signal:AbortSignal;progress:(percent:number)=>void;session?:YoutubeUploadSession;onSession:(session:YoutubeUploadSession)=>void};
export async function uploadYoutubeUnlisted({file,title,description,token,signal,progress,session,onSession}:UploadOptions):Promise<string>{
  if(!file.size||!token||!title.trim()||title.length>100)throw Error("YouTube uploads require a title up to 100 characters and a valid file.");
  signal.throwIfAborted();
  const auth={Authorization:"Bearer "+token};
  if(!session) {
    const response=await fetch(uploadEndpoint,{method:"POST",headers:{...auth,"Content-Type":"application/json; charset=UTF-8","X-Upload-Content-Type":file.type||"application/octet-stream","X-Upload-Content-Length":String(file.size)},body:JSON.stringify({snippet:{title,description,categoryId:"27"},status:{privacyStatus:"unlisted",selfDeclaredMadeForKids:false,embeddable:true}}),redirect:"error",signal:AbortSignal.any([signal,AbortSignal.timeout(30000)])});
    if(!response.ok)throw Error(response.status===401||response.status===403?"YouTube did not authorize the upload. Check permission, channel and quota.":"Could not start the YouTube upload. Check YouTube Studio.");
    session={url:validateYoutubeUploadSession(response.headers.get("Location")),file,offset:0};onSession(session);
  }
  if(session.file!==file)throw Error("The prepared upload cannot be used for a different file.");
  validateYoutubeUploadSession(session.url);
  if(!Number.isSafeInteger(session.offset)||session.offset<0||session.offset>file.size)throw Error("Invalid saved YouTube upload position.");
  let offset=session.offset, retries=0, queryStatus=true;
  while(offset<file.size||queryStatus){
    signal.throwIfAborted();
    const end=Math.min(offset+chunkSize,file.size);
    let response:Response;
    try {
      response=await fetch(session.url,{method:"PUT",headers:{...auth,"Content-Type":file.type||"application/octet-stream","Content-Range":queryStatus?`bytes */${file.size}`:`bytes ${offset}-${end-1}/${file.size}`},body:queryStatus?undefined:file.slice(offset,end),signal:AbortSignal.any([signal,AbortSignal.timeout(90_000)]),redirect:"follow"});
    } catch(error) {
      if(signal.aborted)throw error;
      if(++retries>3)throw Error("Upload interrupted. Your selected file is kept. Retry to resume this upload, not create a duplicate.");
      queryStatus=true;continue;
    }
    if(response.ok){progress(100);return getUploadedId(await response.json());}
    if(response.status===308){
      const next=resumeOffset(response.headers.get("Range"),file.size);
      if(!queryStatus&&next<=offset&&++retries>3)throw Error("YouTube stopped accepting upload blocks. Retry to resume.");
      else if(next>offset)retries=0;
      offset=next;session.offset=offset;onSession(session);progress(Math.min(99,Math.floor(offset/file.size*100)));queryStatus=false;
      if(offset===file.size){if(++retries>3)throw Error("YouTube has not confirmed the video ID. Check Studio.");queryStatus=true;}
      continue;
    }
    if(response.status===401||response.status===403)throw Error("YouTube authorization expired or was denied. Connect YouTube again, then resume.");
    if(response.status===404||response.status===410)throw Error("The upload session expired. Check YouTube Studio before starting a new upload.");
    if(response.status>=500&&++retries<=3){queryStatus=true;continue;}
    throw Error("YouTube could not confirm the upload. Retry to resume or check YouTube Studio.");
  }
  throw Error("YouTube did not confirm the video ID. Check YouTube Studio before retrying.");
}

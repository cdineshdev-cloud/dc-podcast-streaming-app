import type { StudyDesktopPlayerCommand, StudyDesktopVideoState } from "./study-desktop-embed";
type Remote = { state: StudyDesktopVideoState; command: (command: StudyDesktopPlayerCommand) => void };
let panelActive = false, remote: Remote | null = null;
const listeners = new Set<() => void>();
function emit(){ for(const listener of listeners) listener(); }
export function setVideoPanelActive(active:boolean){ panelActive=active; if(!active)remote=null; emit(); }
export function isVideoPanelActive(){ return panelActive; }
export function setVideoRemote(value:Remote|null){ const changed=JSON.stringify(remote?.state??null)!==JSON.stringify(value?.state??null);remote=value;if(changed)emit(); }
export function getVideoRemote(){ return remote; }
export function subscribeVideoRemote(listener:()=>void){listeners.add(listener);return ()=>{listeners.delete(listener);};}


/** Host controls act only on the current visible video instance. */
export function dispatchVideoRemote(command:StudyDesktopPlayerCommand, activated:boolean):boolean{
  if(command.type!=="study-desktop-pod-video-command"||!panelActive||!remote||remote.state.playbackEpoch!==command.playbackEpoch)return false;
  if(!activated&&command.action!=="pause"&&command.action!=="seek")return false;
  remote.command(command);return true;
}

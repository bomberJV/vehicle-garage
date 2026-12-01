import {voiceKey,spokenText} from '../../shared/narration-voice.js';
import {speechChunks,pcmWave} from './speech.js';

const base=new URL('./',import.meta.url);
// Every file the voice engine loads, in bytes (tests/garage-narration.test.mjs checks them).
// The engine downloads only after a listener chooses a passage that has no recording, then stays
// in this browser's cache storage; a change to any file renames the cache.
export const VOICE_FILES={'bruno-model.onnx':24369971,'ort-wasm-simd-threaded.wasm':11210254,'phonemizer.mjs':1322380,'bruno-style.bin':409600,'ort.wasm.min.mjs':48259,'ort-wasm-simd-threaded.mjs':20856,'vocabulary.json':1765};
export const VOICE_BYTES=Object.values(VOICE_FILES).reduce((sum,size)=>sum+size,0);
export const VOICE_CACHE='garage-voice-'+VOICE_BYTES.toString(36);
// The files worker.js keeps in cache storage, by the same full addresses it uses.
const STORED=[new URL('runtime/bruno-model.onnx',base),new URL('runtime/ort-wasm-simd-threaded.wasm',base),new URL('runtime/bruno-style.bin',base),new URL('runtime/vocabulary.json',base)];
const banks=new Map();
let clips,worker,ready=false,preparing=false,jobId=0,workerJob,chain=Promise.resolve(),listener=null,loaded=0;
const generated=new Map();
function abortError(){return new DOMException('Stopped','AbortError');}
function requireActive(signal){if(signal.aborted)throw abortError();}
function progress(){listener?.({loaded:Math.min(loaded,VOICE_BYTES),total:VOICE_BYTES,ready,preparing});}
function startWorker(){
  if(worker)return;
  loaded=0;preparing=false;
  worker=new Worker(new URL('worker.js',base),{type:'module'});
  worker.onmessage=({data})=>{
    if(data.bytes){loaded+=data.bytes;progress();return;}
    if(data.preparing){preparing=true;progress();return;}
    if(data.ready){ready=true;loaded=VOICE_BYTES;progress();return;}
    if(!workerJob||data.id!==workerJob.id)return;
    const job=workerJob;workerJob=null;
    if(data.error)job.reject(Error(data.error));else job.resolve(pcmWave(new Float32Array(data.samples)));
  };
  worker.onerror=()=>{worker?.terminate();worker=null;ready=false;const job=workerJob;workerJob=null;job?.reject(Error('Voice engine unavailable'));};
  worker.postMessage({load:true,cache:VOICE_CACHE,sizes:VOICE_FILES});
}
// True once the engine is running in this page, or when its files are already stored in this browser.
export async function voiceStored(){
  if(ready)return true;
  try{
    if(!await caches.has(VOICE_CACHE))return false;
    const cache=await caches.open(VOICE_CACHE);
    return (await Promise.all(STORED.map(url=>cache.match(url)))).every(Boolean);
  }catch{return false;}
}
export const voiceReady=()=>ready;
// Begin loading the engine (for example while a recorded line plays) and report its progress.
export function prepareVoice(onProgress){listener=onProgress||listener;startWorker();progress();}
// Stop a download that has not finished; a loaded engine stays for the next passage.
export function cancelVoice(){
  listener=null;
  if(!worker||ready)return;
  worker.terminate();worker=null;const job=workerJob;workerJob=null;job?.reject(abortError());
}
function generate(text,signal){
  requireActive(signal);
  const cached=generated.get(text);
  if(cached)return Promise.resolve(cached);
  const run=async()=>{
    requireActive(signal);
    startWorker();
    return new Promise((resolve,reject)=>{
      const id=++jobId;
      const aborted=()=>{
        if(workerJob?.id!==id)return;
        worker?.terminate();worker=null;ready=false;workerJob=null;reject(abortError());
      };
      const settle=callback=>value=>{signal.removeEventListener('abort',aborted);callback(value);};
      workerJob={id,resolve:settle(resolve),reject:settle(reject)};
      signal.addEventListener('abort',aborted,{once:true});worker.postMessage({id,text});
    }).then(blob=>{
      if(generated.size>=12)generated.delete(generated.keys().next().value);
      generated.set(text,blob);requireActive(signal);return blob;
    });
  };
  const next=chain.then(run,run);chain=next.catch(()=>{});return next;
}
async function clipIndex(){
  if(!clips)clips=fetch(new URL('recordings.json',base)).then(r=>r.ok?r.json():{}).catch(()=>({}));
  return clips;
}
// Which lines the garage's own recordings cover.
export async function recordedLines(lines){
  const recordings=await clipIndex();
  return lines.map(line=>Object.hasOwn(recordings,voiceKey(line)));
}
export async function playGarageVoice(lines,signal,playBlob,onLoad,{generate:speakLive=true}={}){
  const recordings=await clipIndex();
  for(const line of lines){
    requireActive(signal);
    const key=voiceKey(line),range=Object.hasOwn(recordings,key)&&recordings[key];
    if(range){
      const [pack,offset,length]=range,url=new URL('recordings-'+pack+'.opus',base);
      let blob=banks.get(url.href)?.slice(offset,offset+length);
      if(!blob){
        const response=await fetch(url,{headers:{Range:'bytes='+offset+'-'+(offset+length-1)},signal});
        if(response.ok){
          blob=await response.blob();
          if(response.status===200){
            if(banks.size>=2)banks.delete(banks.keys().next().value);
            banks.set(url.href,blob);blob=blob.slice(offset,offset+length);
          }
        }
      }
      if(blob?.size===length){requireActive(signal);await playBlob(new Blob([blob],{type:'audio/ogg; codecs=opus'}));continue;}
    }
    if(!speakLive)throw Error('missing');
    prepareVoice(onLoad);
    for(const text of speechChunks(spokenText(line))){
      const blob=await generate(text,signal);requireActive(signal);await playBlob(blob);
    }
  }
}

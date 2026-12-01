import * as ort from './runtime/ort.wasm.min.mjs';
import {inputTokens} from './speech.js';

ort.env.wasm.numThreads=1;
ort.env.wasm.proxy=false;
// Each runtime file by its full address, so the site's deploy versions it (brandon-studio
// tools/stamp_assets.py). player.js names the stored ones the same way, so both see one cache key.
const runtime={
  model:new URL('./runtime/bruno-model.onnx',import.meta.url),
  wasm:new URL('./runtime/ort-wasm-simd-threaded.wasm',import.meta.url),
  styles:new URL('./runtime/bruno-style.bin',import.meta.url),
  vocabulary:new URL('./runtime/vocabulary.json',import.meta.url)
};
ort.env.wasm.wasmPaths={mjs:new URL('./runtime/ort-wasm-simd-threaded.mjs',import.meta.url).href,wasm:runtime.wasm.href};
let loading,settings={cache:'',sizes:{}};
const counted=bytes=>{if(bytes)self.postMessage({bytes});};
async function storage(){
  try{return settings.cache&&self.caches?await caches.open(settings.cache):null;}catch{return null;}
}
// Read a runtime file from this browser's voice cache, or download it once and keep a copy there.
async function resource(url,store){
  const kept=await store?.match(url).catch(()=>null);
  if(kept)return kept.arrayBuffer();
  const response=await fetch(url);
  if(!response.ok||!response.body)throw Error('Voice resource unavailable');
  const reader=response.body.getReader(),parts=[];
  let size=0,unreported=0;
  for(;;){
    const {done,value}=await reader.read();
    if(done)break;
    parts.push(value);size+=value.length;unreported+=value.length;
    if(unreported>=262144){counted(unreported);unreported=0;}
  }
  counted(unreported);
  const data=new Uint8Array(size);
  let at=0;for(const part of parts){data.set(part,at);at+=part.length;}
  await store?.put(url,new Response(data,{headers:{'Content-Type':response.headers.get('Content-Type')||'application/octet-stream'}})).catch(()=>{});
  return data.buffer;
}
async function loadVoice(){
  const store=await storage();
  const [phonemizer,wasm,model,styles,vocabulary]=await Promise.all([
    import('./runtime/phonemizer.mjs').then(module=>{counted(settings.sizes['phonemizer.mjs']);return module;}),
    resource(runtime.wasm,store),
    resource(runtime.model,store),
    resource(runtime.styles,store).then(b=>new Float32Array(b)),
    resource(runtime.vocabulary,store).then(b=>JSON.parse(new TextDecoder().decode(b)))
  ]);
  self.postMessage({preparing:true});
  ort.env.wasm.wasmBinary=wasm;
  const session=await ort.InferenceSession.create(new Uint8Array(model),{executionProviders:['wasm']});
  // Older copies of the voice are replaced by this one.
  if(store)for(const name of await caches.keys().catch(()=>[]))if(name.startsWith('garage-voice-')&&name!==settings.cache)caches.delete(name).catch(()=>{});
  self.postMessage({ready:true});
  return {phonemize:phonemizer.phonemize,session,styles,vocabulary};
}
const voice=()=>loading??=loadVoice().catch(error=>{loading=null;throw error;});
self.onmessage=async({data})=>{
  if(data.load){settings={cache:data.cache||'',sizes:data.sizes||{}};voice().catch(()=>{});return;}
  const {id,text}=data;
  try{
    const {phonemize,session,styles,vocabulary}=await voice();
    const ids=inputTokens(await phonemize(text,'en-us'),vocabulary);
    if(ids.length<3)throw Error('No spoken words');
    const ref=Math.min(text.length,styles.length/256-1);
    const inputs={input_ids:new ort.Tensor('int64',ids,[1,ids.length]),style:new ort.Tensor('float32',styles.slice(ref*256,(ref+1)*256),[1,256]),speed:new ort.Tensor('float32',new Float32Array([.8]),[1])};
    let outputs;
    try{
      outputs=await session.run(inputs);
      const wave=outputs[session.outputNames[0]].data;
      // Drop the model's last 5000 samples, as its reference code does, but keep at least 12000
      // so that a one-word chunk ("Four.") is not cut down to its first syllable.
      const copy=wave.slice(0,wave.length-Math.min(5000,Math.max(0,wave.length-12000)));
      self.postMessage({id,samples:copy.buffer},[copy.buffer]);
    }finally{
      for(const tensor of [...Object.values(inputs),...Object.values(outputs||{})])tensor.dispose();
    }
  }catch(error){self.postMessage({id,error:String(error.message||error)});}
};

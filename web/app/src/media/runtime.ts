// SPDX-License-Identifier: MPL-2.0
/** Executor browser exclusivo do Worker: FFmpeg ST + filesystem virtual. */
import { FFmpeg } from '@ffmpeg/ffmpeg';
import { ConversionError, ToolError } from './errors';
export { ConversionError, ToolError } from './errors';
export type MediaEvent = { category: 'conversion' | 'import' | 'upload' | 'system'; level: 'debug' | 'info' | 'warn' | 'error'; message: string; details?: Record<string, unknown>; progress?: number; journal?: boolean };
export type MediaInfo = { hasVideo: boolean; hasAudio: boolean; durationSec?: number; width?: number; height?: number; fps?: number; videoCodec?: string; audioCodec?: string; pixelFormat?: string; rotation?: number; sampleAspectRatio?: string; formatName?: string };
let core: FFmpeg;
let boot: Promise<void> | undefined, queue: Promise<unknown> = Promise.resolve(), serial = 0;
let event: (value: MediaEvent) => void = () => {}, activeLogs: string[] = [];
let currentStep = 'Processando mídia no navegador.', lastProgress = -1, lastProgressAt = -Infinity;
const commandDiagnostics = new Set<string>();
const sizes = new Map<string, number>();
export const join = (...parts: string[]): string => parts.join('/').replace(/\/+/g, '/');
export function emit(value: MediaEvent): void {
  if (value.category === 'conversion' && value.level === 'info' && value.journal !== false) currentStep = value.message;
  event(value);
}
function ordered<T>(work: () => Promise<T>): Promise<T> {
  const result = queue.then(work);
  queue = result.catch(() => {});
  return result;
}
export async function initializeRuntime(coreBase: string, listener: (value: MediaEvent) => void): Promise<void> {
  event = listener;
  if (boot) return boot;
  core ??= new FFmpeg();
  boot = (async () => {
    const base = new URL(coreBase);
    emit({category:'system',level:'info',message:'Carregando FFmpeg.wasm single-thread do próprio site.'});
    core.on('log', ({message}) => {
      activeLogs.push(message);
      if (activeLogs.length > 2000) activeLogs.shift();
      // Banners, metadados e estatísticas de quadros pertencem ao diagnóstico
      // interno do comando, não a uma nova linha do diário a cada callback.
      if (!/\b(?:error|failed|invalid|corrupt(?:ed)?|unsupported|cannot|warning|deprecated)\b|could not|not supported|out of memory|non.?monoton/i.test(message)) return;
      const diagnostic = message.replace(/\[([^\]]+?)\s*@\s*(?:0x)?[\da-f]+\]/gi, '[$1]').trim().slice(0, 1600);
      if (commandDiagnostics.has(diagnostic)) return;
      if (commandDiagnostics.size < 100) commandDiagnostics.add(diagnostic);
      emit({category:'conversion',level:'warn',message:diagnostic});
    });
    core.on('progress', ({progress,time}) => {
      const measured=Number.isFinite(progress)?Math.max(0,Math.min(1,progress)):0;
      const percent = Math.floor(measured * 100), now = performance.now();
      if (percent === lastProgress || percent > 0 && percent < 100 && now - lastProgressAt < 250) return;
      lastProgress = percent; lastProgressAt = now;
      // A interface recebe progresso; o diário mantém apenas etapas/diagnósticos.
      emit({category:'conversion',level:'debug',message:`${currentStep} ${percent}% da etapa.`,details:{progress:measured,timeMicroseconds:time},progress:measured,journal:false});
    });
    await core.load({coreURL:new URL('ffmpeg-core.js',base).href,wasmURL:new URL('ffmpeg-core.wasm',base).href});
    const encoders = await ffmpeg(['-encoders']);
    for (const name of ['libwebp_anim','libwebp','libopus','libx264']) if (!new RegExp(`\\b${name}\\b`).test(encoders.stderr)) throw new ToolError(`O core de mídia não oferece ${name}. Atualize a página para recarregar os arquivos publicados.`);
    emit({category:'system',level:'info',message:'FFmpeg.wasm pronto: WebP animado, Opus e H.264 disponíveis.',details:{singleThread:true,crossOriginIsolated:globalThis.crossOriginIsolated}});
  })();
  try { await boot; } catch (error) { boot = undefined; throw error; }
}
export function terminateRuntime(): void { core?.terminate(); boot=undefined; sizes.clear(); }
export async function ffmpeg(args: string[], timeout = 180000): Promise<{stdout:string;stderr:string}> {
  return ordered(async () => {
    activeLogs = [];
    commandDiagnostics.clear(); lastProgress = -1; lastProgressAt = -Infinity;
    const code = await core.exec(['-hide_banner','-nostdin','-y','-threads','1','-filter_threads','1','-filter_complex_threads','1',...args],timeout);
    const output = activeLogs.join('\n');
    if (code !== 0) {
      const detail = output.slice(-1600);
      if (/memory|out of bounds|allocation|OOM/i.test(detail)) throw new ToolError('O navegador ficou sem memória durante esta etapa. Feche outras abas ou reduza o trecho/resolução de trabalho nas opções avançadas.');
      throw new ToolError(`A etapa de mídia falhou (${code}): ${detail}`);
    }
    return {stdout:output,stderr:output};
  });
}
export async function readFile(path: string): Promise<Uint8Array> {
  const data = await core.readFile(path);
  return typeof data === 'string' ? new TextEncoder().encode(data) : data;
}
export async function writeFile(path: string, data: Uint8Array): Promise<void> {
  sizes.set(path,data.byteLength);
  // A wrapper transfere o buffer. A cópia conserva os bytes do chamador.
  await core.writeFile(path,new Uint8Array(data));
}
export async function stat(path: string): Promise<{size:number;isFile:()=>boolean}> {
  const size = sizes.get(path) ?? (await readFile(path)).byteLength;
  return {size,isFile:()=>true};
}
export async function open(path: string, _mode: string) {
  return {read:async(target:Uint8Array,offset:number,length:number,position:number)=>{const data=await readFile(path);target.set(data.subarray(position,position+length),offset);return {bytesRead:Math.min(length,data.length-position)};},close:async()=>{}};
}
export async function removeFile(path: string): Promise<void> { sizes.delete(path);try{await core.deleteFile(path);}catch{/* arquivo não produzido ou cancelado */} }
async function removeDir(path: string): Promise<void> {
  try {
    for (const entry of await core.listDir(path)) {
      if (entry.name === '.' || entry.name === '..') continue;
      const child = join(path,entry.name);
      if (entry.isDir) await removeDir(child); else await removeFile(child);
    }
    await core.deleteDir(path);
  } catch {/* cancelar encerra também o filesystem do Worker */}
}
export async function withTempDir<T>(work:(path:string)=>Promise<T>):Promise<T> {
  const dir=`/pilas-${++serial}`;
  await core.createDir(dir);
  try{return await work(dir);}finally{await removeDir(dir);}
}
export async function withSource<T>(file: File, work:(path:string)=>Promise<T>):Promise<T> {
  if(!file.size)throw new ConversionError('O arquivo veio vazio.','ARQUIVO-VAZIO');
  return withTempDir(async dir=>{
    const extension=/\.[a-z0-9]{1,8}$/i.exec(file.name)?.[0]??'.bin';
    const path=join(dir,`source${extension}`);
    let mounted=false;
    try {
      // WORKERFS lê o File sob demanda, sem uma cópia integral do vídeo em MEMFS.
      await core.mount('WORKERFS' as never,{blobs:[{name:`source${extension}`,data:file}]},dir);
      mounted=true;sizes.set(path,file.size);
      emit({category:'upload',level:'debug',message:'Arquivo local montado para leitura sob demanda.',details:{bytes:file.size}});
    }catch{
      emit({category:'upload',level:'warn',message:'Leitura sob demanda indisponível neste core; usando arquivo virtual temporário.',details:{bytes:file.size}});
      try{await writeFile(path,new Uint8Array(await file.arrayBuffer()));}catch{throw new ConversionError('O navegador não conseguiu reservar memória para este arquivo. Tente um arquivo menor ou feche outras abas.','MEMORIA');}
    }
    try{return await work(path);}finally{if(mounted){sizes.delete(path);await core.unmount(dir).catch(()=>{});}}
  });
}
export async function runFull(_program:string,args:string[],timeout=60000):Promise<{stdout:string;stderr:string}> {
  return ordered(async()=>{
    const output=`/probe-${++serial}.json`;activeLogs=[];
    try{
      const code=await core.ffprobe([...args,'-o',output],timeout);
      const stdout=new TextDecoder().decode(await readFile(output));
      const parsed=JSON.parse(stdout);
      // Este glue retorna -1 mesmo com JSON completo; aceitar apenas resultado
      // estruturado válido e códigos observados na prova de conceito.
      if((code!==0&&code!==-1)||!Array.isArray(parsed.streams)||!parsed.streams.length)throw new Error('Análise incompleta.');
      return {stdout,stderr:activeLogs.join('\n')};
    }catch{throw new ConversionError('Não consegui analisar esse arquivo. Ele pode estar corrompido ou usar um formato não suportado pelo navegador.','ARQUIVO-ILEGIVEL');}
    finally{await removeFile(output);}
  });
}
export async function probe(path:string):Promise<MediaInfo> {
  const {stdout}=await runFull('ffprobe',['-v','error','-show_entries','format=duration,format_name:stream=codec_type,codec_name,pix_fmt,width,height,avg_frame_rate,sample_aspect_ratio:stream_side_data=rotation:stream_tags=rotate','-of','json',path]);
  const parsed=JSON.parse(stdout),video=parsed.streams.find((track:any)=>track.codec_type==='video'),audio=parsed.streams.find((track:any)=>track.codec_type==='audio');
  const duration=Number(parsed.format?.duration),[num,den]=(video?.avg_frame_rate??'').split('/').map(Number),fps=num&&den?num/den:undefined;
  const rotation=Number(video?.side_data_list?.find((item:any)=>item.rotation!==undefined)?.rotation??video?.tags?.rotate??0);
  return {hasVideo:!!video,hasAudio:!!audio,durationSec:Number.isFinite(duration)&&duration>0?duration:undefined,width:video?.width,height:video?.height,fps:fps&&Number.isFinite(fps)&&fps>0&&fps<1000?fps:undefined,videoCodec:video?.codec_name,audioCodec:audio?.codec_name,pixelFormat:video?.pix_fmt,rotation:Number.isFinite(rotation)?((rotation%360)+360)%360:0,sampleAspectRatio:video?.sample_aspect_ratio,formatName:parsed.format?.format_name};
}
// O decoder de análise não é o demuxer WebP antigo do FFmpeg: usa todos os
// quadros WebP do navegador e fornece RGBA aos mesmos filtros SSIM/signalstats.
export const animatedWebpSupported=async()=>true;

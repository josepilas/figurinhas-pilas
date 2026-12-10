// SPDX-License-Identifier: MPL-2.0
import {initializeRuntime,terminateRuntime,withSource,withTempDir,probe,ffmpeg,readFile,join,emit,ConversionError,runFull} from './runtime';
import {createAnimatedStickerFromFile} from './convert';
import {importStickerPair,oggOpusDurationMs} from './import-pair';
import {inspectImportWebp} from './webp-timeline';
import {inspectWebp,readStickerMetadata} from './webp';
import type {WorkerJob,UploadInfo,MediaAsset,ConvertOptions,PairOptions} from './types';
const scope=self as unknown as DedicatedWorkerGlobalScope;
let jobs=Promise.resolve(),cancelled=false;
function oriented(info:Awaited<ReturnType<typeof probe>>){return info.rotation===90||info.rotation===270?{width:info.height,height:info.width}:{width:info.width,height:info.height};}
async function inspect(file:File):Promise<UploadInfo>{
  return withSource(file,async path=>{
    const info=await probe(path),dimensions=oriented(info);
    return {...dimensions,sourceWidth:dimensions.width,sourceHeight:dimensions.height,durationSec:info.durationSec,duration:info.durationSec,hasVideo:info.hasVideo,hasAudio:info.hasAudio,fps:info.fps,sourceFps:info.fps,mime:file.type||'application/octet-stream',bytes:file.size,videoCodec:info.videoCodec,audioCodec:info.audioCodec,rotation:info.rotation};
  });
}
async function preview(file:File):Promise<Blob>{
  return withSource(file,async source=>{
    const info=await probe(source);
    if(!info.hasVideo)throw new ConversionError('Não encontrei vídeo nesse arquivo.','SEM-VIDEO');
    const mp4=/\.(mp4|m4v)$/i.test(file.name)||file.type==='video/mp4';
    if(mp4&&info.videoCodec==='h264'&&(!info.hasAudio||info.audioCodec==='aac')&&!info.rotation&&(!info.sampleAspectRatio||['1:1','0:1'].includes(info.sampleAspectRatio)))return file.type==='video/mp4'?file:new Blob([file],{type:'video/mp4'});
    return withTempDir(async dir=>{
      emit({category:'conversion',level:'info',message:'Preparando prévia compatível com o editor. O arquivo original será usado na conversão final.'});
      const path=join(dir,'preview.mp4');
      await ffmpeg(['-loglevel','error','-i',source,'-map','0:v:0','-map','0:a:0?','-vf',"scale='min(960,iw)':'min(960,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1",'-c:v','libx264','-preset','ultrafast','-crf','25','-pix_fmt','yuv420p','-c:a','aac','-b:a','96k','-movflags','+faststart',path],600000);
      return new Blob([new Uint8Array(await readFile(path)).buffer],{type:'video/mp4'});
    });
  });
}
function metadata(data:Uint8Array):MediaAsset['meta']{
  try{const value=readStickerMetadata(data);if(typeof value?.['sticker-pack-name']==='string')return {packName:value['sticker-pack-name'],publisher:typeof value['sticker-pack-publisher']==='string'?value['sticker-pack-publisher']:''};}catch{/* sem EXIF */}
}
async function convert(file:File,options:ConvertOptions):Promise<MediaAsset>{
  const start=options.start??options.startSeconds??0,seconds=options.end!==undefined?options.end-start:options.maxSeconds??30;
  if(!Number.isFinite(start)||start<0||!Number.isFinite(seconds)||seconds<.2||seconds>30.05)throw new ConversionError('Escolha um trecho entre 0,2 e 30 segundos.','TRECHO');
  const begun=performance.now();
  emit({category:'conversion',level:'info',message:'Iniciando conversão local do trecho original.',details:{startSeconds:start,seconds,bytes:file.size}});
  return withSource(file,async source=>{
    const result=await createAnimatedStickerFromFile(source,{
      fit:options.fit??'cortar',startSeconds:start,maxSeconds:Math.min(30,seconds),framingCrop:options.crop??options.framingCrop,
      compression:'balanced',withAudio:options.withAudio!==false,advanced:options.advanced,
      meta:{packName:options.packName??'Figurinhas do Pilas',publisher:options.publisher??'Criador de Figurinhas do Pilas'},
      onStepStart:message=>emit({category:'conversion',level:'info',message}),
      onStep:(message,elapsedMs)=>emit({category:'conversion',level:'debug',message:`Etapa concluída: ${message}.`,details:{elapsedMs:Math.round(elapsedMs)}}),
    });
    if(options.withAudio!==false&&!result.audio)throw new ConversionError(result.hasAudio?'Não consegui preparar o som desse trecho. Tente outro trecho.':'Esse vídeo não tem som. Escolha um vídeo com áudio.','AUDIO');
    const info=inspectWebp(result.sticker);
    emit({category:'conversion',level:'info',message:'Figurinha criada e conferida no navegador.',details:{elapsedMs:Math.round(performance.now()-begun),stickerBytes:result.sticker.length,audioBytes:result.audio?.length??0,frames:info.frames,durationMs:info.durationMs,...result.compression}});
    return {...result,...info,meta:metadata(result.sticker),hasAudio:!!result.audio,warning:result.audioSilent?'O trecho escolhido ficou em silêncio; a figurinha foi criada mesmo assim.':undefined};
  });
}
async function pair(webp:File,audio:File,options:PairOptions):Promise<MediaAsset>{
  if(options.allowCompression!==undefined&&options.allowCompression!==false)throw new ConversionError('A importação de WebP preserva os quadros e não autoriza recompressão automática.','WEBP-COMPRESSAO');
  if(options.preserveMetadata!==undefined&&typeof options.preserveMetadata!=='boolean')throw new ConversionError('A opção de manter metadados é inválida.','METADADOS');
  emit({category:'import',level:'info',message:'Preparando WebP e OGG sem recomprimir as imagens.',details:{priority:options.priority,webpBytes:webp.size,audioBytes:audio.size}});
  return withSource(webp,source=>withSource(audio,async sound=>{
    const result=await importStickerPair(source,sound,{priority:options.priority,allowCompression:false,...(options.preserveMetadata===false?{meta:{packName:options.packName??'Figurinhas do Pilas',publisher:options.publisher??'Criador de Figurinhas do Pilas'}}:{})});
    const info=inspectWebp(result.sticker);
    emit({category:'import',level:'info',message:'Par conferido mantendo os bitstreams originais do WebP.',details:{...info,bytePreserved:result.bytePreserved,audioPreserved:result.audioPreserved,timingAdjusted:result.timingAdjusted,adjustment:result.adjustment}});
    return {...result,...info,hasAudio:true,meta:metadata(result.sticker),preservation:{imagePreserved:true,bytePreserved:result.bytePreserved,audioPreserved:result.audioPreserved,timingAdjusted:result.timingAdjusted,adjustment:result.adjustment}};
  }));
}
async function inspectPair(file:File,kind:'webp'|'audio'){
  if(kind==='webp'){
    if(file.size>32*1024*1024)throw new ConversionError('O WebP de entrada passa de 32 MB. O resultado precisa caber em 1 MB.','WEBP-TAMANHO');
    const info=inspectImportWebp(new Uint8Array(await file.arrayBuffer()));
    return {width:info.width,height:info.height,durationMs:info.durationMs,bytes:file.size};
  }
  if(file.size>16*1024*1024)throw new ConversionError('O áudio de entrada passa de 16 MB.','AUDIO-TAMANHO');
  return withSource(file,async path=>{
    const {stdout}=await runFull('ffprobe',['-v','error','-show_entries','format=duration,start_time,format_name:stream=codec_type,codec_name','-of','json',path]);
    const data=JSON.parse(stdout),tracks=data.streams.filter((track:any)=>track.codec_type==='audio');
    if(tracks.length!==1||data.streams.some((track:any)=>track.codec_type==='video')||!data.format?.format_name?.split(',').includes('ogg'))throw new ConversionError('Escolha uma única faixa OGG válida (Opus ou Vorbis).','OGG-INVALIDO');
    const original=tracks[0].codec_name==='opus'?new Uint8Array(await file.arrayBuffer()):undefined;
    const durationMs=(original?oggOpusDurationMs(original):undefined)??Math.round((Number(data.format.duration)-Number(data.format.start_time||0))*1000);
    if(!Number.isFinite(durationMs)||durationMs<1)throw new ConversionError('Não consegui determinar a duração do áudio.','AUDIO-DURACAO');
    return {durationMs,bytes:file.size};
  });
}
async function handle(job:WorkerJob){
  try{
    await initializeRuntime(job.coreBase,value=>scope.postMessage({type:'event',id:job.id,event:value}));
    let result:unknown;
    switch(job.command){
      case 'initialize':result={singleThread:true,webp:true,animatedWebp:true,opus:true,h264:true,sourceMount:'workerfs-with-memfs-fallback',crossOriginIsolated:globalThis.crossOriginIsolated};break;
      case 'inspect':result=await inspect(job.file!);break;
      case 'preview':result=await preview(job.file!);break;
      case 'convert':result=await convert(job.file!,job.options as ConvertOptions);break;
      case 'pair':result=await pair(job.file!,job.audio!,job.options as PairOptions);break;
      case 'inspectPair':result=await inspectPair(job.file!,job.kind!);break;
    }
    scope.postMessage({type:'result',id:job.id,result});
  }catch(error){scope.postMessage({type:'error',id:job.id,error:{name:error instanceof Error?error.name:'Error',message:error instanceof Error?error.message:String(error),code:error instanceof ConversionError?error.code:undefined}});}
}
scope.onmessage=({data}:MessageEvent<WorkerJob|{command:'cancel'}>)=>{
  if(data.command==='cancel'){
    cancelled=true;
    // Encerrar explicitamente o Worker interno do core antes do externo.
    terminateRuntime();
    scope.postMessage({type:'cancelled'});
    scope.close();
    return;
  }
  if(cancelled)return;
  jobs=jobs.then(()=>cancelled?undefined:handle(data)).catch(()=>{});
};

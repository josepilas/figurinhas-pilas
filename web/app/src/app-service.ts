// SPDX-License-Identifier: MPL-2.0
import QRCode from 'qrcode';
import {BrowserMediaService,type MediaAsset} from './media';
import {BrowserWhatsAppGateway} from './whatsapp';
import {BrowserLibrary,type BrowserSettings} from './storage';
import {operationLog,type OperationDetails} from './logs';
import {creationMetadata} from '../../../estudio/lib/metadata';
import {downloadBlob,libraryZip} from './export-library';

type RequestOptions={method?:string;body?:unknown;signal?:AbortSignal;headers?:Record<string,string>};
type RegisteredFile={file:File;kind:'video'|'webp'|'audio';previewUrl?:string;createdAt:number};
const errorText=(error:unknown)=>error instanceof Error?error.message:'Não foi possível concluir a operação.';
const aborted=()=>new DOMException('Operação cancelada.','AbortError');
function details(input:Record<string,unknown>|undefined):OperationDetails{
  return Object.fromEntries(Object.entries(input??{}).filter(([,value])=>typeof value==='string'||typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value))) as OperationDetails;
}
export class AppServices{
  readonly library=new BrowserLibrary();
  readonly whatsapp:BrowserWhatsAppGateway;
  readonly media:BrowserMediaService;
  readonly ready:Promise<void>;
  private settings:BrowserSettings={autoConnect:true,packName:'Figurinhas do Pilas',publisher:'Criador de Figurinhas do Pilas'};
  private uploads=new Map<string,RegisteredFile>();
  private qrText='';private qrImage='';private qrJob:Promise<string>|undefined;
  private mediaBusy=false;private manuallyCancelled=false;private sending=false;
  private activeMedia:AbortController|undefined;
  private connectionEpoch=0;private lastConnection={state:'offline',phone:undefined as string|undefined};
  private capabilitiesReady=false;private toolError='';
  constructor(){
    this.whatsapp=new BrowserWhatsAppGateway({autoConnect:false,onEvent:event=>{
      if(event.type==='log')operationLog.add('connection',event.entry.message,details(event.entry.details),event.entry.level);
      if(event.type==='status'){
        if(event.status.state!==this.lastConnection.state||event.status.me?.phone!==this.lastConnection.phone)this.connectionEpoch++;
        this.lastConnection={state:event.status.state,phone:event.status.me?.phone};
      }
      document.dispatchEvent(new CustomEvent('pilas:connection'));
    }});
    this.media=new BrowserMediaService({coreBase:new URL('vendor/ffmpeg-core/',new URL(import.meta.env.BASE_URL,location.href)).href,onEvent:event=>{
      if(event.journal!==false)operationLog.add(event.category??'conversion',event.message,details(event.details),event.level??'info');
      document.dispatchEvent(new CustomEvent('pilas:progress',{detail:event}));
    }});
    this.ready=this.library.getSettings().then(async settings=>{
      this.settings=settings;
      await this.whatsapp.ready;
      await this.whatsapp.setAutoConnect(settings.autoConnect);
      if(settings.autoConnect&&this.whatsapp.statusSnapshot().hasSession)void this.whatsapp.connect({restoreAfterNavigation:true}).catch(()=>{});
      operationLog.add('system','Editor original iniciado no navegador. Processamento e biblioteca locais.',{version:'0.3.3',whatsapp:'0.4.3',bridge:'0.28.2'});
    }).catch(error=>{operationLog.add('system',errorText(error),undefined,'error');throw error;});
    // A falha de conexão não pode impedir o editor de renderizar.
    void this.ready.catch(()=>{});
  }
  async status(){
    const connection=this.whatsapp.statusSnapshot();
    if(connection.qr&&connection.qr!==this.qrText){
      this.qrText=connection.qr;const current=this.qrText;
      this.qrJob=QRCode.toDataURL(current,{width:300,margin:2}).then(image=>{if(this.qrText===current)this.qrImage=image;return image;});
    }else if(!connection.qr){this.qrText='';this.qrImage='';this.qrJob=undefined;}
    if(this.qrJob)await this.qrJob;
    return {...connection,qr:this.qrImage||undefined,autoConnect:this.settings.autoConnect,
      version:'0.3.3-web',libraryDir:'IndexedDB deste navegador',
      tools:{checked:true,problems:this.toolError?[this.toolError]:[]},
      stickerDefaults:{packName:this.settings.packName,publisher:this.settings.publisher}};
  }
  async request(path:string,options:RequestOptions={}):Promise<any>{
    if(options.signal?.aborted)throw aborted();
    const route=new URL(path,'https://figurinhas.invalid'),method=options.method??'GET';
    try{return await this.dispatch(route,method,options);}
    catch(error){if(route.pathname!=='/api/logs')operationLog.add('system',errorText(error),{operation:route.pathname},'error');throw error;}
  }
  private async dispatch(url:URL,method:string,options:RequestOptions):Promise<unknown>{
    const path=url.pathname,body=options.body as Record<string,any>|undefined;
    if(path==='/api/status')return this.status();
    if(path==='/api/logs'){if(method==='DELETE')operationLog.clear();return operationLog.read(Number(url.searchParams.get('after')??0));}
    if(path==='/api/library')return{items:await this.library.list()};
    if(path==='/api/connect'){void this.whatsapp.connect().catch(()=>{});return this.status();}
    if(path==='/api/disconnect'){await this.whatsapp.disconnect();return this.status();}
    if(path==='/api/logout'){await this.whatsapp.logout();return this.status();}
    if(path==='/api/clear-session'){await this.whatsapp.clearLocalSession();return this.status();}
    if(path==='/api/pairing-code'){
      if(typeof body?.phone!=='string')throw new Error('Informe seu número com DDI.');
      return{code:await this.whatsapp.requestPairingCode(body.phone)};
    }
    if(path==='/api/settings'){
      if(typeof body?.autoConnect!=='boolean')throw new Error('Preferência de conexão inválida.');
      this.settings=await this.library.patchSettings({autoConnect:body.autoConnect});
      await this.whatsapp.setAutoConnect(this.settings.autoConnect);return this.status();
    }
    if(path==='/api/recipients')return{items:await this.whatsapp.listRecipients(url.searchParams.get('refresh')==='1'),connected:this.whatsapp.statusSnapshot().state==='connected'};
    if(path==='/api/upload'){
      if(!(options.body instanceof Blob))throw new Error('Escolha um arquivo de vídeo.');
      const file=options.body instanceof File?options.body:new File([options.body],url.searchParams.get('name')??'video.mp4',{type:options.body.type});
      const info=await this.media.inspect(file,options.signal);
      if(!info.hasVideo)throw new Error('O arquivo não tem uma faixa de vídeo válida.');
      const preview=await this.media.preview(file,options.signal),id=crypto.randomUUID(),previewUrl=URL.createObjectURL(preview);
      this.uploads.set(id,{file,kind:'video',previewUrl,createdAt:Date.now()});this.capabilitiesReady=true;
      operationLog.add('import','Vídeo analisado e prévia pronta.',details({bytes:file.size,width:info.width,height:info.height,durationSec:info.durationSec,fps:info.fps}));
      return{...info,id,name:file.name,bytes:file.size,previewUrl,sourceWidth:info.width,sourceHeight:info.height,sourceFps:info.sourceFps??info.fps};
    }
    if(path==='/api/create'){
      const source=this.uploads.get(body?.mediaId);if(!source||source.kind!=='video')throw new Error('Escolha o vídeo novamente.');
      const meta=creationMetadata(body??{},this.settings);
      const {asset,item}=await this.runMedia(async signal=>{
        const asset=await this.media.convert(source.file,{...body,...meta},signal);
        if(!asset.audio)throw new Error('Não consegui preparar o áudio. Escolha um vídeo com som.');
        const item=await this.library.save(asset,{name:body?.name,...meta},signal);
        return{asset,item};
      },options.signal);
      operationLog.add('conversion','Figurinha salva na biblioteca local.',{frames:asset.frames,bytes:asset.sticker.length,durationMs:asset.durationMs});
      return{item,warning:asset.warning,compression:{...asset.compression,stickerBytes:asset.sticker.length,audioBytes:asset.audio?.length??0}};
    }
    if(path==='/api/pair/create'){
      const visual=this.uploads.get(body?.webpId),audio=this.uploads.get(body?.audioId);
      if(visual?.kind!=='webp'||audio?.kind!=='audio')throw new Error('Escolha novamente os arquivos WebP e OGG/Opus.');
      const meta=body?.preserveMetadata?{}:creationMetadata(body??{},this.settings);
      const {asset,item}=await this.runMedia(async signal=>{
        const asset=await this.media.importPair(visual.file,audio.file,{...body,...meta,priority:body?.priority==='audio'?'audio':'sticker',preserveMetadata:body?.preserveMetadata!==false,allowCompression:false},signal);
        const item=await this.library.save(asset,{name:body?.name,...meta},signal);
        return{asset,item};
      },options.signal);
      return{item,warning:asset.warning,...asset.preservation,imagePreserved:asset.preservation?.imagePreserved??asset.preservation?.bytePreserved??false,compression:asset.compression};
    }
    if(path.startsWith('/api/stickers/')&&method==='DELETE'){await this.library.remove(decodeURIComponent(path.slice('/api/stickers/'.length)));return{ok:true};}
    if(path==='/api/open-folder'){await this.exportLibrary();return{ok:true};}
    if(path==='/api/send')return this.send(body);
    throw new Error('Essa operação não está disponível no editor web.');
  }
  async registerPair(kind:'webp'|'audio',file:File){
    if(!(file instanceof File)||!['webp','audio'].includes(kind))throw new Error('Arquivo de figurinha inválido.');
    const info=await this.media.inspectPair(file,kind);
    for(const[id,entry]of this.uploads)if(entry.kind===kind)this.releaseUpload(id);
    const id=crypto.randomUUID();this.uploads.set(id,{file,kind,createdAt:Date.now()});
    operationLog.add('import',kind==='webp'?'WebP original preparado sem recompressão.':'OGG/Opus preparado.',{bytes:file.size,durationMs:info.durationMs});
    return{...info,id,name:file.name,bytes:file.size};
  }
  releaseUpload(id:string){const entry=this.uploads.get(id);if(entry?.previewUrl)URL.revokeObjectURL(entry.previewUrl);this.uploads.delete(id);}
  private async runMedia<T>(work:(signal:AbortSignal)=>Promise<T>,signal?:AbortSignal):Promise<T>{
    if(this.mediaBusy)throw new Error('Aguarde a operação de mídia atual terminar.');
    this.mediaBusy=true;this.manuallyCancelled=false;
    const controller=new AbortController();this.activeMedia=controller;
    document.dispatchEvent(new CustomEvent('pilas:media-busy',{detail:true}));
    const cancel=()=>controller.abort(),stopWorker=()=>this.media.cancel();
    signal?.addEventListener('abort',cancel,{once:true});controller.signal.addEventListener('abort',stopWorker,{once:true});
    try{if(signal?.aborted)throw aborted();return await work(controller.signal);}
    catch(error){if(this.manuallyCancelled)throw new Error('Operação cancelada. Nenhum resultado incompleto foi salvo.');throw error;}
    finally{signal?.removeEventListener('abort',cancel);controller.signal.removeEventListener('abort',stopWorker);this.activeMedia=undefined;this.mediaBusy=false;document.dispatchEvent(new CustomEvent('pilas:media-busy',{detail:false}));}
  }
  cancel(){this.manuallyCancelled=true;if(this.activeMedia)this.activeMedia.abort();else this.media.cancel();}
  private async send(body:Record<string,any>|undefined){
    if(this.sending)throw new Error('Já existe um envio em andamento.');
    if(!Array.isArray(body?.ids)||!body.ids.length||body.ids.length>20||body.ids.some((id:unknown)=>typeof id!=='string'))throw new Error('Selecione de 1 a 20 figurinhas.');
    if(typeof body.recipientId!=='string')throw new Error('Escolha um destino.');
    const account=this.whatsapp.statusSnapshot().me?.phone;
    const epoch=this.connectionEpoch;
    if(!account||this.whatsapp.statusSnapshot().state!=='connected')throw new Error('Conecte o WhatsApp antes de enviar.');
    this.sending=true;
    try{
      const recipient=body.recipientId==='self'
        ?{id:'self',name:'Você mesmo',kind:'self' as const,type:'self' as const}
        :(await this.whatsapp.listRecipients()).find(item=>item.id===body.recipientId);
      if(!recipient)throw new Error('Destino indisponível. Atualize a lista antes de enviar.');
      const failed:{id:string;error:string}[]=[];let sent=0;
      for(const id of [...new Set<string>(body.ids)]){
        try{
          if(this.connectionEpoch!==epoch||this.whatsapp.statusSnapshot().me?.phone!==account||this.whatsapp.statusSnapshot().state!=='connected')throw new Error('A conexão mudou durante o lote. Reconecte e confira o destino.');
          const asset=await this.library.get(id);if(!asset)throw new Error('Essa figurinha não está mais na biblioteca.');
          if(this.connectionEpoch!==epoch||this.whatsapp.statusSnapshot().me?.phone!==account||this.whatsapp.statusSnapshot().state!=='connected')throw new Error('A conexão mudou durante a leitura da figurinha. Confira o destino e envie novamente.');
          await this.whatsapp.sendAsset(recipient.id,{webp:asset.sticker,audio:asset.audio,durationMs:asset.item.durationMs,name:asset.item.title});sent++;
          operationLog.add('send','Figurinha enviada diretamente ao WhatsApp.',{sent});
        }catch(error){failed.push({id,error:errorText(error)});}
        if(body.ids.length>1)await new Promise(resolve=>setTimeout(resolve,700));
      }
      return{sent,failed,recipient};
    }finally{this.sending=false;}
  }
  private async exportLibrary(){
    const items=await this.library.list();if(!items.length)throw new Error('Sua biblioteca está vazia.');
    const entries:{name:string;blob:Blob}[]=[];
    for(const item of items){const asset=await this.library.get(item.id);if(!asset)continue;entries.push({name:`${item.id}.webp`,blob:asset.sticker});if(asset.audio)entries.push({name:`${item.id}.ogg`,blob:asset.audio});}
    entries.push({name:'biblioteca.json',blob:new Blob([JSON.stringify(items.map(({webpUrl,oggUrl,thumbUrl,...metadata})=>metadata),null,2)],{type:'application/json'})});
    downloadBlob(await libraryZip(entries),'figurinhas-pilas-biblioteca.zip');
  }
  dispose(){this.media.dispose();this.whatsapp.dispose();this.library.dispose();for(const id of this.uploads.keys())this.releaseUpload(id);}
}

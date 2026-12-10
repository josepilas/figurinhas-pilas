// SPDX-License-Identifier: MPL-2.0
import type {Capabilities,ConvertOptions,MediaAsset,MediaEvent,PairInfo,PairOptions,UploadInfo,WorkerJob} from './types';
export type {Capabilities,ConvertOptions,MediaAsset,MediaEvent,PairInfo,PairOptions,UploadInfo} from './types';
type Pending={resolve:(value:any)=>void;reject:(error:Error)=>void;cleanup:()=>void};
export class BrowserMediaService{
  private worker:Worker|undefined;
  private serial=0;
  private readonly pending=new Map<number,Pending>();
  constructor(private readonly options:{coreBase:string;onEvent?:(event:MediaEvent)=>void}){}
  private start():Worker{
    if(this.worker)return this.worker;
    const worker=new Worker(new URL('./worker.ts',import.meta.url),{type:'module'});
    this.worker=worker;
    worker.onmessage=({data})=>{
      if(worker!==this.worker)return;
      if(data.type==='event'){this.options.onEvent?.(data.event);return;}
      const pending=this.pending.get(data.id);if(!pending)return;
      this.pending.delete(data.id);pending.cleanup();
      if(data.type==='result')pending.resolve(data.result);
      else{const error=Object.assign(new Error(data.error?.message??'A operação de mídia falhou.'),{name:data.error?.name??'Error',code:data.error?.code});pending.reject(error);}
    };
    worker.onerror=()=>{if(worker===this.worker)this.reset(new Error('O Worker de mídia foi interrompido. O navegador pode ter ficado sem memória. Tente um trecho menor ou reduza a resolução de trabalho.'));};
    return worker;
  }
  private request<T>(command:WorkerJob['command'],data:Partial<WorkerJob>={},signal?:AbortSignal):Promise<T>{
    if(signal?.aborted)return Promise.reject(new DOMException('Operação cancelada.','AbortError'));
    const worker=this.start(),id=++this.serial;
    return new Promise((resolve,reject)=>{
      const abort=()=>this.cancel();
      const cleanup=()=>signal?.removeEventListener('abort',abort);
      this.pending.set(id,{resolve,reject,cleanup});
      signal?.addEventListener('abort',abort,{once:true});
      try{worker.postMessage({id,command,coreBase:this.options.coreBase,...data});}
      catch(error){this.pending.delete(id);cleanup();reject(error);}
    });
  }
  initialize(signal?:AbortSignal):Promise<Capabilities>{return this.request('initialize',{},signal);}
  inspect(file:File,signal?:AbortSignal):Promise<UploadInfo>{return this.request('inspect',{file},signal);}
  preview(file:File,signal?:AbortSignal):Promise<Blob>{return this.request('preview',{file},signal);}
  convert(file:File,options:ConvertOptions,signal?:AbortSignal):Promise<MediaAsset>{return this.request('convert',{file,options},signal);}
  importPair(webp:File,ogg:File,options:PairOptions,signal?:AbortSignal):Promise<MediaAsset>{return this.request('pair',{file:webp,audio:ogg,options},signal);}
  inspectPair(file:File,kind:'webp'|'audio',signal?:AbortSignal):Promise<PairInfo>{return this.request('inspectPair',{file,kind},signal);}
  private reset(error:Error):void{
    const owner=this.worker;this.worker=undefined;
    if(owner){
      // O Worker externo ainda pode atender cancelamento enquanto FFmpeg roda
      // no Worker interno. A confirmação encerra ambos; o prazo cobre crashes.
      const fallback=setTimeout(()=>owner.terminate(),2000);
      owner.onmessage=({data})=>{if(data.type==='cancelled'){clearTimeout(fallback);owner.terminate();}};
      try{owner.postMessage({command:'cancel'});}catch{clearTimeout(fallback);owner.terminate();}
    }
    for(const pending of this.pending.values()){pending.cleanup();pending.reject(error);}this.pending.clear();
  }
  cancel():void{this.reset(new DOMException('Operação cancelada.','AbortError'));this.options.onEvent?.({category:'conversion',level:'warn',message:'Operação cancelada. Worker e temporários em memória foram encerrados.'});}
  dispose():void{this.reset(new DOMException('Serviço de mídia encerrado.','AbortError'));}
}

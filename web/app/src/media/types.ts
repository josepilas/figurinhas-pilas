// SPDX-License-Identifier: MPL-2.0
import type {AdvancedOptions} from './advanced-options';
import type {CompressionInfo,FramingCrop} from './convert';
import type {MediaEvent} from './runtime';
export type {MediaEvent};
export type UploadInfo={width?:number;height?:number;sourceWidth?:number;sourceHeight?:number;durationSec?:number;duration?:number;hasVideo:boolean;hasAudio:boolean;fps?:number;sourceFps?:number;mime:string;bytes:number;videoCodec?:string;audioCodec?:string;rotation?:number};
export type MediaAsset={sticker:Uint8Array;audio?:Uint8Array;durationMs:number;width:number;height:number;frames:number;animated:boolean;hasAudio:boolean;meta?:{packName:string;publisher?:string};compression?:CompressionInfo;preservation?:{imagePreserved:boolean;bytePreserved:boolean;audioPreserved:boolean;timingAdjusted:boolean;adjustment:string};warning?:string;imagePreserved?:boolean;bytePreserved?:boolean;audioPreserved?:boolean;timingAdjusted?:boolean;adjustment?:string};
export type ConvertOptions={start?:number;end?:number;startSeconds?:number;maxSeconds?:number;fit?:'cortar'|'inteiro';crop?:FramingCrop;framingCrop?:FramingCrop;name?:string;packName?:string;publisher?:string;advanced?:AdvancedOptions;withAudio?:boolean};
export type PairOptions={priority:'sticker'|'audio';preserveMetadata?:boolean;allowCompression?:false;packName?:string;publisher?:string;name?:string};
export type PairInfo={durationMs:number;width?:number;height?:number;bytes:number};
export type Capabilities={singleThread:true;webp:true;animatedWebp:true;opus:true;h264:true;sourceMount:'workerfs-with-memfs-fallback';crossOriginIsolated:boolean};
export type WorkerJob={id:number;coreBase:string;command:'initialize'|'inspect'|'preview'|'convert'|'pair'|'inspectPair';file?:File;audio?:File;kind?:'webp'|'audio';options?:ConvertOptions|PairOptions};

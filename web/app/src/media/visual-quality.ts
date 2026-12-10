// SPDX-License-Identifier: MPL-2.0
import {ffmpeg,probe,readFile,writeFile,removeFile,ToolError} from './runtime';
import {decodeWebpCanvasFrames} from './webp-frames';
import {concat} from './binary';
export const MIN_VISUAL_STRUCTURE=.80,MIN_VISUAL_COLOR=.85,MIN_SATURATION_RETENTION=.70;
const COLORFUL_REFERENCE=8;
export type VisualQuality={structure:number;color:number;saturationRetention:number;accepted:boolean};
export type VisualMeasurements={visual:VisualQuality;fine:VisualQuality};
const bounded=(value:number)=>Math.max(0,Math.min(1,value));
let serial=0;
type Geometry={width:number;height:number};
type Analysis={w:number;h:number;parts:Uint8Array[];target:OffscreenCanvasRenderingContext2D};

async function referenceGeometry(path:string):Promise<Geometry>{
  const reference=await probe(path),width=reference.width??0,height=reference.height??0;
  if(!reference.hasVideo||width<2||height<2||width>512||height>512)throw new ToolError('A amostra precisa estar enquadrada em até 512×512.');
  return {width,height};
}
function validateFps(fps:number){if(!Number.isFinite(fps)||fps<=0||fps>60)throw new ToolError('Taxa de quadros inválida para comparar qualidade.');}
function analysis({width,height}:Geometry,size:128|256):Analysis{
  const ratio=size/Math.max(width,height),w=Math.max(2,Math.round(width*ratio/2)*2),h=Math.max(2,Math.round(height*ratio/2)*2);
  const canvas=new OffscreenCanvas(w,h),target=canvas.getContext('2d',{willReadFrequently:true});
  if(!target)throw new ToolError('O navegador não oferece Canvas 2D no Worker para conferir as cores.');
  target.imageSmoothingEnabled=true;target.imageSmoothingQuality='high';
  return {w,h,target,parts:[]};
}
/** Decode/composite only once; read pixels at the analysis sizes, never at 512². */
async function prepare(candidatePath:string,fps:number,geometry:Geometry,sizes:readonly(128|256)[]):Promise<Analysis[]>{
  const outputs=sizes.map(size=>analysis(geometry,size));let next=0;
  for await(const frame of decodeWebpCanvasFrames(await readFile(candidatePath))){
    let repeats=0;
    while((next+repeats)*1000/fps<frame.timestampMs+frame.durationMs-.001)repeats++;
    if(!repeats)continue;
    for(const output of outputs){
      const {w,h,target,parts}=output;
      target.clearRect(0,0,w,h);
      target.drawImage(frame.canvas,(512-geometry.width)/2,(512-geometry.height)/2,geometry.width,geometry.height,0,0,w,h);
      const rgba=new Uint8Array(target.getImageData(0,0,w,h).data.buffer);
      for(let i=0;i<repeats;i++)parts.push(rgba);
    }
    next+=repeats;
  }
  if(!next)throw new ToolError('A animação não forneceu quadros para comparar.');
  return outputs;
}
async function compare(referencePath:string,fps:number,output:Analysis):Promise<VisualQuality>{
  const {w,h,parts}=output,raw=`/visual-${++serial}.rgba`;
  try{
    const pixels=concat(parts);parts.length=0;
    await writeFile(raw,pixels);
    const normalize=`fps=${fps},setpts=PTS-STARTPTS,scale=${w}:${h}:flags=area,setsar=1,format=yuv444p`;
    const filter=`[0:v:0]${normalize},signalstats,metadata@reference=mode=print:key=lavfi.signalstats.SATAVG[reference];[1:v:0]setpts=PTS-STARTPTS,setsar=1,format=yuv444p,signalstats,metadata@candidate=mode=print:key=lavfi.signalstats.SATAVG[candidate];[reference][candidate]ssim=shortest=1:repeatlast=0[quality]`;
    const {stderr}=await ffmpeg(['-loglevel','info','-i',referencePath,'-f','rawvideo','-pixel_format','rgba','-video_size',`${w}x${h}`,'-framerate',String(fps),'-i',raw,'-filter_complex',filter,'-map','[quality]','-an','-sn','-dn','-f','null','-'],90000);
    const scores=/SSIM Y:([\d.]+)[^\r\n]*? U:([\d.]+)[^\r\n]*? V:([\d.]+)/.exec(stderr);
    const saturation=(name:string)=>{
      const values=[...stderr.matchAll(new RegExp(`\\[metadata@${name}[^\\]]*\\]\\s+lavfi\\.signalstats\\.SATAVG=([\\d.]+)`,'g'))].map(match=>Number(match[1]));
      if(!values.length)throw new ToolError('A análise não informou a preservação das cores.');
      return values.reduce((sum,value)=>sum+value,0)/values.length;
    };
    if(!scores)throw new ToolError('A análise não informou a qualidade visual.');
    const structure=bounded(Number(scores[1])),color=bounded((Number(scores[2])+Number(scores[3]))/2),original=saturation('reference'),candidate=saturation('candidate');
    const saturationRetention=original<COLORFUL_REFERENCE?1:bounded(candidate/original);
    return {structure,color,saturationRetention,accepted:structure>=MIN_VISUAL_STRUCTURE&&color>=MIN_VISUAL_COLOR&&saturationRetention>=MIN_SATURATION_RETENTION};
  }finally{parts.length=0;await removeFile(raw);}
}

/** Os mesmos SSIM Y/U/V e SATAVG do núcleo nativo, para chamadas isoladas. */
export async function measureVisualQuality(referencePath:string,candidatePath:string,fps:number,analysisSize:128|256=128):Promise<VisualQuality>{
  validateFps(fps);
  const geometry=await referenceGeometry(referencePath),[output]=await prepare(candidatePath,fps,geometry,[analysisSize]);
  return compare(referencePath,fps,output!);
}

/** Contexto por conversão: dimensões uma vez e um decoder para as duas escalas. */
export function createVisualQualityAnalyzer(referencePath:string){
  let geometry:Promise<Geometry>|undefined;
  return async(candidatePath:string,fps:number):Promise<VisualMeasurements>=>{
    validateFps(fps);geometry??=referenceGeometry(referencePath);
    const outputs=await prepare(candidatePath,fps,await geometry,[128,256]);
    try{
      const coarse=await compare(referencePath,fps,outputs[0]!);
      const fine=coarse.accepted?await compare(referencePath,fps,outputs[1]!):coarse;
      return {fine,visual:{structure:Math.min(coarse.structure,fine.structure),color:Math.min(coarse.color,fine.color),saturationRetention:Math.min(coarse.saturationRetention,fine.saturationRetention),accepted:coarse.accepted&&fine.accepted}};
    }finally{for(const output of outputs)output.parts.length=0;}
  };
}

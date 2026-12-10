// SPDX-License-Identifier: MPL-2.0
import {ffmpeg,probe,readFile,writeFile,removeFile,ToolError} from './runtime';
import {decodeWebpFrames} from './webp-frames';
import {concat} from './binary';
export const MIN_VISUAL_STRUCTURE=.80,MIN_VISUAL_COLOR=.85,MIN_SATURATION_RETENTION=.70;
const COLORFUL_REFERENCE=8;
export type VisualQuality={structure:number;color:number;saturationRetention:number;accepted:boolean};
const bounded=(value:number)=>Math.max(0,Math.min(1,value));
let serial=0;
/** Os mesmos SSIM Y/U/V e SATAVG do núcleo nativo, com ponte de decoder WebP. */
export async function measureVisualQuality(referencePath:string,candidatePath:string,fps:number,analysisSize:128|256=128):Promise<VisualQuality>{
  if(!Number.isFinite(fps)||fps<=0||fps>60)throw new ToolError('Taxa de quadros inválida para comparar qualidade.');
  const reference=await probe(referencePath),width=reference.width??0,height=reference.height??0;
  if(!reference.hasVideo||width<2||height<2||width>512||height>512)throw new ToolError('A amostra precisa estar enquadrada em até 512×512.');
  const ratio=analysisSize/Math.max(width,height),w=Math.max(2,Math.round(width*ratio/2)*2),h=Math.max(2,Math.round(height*ratio/2)*2);
  const sourceCanvas=new OffscreenCanvas(512,512),source=sourceCanvas.getContext('2d');
  const targetCanvas=new OffscreenCanvas(w,h),target=targetCanvas.getContext('2d',{willReadFrequently:true});
  if(!source||!target)throw new ToolError('O navegador não oferece Canvas 2D no Worker para conferir as cores.');
  target.imageSmoothingEnabled=true;target.imageSmoothingQuality='high';
  const parts:Uint8Array[]=[];let next=0;
  // Reduz cada quadro antes de mantê-lo em RAM: não acumular o RGBA 512² de
  // todas as amostras. Canvas é somente a ponte de escala/decoder; a decisão
  // continua nos mesmos filtros e limites perceptuais do aplicativo original.
  for await(const frame of decodeWebpFrames(await readFile(candidatePath))){
    source.putImageData(new ImageData(new Uint8ClampedArray(frame.rgba),frame.width,frame.height),0,0);
    target.clearRect(0,0,w,h);target.drawImage(sourceCanvas,(512-width)/2,(512-height)/2,width,height,0,0,w,h);
    const rgba=new Uint8Array(target.getImageData(0,0,w,h).data.buffer);
    while(next*1000/fps<frame.timestampMs+frame.durationMs-.001){parts.push(rgba);next++;}
  }
  if(!parts.length)throw new ToolError('A animação não forneceu quadros para comparar.');
  const raw=`/visual-${++serial}.rgba`;
  try{
    await writeFile(raw,concat(parts));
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
  }finally{await removeFile(raw);}
}

// SPDX-License-Identifier: MPL-2.0
/** Exercício de mantenedor; não integra o bundle da aplicação. */
import * as runtime from '../runtime';
import {measureVisualQuality} from '../visual-quality';
export async function runVisualCheck(file:File){
  const framed='fps=12,scale=512:512:force_original_aspect_ratio=increase:flags=lanczos,crop=512:512,setsar=1';
  const messages:string[]=[];
  try{
    await runtime.initializeRuntime(new URL('/vendor/ffmpeg-core/',location.href).href,event=>messages.push(event.message));
    return await runtime.withSource(file,source=>runtime.withTempDir(async dir=>{
      const reference=runtime.join(dir,'reference.mkv'),color=runtime.join(dir,'color.webp'),gray=runtime.join(dir,'gray.webp');
      await runtime.ffmpeg(['-loglevel','error','-i',source,'-an','-vf',framed,'-c:v','libx264','-preset','ultrafast','-crf','0','-pix_fmt','yuv444p',reference]);
      for(const [output,filter]of[[color,`${framed},format=yuv420p`],[gray,`${framed},hue=s=0,format=yuv420p`]])await runtime.ffmpeg(['-loglevel','error','-i',source,'-an','-vf',filter,'-c:v','libwebp_anim','-quality','100','-loop','0',output]);
      const preserved=await measureVisualQuality(reference,color,12),desaturated=await measureVisualQuality(reference,gray,12);
      if(!preserved.accepted||desaturated.accepted||desaturated.saturationRetention>.1)throw new Error('O critério visual não separou cor preservada de imagem dessaturada.');
      return {preserved,desaturated,crossOriginIsolated};
    }));
  }catch(error){throw new Error(`${String(error)}; ${messages.slice(-8).join('\n')}`);}
  finally{runtime.terminateRuntime();}
}

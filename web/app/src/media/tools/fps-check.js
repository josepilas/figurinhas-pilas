async(page)=>{
  const reports=[];
  for(const [name,rate,count]of[['synthetic-60fps.mp4',60,36],['synthetic-fractional.mp4',30000/1001,17]]){
    await page.locator('#video').setInputFiles('web/app/src/media/'+name);
    const result=await page.evaluate(async()=>{
      const file=document.querySelector('#video').files[0],begun=performance.now(),info=await window.mediaService.inspect(file),asset=await window.mediaService.convert(file,{start:0,end:.6});
      return{sourceFps:info.fps,frames:asset.frames,quality:asset.compression.quality,fps:asset.compression.fps,bytes:asset.sticker.length,seconds:(performance.now()-begun)/1000};
    });
    if(Math.abs(result.fps-rate)>.0001||result.frames!==count||result.quality!==100)throw new Error('FPS nativo não foi preservado: '+JSON.stringify(result));
    reports.push(result);
  }
  return reports;
}

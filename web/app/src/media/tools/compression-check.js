async (page) => {
  await page.locator('#video').setInputFiles('web/app/src/media/synthetic.mp4');
  return await page.evaluate(() => {
    window.compressionQA={state:'running',begun:performance.now()};
    window.mediaService.convert(document.querySelector('#video').files[0],{start:0,end:.6,advanced:{mode:'auto',maxStickerBytes:100000,priority:'quality'}}).then(asset=>{
      window.compressionQA={state:'passed',seconds:(performance.now()-window.compressionQA.begun)/1000,bytes:asset.sticker.length,frames:asset.frames,durationMs:asset.durationMs,compression:asset.compression};
    },error=>{window.compressionQA={state:'failed',error:String(error),logs:document.querySelector('#log').textContent};});
    return window.compressionQA;
  });
}

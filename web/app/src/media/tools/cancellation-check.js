async (page) => {
  await page.locator('#video').setInputFiles('web/app/src/media/synthetic.mp4');
  await page.evaluate(()=>window.mediaService.initialize());
  const before=page.workers().length;
  await page.evaluate(() => {
    const file=document.querySelector('#video').files[0];
    window.cancelQA={state:'running'};
    const pending=window.mediaService.convert(file,{start:0,end:.6,advanced:{mode:'auto',maxStickerBytes:100000}});
    setTimeout(()=>window.mediaService.cancel(),400);
    pending.then(()=>window.cancelQA={state:'failed',reason:'Terminou antes do cancelamento'},error=>window.cancelQA={state:error.name==='AbortError'?'cancelled':'failed',name:error.name,message:error.message});
  });
  await page.waitForFunction(()=>['cancelled','failed'].includes(window.cancelQA?.state));
  await page.waitForTimeout(1000);
  const afterCancel=page.workers().length;
  const recovery=await page.evaluate(async()=>await window.mediaService.inspect(document.querySelector('#video').files[0]));
  return {before,afterCancel,decision:await page.evaluate(()=>window.cancelQA),recovered:recovery.hasVideo&&recovery.hasAudio,workersAfterRecovery:page.workers().length};
}

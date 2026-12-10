async (page) => {
  await page.locator('#video').setInputFiles('web/app/src/media/synthetic.mp4');
  return await page.evaluate(async()=>{
    const {runVisualCheck}=await import('/src/media/test/browser-visual.ts');
    return await runVisualCheck(document.querySelector('#video').files[0]);
  });
}

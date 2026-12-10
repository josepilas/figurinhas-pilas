async (page) => {
  await page.locator('#video').setInputFiles('web/app/src/media/synthetic.mp4');
  await page.locator('#webp').setInputFiles('web/poc-whatsapp/public/samples/pilas-teste.webp');
  await page.locator('#ogg').setInputFiles('web/poc-whatsapp/public/samples/pilas-teste.ogg');
  await page.locator('#run').click();
  await page.waitForFunction(() => ['passed','failed'].includes(window.mediaQA?.state), {timeout:180000});
  return await page.evaluate(() => window.mediaQA);
}

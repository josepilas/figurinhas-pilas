// SPDX-License-Identifier: MPL-2.0
import {AppServices} from './app-service';
import {operationLog} from './logs';
import {PairingScreenLock} from './pairing-screen';
import './mobile.css';
type Recipient={id:string;name:string;kind?:string;type?:string};
function renderRecipientOptions(select:HTMLSelectElement,items:Recipient[]){
  select.replaceChildren(new Option('Você mesmo','self'));
  for(const[kind,label]of[['group','Grupos'],['contact','Contatos']]as const){
    const entries=items.filter(item=>(item.kind??item.type)===kind&&item.id!=='self');
    if(!entries.length)continue;
    const group=document.createElement('optgroup');group.label=`${label} (${entries.length})`;
    group.append(...entries.map(item=>new Option(item.name,item.id)));select.append(group);
  }
}
const runtime=Object.assign(new AppServices(),{renderRecipientOptions});
declare global{interface Window{pilasRuntime:typeof runtime;}}
window.pilasRuntime=runtime;
await import('../generated/ui.js');

const $=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
const modeBar=document.createElement('div');modeBar.className='segmented link-modes';
modeBar.setAttribute('role','group');modeBar.setAttribute('aria-label','Como conectar o WhatsApp');
for(const[mode,label]of[['qr','QR Code'],['code','Código no celular']]){
  const button=document.createElement('button');button.type='button';button.dataset.linkMode=mode;button.textContent=label;modeBar.append(button);
}
$('connOffline').before(modeBar);
const pairing=document.createElement('form');pairing.className='pairing-form';pairing.id='pairingForm';
pairing.innerHTML='<label class="field" for="pairingPhone"><span>Seu número com DDI</span><input id="pairingPhone" type="tel" inputmode="tel" autocomplete="tel" placeholder="55 11 99999-9999" maxlength="24" required></label><button class="btn primary wide" id="requestPairingCode" type="submit">Gerar código</button><div id="pairingResult" class="hidden"><p class="hint">No WhatsApp, abra <strong>Aparelhos conectados → Conectar um aparelho → Conectar com número de telefone</strong>. Digite este código:</p><output id="pairingCodeValue" class="pairing-code" aria-live="polite"></output><button id="copyPairingCode" class="text-btn" type="button">Copiar código</button><p class="hint">O código pode ter letras e números. Se expirar, gere outro. Volte a esta aba após confirmar no WhatsApp.</p></div><p class="inline-error hidden" id="pairingError" role="alert"></p>';
$('connError').before(pairing);
const pairingStatus=document.createElement('p');pairingStatus.id='pairingStatus';pairingStatus.className='hint';pairingStatus.setAttribute('role','status');pairingStatus.setAttribute('aria-live','polite');$('requestPairingCode').after(pairingStatus);
const pairingHelp=document.createElement('details');pairingHelp.id='pairingHelp';pairingHelp.className='pairing-help';
pairingHelp.innerHTML='<summary>No Android, ficou em “Conectando”?</summary><p>O Chrome pode ser pausado quando você abre o WhatsApp. Se acontecer, permita temporariamente a atividade do Chrome nas configurações de bateria do Android e desative a pausa por falta de uso, se essa opção existir no aparelho. Os nomes dos menus variam.</p><p>Depois de confirmar o código no WhatsApp, volte imediatamente a esta aba e mantenha-a aberta até conectar. Não é necessário apagar sua sessão para ajustar essas opções.</p><p>O site não consegue alterar essas configurações nem garantir execução em segundo plano. Após conectar, você pode restaurar suas preferências de bateria; ao voltar à página, confira o estado da conexão.</p>';
pairingStatus.after(pairingHelp);
const screenOption=document.createElement('div');screenOption.className='pairing-screen';
screenOption.innerHTML='<label><input id="pairingKeepScreen" type="checkbox"> Manter tela acesa enquanto conecta</label><p id="pairingScreenStatus" class="hint" role="status" aria-live="polite">Opcional. Só funciona com esta aba visível; não impede o Android de pausar o Chrome ao abrir o WhatsApp.</p>';
pairingHelp.after(screenOption);
const screenEnabled=$<HTMLInputElement>('pairingKeepScreen');
const screenLock=new PairingScreenLock(navigator.wakeLock?()=>navigator.wakeLock.request('screen'):undefined,state=>{
  const messages={idle:'Opcional. Só funciona com esta aba visível; não impede o Android de pausar o Chrome ao abrir o WhatsApp.',requesting:'Solicitando tela acesa ao navegador…',held:'Tela acesa durante a conexão, enquanto esta aba estiver visível.',released:'O sistema liberou a tela. A conexão continua; confira as configurações de bateria se travar.',unavailable:'O navegador não permitiu manter a tela acesa. A conexão continua; mantenha esta aba aberta.'};
  $('pairingScreenStatus').textContent=messages[state];
  if(state==='held'||state==='released'||state==='unavailable')operationLog.add('connection',messages[state],{screenLock:state},state==='held'?'info':'warn');
});
function refreshScreenLock(){
  const status=runtime.whatsapp.statusSnapshot();
  const connecting=status.state==='connecting'&&status.pairingPhase!=='failed'&&status.pairingPhase!=='expired';
  screenLock.update(screenEnabled.checked,connecting,!document.hidden);
}
screenEnabled.addEventListener('change',refreshScreenLock);
const clear=document.createElement('button');clear.type='button';clear.className='text-btn danger';clear.id='clearLocalSession';clear.textContent='Apagar sessão deste navegador';
$('connError').after(clear);
let mode=matchMedia('(max-width: 700px)').matches?'code':'qr',pairingBusy=false;
function refreshPairing(){
  const status=runtime.whatsapp.statusSnapshot(),connected=status.state==='connected';
  refreshScreenLock();
  modeBar.classList.toggle('hidden',connected);
  document.body.classList.toggle('link-by-code',mode==='code'&&!connected);
  pairing.classList.toggle('hidden',connected||mode!=='code');
  for(const button of modeBar.querySelectorAll<HTMLButtonElement>('button')){
    const active=button.dataset.linkMode===mode;button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));
  }
  $('pairingCodeValue').textContent=status.pairingCode?status.pairingCode.replace(/(.{4})(?=.)/,'$1-'):'';
  $('pairingResult').classList.toggle('hidden',!status.pairingCode);
  pairingStatus.textContent=status.pairingMessage??'Após informar o código no WhatsApp, volte imediatamente a esta aba para finalizar. Alguns celulares pausam o navegador quando outro aplicativo fica aberto.';
  $<HTMLButtonElement>('requestPairingCode').disabled=pairingBusy||status.pairingPhase==='confirming';
  if(!status.qr){$<HTMLImageElement>('qrImage').hidden=true;$<HTMLImageElement>('qrImage').removeAttribute('src');}
}
modeBar.addEventListener('click',event=>{
  const button=(event.target as HTMLElement).closest<HTMLButtonElement>('button[data-link-mode]');
  if(!button)return;mode=button.dataset.linkMode!;refreshPairing();
});
pairing.addEventListener('submit',async event=>{
  event.preventDefault();if(pairingBusy)return;
  pairingBusy=true;$('pairingError').classList.add('hidden');refreshPairing();
  try{await runtime.whatsapp.requestPairingCode($<HTMLInputElement>('pairingPhone').value);}
  catch(error){$('pairingError').textContent=error instanceof Error?error.message:'Não consegui gerar o código. Tente novamente.';$('pairingError').classList.remove('hidden');}
  finally{pairingBusy=false;refreshPairing();}
});
$('copyPairingCode').addEventListener('click',async()=>{
  const code=runtime.whatsapp.statusSnapshot().pairingCode;if(!code)return;
  try{await navigator.clipboard.writeText(code);$('copyPairingCode').textContent='Código copiado';}
  catch{$('pairingError').textContent='Selecione e copie o código exibido.';$('pairingError').classList.remove('hidden');}
});
clear.addEventListener('click',async()=>{
  if(!confirm('Apagar apenas a sessão do WhatsApp deste navegador? Sua biblioteca será mantida e será necessário conectar novamente.'))return;
  clear.disabled=true;
  try{await runtime.request('/api/clear-session',{method:'POST'});$<HTMLInputElement>('pairingPhone').value='';}
  catch(error){$('connError').textContent=error instanceof Error?error.message:'Não consegui apagar a sessão.';$('connError').classList.remove('hidden');}
  finally{clear.disabled=false;refreshPairing();}
});
runtime.whatsapp.subscribe(()=>refreshPairing());refreshPairing();
for(const panelId of ['createProgress','pairProgress','uploadLoading']){
  const cancel=document.createElement('button');cancel.type='button';cancel.className='text-btn';cancel.textContent='Cancelar';cancel.addEventListener('click',event=>{event.stopPropagation();runtime.cancel();});$(panelId).append(cancel);$(panelId).setAttribute('aria-live','polite');
  if(panelId!=='uploadLoading')document.addEventListener('pilas:media-busy',event=>{cancel.disabled=!(event as CustomEvent<boolean>).detail;});
}
const mobileExport=document.createElement('button');mobileExport.type='button';mobileExport.className='icon-btn mobile-library-export';mobileExport.title='Baixar uma cópia da biblioteca';mobileExport.setAttribute('aria-label',mobileExport.title);mobileExport.innerHTML=$('openFolderBtn').innerHTML;
$('refreshLibraryBtn').before(mobileExport);mobileExport.addEventListener('click',()=>$('openFolderBtn').click());
document.addEventListener('pilas:progress',event=>{
  const detail=(event as CustomEvent<{message?:string}>).detail;if(!detail?.message)return;
  if(!$('createProgress').classList.contains('hidden'))$('progressText').textContent=detail.message;
  if(!$('pairProgress').classList.contains('hidden'))$('pairProgressText').textContent=detail.message;
});
document.querySelector('.footnote')?.append(' Feito por José Pilas · MPL 2.0.');
// Não encerrar o Worker nem recarregar a página quando o celular a congela/cacheia.
// O navegador libera os Workers e URLs quando o documento é realmente descartado.
let hiddenDuringPairingAt:number|undefined,refreshInFlight=false;
const refreshAfterForeground=()=>{
  refreshScreenLock();
  if(document.hidden){
    if(runtime.whatsapp.statusSnapshot().state==='connecting'&&hiddenDuringPairingAt===undefined){
      hiddenDuringPairingAt=Date.now();pairingHelp.open=true;
      operationLog.add('connection','Aba em segundo plano durante a conexão. O Android pode pausar o Chrome; volte após confirmar no WhatsApp.',{visibility:'hidden'},'warn');
    }
    return;
  }
  if(hiddenDuringPairingAt!==undefined){
    operationLog.add('connection','Aba retomada após ficar em segundo plano. Consultando a conexão existente.',{hiddenMs:Math.max(0,Date.now()-hiddenDuringPairingAt)});
    hiddenDuringPairingAt=undefined;
  }
  if(refreshInFlight)return;refreshInFlight=true;
  void runtime.whatsapp.refreshConnectionState().catch(()=>{}).finally(()=>{refreshInFlight=false;});
};
document.addEventListener('visibilitychange',refreshAfterForeground);
window.addEventListener('pageshow',refreshAfterForeground);

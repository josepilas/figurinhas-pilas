// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {PairingScreenLock} from '../src/pairing-screen.ts';

const tick=()=>new Promise(resolve=>setImmediate(resolve));
function sentinel(){
  const listeners=[];
  return{released:false,releases:0,addEventListener(_type,listener){listeners.push(listener);},async release(){this.releases++;this.released=true;for(const listener of listeners)listener();}};
}

test('tela acesa é opt-in, limitada à conexão visível, e liberada quando conecta',async()=>{
  const locks=[],states=[];
  const screen=new PairingScreenLock(async()=>{const lock=sentinel();locks.push(lock);return lock;},state=>states.push(state));
  screen.update(false,true,true);screen.update(true,false,true);screen.update(true,true,false);
  await tick();assert.equal(locks.length,0);
  screen.update(true,true,true);await tick();
  assert.equal(locks.length,1);assert.equal(states.at(-1),'held');
  screen.update(true,true,true);await tick();assert.equal(locks.length,1);
  screen.update(true,false,true);await tick();
  assert.equal(locks[0].releases,1);assert.equal(states.at(-1),'idle');
});

test('pedido atrasado não mantém tela após ocultação e não substitui lock da retomada',async()=>{
  const requests=[],states=[];
  const screen=new PairingScreenLock(()=>new Promise(resolve=>requests.push(resolve)),state=>states.push(state));
  screen.update(true,true,true);screen.update(true,true,false);screen.update(true,true,true);
  const stale=sentinel(),current=sentinel();requests[1](current);await tick();requests[0](stale);await tick();
  assert.equal(stale.releases,1);assert.equal(current.releases,0);assert.equal(states.at(-1),'held');
  screen.update(false,true,true);await tick();assert.equal(current.releases,1);
});

test('revogação do sistema ou recusa não inicia loop de pedidos; retomada permite nova tentativa',async()=>{
  let attempts=0;const lock=sentinel(),states=[];
  const screen=new PairingScreenLock(async()=>{attempts++;if(attempts>1)throw new Error('system/private-device-detail');return lock;},state=>states.push(state));
  screen.update(true,true,true);await tick();await lock.release();
  assert.equal(states.at(-1),'released');screen.update(true,true,true);await tick();assert.equal(attempts,1);
  screen.update(true,true,false);screen.update(true,true,true);await tick();
  assert.equal(states.at(-1),'unavailable');screen.update(true,true,true);await tick();assert.equal(attempts,2);
  assert.equal(states.some(state=>state.includes('private')),false);
});

test('navegador sem API mantém a conexão independente e informa indisponibilidade',()=>{
  const states=[];const screen=new PairingScreenLock(undefined,state=>states.push(state));
  screen.update(true,true,true);assert.equal(states.at(-1),'unavailable');
  screen.update(false,true,true);assert.equal(states.at(-1),'idle');
});

// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {operationLog} from '../src/logs.ts';

test('log omite repetições consecutivas sem consumir cursor nem reenviar uma linha existente',()=>{
  operationLog.clear();
  operationLog.add('connection','Sessão confirmada em transação local.',undefined,'debug');
  const first=operationLog.read(),cursor=first.latestCursor;
  for(let index=0;index<250;index++)operationLog.add('connection','Sessão confirmada em transação local.',undefined,'debug');
  assert.equal(operationLog.read().entries.length,1);
  assert.deepEqual(operationLog.read(cursor),{entries:[],latestCursor:cursor});
  operationLog.add('conversion','Amostra conferida.',{fps:30,quality:95,bytes:2000});
  operationLog.add('conversion','Amostra conferida.',{bytes:2000,quality:95,fps:30});
  assert.equal(operationLog.read(cursor).entries.length,1,'ordem dos detalhes não representa um evento novo');
});

test('log conserva novas métricas, falhas distintas e retorno de uma etapa após outra',()=>{
  operationLog.clear();
  operationLog.add('conversion','Amostra conferida.',{fps:30,quality:95,bytes:2000});
  operationLog.add('conversion','Amostra conferida.',{fps:30,quality:90,bytes:1800});
  operationLog.add('conversion','Não consegui converter.',{code:1},'error');
  operationLog.add('conversion','Não consegui converter.',{code:2},'error');
  operationLog.add('connection','Não consegui converter.',{code:2},'error');
  operationLog.add('connection','Não consegui converter.',{code:2},'warn');
  operationLog.add('conversion','Amostra conferida.',{fps:30,quality:95,bytes:2000});
  const entries=operationLog.read().entries;
  assert.equal(entries.length,7);
  assert.ok(entries.every((entry,index)=>index===0||entry.id>entries[index-1].id));
});

test('tempo de execução diferente sozinho não repete a mesma etapa; um perfil novo continua visível',()=>{
  operationLog.clear();
  operationLog.add('conversion','Etapa concluída: conferir cores e detalhes.',{elapsedMs:2926});
  operationLog.add('conversion','Etapa concluída: conferir cores e detalhes.',{elapsedMs:2929});
  assert.equal(operationLog.read().entries.length,1);
  operationLog.add('conversion','Perfil conferido.',{quality:90,elapsedMs:1200});
  operationLog.add('conversion','Perfil conferido.',{quality:95,elapsedMs:1200});
  assert.equal(operationLog.read().entries.length,3);
});

test('deduplicação compara só dados sanitizados e limpar permite registrar a mesma etapa novamente',()=>{
  operationLog.clear();
  operationLog.add('connection','pairingCode=ABCD1234',{phone:'5511999999999',pairingCode:'ABCD1234',attempt:1});
  operationLog.add('connection','pairingCode=WXYZ5678',{phone:'5521888888888',pairingCode:'WXYZ5678',attempt:1});
  const first=operationLog.read();
  assert.equal(first.entries.length,1);
  assert.doesNotMatch(JSON.stringify(first),/ABCD1234|WXYZ5678|5511999999999|5521888888888/);
  const cursor=first.latestCursor;operationLog.clear();
  operationLog.add('connection','pairingCode=ABCD1234',{attempt:1});
  const next=operationLog.read(cursor);
  assert.equal(next.entries.length,1);assert.equal(next.entries[0].id,cursor+1);
});

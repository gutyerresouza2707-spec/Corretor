import fs from 'node:fs/promises';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {Blob} from 'node:buffer';
const root=new URL('../',import.meta.url);
const code=await Promise.all(['theme','domain','storage','app','improvements'].map(name=>fs.readFile(new URL('assets/'+name+'.js',root),'utf8')));
const elements=new Map();
function element(id='') {return {id,value:'',dataset:{},options:[],style:{},textContent:'',innerHTML:'',children:[],labels:[],disabled:false,add(...a){this.children.push(...a);},append(...a){this.children.push(...a);},replaceChildren(...a){this.children=a;},setAttribute(){},hasAttribute(){return false;},querySelector(){return null;},querySelectorAll(){return [];},closest(){return null;},focus(){},getClientRects(){return [1];},classList:{add(){},remove(){},toggle(){},contains(){return false;}},getContext(){return {};}};}
const document={documentElement:{dataset:{},style:{}},getElementById(id){if(!elements.has(id))elements.set(id,element(id));return elements.get(id);},querySelectorAll(){return [];},querySelector(){return null;},createElement(){return element();},addEventListener(){},activeElement:null};
const memory=new Map();let storageFail=false;
const context=vm.createContext({console,document,localStorage:{getItem:k=>memory.get(k)??null,setItem(k,v){if(storageFail)throw Error('quota');memory.set(k,v);}},navigator:{onLine:false},crypto:webcrypto,window:{addEventListener(){}},setInterval(){},setTimeout(){return 1;},clearTimeout(){},Option:function(text,value){this.text=text;this.value=value;},MutationObserver:class {observe(){}},Chart:class {constructor(){this.destroy=()=>{};}},URL,Blob,location:{protocol:'https:',origin:'https://example.test',pathname:'/'},getComputedStyle:()=>({display:'none'})});
code.forEach((s,i)=>vm.runInContext(s,context,{filename:['domain','storage','app','improvements'][i]+'.js'}));
const run=s=>vm.runInContext(s,context);
const sample={id:webcrypto.randomUUID(),clientName:'Cliente teste',cpf:'52998224725',clientContact:'11999999999',clientId:'doc:52998224725',vehiclePlate:'ABC1D23',vehicleModel:'Carro teste',insurer:'Teste',validityStart:'2026-01-01',validityEnd:'2027-01-01',premiumAmount:1000,commissionRate:10,commissionAmount:100,brokerEarning:100,monthlyInstallment:100,paymentMethod:'Pix',commissionStatus:'Pendente',createdAt:1,receipts:[],renewal:{},expectedReceiptDate:'2026-02-02'};
context.sample=sample;
const results=[];async function test(name,fn){await fn();results.push(name);}
await test('Renderização inicial de todas as páginas',()=>{for(const tab of ['dashboard','actions','list','clients','cashflow'])run("activeTab='"+tab+"';render();");});
await test('CPF e CNPJ: dígitos verificadores',()=>{assert.equal(run("validDocument('52998224725')"),true);assert.equal(run("validDocument('52998224726')"),false);assert.equal(run("validDocument('11222333000181')"),true);assert.equal(run("validDocument('11111111111')"),false);});
await test('Renderização escapa conteúdo e argumentos',()=>{assert.equal(run("escapeHTML('<img onerror=alert(1)>')"),'&lt;img onerror=alert(1)&gt;');assert(!run('jsArgument('+JSON.stringify("x');alert(1)//")+')').includes("'"));});
await test('Previsão não confirma recebimento',()=>{run("hydrateAccount('account-a'); policies=[{...sample}];autoReceiveCommissions();");assert.equal(run('policies[0].commissionStatus'),'Pendente');});
await test('Fila durável preserva alterações offline',async()=>{run('render=()=>{};');assert.equal(await run("commitOperation('policies','upsert',{...sample})"),true);assert.equal(run('pendingOps.length'),1);assert.equal(JSON.parse(memory.get('cp_v3:account-a:queue')).length,1);});
await test('Troca de conta não mistura dados',()=>{run("hydrateAccount('account-b');");assert.equal(run('policies.length'),0);assert.equal(run('pendingOps.length'),0);run("hydrateAccount('account-a');");assert.equal(run('policies[0].id'),sample.id);assert.equal(run('pendingOps.length'),1);});
await test('Recuperação da fila após interrupção antes do cache',()=>{memory.set('cp_v3:account-a:policies','[]');run("hydrateAccount('account-a');");assert.equal(run('policies[0].id'),sample.id);});
await test('Falha no armazenamento não informa sucesso nem altera dados',async()=>{storageFail=true;assert.equal(await run("commitOperation('expenses','upsert',{id:'exp',amount:10})"),false);storageFail=false;assert.equal(run('expenses.length'),0);});
await test('Banco indisponível preserva cache e fila',async()=>{run("window._sbUser={id:'account-a'};window._sb={client:{from(){const q={select(){return q},eq(){return q},order(){return q},range(){return Promise.resolve({data:null,error:{message:'offline'}})}};return q}}};");await run('loadFromSupabase()');assert.equal(run('policies[0].id'),sample.id);assert.equal(run('pendingOps.length'),1);});
await test('Recebimentos parciais e caixa por data efetiva',()=>{context.payments=[{...sample,receipts:[{id:'r1',amount:40,date:'2026-03-10'},{id:'r2',amount:60,date:'2026-04-10'}]}];assert.equal(run('receiptTotal(payments[0])'),100);assert.equal(run('remainingCommission(payments[0])'),0);assert.equal(run("receiptsInPeriod(payments,d=>d.startsWith('2026-03'))"),40);assert.equal(run("receiptsInPeriod(payments,d=>d.startsWith('2026-01'))"),0);});
await test('Clientes homônimos são separados e documento mantém identidade',()=>{run("policies=[{...sample,id:'one',cpf:'',clientId:'one'},{...sample,id:'two',cpf:'',clientId:'two'}];");assert.equal(run('getClientGroups().length'),2);run("policies=[{...sample,id:'one'},{...sample,id:'two',clientName:'Nome alterado'}];");assert.equal(run('getClientGroups().length'),1);});
await test('Backup valida proprietário e rejeita dados inválidos',()=>{context.backup={format:'CorretorPro',version:3,owner:'account-a',policies:[sample],expenses:[],notes:[],clients:[],goals:{qty:0,val:0},preferences:{brokerName:'Teste',commissionRules:[]}};assert.equal(run('validateBackup(backup).policies.length'),1);assert.throws(()=>run("validateBackup({...backup,owner:'account-b'})"));assert.throws(()=>run('validateBackup({...backup,policies:[{...sample,brokerEarning:-1}]})'));});
await test('Vigência anual trata ano bissexto sem deslocar fuso',()=>{document.getElementById('f-validityStart').value='2028-02-29';run('autoEndDate()');assert.equal(document.getElementById('f-validityEnd').value,'2029-02-28');});
await test('Datas impossíveis são rejeitadas',()=>{assert.equal(run("validDate('2026-02-31')"),false);assert.equal(run("validDate('2028-02-29')"),true);});
await test('Recebimento parcial mantém pendência e quitação confirma total',async()=>{
  run('policies=[{...sample,receipts:[]}];receiptPolicyId=sample.id;');
  document.getElementById('receipt-date').value='2026-03-10';document.getElementById('receipt-amount').value='40';context.submitEvent={preventDefault(){},submitter:{disabled:false}};
  await run('saveReceipt(submitEvent)');assert.equal(run('receiptTotal(policies[0])'),40);assert.equal(run('policies[0].commissionStatus'),'Pendente');
  document.getElementById('receipt-amount').value='60';await run('saveReceipt(submitEvent)');assert.equal(run('receiptTotal(policies[0])'),100);assert.equal(run('policies[0].commissionStatus'),'Recebida');
});
await test('Recusa não cancela comissão',async()=>{run('_refusePolicyId=sample.id;');document.getElementById('refuse-reason').value='Motivo teste';await run('refuseRenewal()');assert.equal(run('policies[0].commissionStatus'),'Recebida');assert.equal(run('policies[0].renewal.stage'),'Recusado');});
await test('Marcar renovado registra zero comissão extra e preserva a comissão original',async()=>{
  run("hydrateAccount('renewal-outcome-test');policies=[{...sample,id:'renewal-outcome-policy',renewal:{}}];pendingOps=[];");
  await run("setRenewalOutcome('renewal-outcome-policy','Renovado')");
  assert.equal(run("policies[0].renewal.stage"),'Renovado');
  assert.equal(run("policies[0].renewal.commissionEarned"),false);
  assert.equal(run("policies[0].renewal.history.at(-1).note").includes('sem comissão adicional'),true);
  assert.equal(run('policies[0].brokerEarning'),100);
  assert.equal(run('policies[0].commissionStatus'),'Pendente');
  assert.equal(run('remainingCommission(policies[0])'),100);
  run("hydrateAccount('account-a')");
});
await test('Histórico do cliente mostra ações para registrar o resultado da renovação',()=>{
  const end=new Date();end.setDate(end.getDate()-20);const start=new Date(end);start.setFullYear(start.getFullYear()-1);
  const date=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  run(`policies=[{...sample,id:'client-renewal-modal',validityStart:'${date(start)}',validityEnd:'${date(end)}',renewal:{}}];openClientDetail(getClientGroups()[0].id);`);
  const modal=document.getElementById('cd-policies').innerHTML;
  assert(modal.includes("'Renovado'"));assert(modal.includes("'Recusado'"));
  run("hydrateAccount('account-a')");
});
await test('Resultado manual da renovação prevalece sobre detecção automática',()=>{
  const date=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  const end=new Date();end.setDate(end.getDate()-60);const start=new Date(end);start.setDate(start.getDate()-365);const renewalStart=new Date(end);renewalStart.setDate(renewalStart.getDate()+5);const renewalEnd=new Date(renewalStart);renewalEnd.setDate(renewalEnd.getDate()+365);
  context.renewalDates={start:date(start),end:date(end),renewalStart:date(renewalStart),renewalEnd:date(renewalEnd)};
  run("policies=[{...sample,id:'expired-policy',validityStart:renewalDates.start,validityEnd:renewalDates.end,renewal:{stage:'Recusado'}},{...sample,id:'new-policy',validityStart:renewalDates.renewalStart,validityEnd:renewalDates.renewalEnd,renewal:{}}];");
  assert.equal(run('calcRenewalRate(12).totalRenewed'),0);
  run("policies[0].renewal.stage='Renovado'");
  assert.equal(run('calcRenewalRate(12).totalRenewed'),1);
  run("hydrateAccount('account-a')");
});
await test('Listagem escapa dados maliciosos e conserva handlers',()=>{run("policies=[{...sample,clientName:'<img src=x onerror=alert(1)>'}];renderList();");const output=document.getElementById('policies-body').innerHTML||document.getElementById('list-body').innerHTML;const actual=[...elements.values()].map(e=>e.innerHTML).find(s=>s.includes('onerror=alert'));assert(actual && actual.includes('&lt;img'));assert(!actual.includes('<img src=x'));});
await test('CSV escapa aspas e neutraliza fórmulas',()=>{run("downloadFile=(name,text,type)=>{window.csv=text;};policies=[{...sample,clientName:'=SUM(1;2)',vehicleModel:'Modelo \"A\"'}];exportCSV();");assert(run('window.csv').includes("'=SUM(1;2)"));assert(run('window.csv').includes('Modelo ""A""'));});
await test('Restaurar backup combina dados por identificador',async()=>{
  context.restoreEvent={target:{files:[{size:1000,text:async()=>JSON.stringify(context.backup)}],value:'selected'}};
  run('openModal=(message,cb)=>{window.restoreConfirm=cb;};');await run('importBackup(restoreEvent)');await run('window.restoreConfirm()');assert.equal(run('policies.filter(p=>p.id===sample.id).length'),1);assert.equal(run('policies[0].clientName'),sample.clientName);
});
await test('Sincronização idempotente esvazia fila somente após confirmação',async()=>{run("navigator.onLine=true; window._sb.client.from=()=>({upsert:()=>Promise.resolve({error:null})});");await run('syncQueue()');assert.equal(run('pendingOps.length'),0);assert.equal(JSON.parse(memory.get('cp_v3:account-a:queue')).length,0);});

await test('Status distingue comissão não recebida, parcial, quitada e antiga',()=>{
  assert.equal(run('commissionState(sample).key'),'pending');
  assert.equal(run("commissionState({...sample,receipts:[{amount:40}]}).key"),'partial');
  assert.equal(run("commissionState({...sample,receipts:[{amount:100}]}).key"),'paid');
  assert.equal(run("commissionState({...sample,commissionStatus:'Recebida'}).key"),'legacy');
  assert.equal(run("canReceiveCommission({...sample,commissionStatus:'Cancelado'})"),false);
});
function prepareBatch(){
  run("navigator.onLine=false;cashflowMonth=0;cashflowYear=2026;hydrateAccount('batch-test');policies=[{...sample,id:'batch-1',receipts:[{id:'old',amount:40,date:'2026-01-10'}]},{...sample,id:'batch-2',receipts:[]},{...sample,id:'paid',commissionStatus:'Recebida',receipts:[{id:'paid-r',amount:100,date:'2026-01-10'}]},{...sample,id:'cancelled',commissionStatus:'Cancelado',receipts:[]}];pendingOps=[];selectedCommissions=new Set();commissionSelectionOwner=accountId;selectAllCommissions(true);openBulkReceiptDialog();");
  document.getElementById('bulk-receipt-date').value='2026-03-10';
}
await test('Seleção em lote exclui comissões quitadas e canceladas',()=>{prepareBatch();assert.equal(run('selectedCommissions.size'),2);assert.equal(run('bulkReceiptSnapshot.rows.reduce((s,r)=>s+r.amount,0)'),160);});
await test('Falha ao persistir lote não altera nenhuma comissão',async()=>{
  prepareBatch();storageFail=true;try{await run('saveBulkReceipts(submitEvent)');}finally{storageFail=false;}
  assert.equal(run('receiptTotal(policies[0])'),40);assert.equal(run('receiptTotal(policies[1])'),0);assert.equal(run('pendingOps.length'),0);
});
await test('Lote quita apenas selecionadas, preserva histórico e evita duplo envio',async()=>{
  prepareBatch();await run('saveBulkReceipts(submitEvent)');
  assert.equal(run("policies.find(p=>p.id==='batch-1').receipts.length"),2);
  assert.equal(run("policies.find(p=>p.id==='batch-1').receipts[1].amount"),60);
  assert.equal(run("policies.find(p=>p.id==='batch-2').receipts[0].date"),'2026-03-10');
  assert.equal(run("policies.find(p=>p.id==='batch-1').commissionStatus"),'Recebida');
  assert.equal(run("policies.find(p=>p.id==='cancelled').receipts.length"),0);
  assert.equal(run('pendingOps.length'),2);await run('saveBulkReceipts(submitEvent)');assert.equal(run('pendingOps.length'),2);
});
await test('Mudança de comissão depois da revisão exige nova conferência',async()=>{
  prepareBatch();run("policies[0].receipts.push({id:'new',amount:10,date:'2026-02-10'});");await run('saveBulkReceipts(submitEvent)');
  assert.equal(run('pendingOps.length'),0);assert.equal(run('receiptTotal(policies[1])'),0);
});
await test('Troca de conta invalida seleção e confirmação do lote',async()=>{
  prepareBatch();run("hydrateAccount('another-batch-account');");await run('saveBulkReceipts(submitEvent)');assert.equal(run('selectedCommissions.size'),0);assert.equal(run('pendingOps.length'),0);
});
await test('Data futura não confirma recebimento em lote',async()=>{
  prepareBatch();document.getElementById('bulk-receipt-date').value='2999-01-01';await run('saveBulkReceipts(submitEvent)');assert.equal(run('pendingOps.length'),0);
});
await test('Filtro remove seleção de comissões que deixaram de estar visíveis',()=>{
  prepareBatch();document.getElementById('finance-commission-search').value='inexistente';run('renderFinanceCommissions();');assert.equal(run('selectedCommissions.size'),0);document.getElementById('finance-commission-search').value='';
});


await test('Nomes colados ignoram acentos, caixa e espaços sem aproximar nomes diferentes',()=>{
  context.matchList=[{...sample,id:'ana',clientName:'Ána   Souza'},{...sample,id:'joao',clientName:'João Lima'}];
  assert.equal(run("matchPastedCommissions(' ANA SOUZA ',matchList)[0].policyId"),'ana');
  assert.equal(run("matchPastedCommissions('Ana',matchList)[0].status"),'unmatched');
});
await test('Planilha colada aceita colunas, cabeçalhos e nomes repetidos sem duplicar',()=>{
  context.pasteRows='Nome\tComissão\nAna Souza\t200,00\nANA SOUZA\t200,00\nDesconhecido\t50,00';
  context.matchList=[{...sample,id:'ana',clientName:'Ana Souza'}];
  assert.equal(run('matchPastedCommissions(pasteRows,matchList).map(r=>r.status).join()'),'header,matched,duplicate,unmatched');
  context.quotedRow='"Ana Souza";"200,00"';assert.equal(run("matchPastedCommissions(quotedRow,matchList)[0].status"),"matched");
});
await test('Várias apólices ou homônimos exigem escolha; placa ou CPF desambiguam',()=>{
  context.matchList=[{...sample,id:'one',clientId:'one',clientName:'Ana Souza',cpf:'52998224725',vehiclePlate:'ABC1D23'},{...sample,id:'two',clientId:'two',clientName:'Ana Souza',cpf:'11222333000181',vehiclePlate:'DEF4G56'}];
  assert.equal(run("matchPastedCommissions('Ana Souza',matchList)[0].status"),'ambiguous');
  assert.equal(run("matchPastedCommissions('Ana Souza;DEF4G56',matchList)[0].policyId"),'two');
  assert.equal(run("matchPastedCommissions('Ana Souza;529.982.247-25',matchList)[0].policyId"),'one');
  assert.equal(run("matchPastedCommissions('Ana Souza;ZZZ9Z99',matchList)[0].status"),'unmatched');
});
await test('Leitura diferencia comissões recebidas, antigas sem data e canceladas',()=>{
  context.matchList=[{...sample,id:'paid',clientName:'Pago',receipts:[{amount:100,date:'2026-01-10'}],commissionStatus:'Recebida'},{...sample,id:'legacy',clientName:'Antigo',commissionStatus:'Recebida'},{...sample,id:'cancelled',clientName:'Cancelado',commissionStatus:'Cancelado'}];
  context.statusRows="Pago\nAntigo\nCancelado";assert.equal(run("matchPastedCommissions(statusRows,matchList).map(r=>r.status).join()"),"paid,legacy,cancelled");
});
await test('Selecionar todas no Financeiro exclui meses anteriores e respeita o período',()=>{
  prepareBatch();run("policies.push({...sample,id:'older',clientName:'Cliente antigo',validityStart:'2020-01-01',expectedReceiptDate:'2020-02-03'});selectAllCommissions(true);");assert.equal(run('selectedCommissions.size'),2);
  document.getElementById('finance-commission-search').value='antigo';run('selectAllCommissions(true);');assert.equal(run('selectedCommissions.size'),0);run('cashflowMonth=0;cashflowYear=2020;selectAllCommissions(true);');assert.equal(run("[...selectedCommissions].join()"),'older');run('cashflowMonth=0;cashflowYear=2026;renderFinanceCommissions();');assert.equal(run('selectedCommissions.size'),0);document.getElementById('finance-commission-search').value='';
});
await test('Ler nomes só seleciona: não grava antes da confirmação e ignora valor de outras colunas',async()=>{
  prepareBatch();run("policies=[{...sample,id:'ana',clientName:'Ana Souza',receipts:[{id:'previous',date:'2026-01-10',amount:40}]},{...sample,id:'bruno',clientName:'Bruno Lima',receipts:[]},{...sample,id:'carla',clientName:'Carla Santos',commissionStatus:'Recebida',receipts:[{amount:100,date:'2026-01-10'}]}];pendingOps=[];");
  document.getElementById('paid-clients-paste').value='Nome\tValor\nAna Souza\t999,00\nAna Souza\t999,00\nCarla Santos\t100,00';run('analyzePastedCommissions();');
  assert.equal(run('selectedCommissions.size'),1);assert.equal(run('pendingOps.length'),0);assert.equal(run('receiptTotal(policies[0])'),40);
  run('openBulkReceiptDialog();');document.getElementById('bulk-receipt-date').value='2026-03-10';await run('saveBulkReceipts(submitEvent)');
  assert.equal(run("policies.find(p=>p.id==='ana').receipts[1].amount"),60);assert.equal(run("policies.find(p=>p.id==='bruno').receipts.length"),0);assert.equal(run('pendingOps.length'),1);
});
await test('Editar nomes invalida seleção e confirmação anteriores',()=>{
  prepareBatch();document.getElementById('paid-clients-paste').value='Cliente teste';run('invalidatePastedCommissions();');assert.equal(run('selectedCommissions.size'),0);assert.equal(run('bulkReceiptSnapshot'),null);
});


await test('Alternância de tema aplica modo claro e salva preferência no navegador',()=>{
  run("setColorTheme('dark');toggleColorTheme();");assert.equal(document.documentElement.dataset.theme,'light');assert.equal(document.documentElement.style.colorScheme,'light');assert.equal(memory.get('cp_color_theme'),'light');assert.equal(run("themeColor('text')"),'#64647c');run('toggleColorTheme();');assert.equal(document.documentElement.dataset.theme,'dark');
});
await test('Tema funciona quando o armazenamento está indisponível',()=>{
  storageFail=true;try{run("setColorTheme('light');");assert.equal(document.documentElement.dataset.theme,'light');}finally{storageFail=false;run("setColorTheme('dark');");}
});


await test('Financeiro usa data real das entradas e não lança recebidos antigos sem data',()=>{
  run("cashflowMonth=2;cashflowYear=2026;policies=[{...sample,id:'actual',clientName:'Entrada confirmada',receipts:[{id:'r',amount:40,date:'2026-03-10'}]},{...sample,id:'legacy',commissionStatus:'Recebida',receipts:[]}];expenses=[{id:'expense',amount:10,date:'2026-03-11',category:'Outros',description:'Despesa teste'}];renderCashflow();");
  const cards=document.getElementById('cash-kpis').innerHTML;
  assert(cards.includes('Já entrou')&&cards.includes('Falta receber')&&cards.includes('Já saiu')&&cards.includes('Saldo do mês'));
  assert(cards.includes('40,00')&&cards.includes('10,00')&&cards.includes('30,00'));
  const ledger=document.getElementById('finance-receipts-list').innerHTML;
  assert(ledger.includes('Entrada confirmada'));assert(ledger.includes('10/03/2026'));assert(!ledger.includes('legacy'));
  assert.equal(document.getElementById('finance-receipts-count').textContent,1);
  assert.equal(document.getElementById('finance-legacy-note').hidden,false);
});
await test('Relatórios vazios mostram orientação em vez de gráficos em branco',()=>{
  run('policies=[];expenses=[];renderCashflow();');
  assert.equal(document.getElementById('finance-evolution-chart').hidden,true);assert.equal(document.getElementById('finance-evolution-empty').hidden,false);
  assert.equal(document.getElementById('finance-categories-chart').hidden,true);assert.equal(document.getElementById('finance-categories-empty').hidden,false);
  assert(document.getElementById('finance-receipts-list').innerHTML.includes('Nenhuma entrada confirmada'));
});


await test('Seguro iniciado no mês aparece mesmo com comissão prevista no mês seguinte',()=>{
  run("cashflowMonth=9;cashflowYear=2026;policies=[{...sample,id:'october',clientName:'Cliente Outubro',validityStart:'2026-10-05',expectedReceiptDate:'2026-11-02',receipts:[]},{...sample,id:'september',clientName:'Cliente Setembro',validityStart:'2026-09-05',expectedReceiptDate:'2026-10-01',receipts:[]}];expenses=[];selectedCommissions.clear();document.getElementById('finance-commission-search').value='';renderCashflow();");
  assert.equal(run('visibleReceivablePolicies().map(p=>p.id).join()'),'october');
  run('selectAllCommissions(true);');assert.equal(run('[...selectedCommissions].join()'),'october');
  document.getElementById('paid-clients-paste').value='Cliente Outubro';run('analyzePastedCommissions();');assert.equal(run('[...selectedCommissions].join()'),'october');
  assert(document.getElementById('cash-kpis').innerHTML.includes('100,00'));
});

console.log(results.map(name=>'OK: '+name).join('\n'));
console.log(results.length+' cenários aprovados.');

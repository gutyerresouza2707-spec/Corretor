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
const context=vm.createContext({console,document,localStorage:{getItem:k=>memory.get(k)??null,setItem(k,v){if(storageFail)throw Error('quota');memory.set(k,v);}},navigator:{onLine:false},crypto:webcrypto,window:{addEventListener(){}},setInterval(){},setTimeout(){return 1;},clearTimeout(){},Option:function(text,value){this.text=text;this.value=value;},MutationObserver:class {observe(){}},Chart:class {constructor(canvas,config){Object.assign(this,config);this.destroy=()=>{};}},URL,Blob,location:{protocol:'https:',origin:'https://example.test',pathname:'/'},getComputedStyle:()=>({display:'none'})});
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

const htmlOf = id => document.getElementById(id).innerHTML;
const cardValues = id => Array.from(htmlOf(id).matchAll(/class="stat-value"[^>]*>([^<]+)/g), m=>m[1]);
const json = expression => JSON.parse(run('JSON.stringify('+expression+')'));

await test('Dashboard e Financeiro usam vigência, saldos parciais e data efetiva',()=>{
  run(`hydrateAccount('dashboard-test'); selectedMonths=[0]; selectedYears=[2026];
    cashflowMonth=0; cashflowYear=2026;
    policies=[
      {...sample,id:'partial',receipts:[{amount:25,date:'2026-01-10'}]},
      {...sample,id:'paid',brokerEarning:150,commissionStatus:'Recebida',receipts:[{amount:150,date:'2026-02-03'}]},
      {...sample,id:'old',validityStart:'2025-12-01',commissionStatus:'Recebida',receipts:[{amount:100,date:'2026-01-02'}]}
    ];renderCashflow();renderDashboard();`);
  const values=cardValues('dash-kpis');
  assert.deepEqual(values,['2',run('fmt(250)'),run('fmt(125)'),run('fmt(75)')]);
  assert.deepEqual(values.slice(2),cardValues('cash-kpis').slice(0,2));
  assert.doesNotMatch(htmlOf('dash-kpis'),/Despesas|Saldo/);
});

await test('Ações separam hoje, 7, 8 e 30 dias e excluem 31, encerradas e quitadas',()=>{
  run(`policies=[31,30,8,7,0,-1].map(days=>({...sample,id:String(days),validityEnd:localDate(new Date(2026,0,1+days))}));
    policies.push({...sample,id:'late',expectedReceiptDate:'2025-12-31',receipts:[{amount:30,date:'2025-12-31'}]},
      {...sample,id:'today',expectedReceiptDate:'2026-01-01'},
      {...sample,id:'paid',expectedReceiptDate:'2025-12-31',receipts:[{amount:100,date:'2025-12-31'}]},
      {...sample,id:'renewed',validityEnd:'2026-01-02',renewal:{stage:'Renovado'}},
      {...sample,id:'refused',validityEnd:'2026-01-03',renewal:{stage:'Recusado'}});`);
  assert.deepEqual(json("urgentActions(policies,'2026-01-01').map(a=>[a.policy.id,a.window||a.type])"),
    [['late','late'],['0',7],['7',7],['8',30],['30',30]]);
});

await test('Dashboard não tem mais o card O que fazer hoje e Próximas ações exibe todas',async()=>{
  const html=await fs.readFile(new URL('index.html',root),'utf8');
  assert.doesNotMatch(html,/O que fazer hoje|id="dash-today"/);
  run(`policies=Array.from({length:10},(_,i)=>({...sample,id:String(i),clientName:'Nome'+i,
    validityEnd:'',expectedReceiptDate:'2000-01-'+String(10-i).padStart(2,'0')}));
    renderDashboard();renderActionCenter();`);
  assert.equal(document.getElementById('action-center').children.filter(e=>e.className==='action-row').length,10);
});

await test('WhatsApp normaliza DDI e codifica nome, placa, seguradora e vencimento',()=>{
  run("preferences.brokerName='João & Cia'");
  const link=run("actionWhatsApp({...sample,clientContact:'+55 (11) 99999-9999',insurer:'A & B'},'renewal')");
  assert.match(link,/^https:\/\/wa\.me\/5511999999999\?text=Ol%C3%A1/);
  assert(link.includes('Jo%C3%A3o%20%26%20Cia'));
  assert.match(new URL(link).searchParams.get('text'),/João & Cia.*ABC1D23.*A & B.*01\/01\/2027/);
  assert.match(run("actionWhatsApp({...sample,clientContact:'(55) 3333-4444'},'late')"),/^https:\/\/wa\.me\/555533334444\?text=/);
});

await test('Ação sem telefone válido não gera link de WhatsApp',()=>{
  assert.equal(run("actionWhatsApp({...sample,clientContact:''},'late')"),'');
  assert.equal(run("actionWhatsApp({...sample,clientContact:'123'},'renewal')"),'');
});

await test('Metas exibem só as barras configuradas e permitem definir a primeira',()=>{
  run('writeScoped(LS_GOALS,{qty:20,val:2000});renderGoals(4,500)');
  assert.match(htmlOf('dash-goals-bars'),/4 de 20 seguros.*value="20".*value="25"/);
  run('writeScoped(LS_GOALS,{qty:20});renderGoals(4,500)');
  assert.equal(htmlOf('dash-goals-bars').match(/<progress/g).length,1);
  run('writeScoped(LS_GOALS,{});renderGoals(4,500)');
  assert.equal(htmlOf('dash-goals-bars'),'');
  assert.equal(document.getElementById('btn-goal-edit').textContent,'definir meta');
});

await test('Taxa de renovação sem base elegível não gera alerta',()=>{
  run('policies=[];renderDashboard()');
  assert.match(htmlOf('dash-renewal-card'),/sem vencimentos no período/i);
  assert.doesNotMatch(htmlOf('dash-renewal-card'),/0%|Atenção|red/);
});

await test('Semanas de calendário: segunda a domingo, parciais no começo e no fim do mês',()=>{
  assert.deepEqual(json('monthWeeks(2026,11).map(w=>w.start+"-"+w.end)'),['1-6','7-13','14-20','21-27','28-31']);
  assert.deepEqual(json('weeklySales([],2026,11).labels'),['1 a 6','7 a 13','14 a 20','21 a 27','28 a 31']);
  // fev/2026 começa num domingo: primeira semana é só o dia 1
  assert.deepEqual(json('weeklySales([],2026,1).labels'),['1','2 a 8','9 a 15','16 a 22','23 a 28']);
  const before=json('[selectedMonths,selectedYears]');
  run(`selectedMonths=[11];selectedYears=[2026];policies=[1,6,7,13,14,20,21,27,28,31].map(d=>({...sample,validityStart:localDate(new Date(2026,11,d))}));renderDashboard()`);
  assert.deepEqual(json('_charts.weekly.data.datasets[0].data'),[2,2,2,2,2]);
  assert.deepEqual(json('_charts.weekly.data.labels'),['1 a 6','7 a 13','14 a 20','21 a 27','28 a 31']);
  // vários meses: cada seguro conta na semana de calendário do próprio mês
  assert.deepEqual(json(`weeklySales([{validityStart:'2026-12-07'},{validityStart:'2026-02-01'},{validityStart:'inválida'}])`),{labels:['1ª semana','2ª semana'],counts:[1,1]});
  run(`selectedMonths=${JSON.stringify(before[0])};selectedYears=${JSON.stringify(before[1])}`);
});

await test('Comparativo anual sem dados anteriores ou com data inválida não gera NaN',()=>{
  run(`policies=[{...sample,validityStart:localDate()},{...sample,validityStart:'inválida'}];renderDashboard()`);
  const year=run('new Date().getFullYear()');
  assert(document.getElementById('chart-monthly-title').textContent.includes('sem dados de '+(year-1)));
  assert.equal(run("_charts.monthly.data.datasets.filter(d=>d.type==='bar').length"),1);
  assert.equal(run('_charts.monthly.data.datasets[0].label'),String(year));
  assert(![...elements.values()].some(e=>/NaN/.test(e.textContent+e.innerHTML)));
  run("policies.push({...sample,validityStart:(new Date().getFullYear()-1)+'-12-31'});renderDashboard()");
  assert.equal(run('_charts.monthly.data.datasets[1].data[11]'),1);
  assert.equal(run("_charts.monthly.data.datasets.at(-1).type"),'line');
});

await test('Seguradoras em rosca agrupam excedentes em Outras, com legenda e top 5',()=>{
  run(`policies='ABCDEFGHIJAJK'.split('').map(insurer=>({...sample,insurer}));renderDashboard()`);
  assert.equal(run('_charts.insurers.config?.type ?? _charts.insurers.type'),'doughnut');
  assert.deepEqual(json('_charts.insurers.data.labels'),['A','J','B','C','D','E','F','G','Outras']);
  assert.deepEqual(json('_charts.insurers.data.datasets[0].data'),[2,2,1,1,1,1,1,1,3]);
  assert.match(htmlOf('dash-insurers-total'),/13.*seguros/);
  assert.match(htmlOf('dash-insurers-legend'),/<span>A<\/span><strong>2<\/strong>.*<span>Outras<\/span><strong>3<\/strong>/);
  assert.equal(htmlOf('dash-top-insurers').match(/<li>/g).length,5);
  assert.match(htmlOf('dash-top-insurers'),/^<li><span>A<\/span><strong>2 seguros/);
});

await test('Projeção multiplica a média contratada pela quantidade já arredondada',()=>{
  assert.deepEqual(json('projectMonth(4,450,12,22)'),{quantity:7,earnings:787.5});
  assert.deepEqual(json('projectMonth(4,1100,12,22)'),{quantity:7,earnings:1925});
  assert.deepEqual(json('projectMonth(0,0,0,22)'),{quantity:0,earnings:0});
});

await test('Percentual da meta arredonda e trata meta zero',()=>{
  assert.equal(run('goalPercent(59,90)'),66);
  assert.equal(run('goalPercent(1830,3300)'),55);
  assert.equal(run('goalPercent(5,0)'),0);
  run('writeScoped(LS_GOALS,{qty:90,val:3300});renderGoals(59,1830)');
  assert.match(htmlOf('dash-goals-bars'),/59 de 90 seguros.*66% da meta/);
  assert.match(htmlOf('dash-goals-bars'),/55% da meta/);
});

await test('Projeção mostra percentual da meta só quando há meta',()=>{
  const now=new Date();
  run(`selectedMonths=[${now.getMonth()}];selectedYears=[${now.getFullYear()}];
    policies=[{...sample,validityStart:localDate(new Date(${now.getFullYear()},${now.getMonth()},1))}];
    writeScoped(LS_GOALS,{qty:20,val:2000});renderDashboard()`);
  const html=htmlOf('dash-projection-body');
  assert.match(html,/% da meta de 20 seguros/);
  assert.match(html,/% da meta de R\$/);
  run('writeScoped(LS_GOALS,{});renderDashboard()');
  assert.doesNotMatch(htmlOf('dash-projection-body'),/% da meta/);
});

await test('Taxa de renovação com base usa medidor e legenda, sem alerta',()=>{
  run(`policies=[{...sample,id:'r1',clientName:'Ana',clientDocument:'1',validityStart:'2025-01-10',validityEnd:'2026-01-10'},
    {...sample,id:'r2',clientName:'Bia',clientDocument:'2',validityStart:'2025-02-10',validityEnd:'2026-02-10'},
    {...sample,id:'r3',clientName:'Ana',clientDocument:'1',validityStart:'2026-01-10',validityEnd:'2027-01-10'}];
    calcRenewalRate=()=>({rate:50,prevRate:null,windowMonths:12,pendingDecision:1,totalRenewed:1,totalWithExpired:2});
    renderRenewalRate()`);
  const html=htmlOf('dash-renewal-card');
  assert.match(html,/dash-gauge.*stroke-dasharray="50 100"/s);
  assert.match(html,/50%/);
  assert.match(html,/1 renovou.*1 não renovou.*1 em prazo/s);
  assert.doesNotMatch(html,/<circle|Atenção/);
});

await test('Barras de semana e do comparativo anual exibem o número (rótulo de dado)',()=>{
  run(`const start=localDate(new Date(selectedYears[0],selectedMonths[0],1));policies=[{...sample,insurer:'A',validityStart:start},{...sample,id:'b',insurer:'B',validityStart:start}];renderDashboard()`);
  assert.equal(run("_charts.weekly.config?.plugins?.[0]?.id ?? _charts.weekly.plugins?.[0]?.id"),'datalabels');
  assert.equal(run("_charts.monthly.config?.plugins?.[0]?.id ?? _charts.monthly.plugins?.[0]?.id"),'datalabels');
});

await test('Links de CSS e JS usam a mesma versão nova',async()=>{
  const html=await fs.readFile(new URL('index.html',root),'utf8');
  const versions=[...html.matchAll(/assets\/[\w.]+\?v=([\w]+)/g)].map(m=>m[1]);
  assert.equal(versions.length,6);
  assert.deepEqual([...new Set(versions)],['20261218a']);
});

await test('Comissão anual soma por mês de vigência e ignora canceladas',()=>{
  run(`policies=[{...sample,validityStart:'2026-03-05',brokerEarning:100.1},{...sample,id:'b',validityStart:'2026-03-20',brokerEarning:50.2},
    {...sample,id:'c',validityStart:'2026-03-21',brokerEarning:999,commissionStatus:'Cancelado'},{...sample,id:'d',validityStart:'2025-03-01',brokerEarning:70}]`);
  const months=json('annualCommission(policies,2026)');
  assert.equal(months[2],150.3);
  assert.equal(months.reduce((a,b)=>a+b,0),150.3);
  assert.deepEqual(json('previousMonth(2026,0)'),{year:2025,month:11});
  assert.deepEqual(json('previousMonth(2026,5)'),{year:2026,month:4});
});

await test('Faixa de números mostra ícone e variação contra o mês anterior',()=>{
  run(`selectedMonths=[2];selectedYears=[2026];
    policies=[{...sample,validityStart:'2026-03-02',brokerEarning:100,commissionStatus:'Pendente',receipts:[]},
      {...sample,id:'b',validityStart:'2026-03-03',brokerEarning:100,commissionStatus:'Pendente',receipts:[]},
      {...sample,id:'c',validityStart:'2026-02-10',brokerEarning:300,commissionStatus:'Pendente',receipts:[]}];renderDashboard()`);
  const html=htmlOf('dash-kpis');
  assert.equal(html.match(/class="kpi-icon"/g).length,4);
  assert.match(html,/kpi-delta up">▲ 1 vs fev/);
  assert.match(html,/kpi-delta down">▼ R\$\s?100,00 vs fev/);
  assert.doesNotMatch(html,/Despesas|Saldo|NaN/);
  run('selectedMonths=[1,2];renderDashboard()');
  assert.doesNotMatch(htmlOf('dash-kpis'),/vs /);
  run(`selectedMonths=[${new Date().getMonth()}];selectedYears=[${new Date().getFullYear()}]`);
});

await test('Medidor de meta usa a meta de quantidade e, sem ela, a de comissão',()=>{
  run('writeScoped(LS_GOALS,{qty:90,val:3300});renderGoals(59,1830)');
  assert.match(htmlOf('dash-goals-gauge'),/stroke-dasharray="66 100".*66%.*meta de seguros/s);
  run('writeScoped(LS_GOALS,{val:3300});renderGoals(59,1830)');
  assert.match(htmlOf('dash-goals-gauge'),/55%.*meta de comissão/s);
  run('writeScoped(LS_GOALS,{qty:10});renderGoals(15,0)');
  assert.match(htmlOf('dash-goals-gauge'),/stroke-dasharray="100 100".*150%/s);
  run('writeScoped(LS_GOALS,{});renderGoals(4,500)');
  assert.match(htmlOf('dash-goals-gauge'),/Sem meta/);
  assert.doesNotMatch(htmlOf('dash-goals-gauge'),/dash-gauge/);
});

await test('Dashboard não traz lista de recomendações nem saldo e despesas',async()=>{
  const html=await fs.readFile(new URL('index.html',root),'utf8');
  const dash=html.slice(html.indexOf('id="page-dashboard"'),html.indexOf('<!-- Comparativo seguradoras -->'));
  assert.doesNotMatch(dash,/Recomenda|O que fazer hoje|Saldo|Despesa/i);
  assert.match(dash,/id="dash-top-insurers"/);
  assert.match(dash,/id="dash-referrers"/);
});

await test('Login e rodapé exibem a assinatura ARC e trocam o SVG com o tema',async()=>{
  const originalQuery=document.querySelectorAll;
  try {
    for (const file of ['index.html','previa-ajustes.html']) {
      const html=await fs.readFile(new URL(file,root),'utf8');
      assert.doesNotMatch(html,/v3\.0\s*·\s*Gestão de seguros/i);
      const logos=['id="auth-overlay"','class="sidebar-footer"'].map((marker,i)=>{
        const area=html.split(marker)[1].split(i?'</aside>':'<!-- ═══ APP')[0];
        assert(area.includes('Desenvolvido por'));
        const tag=area.match(/<img [^>]*data-arc-logo[^>]*>/)[0];
        assert(tag.includes('alt="Agência ARC"'));
        const attr=name=>tag.match(new RegExp(name+'="([^"]+)"'))[1];
        return {src:attr('src'),dataset:{light:attr('data-light'),dark:attr('data-dark')}};
      });
      const source=async name=>{
        const path='assets/marca/arc-horizontal-'+name+'.svg';
        const svg=await fs.readFile(new URL(path,root));
        return file==='index.html'?path:'data:image/svg+xml;base64,'+svg.toString('base64');
      };
      const dark=await source('branco'),light=await source('cor-claro');
      document.querySelectorAll=selector=>selector==='[data-arc-logo]'?logos:[];
      run("setColorTheme('dark');toggleColorTheme()");
      assert(logos.every(logo=>logo.src===light));
      run('toggleColorTheme()');
      assert(logos.every(logo=>logo.src===dark));
    }
  } finally { document.querySelectorAll=originalQuery; }
});

await test('Agenda da semana vai de segunda a domingo e destaca hoje',()=>{
  assert.deepEqual(json("weekDates('2026-12-17')"),['2026-12-14','2026-12-15','2026-12-16','2026-12-17','2026-12-18','2026-12-19','2026-12-20']);
  // num domingo, a semana mostrada é a que termina nele
  assert.deepEqual(json("[weekDates('2026-12-20')[0],weekDates('2026-12-20')[6]]"),['2026-12-14','2026-12-20']);
  run('selectedAgendaDay=null;policies=[];renderDashboard()');
  const html=htmlOf('dash-days');
  assert.equal((html.match(/class="dash-day/g)||[]).length,7);
  assert.match(html,/^\s*<button class="dash-day[^"]*"[\s\S]*?Seg/);
  assert.match(html,new RegExp('is-today[^>]*>[\\s\\S]*?<strong>'+Number(run('localDate()').slice(-2))+'</strong>'));
  assert.match(htmlOf('dash-events'),/Nada marcado para este dia/);
});

await test('Eventos do dia trazem renovação e retorno e ignoram Renovado e Recusado',()=>{
  run(`policies=[
    {...sample,id:'r1',clientName:'Ana',validityEnd:'2026-12-16'},
    {...sample,id:'r2',clientName:'Bia',validityEnd:'2027-05-01',renewal:{nextAction:'2026-12-16'}},
    {...sample,id:'r3',clientName:'Caio',validityEnd:'2026-12-16',renewal:{stage:'Renovado'}},
    {...sample,id:'r4',clientName:'Duda',validityEnd:'2026-12-16',renewal:{stage:'Recusado'}}];
    selectedAgendaDay='2026-12-16';renderAgendaWeek(dashboardEvents(policies))`);
  assert.deepEqual(json("(dashboardEvents(policies).get('2026-12-16')||[]).map(e=>e.policy.clientName+':'+e.type)"),['Ana:Renovação','Bia:Retorno']);
  const html=htmlOf('dash-events');
  assert.match(html,/Renovação[\s\S]*Ana[\s\S]*Retorno[\s\S]*Bia/);
  assert.match(html,/openRenewalDialog/);
  assert.doesNotMatch(html,/Caio|Duda/);
  assert.match(htmlOf('dash-days'),/aria-pressed="true"[^>]*>\s*Qua/);
  run('selectedAgendaDay=null');
});

await test('Calendário do mês marca só os vencimentos',()=>{
  run(`policies=[{...sample,id:'c1',validityEnd:'2026-12-10'},{...sample,id:'c2',validityEnd:'2026-12-10'},{...sample,id:'c3',validityEnd:'2027-05-01',renewal:{nextAction:'2026-12-11'}}];
    renderExpiryCalendar(dashboardEvents(policies),2026,11)`);
  const days=json("expiryCalendar(dashboardEvents(policies),2026,11)");
  assert.equal(days.length,31);
  assert.equal(days[9].count,2);
  assert.equal(days[10].count,0);
  const html=htmlOf('dash-calendar');
  assert.match(html,/<b>Seg<\/b>/);
  assert.match(html,/style="grid-column:2"/); // dez/2026 começa na terça
  assert.match(html,/2 vencimentos[^>]*onclick="selectAgendaDay\('2026-12-10',true\)">10</);
  assert.doesNotMatch(html,/selectAgendaDay\('2026-12-11'/);
});

await test('Busca rápida ignora acento, acha placa e limita a 8',()=>{
  run(`policies=[{...sample,id:'b1',clientName:'João Silva',vehiclePlate:'XYZ9A88'},...Array.from({length:12},(_,i)=>({...sample,id:'m'+i,clientName:'Maria '+i}))]`);
  assert.deepEqual(json("quickPolicySearch(policies,'joao').map(p=>p.id)"),['b1']);
  assert.deepEqual(json("quickPolicySearch(policies,'xyz-9a').map(p=>p.id)"),['b1']);
  assert.equal(run("quickPolicySearch(policies,'maria').length"),8);
  assert.equal(run("quickPolicySearch(policies,'j').length"),0);
  document.getElementById('dash-query').value='joao';
  run('renderQuickSearch()');
  const html=htmlOf('dash-results');
  assert.match(html,/João Silva[\s\S]*XYZ9A88 · Teste/);
  assert.match(html,/editPolicy\(/);
  assert.match(html,/openClientDetail\(/);
  assert.doesNotMatch(html,/>b1</);
  run('closeQuickSearch(true)');
  assert.equal(document.getElementById('dash-query').value,'');
});

await test('Tendência mostra 6 meses, seta e caso sem base',()=>{
  run(`policies=[{...sample,id:'t1',validityStart:'2026-11-05',brokerEarning:200},{...sample,id:'t2',validityStart:'2026-12-05',brokerEarning:300},{...sample,id:'t3',validityStart:'2026-12-06',brokerEarning:50,commissionStatus:'Cancelado'}]`);
  const s=json('commissionTrend(policies,2026,11)');
  assert.deepEqual(s.map(x=>x.label),['jul','ago','set','out','nov','dez']);
  assert.deepEqual(s.map(x=>x.value),[0,0,0,0,200,300]);
  run('renderCommissionTrend(commissionTrend(policies,2026,11))');
  assert.match(htmlOf('dash-trend'),/kpi-delta up">▲ 50% vs nov/);
  assert.match(htmlOf('dash-trend'),/<polyline/);
  run(`policies=[{...sample,id:'t4',validityStart:'2026-12-05',brokerEarning:300}];renderCommissionTrend(commissionTrend(policies,2026,11))`);
  assert.match(htmlOf('dash-trend'),/sem base vs nov/);
  // a série atravessa o ano
  assert.deepEqual(json('commissionTrend([],2027,1).map(x=>x.label)'),['set','out','nov','dez','jan','fev']);
});

await test('Perfil do topo usa iniciais sem foto e a foto quando existir',()=>{
  run("renderDashboardProfile({email:'x@y.com',user_metadata:{name:'Gutierre Souza'}})");
  assert.match(htmlOf('dash-profile'),/dash-avatar[^>]*>GS<\/span>[\s\S]*Gutierre Souza/);
  assert.doesNotMatch(htmlOf('dash-profile'),/<img/);
  run("renderDashboardProfile({email:'corretor@y.com',user_metadata:{avatar_url:'https://a/b.png'}})");
  assert.match(htmlOf('dash-profile'),/C<img src="https:\/\/a\/b.png"/);
  assert.match(htmlOf('dash-profile'),/<strong>corretor<\/strong>/);
  run('renderDashboardProfile(null)');
  assert.match(htmlOf('dash-profile'),/<strong>Corretor<\/strong>/);
});

console.log(results.map(name=>'OK: '+name).join('\n'));
console.log(results.length+' cenários aprovados.');

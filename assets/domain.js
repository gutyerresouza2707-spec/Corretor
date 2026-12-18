/* Regras de negócio e validação. Valores monetários são arredondados em centavos. */
const money = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const localDate = (d = new Date()) => [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const jsArgument = value => escapeHTML(JSON.stringify(String(value)));
const clientKey = p => p.clientId || (p.cpf?.replace(/\D/g,'') ? 'doc:' + p.cpf.replace(/\D/g,'') : 'policy:' + p.id);
function validDocument(value) {
  const s = value.replace(/\D/g,'');
  if (!s) return true;
  if (!/^(\d{11}|\d{14})$/.test(s) || /^(\d)\1+$/.test(s)) return false;
  if (s.length === 11) {
    for (let n=9;n<=10;n++) { let sum=0; for(let i=0;i<n;i++) sum+=Number(s[i])*(n+1-i); let d=(sum*10)%11; if(d===10)d=0; if(d!==Number(s[n]))return false; }
  } else {
    for(let n=12;n<=13;n++){let sum=0,w=n-7;for(let i=0;i<n;i++){sum+=Number(s[i])*w;w=w===2?9:w-1;}const d=sum%11<2?0:11-sum%11;if(d!==Number(s[n]))return false;}
  }
  return true;
}
function expectedReceiptDate(p) {
  const start = parseValidityStart(p);
  return p.expectedReceiptDate || (start ? localDate(firstBusinessDayOfNextMonth(start.getFullYear(),start.getMonth())) : '');
}
function receiptTotal(p) { return money((p.receipts || []).reduce((sum,r)=>sum+Number(r.amount),0)); }
function remainingCommission(p) { return Math.max(0,money(Number(p.brokerEarning||0)-receiptTotal(p))); }
function receiptsInPeriod(list, match) {
  return money(list.reduce((sum,p)=>sum+(p.receipts||[]).filter(r=>match(r.date)).reduce((a,r)=>a+Number(r.amount),0),0));
}
function registryForPolicy(p) {
  const doc = (p.cpf||'').replace(/\D/g,'');
  let c = clientRegistry.find(c=>c.id===p.clientId || (doc && c.document===doc));
  if(!c) { c={id:p.clientId || (doc ? 'doc:'+doc : 'policy:'+p.id),name:p.clientName,document:doc,contact:p.clientContact}; clientRegistry.push(c); }
  c.name=p.clientName; c.contact=p.clientContact; if(doc)c.document=doc;
  return c;
}
function migrateClientRegistry() {
  [...policies].sort((a,b)=>a.createdAt-b.createdAt).forEach(p=>{p.clientId=registryForPolicy(p).id;});
  if(accountId) {try {writeScoped('clients',clientRegistry);}catch {syncStatus('Cache de clientes indisponível. Exporte um backup.');}}
}

function validDate(value) { if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false; const d=new Date(value+'T12:00:00');return !isNaN(d.getTime())&&localDate(d)===value; }

// O status visual distingue quitação, pagamento parcial e recebimento antigo sem data.
function commissionState(p) {
  if (p.commissionStatus === 'Cancelado') return {key:'cancelled',label:'Cancelada'};
  if (Number(p.brokerEarning)>0 && remainingCommission(p)===0) return {key:'paid',label:'Recebida'};
  if (receiptTotal(p)>0) return {key:'partial',label:'Recebida parcialmente'};
  if (['Recebida','Recebido'].includes(p.commissionStatus)) return {key:'legacy',label:'Recebida · confirmar data'};
  return {key:'pending',label:'Não recebida'};
}
function canReceiveCommission(p) {
  return p.commissionStatus==='Pendente' && remainingCommission(p)>0;
}

/* Leitura local de nomes copiados de uma planilha, sem aproximações por primeiro nome. */
function normalizeCommissionName(value) {
  return String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR').replace(/[^\p{L}\p{N}]+/gu,' ').trim().replace(/\s+/g,' ');
}
function pastedCommissionCells(line) {
  const separator=line.includes('\t')?'\t':line.includes(';')?';':line.includes(',')?',':null;
  if(!separator)return [line.trim()];
  const cells=[];let cell='',quoted=false;
  for(let i=0;i<line.length;i++){
    const char=line[i];
    if(char==='"'){if(quoted && line[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}
    else if(char===separator && !quoted){cells.push(cell.trim());cell='';}else cell+=char;
  }
  cells.push(cell.trim());return cells;
}
function matchPastedCommissions(text,list) {
  if(text.length>200000)throw Error('Cole até 200 mil caracteres por vez.');
  const lines=text.split(/\r?\n/).map((line,i)=>({line:line.trim(),number:i+1})).filter(r=>r.line);
  if(lines.length>2000)throw Error('Cole até 2.000 linhas por vez.');
  const index=new Map();
  for(const p of list){const name=normalizeCommissionName(p.clientName);if(!name)continue;if(!index.has(name))index.set(name,[]);index.get(name).push(p);}
  const seen=new Set();
  return lines.map(({line,number})=>{
    const cells=pastedCommissionCells(line);const names=cells.map(normalizeCommissionName);
    let candidates=[...new Map(names.flatMap(name=>index.get(name)||[]).map(p=>[p.id,p])).values()];
    const base={line,number,candidates:[]};
    if(!candidates.length){const header=names.some(n=>['nome','cliente','nome do cliente','segurado','nome do segurado'].includes(n));return {...base,status:header?'header':'unmatched'};}
    const plates=cells.map(c=>c.toUpperCase().replace(/[^A-Z0-9]/g,'')).filter(c=>/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(c));
    const docs=cells.map(c=>c.replace(/\D/g,'')).filter(c=>c.length===11||c.length===14);
    if(plates.length)candidates=candidates.filter(p=>plates.includes((p.vehiclePlate||'').toUpperCase().replace(/[^A-Z0-9]/g,'')));
    if(docs.length)candidates=candidates.filter(p=>docs.includes((p.cpf||'').replace(/\D/g,'')));
    if(!candidates.length)return {...base,status:'unmatched'};
    const pending=candidates.filter(canReceiveCommission);
    if(!pending.length){const status=candidates.some(p=>commissionState(p).key==='legacy')?'legacy':candidates.some(p=>commissionState(p).key==='paid')?'paid':'cancelled';return {...base,candidates,status};}
    if(pending.length!==1 || new Set(candidates.map(clientKey)).size>1)return {...base,candidates:pending,status:'ambiguous'};
    const p=pending[0];const duplicate=seen.has(p.id);seen.add(p.id);
    return {...base,candidates:[p],status:duplicate?'duplicate':'matched',policyId:p.id};
  });
}

// A vigência define a produção e o saldo pendente. O caixa usa cada pagamento.
function productionSummary(list, matches) {
  const contracts = list.filter(p => matches(p.validityStart));
  const commission = contracts.reduce((sum,p) =>
    sum + (p.commissionStatus === 'Cancelado' ? 0 : Number(p.brokerEarning) || 0), 0);
  const pending = contracts.filter(canReceiveCommission).reduce((sum,p) => sum + remainingCommission(p), 0);
  return {contracts, commission:money(commission), pending:money(pending), received:receiptsInPeriod(list,matches)};
}

function goalPercent(current, target) {
  return target > 0 ? Math.round((Number(current) || 0) / target * 100) : 0;
}

function projectMonth(count, commission, elapsed, total) {
  const quantity = elapsed > 0 ? Math.round(count * total / elapsed) : 0;
  return {quantity, earnings:count ? money(commission / count * quantity) : 0};
}

function urgentActions(list, today = localDate()) {
  const actions = [];
  for (const policy of list) {
    const end = policy.validityEnd;
    if (validDate(end) && !['Renovado','Recusado'].includes(policy.renewal?.stage)) {
      // Duas datas ISO sem hora evitam diferenças de fuso e horário de verão.
      const days = (Date.parse(end) - Date.parse(today)) / 86400000;
      if (days >= 0 && days <= 30) {
        actions.push({policy, type:'renewal', date:end, days, window:days <= 7 ? 7 : 30});
      }
    }
    if (canReceiveCommission(policy)) {
      const date = expectedReceiptDate(policy);
      if (validDate(date) && date < today) actions.push({policy, type:'late', date});
    }
  }
  return actions.sort((a,b) => a.date.localeCompare(b.date));
}

// Semanas de calendário (segunda a domingo) recortadas aos dias do mês.
function monthWeeks(year, month) {
  const last = new Date(year, month+1, 0).getDate(), weeks = [];
  let start = 1;
  for (let d = 1; d <= last; d++) {
    if (new Date(year, month, d).getDay() === 0 || d === last) { weeks.push({start, end:d}); start = d+1; }
  }
  return weeks;
}

// Com ano e mês: rótulos com o intervalo real (ex.: "7 a 13").
// Sem mês único (vários meses): cada seguro cai na semana de calendário do próprio mês.
function weeklySales(contracts, year, month) {
  const single = Number.isInteger(year) && Number.isInteger(month);
  const fixed = single ? monthWeeks(year, month) : null;
  const counts = Array(single ? fixed.length : 0).fill(0);
  for (const p of contracts) {
    if (!validDate(p.validityStart)) continue;
    const [y,m,d] = p.validityStart.split('-').map(Number);
    if (single && (y !== year || m-1 !== month)) continue;
    const i = (fixed || monthWeeks(y, m-1)).findIndex(w => d >= w.start && d <= w.end);
    if (i < 0) continue;
    while (counts.length <= i) counts.push(0);
    counts[i]++;
  }
  const labels = single
    ? fixed.map(w => w.start === w.end ? String(w.start) : w.start+' a '+w.end)
    : counts.map((_,i) => (i+1)+'ª semana');
  return {labels, counts};
}

function annualSales(list, year) {
  const current = Array(12).fill(0), previous = Array(12).fill(0);
  for (const p of list) {
    if (!validDate(p.validityStart)) continue;
    const [y,m] = p.validityStart.split('-').map(Number);
    if (y === year) current[m-1]++;
    if (y === year-1) previous[m-1]++;
  }
  return {current, previous, hasPrevious:previous.some(Boolean)};
}

function annualCommission(list, year) {
  const months = Array(12).fill(0);
  for (const p of list) {
    if (!validDate(p.validityStart) || p.commissionStatus === 'Cancelado') continue;
    const [y,m] = p.validityStart.split('-').map(Number);
    if (y === year) months[m-1] += Number(p.brokerEarning) || 0;
  }
  return months.map(money);
}

const MESES_PT = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];

function commissionTrend(list, endYear, endMonth, n=6) {
  const years = new Map();
  return Array.from({length:n}, (_,i) => {
    const date = new Date(endYear, endMonth - n + 1 + i, 1);
    const year = date.getFullYear(), month = date.getMonth();
    if (!years.has(year)) years.set(year, annualCommission(list, year));
    return {label:MESES_PT[month].toLowerCase(), value:years.get(year)[month]};
  });
}

function shiftDay(date, days) {
  const d = new Date(date+'T12:00:00');
  d.setDate(d.getDate()+days);
  return localDate(d);
}

function weekDates(date) {
  const weekday = (new Date(date+'T12:00:00').getDay()+6)%7;
  return Array.from({length:7}, (_,i) => shiftDay(date, i-weekday));
}

// A agenda inclui retornos. O calendário conta somente vencimentos.
function dashboardEvents(list) {
  const events = new Map();
  function add(date, policy, type) {
    if (!validDate(date)) return;
    if (!events.has(date)) events.set(date, []);
    events.get(date).push({policy,type});
  }
  for (const policy of list) {
    if (['Renovado','Recusado'].includes(policy.renewal?.stage)) continue;
    add(policy.validityEnd, policy, 'Renovação');
    add(policy.renewal?.nextAction, policy, 'Retorno');
  }
  return events;
}

function expiryCalendar(events, year, month) {
  const last = new Date(year,month+1,0).getDate();
  return Array.from({length:last}, (_,i) => {
    const date = localDate(new Date(year,month,i+1));
    const count = (events.get(date)||[]).filter(e => e.type==='Renovação').length;
    return {date,count};
  });
}

function quickPolicySearch(list, query) {
  const compact = value => normalizeCommissionName(value).replace(/ /g,'');
  const term = compact(query), matches = [];
  if (term.length < 2) return matches;
  for (const p of list) {
    if ([p.clientName,p.vehiclePlate,p.cpf,p.insurer,p.policyNumber,p.id].some(field => compact(field).includes(term))) {
      matches.push(p);
      if (matches.length === 8) break;
    }
  }
  return matches;
}

function previousMonth(year, month) {
  return month === 0 ? {year:year-1, month:11} : {year, month:month-1};
}

function insurerRanking(contracts) {
  const counts = new Map();
  for (const p of contracts) {
    const name = p.insurer?.trim() || 'Não informada';
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  const sorted = [...counts].sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0],'pt-BR'));
  const rows = sorted.slice(0,8);
  if (sorted.length > 8) rows.push(['Outras', sorted.slice(8).reduce((sum,row) => sum+row[1],0)]);
  return rows;
}

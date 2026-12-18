
/* ═══════════════════════════════════════════════════════════════
   STORAGE — LocalStorage como fallback (funciona sem Supabase)
═══════════════════════════════════════════════════════════════ */
const LS_KEY_POLICIES  = 'cp_policies';
const LS_KEY_EXPENSES  = 'cp_expenses';

function loadLS(key) { return readScoped(key === LS_KEY_POLICIES ? 'policies' : 'expenses', []); }
function saveLS(key,data) { writeScoped(key === LS_KEY_POLICIES ? 'policies' : 'expenses',data); }

/* ═══════════════════════════════════════════════════════════════
   STATE
═══════════════════════════════════════════════════════════════ */
let policies    = [];
let expenses    = [];
let editingId   = null;
let activeTab   = 'dashboard';
let statusFilter= 'Todos';
let modalCb     = null;

/* ═══════════════════════════════════════════════════════════════
   SUPABASE SYNC (opcional — só ativa se configurado)
═══════════════════════════════════════════════════════════════ */

// Converte uma linha do banco (snake_case) para o formato usado no app (camelCase)
function policyFromDB(p) {
  return {
    clientId:p.client_id, receipts:Array.isArray(p.receipts)?p.receipts:[], expectedReceiptDate:p.expected_receipt_date, renewal:p.renewal || {},
    id: p.id, clientName: p.client_name || '', cpf: p.cpf || '', clientContact: p.client_contact || '',
    insurer: p.insurer || '', vehicleModel: p.vehicle_model || '', vehiclePlate: p.vehicle_plate || '',
    validityStart: p.validity_start, validityEnd: p.validity_end, referrer: p.referrer || '',
    premiumAmount: Number(p.premium_amount)||0, commissionRate: Number(p.commission_rate)||0, commissionAmount: Number(p.commission_amount)||0,
    brokerEarning: Number(p.broker_earning)||0, monthlyInstallment: Number(p.monthly_installment)||0,
    paymentMethod: p.payment_method || '', commissionStatus: p.commission_status || 'Pendente', createdAt: Number(p.created_at)||0,
  };
}
// Converte uma policy do app (camelCase) para o formato do banco (snake_case)
function policyToDB(p) {
  return {
    client_id:p.clientId, receipts:p.receipts || [], expected_receipt_date:p.expectedReceiptDate || null, renewal:p.renewal || {},
    client_name: p.clientName, cpf: p.cpf, client_contact: p.clientContact,
    insurer: p.insurer, vehicle_model: p.vehicleModel, vehicle_plate: p.vehiclePlate,
    validity_start: p.validityStart || null, validity_end: p.validityEnd || null, referrer: p.referrer,
    premium_amount: p.premiumAmount, commission_rate: p.commissionRate, commission_amount: p.commissionAmount,
    broker_earning: p.brokerEarning, monthly_installment: p.monthlyInstallment,
    payment_method: p.paymentMethod, commission_status: p.commissionStatus,
  };
}
function expenseFromDB(e) {return {id:e.id,description:e.description||'',category:e.category||'',amount:Number(e.amount)||0,date:e.date,createdAt:Number(e.created_at)||0};}

let _realtimeSubscribed = false;





function subscribeRealtime() {
  if (_realtimeSubscribed) return;
  _realtimeSubscribed = true;
  const sb = window._sb.client;
  // Mantém os dados sincronizados em tempo real entre abas/dispositivos
  sb.channel('policies-changes')
    .on('postgres_changes', { event:'*', schema:'public', table:'policies' }, () => loadFromSupabase())
    .subscribe();
  sb.channel('notes-changes').on('postgres_changes',{event:'*',schema:'public',table:'client_notes'},()=>loadFromSupabase()).subscribe();
  sb.channel('expenses-changes')
    .on('postgres_changes', { event:'*', schema:'public', table:'expenses' }, () => loadFromSupabase())
    .subscribe();
}
function unsubscribeRealtime() {
  if (!_realtimeSubscribed) return;
  _realtimeSubscribed = false;
  window._sb.client.removeAllChannels();
}

/* ═══════════════════════════════════════════════════════════════
   FLUXO DE TELA — AUTENTICAÇÃO x APP
═══════════════════════════════════════════════════════════════ */
function showAuthScreen() {
  document.getElementById('auth-overlay').style.display = 'flex';
  document.getElementById('app-wrap').style.display = 'none';
}
function showApp() {
  document.getElementById('auth-overlay').style.display = 'none';
  document.getElementById('app-wrap').style.display = 'flex';
}

function handleAuthState() {
  const id = window._sbUser?.id;
  if (!id) { unsubscribeRealtime(); clearCommissionSelection(); accountId=null; policies=[]; expenses=[]; localNotes=[]; clientRegistry=[]; pendingOps=[]; preferences={commissionRules:[],brokerName:'Gutierre Seguros'}; editingId=null; clearForm(); _clientNotes=[]; closeClientDetail(); document.querySelectorAll('[role="dialog"]').forEach(el=>el.style.display='none'); document.getElementById('action-center').replaceChildren(); document.getElementById('operations-list').replaceChildren(); showAuthScreen(); return; }
  if (id !== accountId) { unsubscribeRealtime(); hydrateAccount(id); selectedAgendaDay=null; closeQuickSearch(true); }
  showApp(); updateUserCard(); render(); loadFromSupabase();
}

function userDisplayName(user) {
  return user?.user_metadata?.name?.trim() || user?.email?.split('@')[0] || 'Corretor';
}

function updateUserCard() {
  const card = document.getElementById('user-card-name');
  const emailEl = document.getElementById('user-card-email');
  if (!card || !window._sbUser) return;
  card.textContent = userDisplayName(window._sbUser);
  if (emailEl) emailEl.textContent = window._sbUser.email || '';
}

window.addEventListener('sb-ready', handleAuthState);
window.addEventListener('sb-auth-change', handleAuthState);

window.addEventListener('load', () => {
  // Se o módulo Supabase não estiver presente por algum motivo, libera o app direto.
  if (!window._sb) { showAuthScreen(); document.getElementById('auth-sub').textContent='Conexão indisponível. Reconecte para entrar com segurança.'; }
});

/* ═══════════════════════════════════════════════════════════════
   AUTENTICAÇÃO — LOGIN / CADASTRO / LOGOUT
═══════════════════════════════════════════════════════════════ */
let authMode = 'login'; // 'login' ou 'signup'

function toggleAuthMode(e) {
  if (e) e.preventDefault();
  authMode = authMode === 'login' ? 'signup' : 'login';
  document.getElementById('auth-title').textContent = authMode === 'login' ? 'Entrar' : 'Criar conta';
  document.getElementById('auth-sub').textContent = authMode === 'login' ? 'Acesse sua conta para continuar' : 'Cadastre-se para começar a usar';
  document.getElementById('auth-name-group').style.display = authMode === 'signup' ? 'block' : 'none';
  document.getElementById('auth-submit-label').textContent = authMode === 'login' ? 'Entrar' : 'Criar conta';
  document.getElementById('auth-toggle-text').textContent = authMode === 'login' ? 'Não tem conta?' : 'Já tem conta?';
  document.getElementById('auth-toggle-link').textContent = authMode === 'login' ? 'Criar conta' : 'Entrar';
  document.getElementById('auth-error').style.display = 'none';
}

async function handleAuth(e) {
  e.preventDefault();
  const email = document.getElementById('auth-email').value.trim();
  const password = document.getElementById('auth-password').value;
  const name = document.getElementById('auth-name').value.trim();
  const errEl = document.getElementById('auth-error');
  const btn = document.getElementById('auth-submit-btn');
  errEl.style.display = 'none';
  btn.disabled = true;

  if (!window._sb) {
    errEl.textContent = 'Conexão com o servidor não disponível. Tente novamente em alguns instantes.';
    errEl.style.display = 'block';
    btn.disabled = false;
    return;
  }

  const sb = window._sb.client;
  try {
    if (authMode === 'signup') {
      const { data, error } = await sb.auth.signUp({
        email, password, options: { data: { name: name || email.split('@')[0] } }
      });
      if (error) throw error;
      if (data.user && !data.session) {
        errEl.style.color = 'var(--green)';
        errEl.textContent = 'Conta criada! Verifique seu e-mail para confirmar antes de entrar.';
        errEl.style.display = 'block';
        btn.disabled = false;
        return;
      }
    } else {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
    }
  } catch (err) {
    errEl.style.color = 'var(--red)';
    errEl.textContent = traduzErroAuth(err.message);
    errEl.style.display = 'block';
    btn.disabled = false;
  } finally { btn.disabled=false; }
}

function traduzErroAuth(msg) {
  if (/Invalid login credentials/i.test(msg)) return 'E-mail ou senha incorretos.';
  if (/User already registered/i.test(msg)) return 'Já existe uma conta com esse e-mail. Tente entrar.';
  if (/Password should be at least/i.test(msg)) return 'A senha precisa ter pelo menos 6 caracteres.';
  if (/Unable to validate email/i.test(msg)) return 'E-mail inválido.';
  return msg;
}

async function logout() {
  openModal('Você será desconectado do sistema. Deseja continuar?', async () => {
    if (window._sb) await window._sb.client.auth.signOut();
  });
}

/* ═══════════════════════════════════════════════════════════════
   UTILS
═══════════════════════════════════════════════════════════════ */
const fmt = v => new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(v||0);
const fmtDate = d => { if(!/^\d{4}-\d{2}-\d{2}$/.test(d||'')) return '—'; const [y,m,day]=d.split('-'); return day+'/'+m+'/'+y; };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2);

// Reconhece "Recebida" ou "Recebido" (a planilha original tinha gênero misto)
function isPaid(status) {
  return status==='Recebida' || status==='Recebido';
}

function getStatus(endDate) {
  if (!validDate(endDate)) return { label:'Sem data', cls:'pill-red', icon:'⚠', daysLeft:null };
  const today = new Date(); today.setHours(0,0,0,0);
  const diff = (Date.parse(endDate) - Date.parse(localDate(today))) / 86400000;
  if (diff < 0)   return { label:'Vencido',  cls:'pill-red',    daysLeft:diff };
  if (diff <= 30) return { label:'A Vencer', cls:'pill-orange', daysLeft:diff };
  return              { label:'Ativo',     cls:'pill-green',  daysLeft:diff };
}

function pillHTML(status) {
  const icons = {
    'Vencido':  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/></svg>',
    'A Vencer': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',
    'Ativo':    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 11-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
  };
  return `<span class="pill ${status.cls}">${icons[status.label]||''} ${status.label}</span>`;
}

/* ═══════════════════════════════════════════════════════════════
   NAVIGATION
═══════════════════════════════════════════════════════════════ */
function navigate(tab) {
  if (tab==='dashboard') selectedAgendaDay = null;
  closeQuickSearch(true);
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  const page = document.getElementById('page-'+tab);
  if (page) { page.classList.add('active'); page.style.animation='none'; page.offsetHeight; page.style.animation=''; }
  const btn = document.querySelector(`[data-tab="${tab}"]`);
  if (btn) btn.classList.add('active');
  activeTab = tab;
  // Close sidebar on mobile
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('hamburger').setAttribute('aria-expanded','false');
  document.getElementById('mobile-overlay').classList.remove('show');
  render();
}

function toggleSidebar() {
  document.getElementById('sidebar').classList.toggle('open');
  document.getElementById('mobile-overlay').classList.toggle('show');
  document.getElementById('hamburger').setAttribute('aria-expanded',String(document.getElementById('sidebar').classList.contains('open')));
}

/* ═══════════════════════════════════════════════════════════════
   NOTIFICATION
═══════════════════════════════════════════════════════════════ */
let notifTimer;
function showNotif(msg,type='success') {
  const el=document.getElementById('notif');el.textContent=msg;el.setAttribute('role',type==='error'?'alert':'status');el.style.display='flex';
  clearTimeout(window._noticeTimeout);window._noticeTimeout=setTimeout(()=>el.style.display='none',6000);
}

/* ═══════════════════════════════════════════════════════════════
   MODAL
═══════════════════════════════════════════════════════════════ */
function openModal(msg,cb) {
  modalCb=cb;document.getElementById('modal-msg').textContent=msg;const btn=document.getElementById('modal-confirm-btn');btn.textContent='Confirmar';btn.disabled=false;
  btn.onclick=async()=>{btn.disabled=true;try{await cb();closeModal();}catch(error){showNotif('Não foi possível concluir: '+error.message,'error');}finally{btn.disabled=false;}};
  showDialog('modal');
}
function closeModal() { hideDialog('modal'); modalCb=null; }

/* ── Comissão fixa por seguradora (preenche "Seu Ganho" automaticamente) ── */


function autoEndDate() {
  const value=document.getElementById('f-validityStart').value;if(!validDate(value))return;
  const [year,month,day]=value.split('-').map(Number);
  const lastDay=new Date(year+1,month,0).getDate();
  document.getElementById('f-validityEnd').value=localDate(new Date(year+1,month-1,Math.min(day,lastDay)));
  document.getElementById('f-expectedReceiptDate').value=localDate(firstBusinessDayOfNextMonth(year,month-1));
}
function applyFixedCommission() {
  const raw=document.getElementById('f-insurer').value.trim().toLowerCase();
  const found=(preferences.commissionRules||[]).find(r=>r.insurer.trim().toLowerCase()===raw);
  if(found)document.getElementById('f-brokerEarning').value=money(found.amount).toFixed(2);else calcCommission();
}

function calcCommission() {
  const insurer=document.getElementById('f-insurer').value.trim().toLowerCase();
  const fixed=(preferences.commissionRules||[]).find(r=>r.insurer.trim().toLowerCase()===insurer);
  if(fixed){document.getElementById('f-brokerEarning').value=money(fixed.amount).toFixed(2);document.getElementById('commission-hint').style.display='none';return;}
  const premium = parseFloat(document.getElementById('f-premiumAmount').value) || 0;
  const rate    = parseFloat(document.getElementById('f-commissionRate').value) || 0;
  const hint    = document.getElementById('commission-hint');
  if (premium > 0 && rate > 0) {
    const val = (premium * rate) / 100;
    document.getElementById('f-brokerEarning').value = val.toFixed(2);
    document.getElementById('commission-hint-val').textContent = fmt(val);
    hint.style.display = 'flex';
  } else {
    hint.style.display = 'none';
  }
}

function clearForm() {
  const expected=document.getElementById('f-expectedReceiptDate');if(expected)expected.value='';
  ['clientName','cpf','clientContact','insurer','vehicleModel','vehiclePlate',
   'validityStart','validityEnd','referrer','premiumAmount','commissionRate',
   'brokerEarning','monthlyInstallment'].forEach(f => document.getElementById('f-'+f).value='');
  document.getElementById('f-paymentMethod').value='';
  document.getElementById('f-commissionStatus').value='Pendente';
  document.getElementById('commission-hint').style.display='none';
}

function populateForm(p) {
  document.getElementById('f-expectedReceiptDate').value=expectedReceiptDate(p);
  const fields = ['clientName','cpf','clientContact','insurer','vehicleModel','vehiclePlate',
    'validityStart','validityEnd','referrer','premiumAmount','commissionRate',
    'brokerEarning','monthlyInstallment','paymentMethod','commissionStatus'];
  fields.forEach(f => { const el = document.getElementById('f-'+f); if(el) el.value = p[f]||''; });
}

function setEditMode(isEdit) {
  const set = (id, prop, value) => { const el = document.getElementById(id); if (el) el[prop] = value; };
  set('form-title', 'textContent', isEdit ? 'Editar Seguro' : 'Novo Seguro');
  set('form-sub',   'textContent', isEdit ? 'Atualize os dados do seguro' : 'Preencha os dados para cadastrar');
  const btnCancelEdit = document.getElementById('btn-cancel-edit');
  if (btnCancelEdit) btnCancelEdit.style.display = isEdit ? 'flex' : 'none';
  const btnCancel2 = document.getElementById('btn-cancel2');
  if (btnCancel2) btnCancel2.style.display = isEdit ? 'flex' : 'none';
  set('btn-submit-label', 'textContent', isEdit ? 'Guardar Alterações' : 'Cadastrar Seguro');
  const navNewSpan = document.querySelector('#nav-new span');
  if (navNewSpan) navNewSpan.textContent = isEdit ? 'Editar Seguro' : 'Novo Seguro';
}

function cancelEdit() { editingId=null; clearForm(); setEditMode(false); navigate('list'); }

/* ═══════════════════════════════════════════════════════════════
   CRUD — POLICIES
═══════════════════════════════════════════════════════════════ */
async function handleSubmit(e) {
  e.preventDefault();
  const get = id => document.getElementById('f-'+id).value;
  const premium = parseFloat(get('premiumAmount'))||0;
  const rate    = parseFloat(get('commissionRate'))||0;
  const p = {
    clientName: get('clientName'), cpf: get('cpf'), clientContact: get('clientContact'),
    insurer: get('insurer'), vehicleModel: get('vehicleModel'), vehiclePlate: get('vehiclePlate').trim().toUpperCase(),
    validityStart: get('validityStart'), validityEnd: get('validityEnd'), referrer: get('referrer'),
    premiumAmount: premium, commissionRate: rate,
    commissionAmount: (premium*rate)/100,
    brokerEarning: parseFloat(get('brokerEarning'))||0,
    monthlyInstallment: parseFloat(get('monthlyInstallment'))||0,
    paymentMethod: get('paymentMethod'), commissionStatus: get('commissionStatus'),
  };


  const old = policies.find(row=>row.id===editingId);
  p.id = old?.id || crypto.randomUUID(); p.createdAt = old?.createdAt || Date.now();
  p.clientName=p.clientName.trim(); p.cpf=p.cpf.replace(/\D/g,''); p.clientContact=p.clientContact.replace(/\D/g,'');
  p.vehiclePlate=p.vehiclePlate.replace(/[^A-Z0-9]/g,''); p.insurer=p.insurer.trim();
  if (!p.clientName || !validDocument(p.cpf)) {showNotif('Confira o nome e o CPF/CNPJ informado.','error');return;}
  if (!/^(?:55)?\d{10,11}$/.test(p.clientContact)) {showNotif('Informe um telefone com DDD válido.','error');return;}
  if (!p.vehiclePlate) {showNotif('Informe a placa ou o número do chassi do veículo.','error');return;}
  if (!validDate(p.validityStart) || !validDate(p.validityEnd) || p.validityEnd <= p.validityStart) {showNotif('O fim da vigência deve ser posterior ao início.','error');return;}
  if (![premium,rate,p.brokerEarning,p.monthlyInstallment].every(v=>Number.isFinite(v)&&v>=0) || premium===0 || rate>100) {showNotif('Confira os valores e a comissão entre 0 e 100%.','error');return;}
  const duplicate=policies.find(row=>row.id!==p.id && row.vehiclePlate.replace(/[^A-Z0-9]/g,'')===p.vehiclePlate && row.validityStart===p.validityStart);
  if(duplicate){showNotif('Já existe uma apólice para essa placa e início de vigência.','error');return;}
  p.brokerEarning=money(p.brokerEarning);p.commissionAmount=money(p.commissionAmount);p.premiumAmount=money(p.premiumAmount);p.monthlyInstallment=money(p.monthlyInstallment);
  p.clientId=old?.clientId || (p.cpf ? 'doc:'+p.cpf : crypto.randomUUID());
  p.receipts=old?.receipts || []; p.renewal=old?.renewal || {};
  p.expectedReceiptDate=document.getElementById('f-expectedReceiptDate').value || expectedReceiptDate(p);
  if(p.expectedReceiptDate&&!validDate(p.expectedReceiptDate)){showNotif('Confira a data prevista.','error');return;}
  if(isPaid(p.commissionStatus) && receiptTotal(p)<p.brokerEarning) {
    showNotif('Registre o recebimento em Financeiro. O cadastro permanece pendente.','error'); p.commissionStatus='Pendente';
  }
  if(p.receipts.length && p.brokerEarning<receiptTotal(p)){showNotif('O ganho não pode ser menor que os recebimentos já registrados.','error');return;}
  const submitOwner=accountId; const btn=e.submitter; if(btn)btn.disabled=true;
  try { if(await commitOperation('policies','upsert',p) && accountId===submitOwner) {registryForPolicy(p);writeScoped('clients',clientRegistry);editingId=null;clearForm();setEditMode(false);navigate('list');} }
  finally {if(btn)btn.disabled=false;}
}

function editPolicy(id) {
  const p = policies.find(x=>x.id===id);
  if (!p) return;
  editingId = id;
  populateForm(p);
  setEditMode(true);
  navigate('new');
}

function deletePolicy(id) {
  openModal('Excluir esta apólice? Exporte um backup antes se precisar recuperar o registro.',()=>commitOperation('policies','delete',{id}));
}

/* ── AUTO-RECEBIMENTO DE COMISSÕES ──────────────────────────────
   Toda comissão "Pendente" é marcada automaticamente como
   "Recebida" quando chega o 1º dia útil do mês seguinte à
   vigência da apólice (pagamento das seguradoras).            */
function firstBusinessDayOfNextMonth(year, month) {
  let d = new Date(year, month + 1, 1);
  while (d.getDay() === 0 || d.getDay() === 6 || isHoliday(d)) d.setDate(d.getDate() + 1);
  d.setHours(0,0,0,0);
  return d;
}

function autoReceiveCommissions() { return false; }

async function markAsPaid(id) { openReceiptDialog(id); }

/* ═══════════════════════════════════════════════════════════════
   CRUD — EXPENSES
═══════════════════════════════════════════════════════════════ */
async function addExpense(e) {
  e.preventDefault();
  const description=document.getElementById('exp-desc').value.trim();
  const amount=money(document.getElementById('exp-amount').value);
  const date=document.getElementById('exp-date').value;
  if(!description || !Number.isFinite(amount) || amount<=0 || !date){showNotif('Informe descrição, data e valor positivo.','error');return;}
  const btn=e.submitter;if(btn)btn.disabled=true;
  try {if(await commitOperation('expenses','upsert',{id:crypto.randomUUID(),description,category:document.getElementById('exp-category').value,amount,date,createdAt:Date.now()})){document.getElementById('exp-desc').value='';document.getElementById('exp-amount').value='';}}
  finally {if(btn)btn.disabled=false;}
}

function deleteExpense(id) {openModal('Excluir esta despesa?',()=>commitOperation('expenses','delete',{id}));}

/* ═══════════════════════════════════════════════════════════════
   EXPORT CSV
═══════════════════════════════════════════════════════════════ */
function exportCSV() {
  const headers=['Cliente','CPF/CNPJ','Contato','Seguradora','Veículo','Placa','Início','Fim','Prêmio','% Comissão','Ganho','Parcela','Pagamento','Status'];
  const rows=getFiltered().map(p=>[p.clientName,p.cpf,p.clientContact,p.insurer,p.vehicleModel,p.vehiclePlate,p.validityStart,p.validityEnd,p.premiumAmount,p.commissionRate,p.brokerEarning,p.monthlyInstallment,p.paymentMethod,p.commissionStatus]);
  const cell=value=>{let s=String(value??'');if(/^[\s]*[=+@-]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
  downloadFile('apolices_'+localDate()+'.csv','\uFEFF'+[headers,...rows].map(r=>r.map(cell).join(';')).join('\r\n'),'text/csv;charset=utf-8');
}

/* ═══════════════════════════════════════════════════════════════
   FILTER / SEARCH
═══════════════════════════════════════════════════════════════ */
function getFiltered() {
  const q = (document.getElementById('search-input')?.value||'').toLowerCase();
  return policies.filter(p => {
    const matchQ = !q ||
      (p.clientName||'').toLowerCase().includes(q) ||
      (p.cpf||'').includes(q) ||
      (p.vehiclePlate||'').toLowerCase().includes(q) ||
      (p.insurer||'').toLowerCase().includes(q);
    const matchF = statusFilter==='Todos' || getStatus(p.validityEnd).label===statusFilter;
    return matchQ && matchF;
  });
}

function setFilter(f) {
  statusFilter = f;
  document.querySelectorAll('.filter-chip').forEach(el => {
    const map = { Todos:'f-all', Ativo:'f-green', 'A Vencer':'f-orange', Vencido:'f-red' };
    el.className = 'filter-chip' + (el.dataset.filter===f ? ' '+map[f] : '');
  });
  renderList();
}

function clearSearch() {
  document.getElementById('search-input').value='';
  document.getElementById('search-clear').style.display='none';
  renderList();
}

/* ═══════════════════════════════════════════════════════════════
   RENDER
═══════════════════════════════════════════════════════════════ */
function render() {
  migrateClientRegistry();
  if (activeTab==='actions') renderActionCenter();
  if (activeTab==='cashflow') renderOperationsPanel();
  renderBadge();
  if (activeTab==='dashboard') renderDashboard();
  if (activeTab==='list')      renderList();
  if (activeTab==='clients')   renderClients();
  if (activeTab==='cashflow')  renderCashflow();
}

function renderBadge() {
  document.getElementById('badge-list').textContent = policies.length;
  const uniqueClients = new Set(policies.map(p=>(p.clientName||'').trim().toUpperCase()).filter(Boolean));
  document.getElementById('badge-clients').textContent = uniqueClients.size;
}

/* ── DASHBOARD ── */
let _charts = {}; // guarda instâncias do Chart.js para destruir antes de recriar

function destroyChart(id) {
  if (_charts[id]) { _charts[id].destroy(); delete _charts[id]; }
}


function parseValidityStart(p) {
  if (!validDate(p.validityStart)) return null;
  const [y,m,d] = p.validityStart.split('-').map(Number);
  return new Date(y, m-1, d);
}

/* ── FERIADOS NACIONAIS (Brasil) ────────────────────────────────
   Fixos + móveis (Carnaval, Sexta-feira Santa e Corpus Christi,
   calculados a partir da Páscoa — algoritmo de Meeus).         */
function easterDate(y) {
  const a=y%19, b=Math.floor(y/100), c=y%100, d=Math.floor(b/4), e=b%4,
        f=Math.floor((b+8)/25), g=Math.floor((b-f+1)/3),
        h=(19*a+b-d-g+15)%30, i=Math.floor(c/4), k=c%4,
        l=(32+2*e+2*i-h-k)%7, m=Math.floor((a+11*h+22*l)/451),
        month=Math.floor((h+l-7*m+114)/31), day=((h+l-7*m+114)%31)+1;
  return new Date(y, month-1, day);
}
const _holidayCache = Object.create(null);

/* Feriados regionais (edite aqui se necessário): [mês, dia] — mês 1–12 */
const FERIADOS_REGIONAIS = [
  [7, 2],   // Independência da Bahia (estadual)
  [6, 13],  // Santo Antônio — padroeiro de Jequié (municipal)
  [6, 24],  // São João (municipal)
  [8, 20],  // Dia do Evangélico — Jequié, Lei 2053/2018 (municipal)
  [10, 25], // Aniversário de Jequié (municipal)
];

function isHoliday(date) {
  const y = date.getFullYear();
  if (!_holidayCache[y]) {
    const easter = easterDate(y);
    const off = n => { const d = new Date(easter); d.setDate(d.getDate()+n); return d; };
    const list = [
      new Date(y,0,1),    // Confraternização Universal
      off(-48), off(-47), // Carnaval (segunda e terça)
      off(-2),            // Sexta-feira Santa
      new Date(y,3,21),   // Tiradentes
      new Date(y,4,1),    // Dia do Trabalho
      off(60),            // Corpus Christi
      new Date(y,8,7),    // Independência
      new Date(y,9,12),   // N. Sra. Aparecida
      new Date(y,10,2),   // Finados
      new Date(y,10,15),  // Proclamação da República
      new Date(y,10,20),  // Consciência Negra
      new Date(y,11,25),  // Natal
      ...FERIADOS_REGIONAIS.map(([m,d]) => new Date(y, m-1, d)),
    ];
    _holidayCache[y] = new Set(list.map(d => `${d.getMonth()}-${d.getDate()}`));
  }
  return _holidayCache[y].has(`${date.getMonth()}-${date.getDate()}`);
}

function countWorkdays(start, end) {
  // Seg–sex = 1 dia útil · Sábado = 0,5 · Domingo e feriados = 0
  let wd=0; const d=new Date(start);
  while(d<=end){
    if (!isHoliday(d)) {
      if (d.getDay()===6) wd += 0.5;
      else if (d.getDay()!==0) wd++;
    }
    d.setDate(d.getDate()+1);
  }
  return wd;
}
const fmtWd = v => Number.isInteger(v) ? String(v) : String(v).replace('.', ',');

/* ── METAS MENSAIS ── */
const LS_GOALS = 'corretor_goals';

function loadGoals() {
  try { return JSON.parse(localStorage.getItem(storageKey(LS_GOALS))) || { qty: 0, val: 0 }; } catch { return { qty:0, val:0 }; }
}
function saveGoals() {
  const qty = parseInt(document.getElementById('goal-qty-input').value)||0;
  const val = parseFloat(document.getElementById('goal-val-input').value)||0;
  localStorage.setItem(storageKey(LS_GOALS), JSON.stringify({qty, val}));
  toggleGoalEdit();
  renderDashboard();
  showNotif('Metas salvas!');
}
function toggleGoalEdit() {
  const form = document.getElementById('goal-edit-form');
  const isOpen = form.style.display !== 'none';
  form.style.display = isOpen ? 'none' : 'block';
  if (!isOpen) {
    const goals = loadGoals();
    document.getElementById('goal-qty-input').value = goals.qty || '';
    document.getElementById('goal-val-input').value = goals.val || '';
  }
}
function cancelGoalEdit() {
  document.getElementById('goal-edit-form').style.display = 'none';
}

const KPI_ICONS = {
  policy:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z"/><polyline points="9 12 11 14 15 10"/></svg>',
  coin:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M15 9.5c-.5-1-1.6-1.5-3-1.5-1.7 0-3 .8-3 2s1.3 1.7 3 2 3 .8 3 2-1.3 2-3 2c-1.4 0-2.5-.5-3-1.5M12 6v2M12 16v2"/></svg>',
  check:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.1V12a10 10 0 11-5.9-9.1"/><polyline points="22 4 12 14 9 11"/></svg>',
  clock:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></svg>'
};

/* Variação contra o mês anterior; neutra quando não há base de comparação. */
function kpiDelta(now, old, isMoney, label) {
  if (old === null || old === undefined || !label) return '<div class="kpi-delta"></div>';
  const diff = isMoney ? money(now - old) : now - old;
  if (!diff) return '<div class="kpi-delta">igual a '+label+'</div>';
  const text = isMoney ? fmt(Math.abs(diff)) : Math.abs(diff);
  return '<div class="kpi-delta '+(diff > 0 ? 'up' : 'down')+'">'+(diff > 0 ? '▲ ' : '▼ ')+text+' vs '+label+'</div>';
}

/* Medidor semicircular em SVG; pct acima de 100 enche o arco e mostra o valor real. */
function gaugeSVG(pct, caption, tone = 'accent') {
  const value = Math.max(0, Math.min(100, Number(pct) || 0));
  return '<div class="dash-gauge" role="img" aria-label="'+escapeHTML(caption)+': '+pct+'%">'+
    '<svg viewBox="0 0 100 56"><path class="gauge-track" d="M8 50 A42 42 0 0 1 92 50" pathLength="100"/>'+
    '<path class="gauge-value gauge-'+tone+'" d="M8 50 A42 42 0 0 1 92 50" pathLength="100" stroke-dasharray="'+value+' 100"/></svg>'+
    '<div class="gauge-text"><strong class="syne">'+pct+'%</strong><span>'+escapeHTML(caption)+'</span></div></div>';
}

function renderGoals(count, commission) {
  const {qty, val} = loadGoals();
  const hasGoal = qty > 0 || val > 0;
  document.getElementById('dash-goals-block').classList.toggle('no-goals', !hasGoal);
  document.getElementById('btn-goal-edit').textContent = hasGoal ? 'Editar metas' : 'definir meta';
  const bar = (current, target, label) => target > 0
    ? '<label><span class="goal-line"><span>'+escapeHTML(label)+'</span><strong class="goal-pct">'+goalPercent(current,target)+'% da meta</strong></span>'+
      '<progress max="100" value="'+Math.min(100,current/target*100)+'"></progress></label>' : '';
  document.getElementById('dash-goals-gauge').innerHTML = !hasGoal ? '<p class="renewal-empty">Sem meta para este mês</p>'
    : qty > 0 ? gaugeSVG(goalPercent(count,qty), 'da meta de seguros') : gaugeSVG(goalPercent(commission,val), 'da meta de comissão');
  document.getElementById('dash-goals-bars').innerHTML =
    bar(count, qty, count+' de '+qty+' seguros') +
    bar(commission, val, fmt(commission)+' de '+fmt(val)+' em comissão');
}

/* ── TAXA DE RENOVAÇÃO ── */
function calcRenewalRate(windowMonths = 12) {
  /* Mede a retenção RECENTE da carteira:
     — Elegível: cliente com apólice vencida nos últimos {windowMonths} meses
       cuja janela de decisão (45 dias) já fechou.
     — Renovado: nova apólice iniciando entre -15 e +45 dias do vencimento,
       ou confirmação registrada no acompanhamento.
     — Vencimentos há menos de 45 dias ficam como "em prazo" (não penalizam).
     — Também calcula a janela anterior para tendência.                    */

  const GRACE = 45;
  const today = new Date(); today.setHours(0,0,0,0);
  const decisionCutoff = new Date(today); decisionCutoff.setDate(decisionCutoff.getDate() - GRACE);
  const windowStart = new Date(today); windowStart.setMonth(windowStart.getMonth() - windowMonths);
  const prevWindowStart = new Date(windowStart); prevWindowStart.setMonth(prevWindowStart.getMonth() - windowMonths);

  // Agrupa apólices por cliente
  const groups = Object.create(null);
  policies.forEach(p => {
    const key = clientKey(p);
    if (!key) return;
    if (!groups[key]) groups[key] = [];
    groups[key].push(p);
  });

  const clientRenewedAfter = (sorted, refEnd, refPolicy) => {
    if (['Renovado','Recusado'].includes(refPolicy.renewal?.stage)) return {renewed:refPolicy.renewal.stage==='Renovado',auto:false};
    const renewed = sorted.some(p => {
      if (!p.validityStart || p.id===refPolicy.id || (refPolicy.vehiclePlate && p.vehiclePlate!==refPolicy.vehiclePlate)) return false;
      const diff = (Date.parse(p.validityStart) - Date.parse(localDate(refEnd))) / 86400000;
      return diff >= -15 && diff <= GRACE;
    });
    return { renewed, auto:false };
  };

  const evalWindow = (wStart, wEnd, collectLists) => {
    let eligible = 0, renewedCount = 0;
    const renewedClients = [], notRenewedClients = [];
    Object.values(groups).forEach(clientPolicies => {
      const sorted = clientPolicies
        .filter(p=>p.validityStart && p.validityEnd)
        .sort((a,b)=>new Date(a.validityStart)-new Date(b.validityStart));
      if (!sorted.length) return;

      // Vencimentos dentro da janela (decisão já fechada)
      const exps = sorted.filter(p => {
        const end = new Date(p.validityEnd+'T00:00:00');
        return end >= wStart && end <= wEnd;
      });
      if (!exps.length) return;

      eligible++;
      const ref = exps[exps.length-1];
      const refEnd = new Date(ref.validityEnd+'T00:00:00');
      const { renewed, auto } = clientRenewedAfter(sorted, refEnd, ref);

      if (collectLists) {
        const latest = sorted[sorted.length-1];
        const client = { id:clientKey(clientPolicies[0]), name: clientPolicies[0].clientName, policies: sorted.length, insurer: latest.insurer, lastEnd: latest.validityEnd };
        if (renewed) renewedClients.push({...client, autoRenewed: auto});
        else notRenewedClients.push(client);
      }
      if (renewed) renewedCount++;
    });
    return { eligible, renewedCount, renewedClients, notRenewedClients };
  };

  // Janela atual: últimos 12 meses, excluindo os 45 dias de graça
  const cur  = evalWindow(windowStart, decisionCutoff, true);
  // Janela anterior: os 12 meses antes disso (para tendência)
  const prev = evalWindow(prevWindowStart, windowStart, false);

  // Clientes com vencimento recente ainda dentro do prazo de decisão
  let pendingDecision = 0;
  Object.values(groups).forEach(clientPolicies => {
    const sorted = clientPolicies.filter(p=>p.validityStart && p.validityEnd);
    const hasRecent = sorted.some(p => {
      const end = new Date(p.validityEnd+'T00:00:00');
      return end > decisionCutoff && end < today;
    });
    if (hasRecent) pendingDecision++;
  });

  const rate = cur.eligible > 0 ? Math.round((cur.renewedCount/cur.eligible)*100) : 0;
  const prevRate = prev.eligible > 0 ? Math.round((prev.renewedCount/prev.eligible)*100) : null;

  return {
    rate, prevRate, windowMonths, pendingDecision,
    totalRenewed: cur.renewedCount,
    totalWithExpired: cur.eligible,
    renewedClients: cur.renewedClients,
    notRenewedClients: cur.notRenewedClients,
  };
}

/* ── Plugin de quantidade em cima das barras (reutilizável) ── */
const datalabelsPlugin = {
  id: 'datalabels',
  afterDatasetsDraw(chart) {
    const ctx2 = chart.ctx;
    chart.data.datasets.forEach((dataset, i) => {
      const meta = chart.getDatasetMeta(i);
      if (meta.hidden || meta.type !== 'bar') return;
      meta.data.forEach((bar, j) => {
        const val = dataset.data[j];
        if (!val) return;
        ctx2.save();
        const horizontal = chart.options.indexAxis === 'y';
        ctx2.fillStyle = themeColor('label');
        ctx2.font = 'bold '+(chart.options.labelSize || 9.5)+'px Inter, sans-serif';
        ctx2.textAlign = horizontal ? 'left' : 'center';
        ctx2.textBaseline = horizontal ? 'middle' : 'bottom';
        if (horizontal) ctx2.fillText(val, bar.x + 6, bar.y);
        else ctx2.fillText(val, bar.x, bar.y - 3);
        ctx2.restore();
      });
    });
  }
};

/* ── Filtro de mês/ano com checkboxes ── */
// selectedMonths: array de 0-11, vazio = todos
// selectedYears: array de anos, vazio = todos
let selectedMonths = [new Date().getMonth()];
let selectedYears  = [new Date().getFullYear()];
// Mantém compatibilidade com código legado
let dashboardMonth = selectedMonths[0];
let dashboardYear  = selectedYears[0];

function toggleFilterPanel() {
  const panel = document.getElementById('filter-panel');
  if (panel.style.display === 'none') {
    openFilterPanel();
  } else {
    panel.style.display = 'none';
  }
}

function openFilterPanel() {
  const panel = document.getElementById('filter-panel');
  const {minY, maxY} = getDashboardYearRange();

  // Anos
  const yearsEl = document.getElementById('filter-years');
  if (yearsEl) {
    let html = `<label style="display:flex;align-items:center;gap:7px;font-size:12.5px;cursor:pointer;color:var(--muted2)">
      <input type="checkbox" id="fy-all" onchange="toggleAllYears(this.checked)"
        style="width:14px;height:14px;accent-color:var(--accent2);cursor:pointer"
        ${selectedYears.length===0?'checked':''}> Todos
    </label>`;
    for (let y=maxY; y>=minY; y--) {
      html += `<label style="display:flex;align-items:center;gap:7px;font-size:12.5px;cursor:pointer">
        <input type="checkbox" class="fy-cb" value="${y}" onchange="onYearCbChange()"
          style="width:14px;height:14px;accent-color:var(--accent2);cursor:pointer"
          ${selectedYears.includes(y)?'checked':''}> ${y}
      </label>`;
    }
    yearsEl.innerHTML = html;
  }

  // Meses
  const monthsEl = document.getElementById('filter-months');
  if (monthsEl) {
    let html = `<label style="display:flex;align-items:center;gap:7px;font-size:12.5px;cursor:pointer;color:var(--muted2);grid-column:1/-1">
      <input type="checkbox" id="fm-all" onchange="toggleAllMonths(this.checked)"
        style="width:14px;height:14px;accent-color:var(--accent2);cursor:pointer"
        ${selectedMonths.length===0?'checked':''}> Todos
    </label>`;
    MESES_PT.forEach((m, i) => {
      html += `<label style="display:flex;align-items:center;gap:7px;font-size:12.5px;cursor:pointer">
        <input type="checkbox" class="fm-cb" value="${i}" onchange="onMonthCbChange()"
          style="width:14px;height:14px;accent-color:var(--accent2);cursor:pointer"
          ${selectedMonths.includes(i)?'checked':''}> ${m}
      </label>`;
    });
    monthsEl.innerHTML = html;
  }

  panel.style.display = 'block';

  // Fecha ao clicar fora
  setTimeout(()=>{
    document.addEventListener('click', closePanelOutside, {once:true});
  }, 10);
}

function closePanelOutside(e) {
  const panel = document.getElementById('filter-panel');
  const btn = document.getElementById('btn-filter-period');
  if (panel && !panel.contains(e.target) && btn && !btn.contains(e.target)) {
    panel.style.display = 'none';
  } else if (panel && panel.style.display !== 'none') {
    document.addEventListener('click', closePanelOutside, {once:true});
  }
}

function toggleAllYears(checked) {
  document.querySelectorAll('.fy-cb').forEach(cb => cb.checked = false);
  if (checked) selectedYears = [];
}
function toggleAllMonths(checked) {
  document.querySelectorAll('.fm-cb').forEach(cb => cb.checked = false);
  if (checked) selectedMonths = [];
}
function onYearCbChange() {
  document.getElementById('fy-all').checked = false;
}
function onMonthCbChange() {
  document.getElementById('fm-all').checked = false;
}

function selectAllPeriod() {
  selectedYears = []; selectedMonths = [];
  applyFilterPanel();
}

function applyFilterPanel() {
  // Lê checkboxes de anos
  const allYearsCb = document.getElementById('fy-all');
  if (allYearsCb && allYearsCb.checked) {
    selectedYears = [];
  } else {
    selectedYears = [...document.querySelectorAll('.fy-cb:checked')].map(cb=>parseInt(cb.value));
    if (!selectedYears.length) selectedYears = [new Date().getFullYear()];
  }

  // Lê checkboxes de meses
  const allMonthsCb = document.getElementById('fm-all');
  if (allMonthsCb && allMonthsCb.checked) {
    selectedMonths = [];
  } else {
    selectedMonths = [...document.querySelectorAll('.fm-cb:checked')].map(cb=>parseInt(cb.value));
    if (!selectedMonths.length) selectedMonths = [new Date().getMonth()];
  }

  // Atualiza compatibilidade legada
  dashboardMonth = selectedMonths.length === 1 ? selectedMonths[0] : -1;
  dashboardYear  = selectedYears.length  === 1 ? selectedYears[0]  : 0;

  // Atualiza label do botão
  updateFilterLabel();
  document.getElementById('filter-panel').style.display = 'none';
  renderDashboard();
}

function updateFilterLabel() {
  const el = document.getElementById('filter-period-label');
  if (!el) return;
  if (!selectedYears.length && !selectedMonths.length) { el.textContent = 'Todo o período'; return; }
  if (!selectedYears.length) { el.textContent = selectedMonths.map(m=>MESES_PT[m]).join(', ') + ' (todos os anos)'; return; }
  if (!selectedMonths.length) { el.textContent = selectedYears.join(', '); return; }
  if (selectedMonths.length === 1 && selectedYears.length === 1) {
    el.textContent = `${MESES_PT[selectedMonths[0]]}/${selectedYears[0]}`; return;
  }
  const mLabel = selectedMonths.length <= 3 ? selectedMonths.map(m=>MESES_PT[m]).join(', ') : `${selectedMonths.length} meses`;
  const yLabel = selectedYears.length <= 2 ? selectedYears.join(', ') : `${selectedYears.length} anos`;
  el.textContent = `${mLabel} · ${yLabel}`;
}

function resetDashboardMonth() {
  selectedAgendaDay = null;
  const today = new Date();
  selectedMonths = [today.getMonth()];
  selectedYears  = [today.getFullYear()];
  dashboardMonth = selectedMonths[0];
  dashboardYear  = selectedYears[0];
  updateFilterLabel();
  renderDashboard();
}

function getDashboardYearRange() {
  const years=[new Date().getFullYear(),...policies.map(p=>Number(p.validityStart?.slice(0,4))),...expenses.map(e=>Number(e.date?.slice(0,4)))].filter(y=>Number.isInteger(y)&&y>1900&&y<10000);
  return {minY:Math.min(...years),maxY:Math.max(...years)};
}
function renderRenewalRate() {
  const renewal = calcRenewalRate();
  const renewalCardEl = document.getElementById('dash-renewal-card');
  const head = '<div class="dash-heading"><h3 class="syne">Taxa de renovação</h3>'+
    '<button class="dash-link" onclick="navigate(\'clients\');showRenewalTab()">ver detalhes</button></div>';
  if (!renewal.totalWithExpired) {
    renewalCardEl.innerHTML = '<div class="perf-card renewal-card dash-panel">'+head+
      '<p class="renewal-empty">Sem vencimentos no período</p></div>';
    return;
  }
  const churn = renewal.totalWithExpired - renewal.totalRenewed;
  const trend = renewal.prevRate !== null ? renewal.rate - renewal.prevRate : null;
  const plural = (n, one, many) => n+' '+(n === 1 ? one : many);
  const tone = renewal.rate >= 70 ? 'green' : renewal.rate >= 40 ? 'orange' : 'red';
  renewalCardEl.innerHTML = `
    <div class="perf-card renewal-card dash-panel">
      ${head}
      ${gaugeSVG(renewal.rate, 'renovaram', tone)}
      <div class="renewal-legend">
        <span><i class="ok"></i>${plural(renewal.totalRenewed,'renovou','renovaram')}</span>
        <span><i class="lost"></i>${plural(churn,'não renovou','não renovaram')}</span>
        ${renewal.pendingDecision ? `<span><i></i>${plural(renewal.pendingDecision,'em prazo','em prazo')}</span>` : ''}
      </div>
      <p class="renewal-sub">Últimos ${renewal.windowMonths} meses${trend!==null && trend!==0 ? ` · ${trend>0?'+':''}${trend} pts vs ano anterior` : ''}</p>
    </div>`;
}

function renderDashboardCharts(contracts, year, weekYear, weekMonth) {
  const weekly = weeklySales(contracts, weekYear, weekMonth);
  const annual = annualSales(policies, year);
  const commission = annualCommission(policies, year);
  const ranking = insurerRanking(contracts);
  const title = 'Fechamentos em '+year+' · '+(annual.hasPrevious ? 'comparação com '+(year-1) : 'sem dados de '+(year-1));
  document.getElementById('chart-monthly-title').textContent = title;
  document.getElementById('dash-insurers-empty').hidden = ranking.length > 0;
  const palette = ['#796bf6','#22d3a5','#f97316','#38bdf8','#f43f5e','#a78bfa','#facc15','#14b8a6','#94a3b8'];
  const total = ranking.reduce((sum,row) => sum+row[1], 0);
  document.getElementById('dash-insurers-total').innerHTML = total ? '<strong class="syne">'+total+'</strong><span>seguros</span>' : '';
  document.getElementById('dash-insurers-legend').innerHTML = ranking.map((row,i) =>
    '<li><i style="background:'+palette[i % palette.length]+'"></i><span>'+escapeHTML(row[0])+'</span><strong>'+row[1]+'</strong></li>').join('');
  document.getElementById('dash-top-insurers').innerHTML = ranking.slice(0,5).map(row =>
    '<li><span>'+escapeHTML(row[0])+'</span><strong>'+row[1]+' '+(row[1] === 1 ? 'seguro' : 'seguros')+'</strong></li>').join('')
    || '<li class="dash-top-empty">Sem seguros no período</li>';

  function draw(id, config) {
    destroyChart(id);
    const canvas = document.getElementById('chart-'+id);
    if (!canvas || typeof Chart === 'undefined' || !config.data.labels.length) return;
    _charts[id] = new Chart(canvas, config);
  }
  const values = {beginAtZero:true, grid:{color:themeColor('grid')}, ticks:{precision:0,color:themeColor('label')}};
  const categories = {grid:{display:false}, ticks:{color:themeColor('label'),font:{size:11}}};
  const legend = {labels:{color:themeColor('label'),boxWidth:12}};
  const bar = (data, label, color) => ({type:'bar', data, label, backgroundColor:color, borderRadius:5, maxBarThickness:30, yAxisID:'y'});

  draw('weekly', {type:'bar', plugins:[datalabelsPlugin],
    data:{labels:weekly.labels, datasets:[bar(weekly.counts,'Seguros','#796bf6')]},
    options:{responsive:true, maintainAspectRatio:false, labelSize:11.5, layout:{padding:{top:20}},
      plugins:{legend:{display:false}}, scales:{x:categories, y:values}}});

  const datasets = [bar(annual.current, String(year), '#796bf6')];
  if (annual.hasPrevious) datasets.push(bar(annual.previous, String(year-1), themeColor('muted')));
  datasets.push({type:'line', label:'Comissão '+year, data:commission, yAxisID:'y1', borderColor:'#22d3a5',
    backgroundColor:'#22d3a5', cubicInterpolationMode:'monotone', pointRadius:3, borderWidth:2});
  draw('monthly', {type:'bar', plugins:[datalabelsPlugin],
    data:{labels:MESES_PT, datasets},
    options:{responsive:true, maintainAspectRatio:false, labelSize:10, layout:{padding:{top:20}},
      plugins:{legend, tooltip:{callbacks:{label:item => item.dataset.yAxisID === 'y1' ? item.dataset.label+': '+fmt(item.raw) : item.dataset.label+': '+item.raw}}},
      scales:{x:categories, y:values,
        y1:{position:'right', beginAtZero:true, grid:{display:false}, ticks:{color:themeColor('label'), callback:value => fmt(value).replace(',00','')}}}}});

  draw('insurers', {type:'doughnut',
    data:{labels:ranking.map(row=>row[0]), datasets:[{data:ranking.map(row=>row[1]), backgroundColor:ranking.map((_,i)=>palette[i % palette.length]), borderWidth:0}]},
    options:{responsive:true, maintainAspectRatio:false, cutout:'68%', plugins:{legend:{display:false}}}});
}

function renderDashboardProfile(user) {
  const name = userDisplayName(user);
  const parts = name.split(/\s+/);
  const initials = (parts[0][0]+(parts.length>1 ? parts.at(-1)[0] : '')).toUpperCase();
  const url = user?.user_metadata?.avatar_url;
  const photo = url ? `<img src="${escapeHTML(url)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : '';
  document.getElementById('dash-profile').innerHTML = `
    <span class="dash-avatar" aria-hidden="true">${escapeHTML(initials)}${photo}</span>
    <strong>${escapeHTML(name)}</strong>`;
}

function closeQuickSearch(clear=false) {
  const menu = document.getElementById('dash-results');
  menu.hidden = true;
  menu.innerHTML = '';
  if (clear) document.getElementById('dash-query').value = '';
}

function renderQuickSearch() {
  const query = document.getElementById('dash-query').value;
  if (normalizeCommissionName(query).replace(/ /g,'').length < 2) return closeQuickSearch();
  const menu = document.getElementById('dash-results');
  menu.innerHTML = quickPolicySearch(policies,query).map(p => `
    <div class="dash-result">
      <button onclick="closeQuickSearch(true);editPolicy(${jsArgument(p.id)})">
        <strong>${escapeHTML(p.clientName)}</strong>
        <small>${escapeHTML([p.vehiclePlate,p.insurer].filter(Boolean).join(' · '))}</small>
      </button>
      <button onclick="closeQuickSearch(true);openClientDetail(${jsArgument(clientKey(p))})">Ver cliente</button>
    </div>`).join('') || '<p>Nenhum seguro encontrado</p>';
  menu.hidden = false;
}

document.addEventListener('click', event => {
  if (!document.getElementById('dash-results').hidden && !event.target.closest('#dash-search')) closeQuickSearch();
});
document.addEventListener('keydown', event => {
  if (event.key==='Escape' && !document.getElementById('dash-results').hidden) {
    document.getElementById('dash-query').focus();
    closeQuickSearch();
  }
});

const WEEKDAYS = ['Seg','Ter','Qua','Qui','Sex','Sáb','Dom'];
let selectedAgendaDay = null;

function moveWeek(direction) {
  selectAgendaDay(shiftDay(selectedAgendaDay || localDate(), direction*7));
}

function selectAgendaDay(date, fromCalendar=false) {
  selectedAgendaDay = date;
  renderAgendaWeek(dashboardEvents(policies));
  if (fromCalendar) document.getElementById('dash-agenda').scrollIntoView({block:'nearest'});
}

function renderAgendaWeek(events) {
  const today = localDate(), selected = selectedAgendaDay || today;
  const dates = weekDates(selected);
  document.getElementById('dash-range').textContent = fmtDate(dates[0]).slice(0,5)+' a '+fmtDate(dates[6]);
  document.getElementById('dash-days').innerHTML = dates.map((date,i) => {
    const count = events.get(date)?.length || 0;
    return `<button class="dash-day${date===today?' is-today':''}${count?' has-events':''}"
      aria-label="${WEEKDAYS[i]} ${fmtDate(date)}, ${count} evento${count===1?'':'s'}"
      aria-pressed="${date===selected}" onclick="selectAgendaDay('${date}')">
      ${WEEKDAYS[i]}<strong>${Number(date.slice(-2))}</strong></button>`;
  }).join('');
  document.getElementById('dash-events').innerHTML = (events.get(selected)||[]).map(({policy,type}) => `
    <button onclick="openRenewalDialog(${jsArgument(policy.id)})">
      <span class="event-type${type==='Retorno'?' return':''}">${type}</span>
      <strong>${escapeHTML(policy.clientName)}</strong>
      <span>${escapeHTML(policy.insurer)}</span>
    </button>`).join('') || '<p>Nada marcado para este dia</p>';
}

function renderExpiryCalendar(events, year, month) {
  const today = localDate();
  const offset = (new Date(year,month,1).getDay()+6)%7;
  document.getElementById('dash-month').textContent = MESES_PT[month]+'/'+year;
  document.getElementById('dash-calendar').innerHTML = WEEKDAYS.map(d=>`<b>${d}</b>`).join('') +
    expiryCalendar(events,year,month).map(({date,count},i) => {
      const attrs = (i===0 ? ` style="grid-column:${offset+1}"` : '') + (date===today ? ' class="is-today" aria-current="date"' : '');
      if (!count) return `<span${attrs}>${i+1}</span>`;
      const label = fmtDate(date)+', '+count+' vencimento'+(count===1?'':'s');
      return `<button${attrs} title="${label}" aria-label="${label}" onclick="selectAgendaDay('${date}',true)">${i+1}</button>`;
    }).join('');
}

function renderCommissionTrend(series) {
  const current = series.at(-1).value, previous = series.at(-2).value;
  const change = previous ? (current-previous)/previous*100 : null;
  const direction = change>0 ? 'up' : change<0 ? 'down' : '';
  const delta = change===null ? 'sem base' : (change>0?'▲ ':change<0?'▼ ':'') +
    Math.abs(change).toLocaleString('pt-BR',{maximumFractionDigits:1})+'%';
  const max = Math.max(1,...series.map(item=>item.value));
  const points = series.map(({value},i) => [i*100,110-100*value/max]);
  const line = points.map(point=>point.join(',')).join(' ');
  const summary = series.map(item=>item.label+' '+fmt(item.value)).join(', ');
  document.getElementById('dash-trend').innerHTML = `
    <div class="trend-summary">
      <strong class="syne">${fmt(current)}</strong>
      <span class="kpi-delta ${direction}">${delta} vs ${series.at(-2).label}</span>
    </div>
    <svg viewBox="-6 0 512 120" preserveAspectRatio="none" role="img" aria-label="${summary}">
      <defs><linearGradient id="trend-fill" x1="0" y1="0" x2="0" y2="1">
        <stop stop-color="currentColor" stop-opacity=".3"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/>
      </linearGradient></defs>
      <polygon points="0,120 ${line} 500,120" fill="url(#trend-fill)"/>
      <polyline points="${line}" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
      ${points.map(([x,y],i)=>`<circle cx="${x}" cy="${y}" r="4" fill="currentColor"><title>${series[i].label} ${fmt(series[i].value)}</title></circle>`).join('')}
    </svg>
    <div class="trend-months">${series.map(item=>`<span>${item.label}</span>`).join('')}</div>`;
}

function renderDashboard() {
  updateFilterLabel();
  const today = new Date(); today.setHours(0,0,0,0);
  const singlePeriod = selectedMonths.length === 1 && selectedYears.length === 1;
  const cm = selectedMonths[0], cy = selectedYears[0];
  const isCurrentMonth = singlePeriod && cm === today.getMonth() && cy === today.getFullYear();
  renderDashboardProfile(window._sbUser);
  if (!document.getElementById('dash-results').hidden) renderQuickSearch();
  const events = dashboardEvents(policies);
  renderAgendaWeek(events);
  renderExpiryCalendar(events, singlePeriod ? cy : today.getFullYear(), singlePeriod ? cm : today.getMonth());
  renderCommissionTrend(commissionTrend(policies,today.getFullYear(),today.getMonth()));
  const periodoLabel = escapeHTML(document.getElementById('filter-period-label').textContent);
  const summary = productionSummary(policies, date => {
    if (!validDate(date)) return false;
    const [year,month] = date.split('-').map(Number);
    return (!selectedYears.length || selectedYears.includes(year)) &&
      (!selectedMonths.length || selectedMonths.includes(month-1));
  });
  const {contracts:thisMonth, commission:monthEarnings, received, pending} = summary;
  const period = singlePeriod ? 'mês' : 'período';
  let before = null, beforeLabel = '';
  if (singlePeriod) {
    const prev = previousMonth(cy, cm);
    before = productionSummary(policies, date => {
      if (!validDate(date)) return false;
      const [year,month] = date.split('-').map(Number);
      return year === prev.year && month-1 === prev.month;
    });
    beforeLabel = MESES_PT[prev.month].toLowerCase();
  }
  document.getElementById('dash-kpis').innerHTML = [
    ['Seguros fechados no '+period, thisMonth.length, 'text', 'Início da vigência', 'policy', thisMonth.length, before?.contracts.length, false],
    ['Comissão do '+period, fmt(monthEarnings), 'accent2', 'Comissões contratadas', 'coin', monthEarnings, before?.commission, true],
    ['Já recebido', fmt(received), 'green', 'Data do recebimento', 'check', received, before?.received, true],
    ['Falta receber', fmt(pending), 'orange', 'Pendente dos seguros do '+period, 'clock', pending, null, true]
  ].map(([label,value,color,note,icon,now,old,isMoney]) => `
    <div class="stat-card">
      <div class="kpi-top"><span class="kpi-icon" style="color:var(--${color === 'text' ? 'accent2' : color})">${KPI_ICONS[icon]}</span><div class="stat-label">${label}</div></div>
      <div class="stat-value" style="color:var(--${color})">${value}</div>
      ${kpiDelta(now, old, isMoney, beforeLabel)}
      <div class="kpi-note">${note}</div>
    </div>`).join('');

  const renewals = urgentActions(policies).filter(a=>a.type==='renewal').map(a=>a.policy);
  renderGoals(thisMonth.length, monthEarnings);
  renderRenewalRate();
  const lastDay = singlePeriod ? new Date(cy,cm+1,0) : null;
  const wd = singlePeriod ? countWorkdays(new Date(cy,cm,1), isCurrentMonth ? today : lastDay) : 0;
  const wdFullMonth = singlePeriod ? countWorkdays(new Date(cy,cm,1), lastDay) : 0;
  const avg = wd ? (thisMonth.length/wd).toFixed(1).replace('.',',') : '—';
  renderDashboardCharts(thisMonth, today.getFullYear(), singlePeriod ? cy : null, singlePeriod ? cm : null);

  /* ═══ Projeção de vendas até o fim do mês (base: média por dia útil) ═══ */
  const projBlock = document.getElementById('dash-projection-block');
  if (projBlock) {
    if (isCurrentMonth && wd && wdFullMonth) {
      const remainingWd = Math.max(wdFullMonth - wd, 0);
      const {quantity:projectedQty, earnings:projectedEarnings} =
        projectMonth(thisMonth.length, monthEarnings, wd, wdFullMonth);

      const goals = loadGoals();
      const goalNote = (value, target, text) => target > 0
        ? `<div class="goal-pct">${goalPercent(value,target)}% da meta de ${text}</div>` : '';
      projBlock.style.display = '';
      document.getElementById('dash-projection-body').innerHTML = `
        <div class="proj-line">
          <span class="perf-label">Seguros projetados</span>
          <strong class="syne">${projectedQty}</strong>
          <small>${avg} por dia útil · ${fmtWd(remainingWd)} dias úteis restantes</small>
          ${goalNote(projectedQty, goals.qty, goals.qty+' seguros')}
        </div>
        <div class="proj-line">
          <span class="perf-label">Comissão projetada</span>
          <strong class="syne" style="color:var(--green)">${fmt(projectedEarnings)}</strong>
          <small>${fmt(thisMonth.length ? monthEarnings/thisMonth.length : 0)} por seguro</small>
          ${goalNote(projectedEarnings, goals.val, fmt(goals.val))}
        </div>
      `;
    } else {
      projBlock.style.display = 'none';
    }
  }

  /* ═══ Top indicadores do mês ═══ */
  const byReferrer = Object.create(null);
  thisMonth.forEach(p=>{
    const r = (p.referrer||'').trim();
    if (!r) return;
    if (!byReferrer[r]) byReferrer[r] = { count:0, earning:0, byInsurer:{} };
    byReferrer[r].count++;
    byReferrer[r].earning += (p.brokerEarning||0);
    const ins = (p.insurer||'Não informado').trim() || 'Não informado';
    byReferrer[r].byInsurer[ins] = (byReferrer[r].byInsurer[ins]||0) + 1;
  });
  const insurerBreakdownHTML = data => Object.entries(data.byInsurer)
    .sort((a,b)=>b[1]-a[1])
    .map(([ins,cnt])=>`${cnt} ${escapeHTML(ins)}`).join(' · ');
  const referrerRanked = Object.entries(byReferrer).sort((a,b)=>b[1].count-a[1].count).slice(0,8);
  const refList = document.getElementById('dash-referrers');
  if (refList) {
    refList.innerHTML = referrerRanked.length ? referrerRanked.map(([name,data], idx)=>{
      const medal = idx===0?'🥇':idx===1?'🥈':idx===2?'🥉':'';
      return `<div style="padding:9px 12px;background:rgba(255,255,255,.025);border-radius:9px;margin-bottom:7px">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px">
          <span style="font-size:12.5px;color:var(--muted2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:70%">${medal} ${escapeHTML(name)}</span>
          <span style="font-size:12.5px;font-weight:700;color:var(--accent2)">${data.count} indicaç${data.count===1?'ão':'ões'}</span>
        </div>
        <div style="font-size:10.5px;color:var(--muted2);margin-bottom:3px">${insurerBreakdownHTML(data)}</div>
        <div style="font-size:11px;color:var(--green);font-weight:600">${fmt(data.earning)} gerado</div>
      </div>`;
    }).join('') :
    `<div class="empty-state" style="padding:20px 0"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="9" cy="7" r="4"/><path d="M3 21v-2a4 4 0 014-4h4a4 4 0 014 4v2"/></svg><span>Nenhuma indicação este mês</span></div>`;
  }

  /* ═══ Ranking completo de indicadores ═══ */
  const fullTitle = document.getElementById('dash-referrers-full-title');
  if (fullTitle) fullTitle.textContent = `Ranking de Indicadores · ${document.getElementById("filter-period-label").textContent}`;

  const refFullEl = document.getElementById('dash-referrers-full');
  if (refFullEl) {
    const allReferrers = Object.entries(byReferrer).sort((a,b)=>b[1].earning-a[1].earning);
    if (!allReferrers.length) {
      refFullEl.innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:12px 0;font-size:13px;color:var(--muted)">Nenhuma indicação registrada neste mês.</div>`;
    } else {
      const maxEarning = allReferrers[0][1].earning;
      refFullEl.innerHTML = allReferrers.map(([name, data], idx)=>{
        const pct = maxEarning > 0 ? (data.earning / maxEarning * 100).toFixed(0) : 0;
        const medal = idx===0?'🥇':idx===1?'🥈':idx===2?'🥉':`${idx+1}º`;
        return `<div style="background:rgba(255,255,255,.025);border-radius:10px;padding:11px 13px">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
            <div style="display:flex;align-items:center;gap:7px">
              <span style="font-size:13px">${medal}</span>
              <span style="font-size:12.5px;font-weight:600;color:var(--muted2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:130px" title="${escapeHTML(name)}">${escapeHTML(name)}</span>
            </div>
            <span style="font-size:11px;color:var(--muted);flex-shrink:0">${data.count} seg.</span>
          </div>
          <div style="font-size:11px;color:var(--muted2);margin-bottom:6px" title="${escapeHTML(insurerBreakdownHTML(data))}">${insurerBreakdownHTML(data)}</div>
          <div style="height:5px;background:rgba(255,255,255,.06);border-radius:99px;overflow:hidden;margin-bottom:6px">
            <div style="height:100%;width:${pct}%;background:var(--accent2);border-radius:99px"></div>
          </div>
          <div style="font-size:13px;font-weight:700;color:var(--green)">${fmt(data.earning)}</div>
        </div>`;
      }).join('');
    }
  }
  // Gráfico seguradoras mês a mês — com filtros de mês
  const insurerMonthTitle = document.getElementById('dash-insurer-month-title');
  if (insurerMonthTitle) insurerMonthTitle.textContent = 'Seguradoras — Comparativo Mensal';

  const imFiltersEl = document.getElementById('insurer-month-filters');
  if (imFiltersEl && !imFiltersEl.dataset.built) {
    const today2 = new Date();
    const curM = today2.getMonth(), curY = today2.getFullYear();
    const prevM2 = curM===0?11:curM-1, prevY2 = curM===0?curY-1:curY;
    const colors2 = ['#22d3a5','rgba(34,211,165,.45)','#6c63ff','rgba(108,99,255,.45)'];
    // Últimos 4 meses como opções padrão
    const monthOpts = [];
    for (let i=0; i<4; i++) {
      let m = curM-i, y = curY;
      if (m<0) { m+=12; y--; }
      monthOpts.push({m, y, label:`${MESES_PT[m]}/${y}`, checked: i<2});
    }
    imFiltersEl.innerHTML = monthOpts.map((o,i)=>`
      <label style="display:flex;align-items:center;gap:5px;font-size:12px;cursor:pointer;background:var(--surface2);padding:4px 10px;border-radius:7px;border:1px solid var(--border)">
        <input type="checkbox" class="im-month-cb" value="${o.y}-${String(o.m).padStart(2,'0')}" onchange="renderInsurerMonthChart()"
          style="width:12px;height:12px;accent-color:${colors2[i]}" ${o.checked?'checked':''}> ${o.label}
      </label>`).join('');
    imFiltersEl.dataset.built = '1';
  }

  destroyChart('insurerMonth');
  renderInsurerMonthChart();
  destroyChart('insurerYear');
  const ctxIY = document.getElementById('chart-insurer-year');
  if (ctxIY) {
    // Monta filtros de ano para esse gráfico
    const {minY: minYI, maxY: maxYI} = getDashboardYearRange();
    const filtersEl = document.getElementById('insurer-year-filters');
    if (filtersEl && !filtersEl.dataset.built) {
      let html = '';
      for (let y=maxYI; y>=minYI; y--) {
        const checked = y >= maxYI-1; // padrão: últimos 2 anos
        const color = y===maxYI?'#f97316':y===maxYI-1?'rgba(249,115,22,.5)':y===maxYI-2?'#6c63ff':'rgba(108,99,255,.5)';
        html += `<label style="display:flex;align-items:center;gap:5px;font-size:12px;cursor:pointer;background:var(--surface2);padding:4px 10px;border-radius:7px;border:1px solid var(--border)">
          <input type="checkbox" class="iy-year-cb" value="${y}" onchange="renderInsurerYearChart()"
            style="width:12px;height:12px;accent-color:${color}" ${checked?'checked':''}> ${y}
        </label>`;
      }
      filtersEl.innerHTML = html;
      filtersEl.dataset.built = '1';
    }
    renderInsurerYearChart();
  }
  const titleEl2 = document.getElementById('insurer-year-title');
  if (titleEl2) titleEl2.textContent = 'Seguradoras — Comparativo Anual';

  document.getElementById('dash-perf').innerHTML = `
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:20px">
      <svg style="width:17px;height:17px;color:var(--accent2)" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>
      <span class="syne" style="font-size:12px;font-weight:700;color:var(--accent2);text-transform:uppercase;letter-spacing:.07em">Desempenho · ${periodoLabel}</span>
    </div>
    <div class="grid-3">
      <div class="perf-metric">
        <div class="perf-label">Fechados</div>
        <div class="perf-val">${thisMonth.length}</div>
        <div style="font-size:11px;color:var(--muted2);margin-top:4px">apólices</div>
      </div>
      <div class="perf-metric">
        <div class="perf-label">Média/Dia</div>
        <div style="display:flex;align-items:baseline;gap:3px">
          <span class="perf-val">${avg}</span>
          <span style="font-size:11px;color:rgba(167,139,250,.4)">útil</span>
        </div>
      </div>
      <div class="perf-metric">
        <div class="perf-label">Ganhos</div>
        <div class="syne" style="font-size:16px;font-weight:800;color:var(--green)">${fmt(monthEarnings)}</div>
        <div style="font-size:11px;color:var(--muted2);margin-top:4px">este mês</div>
      </div>
    </div>
  `;

  // Renewals
  const badge = document.getElementById('renewal-badge');
  if (renewals.length) { badge.style.display='inline-flex'; badge.textContent=renewals.length; } else badge.style.display='none';
  const rList = document.getElementById('renewals-list');
  if (!renewals.length) {
    rList.innerHTML = `<div class="empty-state"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 11-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg><span>Nenhuma renovação próxima</span></div>`;
    return;
  }

  // Separa Seguro Ative (automático) das demais
  const ativeRenewals = renewals.filter(p=>(p.insurer||'').toLowerCase().includes('ativ'));
  const otherRenewals = renewals.filter(p=>!(p.insurer||'').toLowerCase().includes('ativ'));

  // Dashboard de renovações por seguradora
  const byInsurerRenewal = Object.create(null);
  renewals.forEach(p=>{ const i=p.insurer||'Não informado'; byInsurerRenewal[i]=(byInsurerRenewal[i]||0)+1; });
  const renewalByInsurerHTML = Object.entries(byInsurerRenewal).sort((a,b)=>b[1]-a[1]).map(([ins,cnt])=>`
    <div style="display:flex;align-items:center;justify-content:space-between;padding:5px 10px;background:rgba(255,255,255,.03);border-radius:7px">
      <span style="font-size:11.5px;color:var(--muted2)">${escapeHTML(ins)}</span>
      <span style="font-size:12px;font-weight:700;color:var(--orange)">${cnt}</span>
    </div>`).join('');

  const whatsBtn = (p) => actionWhatsApp(p,'renewal') ? `<button onclick="sendRenewalReminder(${jsArgument(p.id)})" title="Enviar lembrete por WhatsApp"
    style="background:rgba(34,211,165,.12);border:none;color:var(--green);cursor:pointer;width:28px;height:28px;border-radius:8px;display:flex;align-items:center;justify-content:center;flex-shrink:0"
    onmouseenter="this.style.background='rgba(34,211,165,.22)'" onmouseleave="this.style.background='rgba(34,211,165,.12)'">
    <svg style="width:14px;height:14px" viewBox="0 0 24 24" fill="currentColor"><path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.44.79 3.07 1.2 4.74 1.2 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2zm5.8 14.07c-.24.68-1.42 1.3-1.96 1.38-.5.08-1.13.11-1.83-.12-.42-.13-.96-.31-1.65-.6-2.9-1.25-4.79-4.17-4.94-4.36-.14-.2-1.18-1.57-1.18-3 0-1.42.75-2.12 1.01-2.41.27-.29.58-.36.78-.36.19 0 .39 0 .56.01.18.01.42-.07.65.5.24.58.82 2 .89 2.15.07.15.12.32.02.52-.1.2-.15.32-.3.49-.15.17-.31.39-.45.52-.15.15-.3.31-.13.6.17.3.77 1.27 1.65 2.06 1.13 1.01 2.09 1.32 2.38 1.47.29.15.46.13.63-.08.17-.2.71-.83.9-1.12.19-.29.38-.24.64-.14.26.1 1.65.78 1.94.92.28.14.47.21.54.32.07.12.07.68-.17 1.36z"/></svg>
  </button>` : '';

  const outcomeBtns = (p) => `<div class="renewal-outcome-actions" role="group" aria-label="Resultado da renovação de ${escapeHTML(p.clientName)}">
    <button type="button" class="renewal-outcome-btn renewed" onclick="setRenewalOutcome(${jsArgument(p.id)},'Renovado')">Renovou</button>
    <button type="button" class="renewal-outcome-btn declined" onclick="setRenewalOutcome(${jsArgument(p.id)},'Recusado')">Não renovou</button>
  </div>`;

  rList.innerHTML = `
    <!-- Dashboard por seguradora -->
    <div style="background:rgba(255,255,255,.025);border-radius:10px;padding:10px 12px;margin-bottom:10px">
      <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.07em;color:var(--muted2);margin-bottom:8px">Por seguradora</div>
      <div style="display:flex;flex-direction:column;gap:5px">${renewalByInsurerHTML}</div>
    </div>

    ${ativeRenewals.length ? `
    <!-- Seguro Ative: renovação automática -->
    <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.07em;color:var(--green);margin:10px 0 6px;display:flex;align-items:center;gap:5px">
      <svg style="width:11px;height:11px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15"/></svg>
      Ative Motos — Renovação Automática (${ativeRenewals.length})
    </div>
    ${ativeRenewals.map(p=>{
      const s=getStatus(p.validityEnd);
      const dLabel = s.daysLeft===0?'vence hoje':`${s.daysLeft}d`;
      return `<div class="renewal-item" style="border-color:rgba(34,211,165,.2);cursor:default">
        <div style="width:8px;height:8px;border-radius:50%;background:var(--green);flex-shrink:0"></div>
        <div style="flex:1;min-width:0">
          <div style="font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHTML(p.clientName)}</div>
          <div style="font-size:11px;color:var(--muted);margin-top:1px">${escapeHTML(p.vehicleModel||'')}</div>
          ${outcomeBtns(p)}
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-shrink:0">
          <div style="text-align:right">
            <div style="font-size:11px;font-weight:700;color:var(--green)">${fmtDate(p.validityEnd)}</div>
            <div style="font-size:10px;color:var(--muted);margin-top:2px">${dLabel}</div>
          </div>
          ${whatsBtn(p)}
        </div>
      </div>`;
    }).join('')}` : ''}

    ${otherRenewals.length ? `
    <!-- Outras seguradoras: requer ação -->
    <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.07em;color:var(--orange);margin:10px 0 6px;display:flex;align-items:center;gap:5px">
      <svg style="width:11px;height:11px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
      Requer confirmação do cliente (${otherRenewals.length})
    </div>
    ${otherRenewals.map(p=>{
      const s=getStatus(p.validityEnd);
      const dLabel = s.daysLeft===0?'vence hoje':`${s.daysLeft}d`;
      return `<div class="renewal-item" style="cursor:default">
        <div class="renewal-dot"></div>
        <div style="flex:1;min-width:0">
          <div style="font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHTML(p.clientName)}</div>
          <div style="font-size:11px;color:var(--muted);margin-top:1px">${escapeHTML(p.vehicleModel||'')} · ${escapeHTML(p.insurer||'')}</div>
          ${outcomeBtns(p)}
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-shrink:0">
          <div style="text-align:right">
            <div style="font-size:11px;font-weight:700;color:var(--orange)">${fmtDate(p.validityEnd)}</div>
            <div style="font-size:10px;color:var(--muted);margin-top:2px">${dLabel}</div>
          </div>
          ${whatsBtn(p)}
        </div>
      </div>`;
    }).join('')}` : ''}
  `;
}

/* ── TICKET DE RECUSA DE RENOVAÇÃO ── */
let _refusePolicyId = null;

function openRefuseTicket(policyId) {
  const p = policies.find(x=>x.id===policyId);
  if (!p) return;
  _refusePolicyId = policyId;
  document.getElementById('refuse-reason').value = '';
  document.getElementById('refuse-client-info').innerHTML = `
    <div style="font-weight:600;margin-bottom:4px">${escapeHTML(p.clientName)}</div>
    <div>${escapeHTML(p.insurer||'')} · ${escapeHTML(p.vehicleModel||'')} · vence ${fmtDate(p.validityEnd)}</div>
  `;
  showDialog('refuse-ticket-overlay');
}

function closeRefuseTicket() {
  hideDialog('refuse-ticket-overlay');
  _refusePolicyId = null;
}

async function setRenewalOutcome(policyId, stage) {
  const p=policies.find(p=>p.id===policyId);
  if(!p || !['Renovado','Recusado'].includes(stage))return;
  const note=stage==='Renovado'?'Renovação confirmada; sem comissão adicional.':'Cliente não renovou.';
  const renewal={...p.renewal,stage,nextAction:'',commissionEarned:stage==='Renovado'?false:undefined,history:[...(p.renewal?.history||[]),{date:localDate(),stage,note}]};
  if(await commitOperation('policies','upsert',{...p,renewal})) {
    showNotif(stage==='Renovado'?'Renovação registrada sem comissão adicional. A comissão da apólice original foi mantida.':'Cliente registrado como não renovado.');
    if(_currentDetailClient) openClientDetail(_currentDetailClient);
  }
}

async function refuseRenewal(action) {
  const p=policies.find(p=>p.id===_refusePolicyId);if(!p)return;
  const reason=document.getElementById('refuse-reason').value.trim();
  const renewal={...p.renewal,stage:'Recusado',nextAction:'',history:[...(p.renewal?.history||[]),{date:localDate(),stage:'Recusado',note:reason}]};
  if(await commitOperation('policies','upsert',{...p,renewal})) {closeRefuseTicket();render();}
}

function sendRenewalReminder(policyId) {
  const p=policies.find(p=>p.id===policyId);if(!p?.clientContact)return;
  const url = actionWhatsApp(p,'renewal');
  if (url) window.open(url,'_blank','noopener,noreferrer');
}

/* ── LIST ── */
function renderList() {
  const filtered = getFiltered();
  const search   = document.getElementById('search-input')?.value||'';

  document.getElementById('list-sub').textContent = `${filtered.length} de ${policies.length} registros`;
  document.getElementById('search-clear').style.display = search ? 'block':'none';

  // Update chip counts
  const counts = { Todos:policies.length, Ativo:0, 'A Vencer':0, Vencido:0 };
  policies.forEach(p => { const l=getStatus(p.validityEnd).label; if(counts[l]!==undefined) counts[l]++; });
  document.getElementById('fc-all').textContent    = counts['Todos'];
  document.getElementById('fc-ativo').textContent  = counts['Ativo'];
  document.getElementById('fc-avencer').textContent= counts['A Vencer'];
  document.getElementById('fc-vencido').textContent= counts['Vencido'];

  const tbody = document.getElementById('list-body');
  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="7">
      <div class="empty-state">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <span>Nenhum seguro encontrado</span>
        ${(search||statusFilter!=='Todos')?'<button class="btn-ghost" style="margin-top:4px;font-size:12px" onclick="clearSearch();setFilter(\'Todos\')">Limpar filtros</button>':''}
      </div></td></tr>`;
    return;
  }
  tbody.innerHTML = filtered.map(p => {
    const s = getStatus(p.validityEnd);
    const commission=commissionState(p);
    const daysNote = s.daysLeft!==null&&s.daysLeft>=0&&s.daysLeft<=30
      ? `<div style="font-size:10px;color:var(--orange);font-weight:600;margin-top:3px">${s.daysLeft===0?'vence hoje!':s.daysLeft+'d restantes'}</div>` : '';
    return `<tr>
      <td>
        <div style="font-weight:600;font-size:13.5px">${escapeHTML(p.clientName)}</div>
        <div style="font-size:11px;color:var(--muted);margin-top:2px">${escapeHTML(p.cpf||'')}</div>
        <div style="font-size:11px;color:var(--muted2);margin-top:2px;display:flex;align-items:center;gap:3px">
          <svg style="width:9px;height:9px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07A19.5 19.5 0 013.07 9.81 19.79 19.79 0 01.22 1.22 2 2 0 012.18 0h3a2 2 0 012 1.72c.127.96.361 1.903.7 2.81a2 2 0 01-.45 2.11L6.91 7.91a16 16 0 006.06 6.06l1.27-.52a2 2 0 012.11.45c.907.339 1.85.573 2.81.7A2 2 0 0122 16.92z"/></svg>
          ${escapeHTML(p.clientContact||'—')}
        </div>
      </td>
      <td>
        <div style="font-weight:600;font-size:13px">${escapeHTML(p.vehicleModel||'—')}</div>
        <span class="plate-chip" style="margin-top:4px;display:inline-block">${escapeHTML(p.vehiclePlate||'SEM PLACA')}</span>
      </td>
      <td>
        <div style="font-size:13px;color:var(--muted2)">${escapeHTML(p.insurer||'')}</div>
        ${p.referrer?`<div style="font-size:11px;color:var(--muted);margin-top:2px">via ${escapeHTML(p.referrer)}</div>`:''}
      </td>
      <td>
        <div style="font-size:12px;color:var(--muted)">${fmtDate(p.validityStart)}</div>
        <div style="font-size:11px;color:var(--muted);margin-top:1px">até ${fmtDate(p.validityEnd)}</div>
        ${daysNote}
      </td>
      <td>${pillHTML(s)}</td>
      <td>
        <div style="font-weight:700;font-size:14px;color:var(--accent2)">${fmt(p.brokerEarning)}</div>
        <span class="commission-status commission-${commission.key}">${commission.label}</span>
        ${commission.key==='partial'?'<div class="commission-balance">Falta '+fmt(remainingCommission(p))+'</div>':''}
        ${canReceiveCommission(p)?'<button class="commission-receive" onclick="openReceiptDialog('+jsArgument(p.id)+')">Registrar recebimento</button>':''}
        <div style="font-size:11px;color:var(--muted);margin-top:1px">Parcela: ${fmt(p.monthlyInstallment)}</div>
      </td>
      <td style="text-align:center">
        <div style="display:flex;justify-content:center;gap:5px">
          <button class="act-btn edit" onclick="editPolicy(${jsArgument(p.id)})" title="Editar">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          </button>
          <button class="act-btn del" onclick="deletePolicy(${jsArgument(p.id)})" title="Excluir">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/></svg>
          </button>
        </div>
      </td>
    </tr>`;
  }).join('');
}

function renderInsurerMonthChart() {
  const ctxIM = document.getElementById('chart-insurer-month');
  if (!ctxIM || typeof Chart === 'undefined') return;

  const checkedMonths = [...document.querySelectorAll('.im-month-cb:checked')].map(cb=>cb.value);
  if (!checkedMonths.length) return;

  const policiesAll = policies.map(p=>({...p, _d: parseValidityStart(p)})).filter(p=>p._d);

  // Todas as seguradoras presentes nos meses selecionados
  const allIns = new Set();
  policiesAll.filter(p=>{
    const key = `${p._d.getFullYear()}-${String(p._d.getMonth()).padStart(2,'0')}`;
    return checkedMonths.includes(key);
  }).forEach(p=>allIns.add((p.insurer||'').trim()));
  const allInsList = [...allIns].sort();

  // Monta filtros de seguradora
  const insFiltersEl = document.getElementById('insurer-month-ins-filters');
  if (insFiltersEl && !insFiltersEl.dataset.built) {
    insFiltersEl.innerHTML = allInsList.map(ins=>`
      <label style="display:flex;align-items:center;gap:5px;font-size:11.5px;cursor:pointer;background:var(--surface2);padding:3px 9px;border-radius:7px;border:1px solid var(--border)">
        <input type="checkbox" class="im-ins-cb" value="${escapeHTML(ins)}" onchange="renderInsurerMonthChart()"
          style="width:12px;height:12px;accent-color:var(--accent2)" checked> ${escapeHTML(ins)}
      </label>`).join('');
    insFiltersEl.dataset.built = '1';
  }

  // Seguradoras selecionadas
  const checkedIns = [...document.querySelectorAll('.im-ins-cb:checked')].map(cb=>cb.value);
  const insurerList = allInsList.filter(i=>checkedIns.includes(i));
  if (!insurerList.length) return;

  const colors = ['#22d3a5','rgba(34,211,165,.5)','#6c63ff','rgba(108,99,255,.5)','#f97316'];
  const datasets = checkedMonths.map((ym,i)=>{
    const [y,m] = ym.split('-').map(Number);
    return {
      label: `${MESES_PT[m]}/${y}`,
      data: insurerList.map(ins=>policiesAll.filter(p=>p._d.getFullYear()===y && p._d.getMonth()===m && (p.insurer||'').trim()===ins).length),
      backgroundColor: colors[i%colors.length],
      borderRadius: 5
    };
  });

  destroyChart('insurerMonth');
  _charts.insurerMonth = new Chart(ctxIM, {
    type:'bar', plugins:[datalabelsPlugin],
    data:{ labels: insurerList, datasets },
    options:{ responsive:true, maintainAspectRatio:false,
      plugins:{ legend:{ display:true, position:'top', labels:{ color:themeColor('text'), boxWidth:11, font:{size:11} } },
        tooltip:{ callbacks:{ label: ctx=>`${ctx.dataset.label}: ${ctx.raw} seguros` } } },
      scales:{ y:{ beginAtZero:true, ticks:{precision:0, color:themeColor('text')}, grid:{color:themeColor('grid')} },
               x:{ ticks:{color:themeColor('text'), font:{size:10.5}}, grid:{display:false} } } }
  });
}

function renderInsurerYearChart() {
  const ctxIY = document.getElementById('chart-insurer-year');
  if (!ctxIY || typeof Chart === 'undefined') return;

  const checkedYears = [...document.querySelectorAll('.iy-year-cb:checked')].map(cb=>parseInt(cb.value));
  if (!checkedYears.length) return;
  checkedYears.sort((a,b)=>a-b);

  const policiesAll = policies.map(p=>({...p, _d: parseValidityStart(p)})).filter(p=>p._d);

  // Todas as seguradoras presentes nos anos selecionados
  const allIns = new Set();
  policiesAll.filter(p=>checkedYears.includes(p._d.getFullYear())).forEach(p=>allIns.add((p.insurer||'').trim()));
  const allInsList = [...allIns].sort();

  // Monta filtros de seguradora
  const insFiltersEl = document.getElementById('insurer-year-ins-filters');
  if (insFiltersEl && !insFiltersEl.dataset.built) {
    insFiltersEl.innerHTML = allInsList.map(ins=>`
      <label style="display:flex;align-items:center;gap:5px;font-size:11.5px;cursor:pointer;background:var(--surface2);padding:3px 9px;border-radius:7px;border:1px solid var(--border)">
        <input type="checkbox" class="iy-ins-cb" value="${escapeHTML(ins)}" onchange="renderInsurerYearChart()"
          style="width:12px;height:12px;accent-color:var(--accent2)" checked> ${escapeHTML(ins)}
      </label>`).join('');
    insFiltersEl.dataset.built = '1';
  }

  // Seguradoras selecionadas
  const checkedIns = [...document.querySelectorAll('.iy-ins-cb:checked')].map(cb=>cb.value);
  const insurerList = allInsList.filter(i=>checkedIns.includes(i));
  if (!insurerList.length) return;

  const colors = ['#f97316','#6c63ff','#22d3a5','#f43f5e','#facc15'];
  const datasets = checkedYears.map((y,i)=>({
    label: String(y),
    data: insurerList.map(ins=>policiesAll.filter(p=>p._d.getFullYear()===y && (p.insurer||'').trim()===ins).length),
    backgroundColor: colors[i%colors.length],
    borderRadius: 5
  }));

  destroyChart('insurerYear');
  _charts.insurerYear = new Chart(ctxIY, {
    type:'bar', plugins:[datalabelsPlugin],
    data:{ labels: insurerList, datasets },
    options:{ responsive:true, maintainAspectRatio:false,
      plugins:{ legend:{ display:true, position:'top', labels:{ color:themeColor('text'), boxWidth:11, font:{size:11} } },
        tooltip:{ callbacks:{ label: ctx=>`${ctx.dataset.label}: ${ctx.raw} seguros` } } },
      scales:{ y:{ beginAtZero:true, ticks:{precision:0, color:themeColor('text')}, grid:{color:themeColor('grid')} },
               x:{ ticks:{color:themeColor('text'), font:{size:10.5}}, grid:{display:false} } } }
  });
}

/* ── CLIENTS ── */
let _clientFilter = 'all'; // 'all' | 'renewed' | 'not-renewed'

function setClientFilter(filter) {
  _clientFilter = filter;
  document.querySelectorAll('#clients-filter-chips .filter-chip').forEach(b => b.classList.remove('f-all'));
  const map = { 'all':'cf-all', 'renewed':'cf-renewed', 'not-renewed':'cf-not-renewed' };
  document.getElementById(map[filter])?.classList.add('f-all');
  renderClients();
}

function showRenewalTab() {
  setClientFilter('not-renewed');
}
function getClientGroups() {
  const groups=new Map();
  policies.forEach(p=>{const key=clientKey(p);if(!groups.has(key))groups.set(key,{id:key,name:p.clientName,contact:p.clientContact||'',policies:[]});groups.get(key).policies.push(p);});
  return [...groups.values()];
}

function renewalPolicyForClient(group) {
  const upcoming=group.policies.filter(p=>getStatus(p.validityEnd).label==='A Vencer')
    .sort((a,b)=>new Date(a.validityEnd)-new Date(b.validityEnd));
  if(upcoming.length)return upcoming[0];
  const today=new Date();today.setHours(0,0,0,0);
  const windowStart=new Date(today);windowStart.setMonth(windowStart.getMonth()-12);
  const expired=group.policies.filter(p=>{
    if(!p.validityEnd)return false;
    const end=new Date(p.validityEnd+'T00:00:00');
    return end>=windowStart && end<=today;
  }).sort((a,b)=>new Date(b.validityEnd)-new Date(a.validityEnd));
  if(expired.length)return expired[0];
  return group.policies.filter(p=>['Renovado','Recusado'].includes(p.renewal?.stage))
    .sort((a,b)=>new Date(b.validityEnd||0)-new Date(a.validityEnd||0))[0]||null;
}

function clearClientsSearch() {
  document.getElementById('clients-search-input').value = '';
  renderClients();
}

function renderClients() {
  const search = (document.getElementById('clients-search-input')?.value||'').trim().toLowerCase();
  let groups = getClientGroups();
  const renewal = calcRenewalRate();

  // Monta sets de nomes renovados/não renovados
  const renewedNames = new Set(renewal.renewedClients.map(c=>c.id));
  const notRenewedNames = new Set(renewal.notRenewedClients.map(c=>c.id));

  // Atualiza contadores das abas
  const cfAll = document.getElementById('cfc-all');
  const cfRenewed = document.getElementById('cfc-renewed');
  const cfNotRenewed = document.getElementById('cfc-not-renewed');
  if (cfAll) cfAll.textContent = groups.length;
  if (cfRenewed) cfRenewed.textContent = renewal.totalRenewed;
  if (cfNotRenewed) cfNotRenewed.textContent = renewal.totalWithExpired - renewal.totalRenewed;

  // Aplica filtro de renovação
  if (_clientFilter === 'renewed') {
    groups = groups.filter(g => renewedNames.has(g.id));
  } else if (_clientFilter === 'not-renewed') {
    groups = groups.filter(g => notRenewedNames.has(g.id));
  }

  if (search) {
    groups = groups.filter(g =>
      g.name.toLowerCase().includes(search) ||
      (g.contact||'').toLowerCase().includes(search) ||
      g.policies.some(p => (p.vehiclePlate||'').toLowerCase().includes(search) || (p.cpf||'').includes(search))
    );
  }
  groups.sort((a,b) => a.name.localeCompare(b.name, 'pt-BR'));

  const label = _clientFilter==='renewed' ? 'renovaram' : _clientFilter==='not-renewed' ? 'não renovaram' : 'clientes';
  document.getElementById('clients-sub').textContent = `${groups.length} ${label}`;
  document.getElementById('clients-search-clear').style.display = search ? 'block':'none';

  const tbody = document.getElementById('clients-body');
  if (!groups.length) {
    tbody.innerHTML = `<tr><td colspan="7">
      <div class="empty-state">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <span>Nenhum cliente encontrado</span>
      </div></td></tr>`;
    return;
  }

  tbody.innerHTML = groups.map(g => {
    const sorted = [...g.policies].sort((a,b)=>new Date(b.validityStart||0)-new Date(a.validityStart||0));
    const latest = sorted[0];
    const renewalPolicy = renewalPolicyForClient(g);
    const renewalActions = renewalPolicy ? `<div class="client-renewal-actions" role="group" aria-label="Resultado da renovação de ${escapeHTML(g.name)}">
      <button type="button" class="renewal-outcome-btn renewed" onclick="setRenewalOutcome(${jsArgument(renewalPolicy.id)},'Renovado')">Renovou</button>
      <button type="button" class="renewal-outcome-btn declined" onclick="setRenewalOutcome(${jsArgument(renewalPolicy.id)},'Recusado')">Não renovou</button>
    </div>` : '';
    const totalEarning = g.policies.reduce((a,c)=>a+(c.brokerEarning||0),0);
    const upcoming = g.policies
      .filter(p=>{ const s=getStatus(p.validityEnd).label; return s==='Ativo' || s==='A Vencer'; })
      .sort((a,b)=>new Date(a.validityEnd||0)-new Date(b.validityEnd||0))[0];
    const keyEsc = jsArgument(g.id);
    const nameKey = g.id;
    const isRenewed = renewedNames.has(nameKey);
    const isNotRenewed = notRenewedNames.has(nameKey);
    const isAutoRenewed = isRenewed && renewal.renewedClients.find(c=>c.id===nameKey)?.autoRenewed;
    const renewalBadge = isAutoRenewed
      ? `<span style="font-size:9.5px;font-weight:700;color:#22d3a5;background:rgba(34,211,165,.12);padding:1px 7px;border-radius:99px;margin-left:6px">⟳ auto (Ative)</span>`
      : isRenewed
      ? `<span style="font-size:9.5px;font-weight:700;color:var(--green);background:rgba(34,211,165,.12);padding:1px 7px;border-radius:99px;margin-left:6px">✓ renovou</span>`
      : isNotRenewed
      ? `<span style="font-size:9.5px;font-weight:700;color:var(--red);background:rgba(244,63,94,.1);padding:1px 7px;border-radius:99px;margin-left:6px">✗ não renovou</span>`
      : '';
    return `<tr style="cursor:pointer" onclick="openClientDetail(${keyEsc})">
      <td>
        <div style="font-weight:600;font-size:13.5px;display:flex;align-items:center">${escapeHTML(g.name)}${renewalBadge}</div>
        <div style="font-size:11px;color:var(--muted);margin-top:2px">${escapeHTML(latest?.cpf||'')}</div>
      </td>
      <td>
        <div style="font-size:12.5px;color:var(--muted2);display:flex;align-items:center;gap:4px">
          <svg style="width:10px;height:10px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07A19.5 19.5 0 013.07 9.81 19.79 19.79 0 01.22 1.22 2 2 0 012.18 0h3a2 2 0 012 1.72c.127.96.361 1.903.7 2.81a2 2 0 01-.45 2.11L6.91 7.91a16 16 0 006.06 6.06l1.27-.52a2 2 0 012.11.45c.907.339 1.85.573 2.81.7A2 2 0 0122 16.92z"/></svg>
          ${escapeHTML(g.contact || '—')}
        </div>
      </td>
      <td style="text-align:center">
        <span class="badge" style="position:static">${g.policies.length}</span>
      </td>
      <td><div style="font-size:13px;color:var(--muted2)">${escapeHTML(latest?.insurer||'—')}</div></td>
      <td>
        ${upcoming ? `<div style="font-size:12px;color:var(--orange);font-weight:600">${fmtDate(upcoming.validityEnd)}</div>` : `<div style="font-size:12px;color:var(--muted)">—</div>`}
      </td>
      <td><div style="font-weight:700;font-size:14px;color:var(--accent2)">${fmt(totalEarning)}</div></td>
      <td style="text-align:center" onclick="event.stopPropagation()">
        <div class="client-action-group">
          ${renewalActions}
          <button class="act-btn edit" onclick="openClientDetail(${keyEsc})" title="Ver histórico">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
        </button>
        </div>
      </td>
    </tr>`;
  }).join('');
}

function openClientDetail(clientName) {
  const groups = getClientGroups();
  const group = groups.find(g => g.id === clientName);
  if (!group) return;

  _currentDetailClient = group.id;

  const sorted = [...group.policies].sort((a,b)=>new Date(b.validityStart||0)-new Date(a.validityStart||0));
  const renewalPolicy = renewalPolicyForClient(group);
  const totalEarning = group.policies.reduce((a,c)=>a+(c.brokerEarning||0),0);
  const activeCount = group.policies.filter(p=>getStatus(p.validityEnd).label==='Ativo').length;

  document.getElementById('cd-name').textContent = group.name;
  document.getElementById('cd-contact').innerHTML = group.contact
    ? `<a href="https://wa.me/55${group.contact.replace(/\D/g,'')}" target="_blank" style="color:var(--accent2);text-decoration:none">${escapeHTML(group.contact)}</a>`
    : 'Sem contato registrado';

  document.getElementById('cd-summary').innerHTML = `
    <div style="background:var(--surface2);border-radius:10px;padding:10px;text-align:center">
      <div style="font-size:18px;font-weight:700">${group.policies.length}</div>
      <div style="font-size:10px;color:var(--muted);margin-top:2px">Apólices</div>
    </div>
    <div style="background:var(--surface2);border-radius:10px;padding:10px;text-align:center">
      <div style="font-size:18px;font-weight:700;color:var(--green)">${activeCount}</div>
      <div style="font-size:10px;color:var(--muted);margin-top:2px">Ativas</div>
    </div>
    <div style="background:var(--surface2);border-radius:10px;padding:10px;text-align:center">
      <div style="font-size:15px;font-weight:700;color:var(--accent2)">${fmt(totalEarning)}</div>
      <div style="font-size:10px;color:var(--muted);margin-top:2px">Total Ganho</div>
    </div>
  `;

  document.getElementById('cd-policies').innerHTML = sorted.map(p=>{
    const s = getStatus(p.validityEnd);
    const showReminder = (s.label==='A Vencer' || s.label==='Vencido') && group.contact;
    return `<div style="background:var(--surface2);border-radius:10px;padding:11px 13px">
      <div style="display:flex;justify-content:space-between;align-items:flex-start">
        <div>
          <div style="font-size:13px;font-weight:600">${escapeHTML(p.insurer||'—')} · ${escapeHTML(p.vehicleModel||'')}</div>
          <div style="font-size:11px;color:var(--muted);margin-top:3px">${fmtDate(p.validityStart)} até ${fmtDate(p.validityEnd)}</div>
        </div>
        ${pillHTML(s)}
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px">
        <div style="font-size:11px;color:${isPaid(p.commissionStatus)?'var(--green)':'var(--orange)'};font-weight:600">${escapeHTML(p.commissionStatus)}</div>
        <div style="display:flex;align-items:center;gap:8px">
          <div style="font-size:13px;font-weight:700;color:var(--accent2)">${fmt(p.brokerEarning)}</div>
          ${showReminder ? `<button onclick="sendRenewalReminder(${jsArgument(p.id)})" title="Enviar lembrete por WhatsApp"
            style="background:rgba(34,211,165,.12);border:none;color:var(--green);cursor:pointer;width:26px;height:26px;border-radius:7px;display:flex;align-items:center;justify-content:center;flex-shrink:0;transition:background .14s"
            onmouseenter="this.style.background='rgba(34,211,165,.22)'" onmouseleave="this.style.background='rgba(34,211,165,.12)'">
            <svg style="width:13px;height:13px" viewBox="0 0 24 24" fill="currentColor"><path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.44.79 3.07 1.2 4.74 1.2 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2zm5.8 14.07c-.24.68-1.42 1.3-1.96 1.38-.5.08-1.13.11-1.83-.12-.42-.13-.96-.31-1.65-.6-2.9-1.25-4.79-4.17-4.94-4.36-.14-.2-1.18-1.57-1.18-3 0-1.42.75-2.12 1.01-2.41.27-.29.58-.36.78-.36.19 0 .39 0 .56.01.18.01.42-.07.65.5.24.58.82 2 .89 2.15.07.15.12.32.02.52-.1.2-.15.32-.3.49-.15.17-.31.39-.45.52-.15.15-.3.31-.13.6.17.3.77 1.27 1.65 2.06 1.13 1.01 2.09 1.32 2.38 1.47.29.15.46.13.63-.08.17-.2.71-.83.9-1.12.19-.29.38-.24.64-.14.26.1 1.65.78 1.94.92.28.14.47.21.54.32.07.12.07.68-.17 1.36z"/></svg>
          </button>` : ''}
        </div>
      </div>
      ${renewalPolicy?.id===p.id ? `<div class="client-detail-renewal">
        <span>${p.renewal?.stage==='Renovado'?'Renovação registrada':p.renewal?.stage==='Recusado'?'Marcado como não renovado':'Registrar resultado da renovação'}</span>
        <div class="client-renewal-actions" role="group" aria-label="Resultado da renovação de ${escapeHTML(group.name)}">
          <button type="button" class="renewal-outcome-btn renewed" onclick="event.stopPropagation();setRenewalOutcome(${jsArgument(p.id)},'Renovado')">Renovou</button>
          <button type="button" class="renewal-outcome-btn declined" onclick="event.stopPropagation();setRenewalOutcome(${jsArgument(p.id)},'Recusado')">Não renovou</button>
        </div>
      </div>` : ''}
    </div>`;
  }).join('');

  showDialog('client-detail-overlay');
  document.getElementById('cd-note-form').style.display = 'none';
  document.getElementById('cd-note-input').value = '';
  loadClientNotes(group.id);
}

function closeClientDetail() {
  hideDialog('client-detail-overlay');
  _currentDetailClient = null;
}

/* ── OBSERVAÇÕES DE CLIENTES ── */
let _currentDetailClient = null;
let _clientNotes = [];

async function loadClientNotes(clientId) {
  _clientNotes=localNotes.filter(n=>n.client_id===clientId || (!n.client_id && getClientGroups().filter(g=>g.name===n.client_name).length===1 && getClientGroups().find(g=>g.id===clientId)?.name===n.client_name));
  renderClientNotes();
}

function renderClientNotes() {
  const notesList = document.getElementById('cd-notes-list');
  if (!notesList) return;
  if (!_clientNotes.length) {
    notesList.innerHTML = `<div style="font-size:12px;color:var(--muted);text-align:center;padding:8px 0">Nenhuma observação ainda.</div>`;
    return;
  }
  notesList.innerHTML = _clientNotes.map(n => {
    const date = new Date(n.created_at).toLocaleDateString('pt-BR');
    return `<div style="background:var(--surface2);border-radius:10px;padding:10px 12px;position:relative">
      <div style="font-size:13px;color:var(--text);line-height:1.5;white-space:pre-wrap">${escapeHTML(n.note)}</div>
      <div style="display:flex;align-items:center;justify-content:space-between;margin-top:8px">
        <div style="font-size:10px;color:var(--muted)">${date}</div>
        <button onclick="deleteClientNote(${jsArgument(n.id)})" title="Excluir observação"
          style="background:none;border:none;color:var(--muted);cursor:pointer;padding:2px;border-radius:5px;display:flex;transition:color .14s"
          onmouseenter="this.style.color='var(--red)'" onmouseleave="this.style.color='var(--muted)'">
          <svg style="width:12px;height:12px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>
        </button>
      </div>
    </div>`;
  }).join('');
}

function addClientNote() {
  document.getElementById('cd-note-form').style.display = 'block';
  document.getElementById('cd-note-input').focus();
}

function cancelClientNote() {
  document.getElementById('cd-note-form').style.display = 'none';
  document.getElementById('cd-note-input').value = '';
}

async function saveClientNote() {
  const note=document.getElementById('cd-note-input').value.trim();
  const group=getClientGroups().find(g=>g.id===_currentDetailClient);
  if(!note||!group)return;
  const saved=await commitOperation('client_notes','upsert',{id:crypto.randomUUID(),client_id:group.id,client_name:group.name,note,created_at:Date.now(),updated_at:Date.now()});
  if(saved){cancelClientNote();loadClientNotes(group.id);}
}

async function deleteClientNote(id) {openModal('Excluir esta observação?',async()=>{await commitOperation('client_notes','delete',{id});if(_currentDetailClient)loadClientNotes(_currentDetailClient);});}

/* ── CASHFLOW ── */
let cashflowMonth = new Date().getMonth();
let cashflowYear  = new Date().getFullYear();

function getCashflowYearRange() {
  const allDates = [
    ...policies.map(p=>p.validityStart).filter(Boolean),
    ...expenses.map(e=>e.date).filter(Boolean)
  ].map(d=>parseInt(d.split('-')[0]));
  const today = new Date();
  let minY = today.getFullYear(), maxY = today.getFullYear();
  allDates.forEach(y=>{ if(y<minY) minY=y; if(y>maxY) maxY=y; });
  return {minY, maxY};
}

function populateCashflowMonthSelect() {
  const monthSel = document.getElementById('cashflow-month-only-select');
  const yearSel  = document.getElementById('cashflow-year-only-select');
  if (!monthSel || !yearSel) return;

  // Popula meses (sempre os 12, sem filtrar — mês é independente do ano escolhido)
  if (!monthSel.dataset.filled) {
    monthSel.innerHTML = MESES_PT.map((nome,i)=>`<option value="${i}">${nome}</option>`).join('');
    monthSel.dataset.filled = '1';
  }
  monthSel.value = cashflowMonth;

  // Popula anos com base no intervalo real de dados
  const {minY, maxY} = getCashflowYearRange();
  const yearsKey = `${minY}-${maxY}`;
  if (yearSel.dataset.range !== yearsKey) {
    const opts = [];
    for (let y=maxY; y>=minY; y--) opts.push(`<option value="${y}">${y}</option>`);
    yearSel.innerHTML = opts.join('');
    yearSel.dataset.range = yearsKey;
  }
  yearSel.value = cashflowYear;
}

function onCashflowMonthOnlySelect() {
  const sel = document.getElementById('cashflow-month-only-select');
  cashflowMonth = parseInt(sel.value);
  renderCashflow();
}

function onCashflowYearOnlySelect() {
  const sel = document.getElementById('cashflow-year-only-select');
  cashflowYear = parseInt(sel.value);
  renderCashflow();
}

function changeCashflowMonth(delta) {
  cashflowMonth += delta;
  if (cashflowMonth > 11) { cashflowMonth = 0; cashflowYear++; }
  if (cashflowMonth < 0)  { cashflowMonth = 11; cashflowYear--; }
  renderCashflow();
}

function resetCashflowMonth() {
  const today = new Date();
  cashflowMonth = today.getMonth();
  cashflowYear = today.getFullYear();
  renderCashflow();
}

function isInCashflowMonth(dateStr) {
  if (!validDate(dateStr)) return false;
  const [y,m] = dateStr.split('-').map(Number);
  return y===cashflowYear && (m-1)===cashflowMonth;
}

function renderCashflow() {
  populateCashflowMonthSelect();

  const expensesInMonth = expenses.filter(e=>isInCashflowMonth(e.date));
  const {received:paidEarnings, pending:pendingEarnings} = productionSummary(policies,isInCashflowMonth);
  const totalExp       = expensesInMonth.reduce((a,c)=>a+c.amount,0);
  const netProfit      = paidEarnings - totalExp;

  const period=MESES_PT[cashflowMonth]+'/'+cashflowYear;
  document.getElementById('finance-period-label').textContent=period;
  document.getElementById('cash-kpis').innerHTML=[
    {label:'Já entrou',value:paidEarnings,color:'var(--green)',note:'Recebimentos confirmados no mês'},
    {label:'Falta receber',value:pendingEarnings,color:'var(--orange)',note:'Pendente dos seguros com início no mês'},
    {label:'Já saiu',value:totalExp,color:'var(--red)',note:'Despesas pagas no mês'},
    {label:'Saldo do mês',value:money(netProfit),color:netProfit>=0?'var(--green)':'var(--red)',note:'Já entrou − Já saiu',accent:true}
  ].map(c=>'<div class="stat-card'+(c.accent?' accent':'')+'"><div class="stat-label">'+c.label+'</div><div class="stat-value" style="color:'+c.color+'">'+fmt(c.value)+'</div><div class="finance-kpi-note">'+c.note+'</div></div>').join('');
  const legacy=policies.filter(p=>commissionState(p).key==='legacy');
  const note=document.getElementById('finance-legacy-note');note.hidden=!legacy.length;
  note.innerHTML=legacy.length?'<span>'+legacy.length+' apólice(s) antigas estão marcadas como recebidas, mas sem data. Esses valores ficam fora do caixa até a conferência.</span><button class="btn-ghost" onclick="navigate(&quot;actions&quot;)">Conferir em Próximas ações</button>':'';
  renderFinanceReceiptLedger();

  // Lista e seleção seguem o início da vigência; caixa segue a data efetiva do recebimento.
  renderFinanceCommissions();

  /* ═══ Evolução 12 meses (receita vs despesa) ═══ */
  const evoLabels = [], evoReceita = [], evoDespesa = [];
  for (let i=11; i>=0; i--) {
    let m = cashflowMonth - i, y = cashflowYear;
    while (m < 0) { m += 12; y--; }
    evoLabels.push(`${MESES_PT[m]}/${String(y).slice(2)}`);
    const polsDoMes = policies.filter(p=>{
      if (!p.validityStart) return false;
      const [py,pm] = p.validityStart.split('-').map(Number);
      return py===y && (pm-1)===m;
    });
    const expsDoMes = expenses.filter(e=>{
      if (!e.date) return false;
      const [ey,em] = e.date.split('-').map(Number);
      return ey===y && (em-1)===m;
    });
    evoReceita.push(receiptsInPeriod(policies,date=>{const [ry,rm]=date.split('-').map(Number);return ry===y&&rm===m+1;}));
    evoDespesa.push(expsDoMes.reduce((a,c)=>a+c.amount,0));
  }
  const hasEvolution=evoReceita.some(v=>v!==0)||evoDespesa.some(v=>v!==0);
  document.getElementById('finance-evolution-chart').hidden=!hasEvolution;
  document.getElementById('finance-evolution-empty').hidden=hasEvolution;
  destroyChart('evolucao');
  const ctxEvo = document.getElementById('chart-evolucao');
  if (ctxEvo && hasEvolution) {
    _charts.evolucao = new Chart(ctxEvo, {
      type:'line',
      data:{ labels: evoLabels,
        datasets:[
          { label:'Receita', data:evoReceita, borderColor:'#22d3a5', backgroundColor:'rgba(34,211,165,.1)', fill:true, tension:.3 },
          { label:'Despesa', data:evoDespesa, borderColor:'#f43f5e', backgroundColor:'rgba(244,63,94,.1)', fill:true, tension:.3 }
        ]},
      options:{ responsive:true, maintainAspectRatio:false,
        plugins:{ legend:{ display:true, position:'top', labels:{ color:themeColor('text'), boxWidth:11, font:{size:11} } } },
        scales:{ y:{ beginAtZero:true, ticks:{ color:themeColor('text') }, grid:{color:themeColor('grid')} },
                 x:{ ticks:{ color:themeColor('text'), font:{size:10.5} }, grid:{display:false} } } }
    });
  }

  /* ═══ Despesas por categoria (mês selecionado) ═══ */
  const catColors = { 'Divulgação':'#6c63ff', 'Instagram':'#f43f5e', 'Campanhas':'#f97316', 'Impresso':'#22d3a5', 'Outros':'#888780' };
  const byCategory = Object.create(null);
  expensesInMonth.forEach(e=>{ const c=e.category||'Outros'; byCategory[c]=(byCategory[c]||0)+e.amount; });
  const catLabels = Object.keys(byCategory);
  const catValues = Object.values(byCategory);
  document.getElementById('finance-categories-chart').hidden=!catLabels.length;
  document.getElementById('finance-categories-empty').hidden=!!catLabels.length;
  destroyChart('categorias');
  const ctxCat = document.getElementById('chart-categorias');
  const legendEl = document.getElementById('categorias-legend');
  if (ctxCat) {
    if (catLabels.length) {
      _charts.categorias = new Chart(ctxCat, {
        type:'doughnut',
        data:{ labels: catLabels, datasets:[{ data: catValues, backgroundColor: catLabels.map(c=>catColors[c]||'#888780') }] },
        options:{ responsive:true, maintainAspectRatio:false, plugins:{ legend:{ display:false } } }
      });
      if (legendEl) {
        const total = catValues.reduce((a,b)=>a+b,0);
        legendEl.innerHTML = catLabels.map((c,i)=>{
          const pct = total>0 ? Math.round(catValues[i]/total*100) : 0;
          return `<span style="display:flex;align-items:center;gap:5px;font-size:11.5px;color:var(--muted2)">
            <span style="width:9px;height:9px;border-radius:3px;background:${catColors[c]||'#888780'}"></span>
            ${escapeHTML(c)} <span style="color:var(--muted)">${pct}%</span>
          </span>`;
        }).join('');
      }
    } else if (legendEl) {
      legendEl.innerHTML = '';
    }
  }

  // Expenses (do mês selecionado)
  document.getElementById('expense-badge').textContent = expensesInMonth.length;
  document.getElementById('expense-list').innerHTML = expensesInMonth.length
    ? expensesInMonth.map(exp=>`
      <div class="pending-item">
        <div>
          <div style="font-size:13px;font-weight:600">${escapeHTML(exp.description)}</div>
          <div style="font-size:11px;color:var(--muted);margin-top:1px;display:flex;align-items:center;gap:6px">
            <span>${fmtDate(exp.date)}</span>
            ${exp.category ? `<span style="background:var(--surface2);padding:1px 7px;border-radius:99px;font-size:10px;font-weight:600;color:var(--muted2)">${escapeHTML(exp.category)}</span>` : ''}
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:9px">
          <span style="font-size:13px;font-weight:700;color:var(--red)">-${fmt(exp.amount)}</span>
          <button onclick="deleteExpense(${jsArgument(exp.id)})"
            style="background:none;border:none;color:var(--muted);cursor:pointer;padding:4px;border-radius:6px;display:flex;transition:color .14s"
            onmouseenter="this.style.color='var(--red)'" onmouseleave="this.style.color='var(--muted)'" title="Excluir">
            <svg style="width:13px;height:13px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/></svg>
          </button>
        </div>
      </div>`).join('')
    : `<div class="empty-state" style="padding:28px 0">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="5" y1="12" x2="19" y2="12"/></svg>
        <span>Nenhuma despesa registrada</span>
      </div>`;
}


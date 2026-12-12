import {api} from './api.js';

const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)],id=x=>document.getElementById(x);

const BOOT_CACHE_KEY='callsheet_boot_cache_v5';
const MASTER_SYNC_MS=60000;

const esc=v=>String(v??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const proper=v=>String(v||'').toLowerCase().replace(/(^|[\s'-])([a-z])/g,(m,p,c)=>p+c.toUpperCase()).trim();
const plate=v=>String(v||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
const num=v=>Number(String(v||'').replace(/\D/g,''))||0;
const rp=v=>new Intl.NumberFormat('id-ID').format(num(v));
const norm=v=>String(v||'').toUpperCase().replace(/\([^)]*\)/g,'').replace(/\bBARU\b|\bSUNTER\b|\bDRAMAGA\b|\bCIKUPA\b/g,'').replace(/\s+/g,' ').trim();
const cleanJobOrder=v=>{const d=String(v||'').toUpperCase().replace(/^\s*JO\s*-?\s*/,'').replace(/\D/g,'');return d?'JO-'+d:''};

let DATA={areas:[],routes:[],crews:[],stores:[],overtimeReasons:[],masterVersion:''},step=1,SUMMARY=[],SUMMARY_AREA_TOTALS={},SUMMARY_MASTER_CREWS=[],DASHBOARD_ROLE='',DASHBOARD_ROWS=[],DASHBOARD_REFRESHING=false,DASHBOARD_ACTIVE_TAB='callsheet',DASHBOARD_UNREPORT_ROWS=[];

const state={odo:{},admin:false,syncTimer:null,syncingMaster:false,isCrewIdAdhoc:false,adhocEntries:[]};

let SUMMARY_AUTO_REFRESH_TIMER=null;

const COSTS=[['tkbm','Biaya TKBM'],['parking','Biaya Parkir Liar'],['giro','Biaya Giro'],['security','Biaya Keamanan'],['toll','Biaya Tol'],['other','Biaya Lain-lain']];

const STORE_TOLL_AREAS=['ADW SERANG','ADW RANGKAS'];
const SFP_ALLOWED_AREAS=['DPC Pondok Pinang','ADW Jakarta Timur A','ADW Jakarta Selatan','ADW Jakarta Pusat','ADW Bogor','DC Cikarang'];

const CREW_ID_ADHOC_LABEL='Crew ID - ADHOC';
const CREW_ID_ADHOC_BLOCKED=true;
const STORE_ID_ADHOC_LABEL='ID Toko - ADHOC';
const STORE_ID_ADHOC_BLOCKED=true;
const ADHOC_MENU_BLOCKED=true;
const isAdhocStoreText_=v=>{const s=String(v||'').trim().toUpperCase();return s==='ID ADHOC'||s==='ADHOC'||s===STORE_ID_ADHOC_LABEL.toUpperCase()||s.includes('ADHOC')};

const ADHOC_UNITS=['GMAX','L300','CDE','CDD','CBU','WB'];
const ADHOC_VENDORS=[
  'PT Cahya Bintang Logistik',
  'PT Kembang Arum Utama',
  'PT Solusindo Kencana Logistik',
  'ALP',
  '12 Logistics'
];

const isStoreTollArea=()=>STORE_TOLL_AREAS.includes(norm(id('area')?.value||''));
const isSfpAreaAllowed=()=>SFP_ALLOWED_AREAS.map(norm).includes(norm(id('area')?.value||''));

function syncSfpAvailability_(){
  const cb=id('choiceSfp');
  if(!cb)return;
  const allowed=isSfpAreaAllowed();
  const label=document.querySelector('label[for="choiceSfp"]')||cb.closest('label')||cb.parentElement;
  cb.disabled=!allowed;
  cb.setAttribute('aria-disabled',String(!allowed));
  if(label){
    label.classList.toggle('sfp-area-locked',!allowed);
    label.setAttribute('aria-disabled',String(!allowed));
    label.title=allowed?'Delivery SFP tersedia untuk area ini.':'Delivery SFP hanya tersedia untuk: '+SFP_ALLOWED_AREAS.join(', ');
    label.style.opacity=allowed?'':'0.45';
    label.style.filter=allowed?'':'grayscale(1)';
    label.style.cursor=allowed?'':'not-allowed';
  }
  if(!allowed&&cb.checked){
    cb.checked=false;
    syncModeSelection('sfp');
  }
}
const isAdhocChecked=()=>!ADHOC_MENU_BLOCKED&&!!id('choiceAdhoc')?.checked;
const isAdhocCrewText_=v=>{const s=String(v||'').trim().toUpperCase();return s==='ADHOC'||s===CREW_ID_ADHOC_LABEL.toUpperCase()||s.includes('ADHOC')};

function enforceAdhocMenuLock_(){
  if(!ADHOC_MENU_BLOCKED)return;
  const cb=id('choiceAdhoc');
  const lbl=document.querySelector('label[for="choiceAdhoc"]');
  if(cb){
    cb.checked=false;
    cb.disabled=true;
    cb.setAttribute('aria-disabled','true');
  }
  if(lbl){
    lbl.classList.add('modeChoiceDisabled');
    lbl.setAttribute('aria-disabled','true');
    const sm=lbl.querySelector('small');
    if(sm&&!sm.dataset.origText)sm.dataset.origText=sm.textContent;
    if(sm)sm.textContent='Diblokir sementara.';
  }
}

function bringDropdownToFront_(el){
  if(!el)return;
  el.style.zIndex='99999';
  let parent=el.parentElement,guard=0;
  while(parent&&parent!==document.body&&guard<8){
    const cs=getComputedStyle(parent);
    if(cs.position==='static')parent.style.position='relative';
    const z=parseInt(cs.zIndex,10);
    if(isNaN(z)||z<500)parent.style.zIndex='5000';
    if(cs.overflow==='hidden')parent.style.overflow='visible';
    parent=parent.parentElement;
    guard++;
  }
}

function setFieldLock_(el,locked){
  if(!el)return;
  if(locked){
    el.classList.add('is-locked');
    el.setAttribute('aria-disabled','true');
    if(el.tagName==='INPUT'||el.tagName==='TEXTAREA')el.readOnly=true;
    else if('disabled' in el)el.disabled=true;
  }else{
    el.classList.remove('is-locked');
    el.removeAttribute('aria-disabled');
    if(el.tagName==='INPUT'||el.tagName==='TEXTAREA')el.readOnly=false;
    else if('disabled' in el)el.disabled=false;
  }
}

function applyAdhocLocks_(){
  enforceAdhocMenuLock_();
  if(CREW_ID_ADHOC_BLOCKED&&state.isCrewIdAdhoc)state.isCrewIdAdhoc=false;
  const manualSlide1=!CREW_ID_ADHOC_BLOCKED&&!!state.isCrewIdAdhoc;
  ['plate','unit','vendor','timeIn'].forEach(fid=>{
    const el=id(fid);
    if(!el)return;
    setFieldLock_(el,!manualSlide1);
  });
  $$('[data-adhoc-lock="true"], #adhocLockedSection, .adhoc-locked-field').forEach(el=>{
    setFieldLock_(el,true);
    el.querySelectorAll('input,select,textarea,button').forEach(ch=>setFieldLock_(ch,true));
  });
  renderAdhocUnitSelect_();
  renderAdhocVendorSelect_();
}

function renderAdhocUnitSelect_(){
  const unitInput=id('unit');
  if(!unitInput)return;
  let sel=id('unitAdhocSelect');
  if(!sel){
    sel=document.createElement('select');
    sel.id='unitAdhocSelect';
    sel.className=unitInput.className||'';
    sel.innerHTML='<option value="">Pilih Tipe Unit</option>'+ADHOC_UNITS.map(u=>`<option value="${esc(u)}">${esc(u)}</option>`).join('');
    unitInput.parentNode.insertBefore(sel,unitInput.nextSibling);
  }
  if(!sel.dataset.bound){
    sel.dataset.bound='1';
    sel.addEventListener('change',()=>{
      unitInput.value=sel.value;
      unitInput.dispatchEvent(new Event('change',{bubbles:true}));
    });
  }
  if(!CREW_ID_ADHOC_BLOCKED&&state.isCrewIdAdhoc){
    unitInput.classList.add('hidden');
    sel.classList.remove('hidden');
    sel.disabled=false;
    const matched=ADHOC_UNITS.find(u=>u.toLowerCase()===String(unitInput.value||'').trim().toLowerCase());
    if(matched)sel.value=matched;
    else unitInput.value=sel.value||'';
  }else{
    sel.classList.add('hidden');
    sel.disabled=true;
    unitInput.classList.remove('hidden');
  }
}

function renderAdhocVendorSelect_(){
  const vendorInput=id('vendor');
  if(!vendorInput)return;
  let sel=id('vendorAdhocSelect');
  if(!sel){
    sel=document.createElement('select');
    sel.id='vendorAdhocSelect';
    sel.className=vendorInput.className||'';
    sel.innerHTML='<option value="">Pilih Vendor ADHOC</option>'+ADHOC_VENDORS.map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join('');
    vendorInput.parentNode.insertBefore(sel,vendorInput.nextSibling);
  }
  if(!sel.dataset.bound){
    sel.dataset.bound='1';
    sel.addEventListener('change',()=>{
      vendorInput.value=sel.value;
      vendorInput.dispatchEvent(new Event('change',{bubbles:true}));
    });
  }
  if(!CREW_ID_ADHOC_BLOCKED&&state.isCrewIdAdhoc){
    vendorInput.classList.add('hidden');
    sel.classList.remove('hidden');
    sel.disabled=false;
    const matched=ADHOC_VENDORS.find(v=>v.toLowerCase()===String(vendorInput.value||'').trim().toLowerCase());
    if(matched)sel.value=matched;
    else vendorInput.value=sel.value||'';
  }else{
    sel.classList.add('hidden');
    sel.disabled=true;
    vendorInput.classList.remove('hidden');
  }
}

function blockCrewIdAdhocSelection_(showMsg=true){
  deactivateCrewIdAdhoc_();
  if(id('crewId')&&isAdhocCrewText_(id('crewId').value))id('crewId').value='';
  if(id('driver')&&isAdhocCrewText_(id('driver').value))id('driver').value='';
  ['plate','unit','vendor','timeIn'].forEach(f=>{if(id(f))id(f).value=''});
  if(showMsg)toast('Opsi Crew ID - ADHOC sedang diblokir sementara.');
}

function activateCrewIdAdhoc_(){
  if(CREW_ID_ADHOC_BLOCKED){
    blockCrewIdAdhocSelection_(true);
    return;
  }
  state.isCrewIdAdhoc=true;
  if(id('crewId'))id('crewId').value=CREW_ID_ADHOC_LABEL;
  if(id('driver')&&isAdhocCrewText_(id('driver').value))id('driver').value='';
  ['driver','plate','unit','vendor','timeIn'].forEach(fid=>{
    const el=id(fid);
    if(!el)return;
    setFieldLock_(el,false);
  });
  renderAdhocUnitSelect_();
  renderAdhocVendorSelect_();
}

function deactivateCrewIdAdhoc_(){
  state.isCrewIdAdhoc=false;
  if(id('unitAdhocSelect'))id('unitAdhocSelect').value='';
  if(id('vendorAdhocSelect'))id('vendorAdhocSelect').value='';
  applyAdhocLocks_();
}

function isStrictRegularListActive_(){
  return CREW_ID_ADHOC_BLOCKED || (!state.isCrewIdAdhoc && !isAdhocChecked());
}

function enforceStrictRegularCrew_(){
  if(!isStrictRegularListActive_())return;
  const crewEl=id('crewId'),driverEl=id('driver');
  if(!crewEl||!driverEl)return;
  const list=areaCrews();
  const cVal=String(crewEl.value||'').trim().toLowerCase();
  const dVal=String(driverEl.value||'').trim().toLowerCase();
  if(!cVal&&!dVal)return;
  if(isAdhocCrewText_(cVal)||isAdhocCrewText_(dVal)){
    if(CREW_ID_ADHOC_BLOCKED)blockCrewIdAdhocSelection_(false);
    else activateCrewIdAdhoc_();
    return;
  }
  const matched=list.find(x=>
    (cVal&&String(x.crewId||'').trim().toLowerCase()===cVal)||
    (dVal&&String(x.driver||'').trim().toLowerCase()===dVal)
  );
  if(matched){
    applyCrewSelection_(matched);
  }else{
    crewEl.value='';
    driverEl.value='';
    ['plate','unit','vendor','timeIn'].forEach(f=>{if(id(f))id(f).value=''});
  }
}

function blockAdhocStoreSelection_(b,showMsg=true){
  if(b){
    b._isAdhocStore=false;
    const sidEl=b.querySelector('.sid');
    const snameEl=b.querySelector('.sname');
    if(sidEl&&isAdhocStoreText_(sidEl.value))sidEl.value='';
    if(snameEl&&isAdhocStoreText_(snameEl.value))snameEl.value='';
    resetStorePricing_(b);
  }
  if(showMsg)toast('Opsi ID Toko - ADHOC sedang diblokir sementara.');
}

function activateAdhocStoreCard_(b){
  if(STORE_ID_ADHOC_BLOCKED){
    blockAdhocStoreSelection_(b,true);
    return;
  }
  if(!b)return;
  b._isAdhocStore=true;
  const sidEl=b.querySelector('.sid');
  const snameEl=b.querySelector('.sname');
  if(sidEl)sidEl.value=STORE_ID_ADHOC_LABEL;
  if(snameEl&&isAdhocStoreText_(snameEl.value))snameEl.value='';
  resetStorePricing_(b);
  const tkbmLimitText=b.querySelector('[data-cost=tkbm] .tkbmLimitText');
  if(tkbmLimitText)tkbmLimitText.textContent='Mode ID ADHOC · Input nama toko & biaya manual';
  const parkingLimitText=b.querySelector('[data-cost=parking] .parkingLimitText');
  if(parkingLimitText)parkingLimitText.textContent='Mode ID ADHOC · Input manual';
}

function enforceStrictStoreCard_(b){
  if(!b)return;
  const sidEl=b.querySelector('.sid'),snameEl=b.querySelector('.sname');
  if(!sidEl||!snameEl)return;
  const sVal=String(sidEl.value||'').trim();
  const nVal=String(snameEl.value||'').trim();
  if(!sVal&&!nVal){
    b._isAdhocStore=false;
    return;
  }
  if(STORE_ID_ADHOC_BLOCKED&&isAdhocStoreText_(sVal)){
    blockAdhocStoreSelection_(b,false);
    return;
  }
  if(b._isAdhocStore||isAdhocStoreText_(sVal)){
    b._isAdhocStore=true;
    if(sidEl.value!==STORE_ID_ADHOC_LABEL)sidEl.value=STORE_ID_ADHOC_LABEL;
    return;
  }
  const sLower=sVal.toLowerCase();
  const nLower=nVal.toLowerCase();
  const list=areaStores();
  const matched=list.find(x=>
    (sLower&&String(x.id||'').trim().toLowerCase()===sLower)||
    (nLower&&String(x.name||'').trim().toLowerCase()===nLower)
  );
  if(matched){
    b._isAdhocStore=false;
    sidEl.value=matched.id;
    snameEl.value=matched.name;
    if(!b._store||String(b._store.id||'').toLowerCase()!==String(matched.id||'').toLowerCase()){
      applyStorePricing(b,matched);
    }
  }else{
    b._isAdhocStore=false;
    sidEl.value='';
    snameEl.value='';
    resetStorePricing_(b);
  }
}

function renderAdhocTable_(){
  const table=id('adhocTable')||document.querySelector('[data-adhoc-table]');
  if(!table)return;
  if(!table.querySelector('thead')){
    table.innerHTML='<thead><tr><th>No</th><th>Tanggal</th><th>Crew ID</th><th>Nama Driver</th><th>Vendor</th><th>No. Job Order</th><th>ID Toko</th><th>Nama Toko</th></tr></thead><tbody></tbody>';
  }
  const tbody=id('adhocTableBody')||table.querySelector('tbody');
  if(!tbody)return;
  const rows=state.adhocEntries||[];
  if(!rows.length){
    tbody.innerHTML='<tr><td colspan="8" style="text-align:center;color:#64748b;">Belum ada data ADHOC.</td></tr>';
    return;
  }
  tbody.innerHTML=rows.map((r,idx)=>`<tr>
    <td>${idx+1}</td>
    <td>${esc(r.date||'-')}</td>
    <td>${esc(r.crewId||'-')}</td>
    <td>${esc(r.driver||'-')}</td>
    <td>${esc(r.vendor||'-')}</td>
    <td>${esc(r.jobOrder||'-')}</td>
    <td>${esc(r.storeId||'-')}</td>
    <td>${esc(r.storeName||'-')}</td>
  </tr>`).join('');
}

function recordAdhocEntriesFromPayload_(p){
  if(!p||!p.adhoc||!Array.isArray(p.stores))return;
  p.stores.forEach(st=>{
    state.adhocEntries.push({
      date:p.header?.date||'',
      crewId:p.header?.crewId||'',
      driver:p.header?.driver||'',
      vendor:p.header?.vendor||'',
      jobOrder:st.jobOrder||'',
      storeId:st.id||'',
      storeName:st.name||''
    });
  });
  renderAdhocTable_();
}

function updateStoreTollVisibility(){
  const special=isStoreTollArea(),mutation=!!id('mutation')?.checked;
  $$('.storeCard [data-cost=toll]').forEach(row=>{
    row.classList.toggle('hidden',!(special||mutation));
    const label=row.querySelector('label');
    if(label)label.textContent=special?'Toll (Opsional)':'Biaya Tol';
    const dual=row.querySelector('.dual'),fu=row.querySelector('.fu'),fc=row.querySelector('.fc'),preview=row.querySelector('.preview');
    if(special){
      dual?.classList.add('hidden');fu?.classList.add('hidden');fc?.classList.add('hidden');preview?.classList.add('hidden');
      let hint=row.querySelector('.tollOptionalHint');
      if(!hint){hint=document.createElement('div');hint.className='tollOptionalHint';hint.style.cssText='font-size:11px;color:#94a3b8;margin-top:5px';hint.textContent='Opsional · isi nominal jika ada';row.querySelector('.money')?.after(hint)}
      const input=row.querySelector('.cost');if(input)input.placeholder='xx.xxx.xxx';
    }else{
      dual?.classList.remove('hidden');fu?.classList.remove('hidden');fc?.classList.remove('hidden');
      row.querySelector('.tollOptionalHint')?.remove();
      const input=row.querySelector('.cost');if(input)input.placeholder='0';
    }
  });
}

function toast(m){const t=id('toast');t.textContent=m;t.style.display='block';clearTimeout(t._);t._=setTimeout(()=>t.style.display='none',3900)}

function updateDeviceClock(){const el=id('stepBadge');if(el)el.textContent=new Intl.DateTimeFormat('id-ID',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date()).replace(/\./g,':')}

function show(n){step=n;$$('.screen').forEach(x=>x.classList.toggle('active',+x.dataset.step===n));id('progress').style.width=`${n*33.33}%`;id('back').style.visibility=n===1?'hidden':'visible';id('next').style.display=n===3?'none':'block';enforceAdhocMenuLock_();if(n===2)syncMasterRealtime(true);if(n===3)summary();scrollTo({top:0,behavior:'smooth'})}

function jobValues(){return $$('.jobInput').map(x=>'JO-'+x.value.replace(/\D/g,''))}

function addJob(value=''){const n=$$('.jobRow').length+1,d=document.createElement('div');d.className='jobRow';d.innerHTML=`<span class="ritLabel">Rit ${n}</span><div class="joPrefix"><b>JO-</b><input class="jobInput" inputmode="numeric" value="${esc(value)}"></div><button type="button" class="jobPlus" title="Tambah Job Order">＋</button>${n>1?'<button type="button" class="removeBtn">×</button>':'<span></span>'}`;id('jobOrders').append(d);d.querySelector('.jobInput').oninput=e=>{e.target.value=e.target.value.replace(/\D/g,'');syncRitase()};d.querySelector('.jobPlus').onclick=()=>addJob();d.querySelector('.removeBtn')?.addEventListener('click',()=>{d.remove();renumberJobs();syncRitase()});syncRitase()}

function renumberJobs(){$$('.jobRow').forEach((x,i)=>x.querySelector('.ritLabel').textContent='Rit '+(i+1))}

function mutationRouteOptions_(placeholder){
  const routes=(DATA.routes||[]).filter(Boolean);
  return `<option value="">${esc(placeholder)}</option>`+routes.map(x=>`<option value="${esc(x)}">${esc(x)}</option>`).join('');
}

function mutationMarkup(){
  const fromOptions=mutationRouteOptions_('— Pilih Area Asal —');
  const toOptions=mutationRouteOptions_('— Pilih Area Tujuan —');
  id('mutationRows').innerHTML=`
    <div class="mutationRowV2 mutationNoJo">
      <div class="field jobOrderField mutationJobOrderField"><label>No. Job Order <small>(Opsional)</small></label><div class="joInputWrap"><b>JO-</b><input class="mutationJobOrder" inputmode="numeric" maxlength="20" placeholder="Nomor Job Order"></div></div>
      <div class="mutRoute">
        <label class="req">Dari</label>
        <select class="mutFrom" required>${fromOptions}</select>
      </div>
      <div class="mutRoute">
        <label class="req">Tujuan</label>
        <div class="destinationsV2">
          <div class="destinationLine">
            <select class="mutTo" required>${toOptions}</select>
            <button type="button" class="addDestMini">＋</button>
          </div>
        </div>
      </div>
      <div class="mutTollWrap">
        <label for="mutToll">Nominal Toll</label>
        <div class="money">
          <b>Rp</b>
          <input id="mutToll" class="mutToll" inputmode="numeric" value="0" placeholder="0">
        </div>
      </div>
    </div>`;
  const row=id('mutationRows').querySelector('.mutationRowV2');
  const joInput=row.querySelector('.mutationJobOrder');
  if(joInput)joInput.oninput=e=>{e.target.value=e.target.value.replace(/\D/g,'')};
  row.querySelector('.addDestMini').onclick=()=>addMutationDestination(row);
  const tollInput=row.querySelector('.mutToll');
  tollInput.oninput=e=>{e.target.value=rp(e.target.value)};
}

function addMutationDestination(row){
  const d=document.createElement('div');
  d.className='destinationLine';
  d.innerHTML=`<select class="mutTo" required>${mutationRouteOptions_('— Pilih Area Tujuan —')}</select><button type="button" class="removeBtn">×</button>`;
  row.querySelector('.destinationsV2').append(d);
  d.querySelector('button').onclick=()=>d.remove();
}

function syncRitaseLabelsOnly(){$$('.storeCard').forEach((b,i)=>{const ri=Math.min(i,Math.max(0,jobValues().length-1)),j=jobValues()[ri]||'';b.querySelector('.ritChip').textContent='Rit '+(ri+1);const jc=b.querySelector('.joChip');if(jc)jc.textContent=j})}

function syncRitase(){$$('.storeCard').forEach((b,i)=>{const ri=Math.min(i,Math.max(0,jobValues().length-1)),j=jobValues()[ri]||'';b.querySelector('.ritChip').textContent='Rit '+(ri+1);const jc=b.querySelector('.joChip');if(jc)jc.textContent=j})}

function areaCrews(){
  let all=(DATA.crews||[]).filter(x=>!isAdhocCrewText_(x.crewId)&&!isAdhocCrewText_(x.driver));
  const selectedArea=String(id('area')?.value||'').trim();
  if(id('choiceSfp')?.checked){
    const allowed=SFP_ALLOWED_AREAS.map(norm);
    all=all.filter(x=>allowed.includes(norm(x.appArea||x.area)));
  }
  if(!selectedArea)return all;
  const target=norm(selectedArea);
  const filtered=all.filter(x=>{
    const a1=norm(x.appArea);
    const a2=norm(x.area);
    return a1===target||a2===target||(a1&&target&&(a1.includes(target)||target.includes(a1)))||(a2&&target&&(a2.includes(target)||target.includes(a2)));
  });
  return filtered.length?filtered:all;
}

function areaStores(){
  const all=DATA.stores||[];
  const selectedArea=String(id('area')?.value||'').trim();
  if(!selectedArea)return all;
  const target=norm(selectedArea);
  const filtered=all.filter(x=>{
    const a1=norm(x.appArea);
    const a2=norm(x.area);
    return a1===target||a2===target||(a1&&target&&(a1.includes(target)||target.includes(a1)))||(a2&&target&&(a2.includes(target)||target.includes(a2)));
  });
  return filtered.length?filtered:all;
}

function hideAllLookupSuggests_(exceptEl=null){
  $$('.storeSuggestList,.crewSuggestList').forEach(el=>{
    if(el!==exceptEl)el.classList.add('hidden');
  });
}

function applyCrewSelection_(c){
  if(!c)return;
  if(c.isBlocked||c.isAdhocOption||isAdhocCrewText_(c.crewId)||isAdhocCrewText_(c.driver)){
    if(CREW_ID_ADHOC_BLOCKED||c.isBlocked){
      blockCrewIdAdhocSelection_(true);
      return;
    }
    activateCrewIdAdhoc_();
    return;
  }
  deactivateCrewIdAdhoc_();
  id('crewId').value=c.crewId||'';
  id('driver').value=c.driver||'';
  id('plate').value=c.plate||'';
  id('unit').value=c.unit||'';
  id('vendor').value=c.vendor||'';
  autoTime(c);
}

function renderCrewSuggest_(sourceKey,queryText){
  const inputEl=id(sourceKey==='crewId'?'crewId':'driver');
  const fieldEl=inputEl?.closest('.field');
  if(!fieldEl)return;
  const listEl=fieldEl.querySelector(`.crewSuggestList[data-for="${sourceKey}"]`);
  if(!listEl)return;
  const adhocEntry={
    crewId:CREW_ID_ADHOC_LABEL,
    driver:CREW_ID_ADHOC_BLOCKED?'Diblokir sementara':'Input Manual ADHOC',
    plate:'',
    unit:'',
    vendor:'',
    isAdhocOption:true,
    isBlocked:CREW_ID_ADHOC_BLOCKED
  };
  const crews=[adhocEntry,...areaCrews()];
  const q=String(queryText||'').trim().toLowerCase();
  const matches=q
    ?crews.filter(c=>String(c.crewId||'').toLowerCase().includes(q)||String(c.driver||'').toLowerCase().includes(q)||String(c.plate||'').toLowerCase().includes(q))
    :crews;
  const limited=matches.slice(0,40);
  if(!limited.length){
    listEl.innerHTML=`<div class="storeSuggestEmpty">Crew / Driver tidak ditemukan (${crews.length-1} data master)</div>`;
    bringDropdownToFront_(listEl);
    listEl.classList.remove('hidden');
    return;
  }
  listEl.innerHTML=limited.map((c,idx)=>{
    const blocked=!!c.isBlocked;
    return `<button type="button" class="storeSuggestItem${blocked?' is-disabled':''}" data-idx="${idx}"${blocked?' aria-disabled="true"':''}><span class="ssId">${esc(c.crewId||'-')}</span><span class="ssName">${esc(c.driver||'-')}${c.plate?' · '+esc(c.plate):''}</span></button>`;
  }).join('');
  listEl._items=limited;
  listEl.querySelectorAll('.storeSuggestItem').forEach(btn=>{
    const pick=ev=>{
      ev.preventDefault();
      ev.stopPropagation();
      const chosen=listEl._items?.[Number(btn.dataset.idx)];
      if(!chosen)return;
      if(chosen.isBlocked||chosen.isAdhocOption||isAdhocCrewText_(chosen.crewId)){
        if(CREW_ID_ADHOC_BLOCKED||chosen.isBlocked){
          toast('Opsi Crew ID - ADHOC sedang diblokir sementara.');
          hideAllLookupSuggests_();
          return;
        }
      }
      applyCrewSelection_(chosen);
      hideAllLookupSuggests_();
    };
    btn.addEventListener('pointerdown',pick);
    btn.addEventListener('click',pick);
  });
  bringDropdownToFront_(listEl);
  listEl.classList.remove('hidden');
}

function setupCrewRealtimeLookup(){
  const crewInput=id('crewId');
  const driverInput=id('driver');
  if(!crewInput||!driverInput||crewInput.dataset.realtimeWired)return;
  crewInput.dataset.realtimeWired='1';
  driverInput.dataset.realtimeWired='1';

  [
    ['crewId',crewInput,'Ketik Crew ID'],
    ['driver',driverInput,'Cari / ketik Nama Driver...']
  ].forEach(([key,el,ph])=>{
    el.removeAttribute('list');
    el.setAttribute('autocomplete','off');
    el.setAttribute('autocorrect','off');
    el.setAttribute('spellcheck','false');
    if(!el.placeholder)el.placeholder=ph;
    const field=el.closest('.field');
    if(field){
      field.classList.add('crewLookupField');
      if(!field.querySelector(`.crewSuggestList[data-for="${key}"]`)){
        const box=document.createElement('div');
        box.className='crewSuggestList hidden';
        box.dataset.for=key;
        field.append(box);
      }
    }
    const syncCrewRealtime=(rawVal,forceFill=false,showSuggest=true)=>{
      const val=String(rawVal||'').trim();
      if(isAdhocCrewText_(val)){
        if(CREW_ID_ADHOC_BLOCKED){
          blockCrewIdAdhocSelection_(forceFill);
          if(forceFill)hideAllLookupSuggests_();
          return;
        }
        activateCrewIdAdhoc_();
        if(forceFill)hideAllLookupSuggests_();
        return;
      }
      if(!CREW_ID_ADHOC_BLOCKED&&state.isCrewIdAdhoc&&key==='driver'){
        return;
      }
      if(!val){
        if(state.isCrewIdAdhoc&&key==='crewId')deactivateCrewIdAdhoc_();
        const otherEl=key==='crewId'?driverInput:crewInput;
        if(otherEl&&!otherEl.value.trim()){
          ['plate','unit','vendor','timeIn'].forEach(f=>{if(id(f))id(f).value=''});
        }
        if(showSuggest)renderCrewSuggest_(key,'');
        return;
      }
      const lower=val.toLowerCase();
      const list=areaCrews();
      const exact=list.find(x=>String(x[key]||'').trim().toLowerCase()===lower);
      if(exact){
        applyCrewSelection_(exact);
        if(forceFill)hideAllLookupSuggests_();
        else if(showSuggest)renderCrewSuggest_(key,val);
        return;
      }
      if(forceFill){
        const partial=list.find(x=>String(x[key]||'').trim().toLowerCase().includes(lower));
        if(partial)applyCrewSelection_(partial);
        else if(isStrictRegularListActive_())enforceStrictRegularCrew_();
        hideAllLookupSuggests_();
        return;
      }
      if(showSuggest)renderCrewSuggest_(key,val);
    };
    el.addEventListener('focus',()=>{
      const box=el.closest('.field')?.querySelector(`.crewSuggestList[data-for="${key}"]`);
      hideAllLookupSuggests_(box);
      renderCrewSuggest_(key,el.value);
    });
    el.addEventListener('input',e=>syncCrewRealtime(e.target.value,false,true));
    el.addEventListener('change',e=>syncCrewRealtime(e.target.value,true,false));
    el.addEventListener('blur',()=>setTimeout(()=>{
      el.closest('.field')?.querySelector(`.crewSuggestList[data-for="${key}"]`)?.classList.add('hidden');
      if(isStrictRegularListActive_())enforceStrictRegularCrew_();
    },180));
  });
}

function refreshCrewLists(){
  setupCrewRealtimeLookup();
  const c=areaCrews();
  const adhocOpt=CREW_ID_ADHOC_BLOCKED?'':`<option value="${esc(CREW_ID_ADHOC_LABEL)}">Input Manual ADHOC</option>`;
  if(id('crewList'))id('crewList').innerHTML=adhocOpt+c.map(x=>`<option value="${esc(x.crewId)}">${esc(x.driver)}</option>`).join('');
  if(id('driverList'))id('driverList').innerHTML=c.map(x=>`<option value="${esc(x.driver)}">${esc(x.crewId)}</option>`).join('');
  const openCrew=document.querySelector('.crewSuggestList[data-for="crewId"]:not(.hidden)');
  if(openCrew)renderCrewSuggest_('crewId',id('crewId').value);
  const openDriver=document.querySelector('.crewSuggestList[data-for="driver"]:not(.hidden)');
  if(openDriver)renderCrewSuggest_('driver',id('driver').value);
}

function refreshArea(){
  ['crewId','driver','plate','unit','vendor','timeIn'].forEach(x=>id(x).value='');
  deactivateCrewIdAdhoc_();
  syncSfpAvailability_();
  refreshCrewLists();
  refreshStoreLists();
  updateStoreTollVisibility();
}

function pickCrew(k){
  const raw=String(id(k==='crewId'?'crewId':'driver').value||'').trim();
  if(isAdhocCrewText_(raw)){
    if(CREW_ID_ADHOC_BLOCKED)blockCrewIdAdhocSelection_(true);
    else activateCrewIdAdhoc_();
    return;
  }
  const c=areaCrews().find(x=>String(x[k]).toLowerCase()===raw.toLowerCase());
  if(c)applyCrewSelection_(c);
}

function autoTime(c){id('timeIn').value='';if(!id('date').value||!c)return;const day=new Date(id('date').value+'T00:00:00').getDay(),i=[6,0,1,2,3,4,5][day],raw=normalizeClockText_(c.schedule?.[i]??''),m=raw.match(/(\d{1,2})[:.](\d{2})/);if(m){id('timeIn').value=m[1].padStart(2,'0')+':'+m[2];updateOvertimeReason();return}const digits=raw.replace(/\D/g,'');if(digits.length===3||digits.length===4){const x=digits.padStart(4,'0');id('timeIn').value=x.slice(0,2)+':'+x.slice(2)}updateOvertimeReason()}

function updateKmWarning(){
  const startEl=id('kmStart'),endEl=id('kmEnd');
  if(!startEl||!endEl)return;
  const host=endEl.closest('.field')||endEl.parentElement;
  if(!host)return;
  let warn=id('kmDiffWarning');
  if(!warn){
    warn=document.createElement('div');
    warn.id='kmDiffWarning';
    warn.className='kmDiffWarning hidden';
    host.append(warn);
  }
  const a=num(startEl.value),b=num(endEl.value),diff=b-a;
  if(a>0&&b>a&&diff>150){
    warn.textContent=`Total ${diff.toLocaleString('id-ID')}KM, apakah anda yakin??`;
    warn.classList.remove('hidden');
  }else{
    warn.textContent='';
    warn.classList.add('hidden');
  }
}

async function compress(file){
  if(!file)throw new Error('File foto tidak ditemukan.');
  const source=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(new Error('Gagal membaca foto.'));r.readAsDataURL(file)});
  const img=await new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=()=>reject(new Error('Foto tidak dapat dibuka.'));im.src=source});
  const maxEdge=1280,scale=Math.min(1,maxEdge/Math.max(img.naturalWidth||img.width,img.naturalHeight||img.height));
  const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round((img.naturalWidth||img.width)*scale));canvas.height=Math.max(1,Math.round((img.naturalHeight||img.height)*scale));
  const ctx=canvas.getContext('2d',{alpha:false});ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(img,0,0,canvas.width,canvas.height);
  return canvas.toDataURL('image/jpeg',.35);
}

const pendingPhotoTasks=new Set();

function setPhoto(file,target,store,key){
  if(!file)return Promise.resolve();
  if(store){
    store._photoErrors=store._photoErrors||{};
    delete store._photoErrors[key];
  }else{
    state.odoErrors=state.odoErrors||{};
    delete state.odoErrors[key];
  }
  const task=compress(file).then(data=>{
    if(!data||typeof data!=='string'||!data.startsWith('data:image/'))throw new Error('Hasil kompresi foto tidak valid.');
    if(store)store._photos[key]=data;else state.odo[key]=data;
    target.src=data;target.classList.remove('hidden');return data;
  }).catch(err=>{
    const message=(err&&err.message)||String(err||'Gagal memproses foto.');
    if(store)store._photoErrors[key]=message;else state.odoErrors[key]=message;
    toast('Foto '+key+' gagal diproses: '+message+'. Silakan pilih ulang foto tersebut.');
    return null;
  }).finally(()=>pendingPhotoTasks.delete(task));
  pendingPhotoTasks.add(task);return task;
}

async function waitForPhotoCompression(){
  while(pendingPhotoTasks.size){
    const batch=[...pendingPhotoTasks];
    await Promise.all(batch);
  }
  const errors=[];
  Object.keys(state.odoErrors||{}).forEach(k=>errors.push('Odometer '+k+': '+state.odoErrors[k]));
  if(id('choiceStore')?.checked||isAdhocChecked()){
    $$('.storeCard').forEach((card,index)=>{
      Object.keys(card._photoErrors||{}).forEach(k=>errors.push('Rit '+(index+1)+' / '+k+': '+card._photoErrors[k]));
    });
  }
  if(errors.length)throw new Error('Ada foto yang gagal dikompresi. '+errors.join(' | '));
  const odoChecks=[['odoStartUpload','start'],['odoEndUpload','end']];
  odoChecks.forEach(([inputId,key])=>{
    const input=id(inputId);
    if(input&&input.files&&input.files.length&&!state.odo[key])errors.push('Foto odometer '+key+' belum siap.');
  });
  if(id('choiceStore')?.checked||isAdhocChecked()){
    $$('.storeCard').forEach((card,index)=>{
      card.querySelectorAll('[data-cost]').forEach(row=>{
        const key=row.dataset.cost;
        const selected=row.querySelector('.fu')?.files?.length||row.querySelector('.fc')?.files?.length;
        if(selected&&!card._photos?.[key])errors.push('Foto Rit '+(index+1)+' '+key+' belum siap.');
      });
    });
  }
  if(errors.length)throw new Error(errors.join(' | '));
}

function storeCard(){
  const i=$$('.storeCard').length,ritIndex=i,box=document.createElement('div');
  box.className='storeCard';
  box._photos={};
  box.innerHTML=`<div class="storeHead"><b>Toko ${i+1}</b>${i?'<button class="removeBtn" type="button">×</button>':''}</div><div class="storeMeta"><span class="metaChip ritChip">Rit ${ritIndex+1}</span></div><div class="grid"><div class="field jobOrderField"><label>No. Job Order <small>(Opsional)</small></label><div class="joInputWrap"><b>JO-</b><input class="storeJobOrder" inputmode="numeric" maxlength="20" placeholder="Nomor Job Order"></div></div><div class="field storeLookupField"><label class="req">ID Toko</label><input class="sid" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" placeholder="Cari ID Toko..."><div class="storeSuggestList hidden" data-for="id"></div></div><div class="field storeLookupField"><label class="req">Nama Toko</label><input class="sname" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="Cari / ketik Nama Toko..."><div class="storeSuggestList hidden" data-for="name"></div></div></div><div class="costGrid">${COSTS.map(([k,l])=>`<div class="costBox" data-cost="${k}"><label>${l}</label>${k==='tkbm'?'<div class="manualTkbm"><div class="money"><b>Rp</b><input class="cost" inputmode="numeric" value="0"></div><div class="tkbmLimitText"></div></div><div class="boxTkbm hidden"><div class="boxQtyWrap"><input class="boxQty" inputmode="numeric" value=""><div class="boxQtyCaption">Total Box</div></div><div><div class="money"><b>Rp</b><input class="boxTkbmValue tkbmReadonly" readonly value="0"></div><div class="boxRate"></div></div></div>':'<div class="money"><b>Rp</b><input class="cost" inputmode="numeric" value="0"></div>'}${k==='parking'?'<div class="parkingLimitText"></div>':''}<div class="dual"><button class="photoBtn upload" type="button">Upload</button><button class="photoBtn camera" type="button">Camera</button></div><input class="fileHidden fu" type="file" accept="image/*"><input class="fileHidden fc" type="file" accept="image/*" capture="environment"><img class="preview hidden"></div>`).join('')}</div>`;
  id('stores').append(box);
  const joInput=box.querySelector('.storeJobOrder');
  if(joInput)joInput.oninput=e=>{e.target.value=e.target.value.replace(/\D/g,'')};
  wireStore(box);
  updateStoreTollVisibility();
  return box;
}

function resetStorePricing_(b){
  b._store=null;
  const row=b.querySelector('[data-cost=tkbm]');
  if(row){
    row.querySelector('.boxTkbm')?.classList.add('hidden');
    row.querySelector('.manualTkbm')?.classList.remove('hidden');
    const cost=row.querySelector('.cost');
    if(cost){cost.readOnly=false;cost.value='0'}
    const boxValue=row.querySelector('.boxTkbmValue');
    if(boxValue)boxValue.value='0';
    const limitText=row.querySelector('.tkbmLimitText');
    if(limitText){limitText.textContent='';limitText.classList.remove('limitExceeded')}
  }
  const parkingRow=b.querySelector('[data-cost=parking]');
  if(parkingRow){
    const parkingInput=parkingRow.querySelector('.cost');
    if(parkingInput){parkingInput.readOnly=false;parkingInput.value='0'}
    const parkingText=parkingRow.querySelector('.parkingLimitText');
    if(parkingText){parkingText.textContent='';parkingText.classList.remove('limitExceeded')}
  }
  const otherInput=b.querySelector('[data-cost=other] .cost');
  if(otherInput){otherInput.readOnly=false;otherInput.value='0'}
}

function renderStoreSuggest_(b,sourceKey,queryText){
  const listEl=b.querySelector(`.storeSuggestList[data-for="${sourceKey}"]`);
  if(!listEl)return;
  const adhocStoreOption={id:STORE_ID_ADHOC_LABEL,name:'Ketik Nama Toko Manual (ADHOC)',isAdhocStoreOption:true,isBlocked:STORE_ID_ADHOC_BLOCKED};
  const showAdhocOption=(sourceKey==='id'||isAdhocChecked()||state.isCrewIdAdhoc)&&!STORE_ID_ADHOC_BLOCKED;
  const baseStores=showAdhocOption?[adhocStoreOption,...areaStores()]:areaStores();
  const q=String(queryText||'').trim().toLowerCase();
  const matches=q
    ?baseStores.filter(s=>String(s.id||'').toLowerCase().includes(q)||String(s.name||'').toLowerCase().includes(q))
    :baseStores;
  const limited=matches.slice(0,40);
  if(!limited.length){
    listEl.innerHTML=`<div class="storeSuggestEmpty">Toko tidak ditemukan (${areaStores().length} data master)</div>`;
    bringDropdownToFront_(listEl);
    listEl.classList.remove('hidden');
    return;
  }
  listEl.innerHTML=limited.map((s,idx)=>`<button type="button" class="storeSuggestItem" data-idx="${idx}"><span class="ssId">${esc(s.id)}</span><span class="ssName">${esc(s.name)}</span></button>`).join('');
  listEl._items=limited;
  listEl.querySelectorAll('.storeSuggestItem').forEach(btn=>{
    const pick=ev=>{
      ev.preventDefault();
      ev.stopPropagation();
      const chosen=listEl._items?.[Number(btn.dataset.idx)];
      if(!chosen)return;
      if(chosen.isAdhocStoreOption||isAdhocStoreText_(chosen.id)){
        if(STORE_ID_ADHOC_BLOCKED||chosen.isBlocked){
          blockAdhocStoreSelection_(b,true);
          hideAllLookupSuggests_();
          return;
        }
        activateAdhocStoreCard_(b);
        hideAllLookupSuggests_();
        b.querySelector('.sname')?.focus();
        return;
      }
      b._isAdhocStore=false;
      b.querySelector('.sid').value=chosen.id;
      b.querySelector('.sname').value=chosen.name;
      applyStorePricing(b,chosen);
      hideAllLookupSuggests_();
    };
    btn.addEventListener('pointerdown',pick);
    btn.addEventListener('click',pick);
  });
  bringDropdownToFront_(listEl);
  listEl.classList.remove('hidden');
}

function wireStore(b){
  b.querySelector('.removeBtn')?.addEventListener('click',()=>{b.remove();$$('.storeCard').forEach((x,i)=>x.querySelector('.storeHead b').textContent='Toko '+(i+1));syncRitase()});
  const sidEl=b.querySelector('.sid');
  const snameEl=b.querySelector('.sname');
  const syncRealtime=(sourceKey,rawVal,forceFill=false,showSuggest=true)=>{
    const val=String(rawVal||'').trim();
    if(sourceKey==='id'&&isAdhocStoreText_(val)){
      if(STORE_ID_ADHOC_BLOCKED){
        blockAdhocStoreSelection_(b,forceFill);
        if(forceFill)hideAllLookupSuggests_();
        return;
      }
      activateAdhocStoreCard_(b);
      if(forceFill)hideAllLookupSuggests_();
      return;
    }
    if(b._isAdhocStore&&sourceKey==='name'){
      return;
    }
    if(!val){
      if(sourceKey==='id')b._isAdhocStore=false;
      const otherEl=sourceKey==='id'?snameEl:sidEl;
      if(otherEl&&!otherEl.value.trim())resetStorePricing_(b);
      if(showSuggest)renderStoreSuggest_(b,sourceKey,'');
      return;
    }
    const lower=val.toLowerCase();
    const list=areaStores();
    const exact=list.find(x=>String(x[sourceKey]||'').trim().toLowerCase()===lower);
    if(exact){
      b._isAdhocStore=false;
      if(sourceKey==='id'&&snameEl.value!==exact.name)snameEl.value=exact.name;
      if(sourceKey==='name'&&sidEl.value!==exact.id)sidEl.value=exact.id;
      if(!b._store||String(b._store.id||'').toLowerCase()!==String(exact.id||'').toLowerCase()||forceFill){
        applyStorePricing(b,exact);
      }
      if(forceFill)hideAllLookupSuggests_();
      else if(showSuggest)renderStoreSuggest_(b,sourceKey,val);
      return;
    }
    if(forceFill){
      const partial=list.find(x=>String(x[sourceKey]||'').trim().toLowerCase().includes(lower));
      if(partial){
        b._isAdhocStore=false;
        sidEl.value=partial.id;
        snameEl.value=partial.name;
        applyStorePricing(b,partial);
      }else{
        enforceStrictStoreCard_(b);
      }
      hideAllLookupSuggests_();
      return;
    }
    if(showSuggest)renderStoreSuggest_(b,sourceKey,val);
  };
  sidEl.addEventListener('focus',()=>{hideAllLookupSuggests_(b.querySelector('.storeSuggestList[data-for="id"]'));renderStoreSuggest_(b,'id',sidEl.value)});
  sidEl.addEventListener('input',e=>syncRealtime('id',e.target.value,false,true));
  sidEl.addEventListener('change',e=>syncRealtime('id',e.target.value,true,false));
  sidEl.addEventListener('blur',()=>setTimeout(()=>{
    b.querySelector('.storeSuggestList[data-for="id"]')?.classList.add('hidden');
    enforceStrictStoreCard_(b);
  },180));

  snameEl.addEventListener('focus',()=>{
    if(b._isAdhocStore)return;
    hideAllLookupSuggests_(b.querySelector('.storeSuggestList[data-for="name"]'));
    renderStoreSuggest_(b,'name',snameEl.value);
  });
  snameEl.addEventListener('input',e=>syncRealtime('name',e.target.value,false,true));
  snameEl.addEventListener('change',e=>syncRealtime('name',e.target.value,true,false));
  snameEl.addEventListener('blur',()=>setTimeout(()=>{
    b.querySelector('.storeSuggestList[data-for="name"]')?.classList.add('hidden');
    enforceStrictStoreCard_(b);
  },180));

  b.querySelectorAll('[data-cost]').forEach(row=>{const key=row.dataset.cost,up=row.querySelector('.fu'),cam=row.querySelector('.fc'),img=row.querySelector('.preview');row.querySelector('.cost').oninput=e=>e.target.value=rp(e.target.value);row.querySelector('.upload').onclick=()=>up.click();row.querySelector('.camera').onclick=()=>cam.click();up.onchange=()=>setPhoto(up.files[0],img,b,key);cam.onchange=()=>setPhoto(cam.files[0],img,b,key)})
}

function applyStorePricing(b,s){
  b._store=s;
  const row=b.querySelector('[data-cost=tkbm]'),box=row.querySelector('.boxTkbm'),manual=row.querySelector('.manualTkbm'),cost=row.querySelector('.cost'),boxValue=row.querySelector('.boxTkbmValue'),limitText=row.querySelector('.tkbmLimitText'),isBox=String(s.uom||'').trim().toLowerCase()==='box'&&num(s.standardPricePerBox)>0,limit=num(s.tkbmLimit);
  if(isBox){
    manual.classList.add('hidden');box.classList.remove('hidden');
    const qty=row.querySelector('.boxQty'),rate=num(s.standardPricePerBox);
    row.querySelector('.boxRate').textContent='Tarif Rp '+rp(rate)+' / box';
    qty.value='';boxValue.value='0';
    qty.oninput=e=>{e.target.value=e.target.value.replace(/\D/g,'');boxValue.value=rp(num(e.target.value)*rate)};
  } else {
    box.classList.add('hidden');manual.classList.remove('hidden');cost.value='0';
    const tkbmZeroLocked=s.tkbmLimitSet===true&&limit===0;
    cost.readOnly=tkbmZeroLocked;
    if(tkbmZeroLocked){cost.value='0';limitText.textContent='Tidak dapat direimburse (Rp 0)';limitText.classList.remove('limitExceeded')}
    else{limitText.textContent=limit?'Limit TKBM: Rp '+rp(limit):'Limit TKBM belum tersedia';limitText.classList.remove('limitExceeded')}
    cost.oninput=e=>{if(tkbmZeroLocked){e.target.value='0';return}e.target.value=rp(e.target.value);const excess=num(e.target.value)-limit;if(limit>0&&excess>0){limitText.textContent='Melebihi limit Rp '+rp(excess)+' (Limit Rp '+rp(limit)+')';limitText.classList.add('limitExceeded')}else{limitText.textContent=limit>0?'Limit TKBM: Rp '+rp(limit):'Limit TKBM belum tersedia';limitText.classList.remove('limitExceeded')}};
  }
  const parkingRow=b.querySelector('[data-cost=parking]'),parkingInput=parkingRow.querySelector('.cost'),parkingText=parkingRow.querySelector('.parkingLimitText'),parkingLimit=num(s.parkingLimit);
  const parkingZeroLocked=s.parkingLimitSet===true&&parkingLimit===0;
  parkingInput.value='0';parkingInput.readOnly=parkingZeroLocked;
  parkingText.textContent=parkingZeroLocked?'Tidak dapat direimburse (Rp 0)':(parkingLimit?'Limit Parkir Liar: Rp '+rp(parkingLimit):'Limit Parkir Liar belum tersedia');parkingText.classList.remove('limitExceeded');
  parkingInput.oninput=e=>{if(parkingZeroLocked){e.target.value='0';return}e.target.value=rp(e.target.value);const excess=num(e.target.value)-parkingLimit;if(parkingLimit>0&&excess>0){parkingText.textContent='Melebihi limit Rp '+rp(excess)+' (Limit Parkir Liar Rp '+rp(parkingLimit)+')';parkingText.classList.add('limitExceeded')}else{parkingText.textContent=parkingLimit>0?'Limit Parkir Liar: Rp '+rp(parkingLimit):'Limit Parkir Liar belum tersedia';parkingText.classList.remove('limitExceeded')}};
  const otherInput=b.querySelector('[data-cost=other] .cost'),otherLimit=num(s.otherLimit);
  const otherZeroLocked=s.otherLimitSet===true&&otherLimit===0;
  otherInput.value='0';otherInput.readOnly=otherZeroLocked;
  if(otherZeroLocked)otherInput.title='Tidak dapat direimburse karena nilai MASTER-TOKO Rp 0';
  else otherInput.title='';
  otherInput.oninput=e=>{if(otherZeroLocked)e.target.value='0';else e.target.value=rp(e.target.value)};
}

function refreshStoreLists(){
  const stores=areaStores();
  $$('.storeCard').forEach(b=>{
    const sidEl=b.querySelector('.sid');
    const snameEl=b.querySelector('.sname');
    const sidVal=String(sidEl?.value||'').trim().toLowerCase();
    const snameVal=String(snameEl?.value||'').trim().toLowerCase();
    const matched=stores.find(x=>(sidVal&&String(x.id).toLowerCase()===sidVal)||(snameVal&&String(x.name).toLowerCase()===snameVal));
    if(matched){
      if(sidVal&&snameEl.value!==matched.name)snameEl.value=matched.name;
      if(snameVal&&sidEl.value!==matched.id)sidEl.value=matched.id;
      b._store=matched;
      const limitText=b.querySelector('[data-cost=tkbm] .tkbmLimitText');
      const parkingText=b.querySelector('[data-cost=parking] .parkingLimitText');
      const limit=num(matched.tkbmLimit);
      const parkingLimit=num(matched.parkingLimit);
      const isBox=String(matched.uom||'').trim().toLowerCase()==='box'&&num(matched.standardPricePerBox)>0;
      const tkbmInput=b.querySelector('[data-cost=tkbm] .manualTkbm .cost');
      if(tkbmInput){const lockZero=!isBox&&matched.tkbmLimitSet===true&&limit===0;tkbmInput.readOnly=lockZero;if(lockZero)tkbmInput.value='0'}
      const parkingInput=b.querySelector('[data-cost=parking] .cost');
      if(parkingInput){const lockZero=matched.parkingLimitSet===true&&parkingLimit===0;parkingInput.readOnly=lockZero;if(lockZero)parkingInput.value='0'}
      const otherInput=b.querySelector('[data-cost=other] .cost');
      if(otherInput){const lockZero=matched.otherLimitSet===true&&num(matched.otherLimit)===0;otherInput.readOnly=lockZero;if(lockZero)otherInput.value='0'}
      if(limitText&&!limitText.classList.contains('limitExceeded')){
        limitText.textContent=limit?'Limit TKBM: Rp '+rp(limit):'Limit TKBM belum tersedia';
      }
      if(parkingText&&!parkingText.classList.contains('limitExceeded')){
        parkingText.textContent=parkingLimit?'Limit Parkir Liar: Rp '+rp(parkingLimit):'Limit Parkir Liar belum tersedia';
      }
    }else if(b._store&&(sidVal||snameVal)){
      b._store=null;
    }
    const openIdSuggest=b.querySelector('.storeSuggestList[data-for="id"]:not(.hidden)');
    if(openIdSuggest)renderStoreSuggest_(b,'id',sidEl.value);
    const openNameSuggest=b.querySelector('.storeSuggestList[data-for="name"]:not(.hidden)');
    if(openNameSuggest)renderStoreSuggest_(b,'name',snameEl.value);
  });
}

function normalizeClockText_(value){
  return String(value==null?'':value)
    .replace(/[０-９]/g,function(ch){return String.fromCharCode(ch.charCodeAt(0)-0xFEE0)})
    .replace(/[：﹕꞉]/g,':')
    .replace(/[.．]/g,':')
    .replace(/[\u200B-\u200D\uFEFF\u00A0]/g,'')
    .replace(/\s+/g,'')
    .trim();
}

function parseClockMinutes_(value,allow24=false){
  const normalized=normalizeClockText_(value);
  const m=normalized.match(/^(\d{1,2}):(\d{2})$/);
  if(!m)return null;
  const h=Number(m[1]),min=Number(m[2]);
  if(min<0||min>59)return null;
  if(h>=0&&h<=23)return h*60+min;
  if(allow24&&h===24&&min===0)return 1440;
  return null;
}

function validate1(){
  if(CREW_ID_ADHOC_BLOCKED&&(state.isCrewIdAdhoc||isAdhocCrewText_(id('crewId')?.value)||isAdhocCrewText_(id('driver')?.value))){
    blockCrewIdAdhocSelection_(false);
    return toast('Opsi Crew ID - ADHOC sedang diblokir sementara.'),false;
  }
  if(isStrictRegularListActive_())enforceStrictRegularCrew_();
  const timeInEl=id('timeIn'),timeOutEl=id('timeOut');
  if(!id('date').value||!id('area').value||!id('crewId').value||!id('driver').value||!timeInEl.value||!timeOutEl.value)return toast('Lengkapi semua field wajib.'),false;
  if(!CREW_ID_ADHOC_BLOCKED&&state.isCrewIdAdhoc){
    const unitVal=String(id('unitAdhocSelect')?.value||id('unit')?.value||'').trim();
    const vendorVal=String(id('vendorAdhocSelect')?.value||id('vendor')?.value||'').trim();
    if(!unitVal)return toast('Pilih Tipe Unit ADHOC terlebih dahulu.'),false;
    if(!vendorVal)return toast('Pilih Vendor ADHOC terlebih dahulu.'),false;
    if(id('unit'))id('unit').value=unitVal;
    if(id('vendor'))id('vendor').value=vendorVal;
  }

  timeInEl.value=normalizeClockText_(timeInEl.value);
  timeOutEl.value=normalizeClockText_(timeOutEl.value);

  if(parseClockMinutes_(timeInEl.value,false)===null){
    return toast('Jam Masuk tidak terbaca. Nilai terbaca: ['+String(timeInEl.value)+']. Pilih ulang Nama Driver atau isi format HH:MM (contoh: 08:00).'),false;
  }
  if(parseClockMinutes_(timeOutEl.value,true)===null){
    return toast('Jam Pulang harus format 24 jam. Isi 00:00–23:59 atau 24:00 untuk tepat tengah malam.'),false;
  }
  const a=num(id('kmStart').value),b=num(id('kmEnd').value);
  if(!a||!b||b<=a)return toast('KM Akhir wajib lebih besar dari KM Awal.'),false;
  if(!state.odo.start||!state.odo.end)return toast('Foto Odometer KM Awal dan KM Akhir wajib.'),false;
  return true;
}

function overtimeFromInputs(){const x=parseClockMinutes_(id('timeIn').value,false),y0=parseClockMinutes_(id('timeOut').value,true);if(x===null||y0===null)return 0;let y=y0;if(y<x)y+=1440;return Math.max(0,Math.ceil(((y-x)/60)-9.5))}

let reasonFetchAt=0,reasonFetchPromise=null;

function renderOvertimeReasonOptions(list,preserveValue=''){
  const sel=id('overtimeReason');
  if(!sel)return;
  const keep=String(preserveValue||sel.value||'').trim();
  const clean=[...new Set((list||[]).map(x=>String(x||'').trim()).filter(Boolean))];
  const options=['<option value="">Pilih Reason Overtime</option>',...clean.map(x=>`<option value="${esc(x)}">${esc(x)}</option>`)];
  if(keep&&!clean.includes(keep))options.push(`<option value="${esc(keep)}">${esc(keep)} (pilihan sebelumnya)</option>`);
  sel.innerHTML=options.join('');
  if(keep)sel.value=keep;
  DATA.overtimeReasons=clean;
}

function paintReasons(list){renderOvertimeReasonOptions(list,id('overtimeReason')?.value||'')}

async function refreshOvertimeReasons(force=false){
  const now=Date.now();
  if(!force&&now-reasonFetchAt<900)return reasonFetchPromise;
  if(reasonFetchPromise)return reasonFetchPromise;
  reasonFetchAt=now;
  reasonFetchPromise=api('overtimeReasons')
    .then(x=>paintReasons(Array.isArray(x)?x:(x?.data||[])))
    .catch(()=>{})
    .finally(()=>{reasonFetchPromise=null});
  return reasonFetchPromise;
}

function updateOvertimeReason(){
  const ot=overtimeFromInputs(),wrap=id('overtimeReasonWrap'),wasHidden=wrap.classList.contains('hidden');
  wrap.classList.toggle('hidden',ot<=0);
  if(ot<=0){id('overtimeReason').value='';return}
  if(wasHidden)refreshOvertimeReasons(true);
}

function costRowAmount(row){
  if(!row||row.classList.contains('hidden'))return 0;
  if(row.dataset.cost==='tkbm'){
    const boxMode=!row.querySelector('.boxTkbm')?.classList.contains('hidden');
    return num(boxMode?row.querySelector('.boxTkbmValue')?.value:row.querySelector('.cost')?.value);
  }
  return num(row.querySelector('.cost')?.value);
}

function validate2(){
  enforceAdhocMenuLock_();
  if(ADHOC_MENU_BLOCKED&&id('choiceAdhoc')?.checked){
    id('choiceAdhoc').checked=false;
    syncModeSelection('adhoc');
    return toast('Menu ADHOC sedang diblokir sementara.'),false;
  }
  const wantStores=id('choiceStore').checked;
  const wantMutation=id('choiceMutation').checked;
  const wantStandby=!!id('choiceStandby')?.checked;
  const wantSfp=!!id('choiceSfp')?.checked;
  const wantAdhoc=isAdhocChecked();
  if(!wantStores&&!wantMutation&&!wantStandby&&!wantSfp&&!wantAdhoc)return toast('Pilih salah satu proses pengiriman.'),false;
  if(wantSfp&&!isSfpAreaAllowed())return toast('Delivery SFP hanya tersedia untuk DPC Pondok Pinang, ADW Jakarta Timur A, ADW Jakarta Selatan, ADW Jakarta Pusat, ADW Bogor, dan DC Cikarang.'),false;
  if(wantSfp){
    ensureSfpUI_();
    const rows=readSfpStores_();
    if(!rows.length)return toast('Tambahkan minimal satu toko Delivery SFP.'),false;
    for(const x of rows){
      if(!x.name||!x.storeArea)return toast('Lengkapi Nama Toko dan Area Toko pada seluruh baris Delivery SFP.'),false;
    }
  }
  if(wantStores||wantAdhoc){
    const boxes=$$('.storeCard');
    if(!boxes.length)return toast('Tambahkan minimal satu toko.'),false;
    for(const b of boxes){
      enforceStrictStoreCard_(b);
      if(STORE_ID_ADHOC_BLOCKED&&(b._isAdhocStore||isAdhocStoreText_(b.querySelector('.sid')?.value)||isAdhocStoreText_(b.querySelector('.sname')?.value))){
        blockAdhocStoreSelection_(b,false);
        return toast('Opsi ID Toko - ADHOC sedang diblokir sementara.'),false;
      }
      if(!b.querySelector('.sid').value||!String(b.querySelector('.sname').value||'').trim())return toast(b._isAdhocStore?'Isi Nama Toko manual untuk ID Toko - ADHOC.':'Pilih ID Toko atau Nama Toko dari daftar dropdown.'),false;
      const boxQty=b.querySelector('.boxTkbm:not(.hidden) .boxQty');
      if(boxQty&&!num(boxQty.value))return toast('Total Box wajib diisi dan harus lebih dari 0.'),false;
      const manual=b.querySelector('.manualTkbm:not(.hidden) .cost'),limit=num(b._store?.tkbmLimit);
      if(manual&&limit&&num(manual.value)>limit)return toast('Biaya TKBM melebihi limit Rp '+rp(num(manual.value)-limit)+'.'),false;
      const parking=b.querySelector('[data-cost=parking] .cost'),parkingLimit=num(b._store?.parkingLimit);
      if(parking&&parkingLimit&&num(parking.value)>parkingLimit)return toast('Biaya Parkir Liar melebihi limit Rp '+rp(num(parking.value)-parkingLimit)+'.'),false;
      for(const row of b.querySelectorAll('[data-cost]')){
        const key=row.dataset.cost,amount=costRowAmount(row);
        if(key==='toll'&&isStoreTollArea())continue;
        if(amount>0&&!b._photos[key]){
          const msg=key==='tkbm'?'Biaya TKBM wajib upload/take foto bukti jika nominal lebih dari 0.':row.querySelector('label').textContent+': foto wajib.';
          return toast(msg),false;
        }
      }
    }
  }
  if(wantMutation){
    const row=id('mutationRows').querySelector('.mutationRowV2');
    const from=row?.querySelector('.mutFrom')?.value||'';
    const destinations=row?[...row.querySelectorAll('.mutTo')].map(x=>x.value):[];
    if(!row||!from||!destinations.length||destinations.some(x=>!x))return toast('Pilih Area Asal dan seluruh Area Tujuan mutasi terlebih dahulu.'),false;
    if(destinations.some(x=>x===from))return toast('DPC Asal dan DPC Tujuan tidak boleh sama.'),false;
    if(new Set(destinations).size!==destinations.length)return toast('DPC Tujuan tidak boleh dipilih lebih dari satu kali.'),false;
  }
  if(overtimeFromInputs()>0&&!String(id('overtimeReason').value||'').trim())return toast('Reason Overtime wajib dipilih. Jika pilihan tidak muncul, buka kembali daftar Reason Overtime lalu pilih salah satu.'),false;
  return true;
}

function sfpContainer_(){
  const section=id('sfpSection'); if(!section)return null;
  let host=id('sfpStoreRows');
  if(!host){host=document.createElement('div');host.id='sfpStoreRows';const addBtn=[...section.querySelectorAll('button')].find(b=>/tambah\s+toko/i.test(b.textContent||''));if(addBtn)addBtn.parentNode.insertBefore(host,addBtn);else section.append(host);}
  return host;
}

function addSfpStoreRow_(){
  const host=sfpContainer_();if(!host)return;
  const n=host.querySelectorAll('.sfpStoreRow').length+1,row=document.createElement('div');
  row.className='sfpStoreRow';
  row.style.cssText='border:1px solid #e2e8f0;border-radius:14px;padding:14px;margin-bottom:12px;background:#fff;';
  row.innerHTML=`<div class="storeHead"><b>Toko ${n}</b>${n>1?'<button class="removeBtn" type="button" aria-label="Hapus toko">×</button>':''}</div><div class="grid"><div class="field"><label>No. Job Order <small>(Opsional)</small></label><div class="joInputWrap"><b>JO-</b><input class="sfpJobOrder" inputmode="numeric" maxlength="20" placeholder="Nomor Job Order"></div></div><div class="field"><label class="req">Nama Toko</label><input class="sfpStoreName" autocomplete="off" placeholder="Nama Toko"></div><div class="field"><label class="req">Area Toko</label><input class="sfpStoreArea" autocomplete="off" placeholder="Area Toko"></div></div>`;
  host.append(row);row.querySelector('.sfpJobOrder').addEventListener('input',e=>e.target.value=e.target.value.replace(/\D/g,''));
  row.querySelector('.removeBtn')?.addEventListener('click',()=>{row.remove();renumberSfpRows_()});
}

function renumberSfpRows_(){const host=sfpContainer_();if(!host)return;host.querySelectorAll('.sfpStoreRow').forEach((row,i)=>{const b=row.querySelector('.storeHead b');if(b)b.textContent='Toko '+(i+1);let btn=row.querySelector('.removeBtn');if(i===0&&btn)btn.remove();if(i>0&&!btn){btn=document.createElement('button');btn.type='button';btn.className='removeBtn';btn.textContent='×';btn.addEventListener('click',()=>{row.remove();renumberSfpRows_()});row.querySelector('.storeHead').append(btn)}})}

function ensureSfpUI_(){const section=id('sfpSection');if(!section)return;const host=sfpContainer_();if(host&&!host.querySelector('.sfpStoreRow'))addSfpStoreRow_();const addBtn=[...section.querySelectorAll('button')].find(b=>/tambah\s+toko/i.test(b.textContent||''));if(addBtn&&!addBtn.dataset.sfpBound){addBtn.dataset.sfpBound='1';addBtn.addEventListener('click',e=>{e.preventDefault();addSfpStoreRow_()})}}

function readSfpStores_(){const host=sfpContainer_();if(!host)return[];return[...host.querySelectorAll('.sfpStoreRow')].map(row=>({jobOrder:cleanJobOrder(row.querySelector('.sfpJobOrder')?.value||''),name:String(row.querySelector('.sfpStoreName')?.value||'').trim(),storeArea:String(row.querySelector('.sfpStoreArea')?.value||'').trim()}))}

function syncModeSelection(changed=''){
  enforceAdhocMenuLock_();
  const standby=id('choiceStandby');
  const sfp=id('choiceSfp');
  const adhoc=id('choiceAdhoc');
  if(changed==='adhoc'&&ADHOC_MENU_BLOCKED){
    if(adhoc)adhoc.checked=false;
    toast('Menu ADHOC sedang diblokir sementara.');
  }
  if(changed==='sfp'&&sfp?.checked&&!isSfpAreaAllowed()){
    sfp.checked=false;
    toast('Delivery SFP tidak tersedia untuk area yang dipilih.');
  }
  if(changed==='standby'&&standby?.checked){
    id('choiceStore').checked=false;
    id('choiceMutation').checked=false;
    if(sfp)sfp.checked=false;
    if(adhoc)adhoc.checked=false;
  }else if(changed==='adhoc'&&!ADHOC_MENU_BLOCKED&&adhoc?.checked){
    id('choiceStore').checked=false;
    if(standby)standby.checked=false;
  }else if(changed==='sfp'&&sfp?.checked){
    if(standby)standby.checked=false;
  }else if((changed==='store'&&id('choiceStore').checked)||(changed==='mutation'&&id('choiceMutation').checked)){
    if(standby)standby.checked=false;
    if(changed==='store'&&id('choiceStore').checked&&adhoc)adhoc.checked=false;
  }
  const wantStores=id('choiceStore').checked;
  const wantMutation=id('choiceMutation').checked;
  const wantStandby=!!standby?.checked;
  const wantSfp=!!sfp?.checked;
  const wantAdhoc=isAdhocChecked();
  const storeHeading=id('storeSectionHeading');
  const storeDesc=id('storeSectionDesc');
  if(storeHeading)storeHeading.textContent=wantAdhoc?'Input Data Kiriman Toko (ADHOC)':'Input Data Kiriman Toko';
  if(storeDesc)storeDesc.textContent=wantAdhoc?'Tambahkan data toko ADHOC dan biaya yang dikeluarkan.':'Tambahkan data toko dan biaya yang dikeluarkan.';
  id('storeSection').classList.toggle('hidden',!(wantStores||wantAdhoc));
  id('mutationSection').classList.toggle('hidden',!wantMutation);
  id('standbySection')?.classList.toggle('hidden',!wantStandby);
  id('sfpSection')?.classList.toggle('hidden',!wantSfp);
  id('adhocSection')?.classList.toggle('hidden',!(wantAdhoc||state.adhocEntries.length));
  if(wantSfp)ensureSfpUI_();
  id('mutation').checked=wantMutation;
  if((wantStores||wantAdhoc)&&!$$('.storeCard').length){storeCard();syncRitase()}
  if(wantMutation&&!id('mutationRows').querySelector('.mutationRowV2'))mutationMarkup();
  if(wantMutation){
    id('mutationRows').classList.remove('hidden');
  }else{
    id('mutationRows').classList.add('hidden');
    id('mutationRows').innerHTML='';
  }
  applyAdhocLocks_();
  renderAdhocTable_();
  updateStoreTollVisibility();
}

function payload(){
  const wantStores=id('choiceStore').checked;
  const wantAdhoc=isAdhocChecked();
  const includeStoreCards=wantStores||wantAdhoc;
  const mutEnabled=id('choiceMutation').checked;
  const standby=!!id('choiceStandby')?.checked;
  const deliverySfp=!!id('choiceSfp')?.checked;
  const mut=mutEnabled?id('mutationRows').querySelector('.mutationRowV2'):null;
  const storeCards=includeStoreCards?$$('.storeCard'):[];
  const storeJobOrders=storeCards.map(b=>cleanJobOrder(b.querySelector('.storeJobOrder')?.value||''));
  const filledStoreJobs=storeJobOrders.filter(Boolean);
  const sharedStoreJob=filledStoreJobs.length===1?filledStoreJobs[0]:'';
  const mutationJob=cleanJobOrder(mut?.querySelector('.mutationJobOrder')?.value||'');
  const standbyJob=cleanJobOrder(id('standbyJobOrder')?.value||'');
  const sfpStores=deliverySfp?readSfpStores_():[];
  const firstSfpJob=sfpStores.find(x=>x.jobOrder)?.jobOrder||'';
  const isCrewAdhoc=!CREW_ID_ADHOC_BLOCKED&&state.isCrewIdAdhoc;
  const unitVal=isCrewAdhoc?(id('unitAdhocSelect')?.value||id('unit').value):id('unit').value;
  const vendorVal=isCrewAdhoc?(id('vendorAdhocSelect')?.value||id('vendor').value):id('vendor').value;
  return{
    header:{
      date:id('date').value,
      area:id('area').value,
      crewId:id('crewId').value,
      driver:id('driver').value,
      helper:proper(id('helper').value),
      plate:plate(id('plate').value),
      unit:unitVal,
      vendor:vendorVal,
      timeIn:id('timeIn').value,
      timeOut:id('timeOut').value,
      reasonOvertime:overtimeFromInputs()>0?id('overtimeReason').value:'',
      jobOrder:standby?standbyJob:(deliverySfp&&!includeStoreCards&&!mutEnabled?firstSfpJob:''),
      kmStart:num(id('kmStart').value),
      kmEnd:num(id('kmEnd').value),
      odometerPhotos:{...state.odo}
    },
    standby,
    deliverySfp,
    adhoc:wantAdhoc||isCrewAdhoc||storeCards.some(b=>!!b._isAdhocStore),
    sfpStores,
    stores:includeStoreCards?storeCards.map((b,i)=>{
      const costs={};
      b.querySelectorAll('[data-cost]').forEach(x=>{
        const boxMode=x.dataset.cost==='tkbm'&&!x.querySelector('.boxTkbm').classList.contains('hidden');
        costs[x.dataset.cost]=x.classList.contains('hidden')?0:num(boxMode?x.querySelector('.boxTkbmValue').value:x.querySelector('.cost').value);
      });
      const s=b._store||{};
      return{
        ritase:i+1,
        jobOrder:storeJobOrders[i]||sharedStoreJob||mutationJob,
        id:b.querySelector('.sid').value,
        name:b.querySelector('.sname').value,
        uom:s.uom||'',
        pricePerBox:num(s.standardPricePerBox),
        tkbmLimit:num(s.tkbmLimit),
        parkingLimit:num(s.parkingLimit),
        otherLimit:num(s.otherLimit),
        tkbmLimitSet:s.tkbmLimitSet===true,
        parkingLimitSet:s.parkingLimitSet===true,
        otherLimitSet:s.otherLimitSet===true,
        totalBox:num(b.querySelector('.boxQty')?.value),
        adhoc:wantAdhoc||!!b._isAdhocStore,
        costs,
        photos:{...b._photos}
      };
    }):[],
    mutation:{
      enabled:mutEnabled,
      jobOrder:mutationJob,
      from:mut?.querySelector('.mutFrom')?.value||'',
      destinations:mut?[...mut.querySelectorAll('.mutTo')].map(y=>y.value):[],
      toll:mutEnabled?num(mut?.querySelector('.mutToll')?.value):0
    }
  };
}

function dateId(v){const d=new Date(v+'T00:00:00');return new Intl.DateTimeFormat('id-ID',{weekday:'long',day:'2-digit',month:'2-digit',year:'numeric'}).format(d).replace(/\//g,'-')}

function summary(){const p=payload(),total=p.stores.reduce((a,s)=>a+Object.values(s.costs).reduce((x,y)=>x+y,0),0),totalToko=p.stores.length+(p.deliverySfp?p.sfpStores.length:0),totalRitase=p.stores.length||(p.deliverySfp?p.sfpStores.length:0),standbyHtml=p.standby?`<h3>Standby</h3><div class="storeReview"><span class="ritLabel">Standby</span><div><div class="line1"><b>${esc(id('standbyJobOrder')?.value?cleanJobOrder(id('standbyJobOrder').value):'-')}</b></div></div></div>`:'',mutationHtml=p.mutation.enabled?`<h3>Detail Mutasi</h3><div class="storeReview mutationCompact"><span class="ritLabel">Mutasi</span><div><div class="line1"><b>${esc(p.mutation.jobOrder||'-')}</b></div><div class="routeText">${esc(p.mutation.from)} → ${esc((p.mutation.destinations||[]).join(' | '))}</div><div class="costChips"><span class="costChip">Toll Mutasi Rp ${rp(p.mutation.toll)}</span></div></div><b>Rp ${rp(p.mutation.toll)}</b></div>`:'';id('summary').innerHTML=`<div class="reviewHero"><div class="reviewStat"><small>Ritase</small><b>${totalRitase}</b></div><div class="reviewStat"><small>Toko</small><b>${totalToko}</b></div><div class="reviewStat"><small>Total KM</small><b>${p.header.kmEnd-p.header.kmStart}</b></div><div class="reviewStat"><small>Total Biaya</small><b>Rp ${rp(total)}</b></div></div><div class="summaryStack"><div class="summaryDetail summaryDate"><small>Tanggal Pengiriman</small><b>${esc(dateId(p.header.date))}</b></div><div class="summaryPair"><div class="summaryDetail"><small>Area</small><b>${esc(p.header.area)}</b></div><div class="summaryDetail"><small>Nomor Polisi</small><b>${esc(p.header.plate)}</b></div></div><div class="summaryPair"><div class="summaryDetail"><small>Crew ID</small><b>${esc(p.header.crewId)}</b></div><div class="summaryDetail"><small>Nama Driver</small><b>${esc(p.header.driver)}</b></div></div><div class="summaryPair"><div class="summaryDetail"><small>Nama Helper</small><b>${esc(p.header.helper||'-')}</b></div><div class="summaryDetail"><small>Vendor</small><b>${esc(p.header.vendor)}</b></div></div><div class="summaryPair"><div class="summaryDetail"><small>Jam Masuk</small><b>${esc(p.header.timeIn)}</b></div><div class="summaryDetail"><small>Jam Pulang</small><b>${esc(p.header.timeOut)}</b></div></div><div class="summaryDetail"><small>Tipe Unit</small><b>${esc(p.header.unit)}</b></div><div class="summaryPair"><div class="summaryDetail"><small>KM Awal</small><b>${esc(p.header.kmStart)}</b></div><div class="summaryDetail"><small>KM Akhir</small><b>${esc(p.header.kmEnd)}</b></div></div><div class="summaryDetail"><small>Total KM</small><b>${p.header.kmEnd-p.header.kmStart}</b></div></div>${p.stores.length?`<h3>${p.adhoc?'Rincian Kiriman Toko (ADHOC)':'Rincian Ritase & Biaya'}</h3>`:''}${p.stores.map((s,i)=>`<div class="storeReview"><span class="ritLabel">Rit ${s.ritase}</span><div><div class="line1"><b>${esc(s.jobOrder||'-')}</b></div><div class="line1"><span>${esc(s.id)} · ${esc(s.name)}</span></div><div class="costChips"><span class="costChip">TKBM Rp ${rp(s.costs.tkbm)}</span><span class="costChip">Parkir Rp ${rp(s.costs.parking)}</span><span class="costChip">Giro Rp ${rp(s.costs.giro)}</span><span class="costChip">Keamanan Rp ${rp(s.costs.security)}</span><span class="costChip">Tol Rp ${rp(s.costs.toll)}</span><span class="costChip">Lain Rp ${rp(s.costs.other)}</span></div></div><b>Rp ${rp(Object.values(s.costs).reduce((a,b)=>a+b,0))}</b></div>`).join('')}${p.deliverySfp?'<h3>Delivery SFP</h3>'+p.sfpStores.map((x,i)=>`<div class="storeReview"><span class="ritLabel">Toko ${i+1}</span><div><b>${esc(x.jobOrder||'-')}</b><div>${esc(x.name)} · ${esc(x.storeArea)}</div></div></div>`).join(''):''}${mutationHtml}${standbyHtml}`}

function downloadUrl(u){const m=String(u).match(/[-\w]{25,}/);return m?`https://drive.google.com/uc?export=download&id=${m[0]}`:u}

async function poll(job){let delay=3500,failures=0,lastStatus='PENDING';while(true){await new Promise(r=>setTimeout(r,delay));try{const x=await api('status',{jobId:job});failures=0;lastStatus=String(x.status||'PENDING').toUpperCase();const statusEl=id('pdfStatus');if(lastStatus==='DONE'){const url=downloadUrl(x.pdfUrl);if(statusEl)statusEl.innerHTML=`<b>PDF siap.</b><br><a class="pdfBtn downloadBtn pdfReadyBtn" href="${esc(url)}" target="_blank" rel="noopener">⬇ Download PDF</a>`;return}if(lastStatus==='NOT_FOUND'){if(statusEl)statusEl.textContent='Data tersimpan. Callsheet PDF tetap di buat di file data area! Antrean sedang disinkronkan...';delay=7000;continue}if(lastStatus.startsWith('ERROR')){if(statusEl)statusEl.textContent='PDF gagal diproses: '+(x.message||lastStatus);return}if(statusEl)statusEl.textContent=lastStatus==='PROCESSING'?'PDF sedang dibuat...':'Antrean PDF sedang menunggu...';delay=5000}catch(err){failures++;const statusEl=id('pdfStatus');if(statusEl)statusEl.textContent='Koneksi ke server terganggu. Mencoba kembali ('+failures+')...';delay=Math.min(12000,3500+failures*1500)}}}

const INDO_DAYS=['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'];

function parseIsoLocalDate_(iso){
  const m=String(iso||'').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if(!m)return null;
  const d=new Date(Number(m[1]),Number(m[2])-1,Number(m[3]));
  return isNaN(d.getTime())?null:d;
}

function summaryDateKey(v){
  if(!v)return'';
  if(Object.prototype.toString.call(v)==='[object Date]'&&!isNaN(v)){
    return v.getFullYear()+'-'+String(v.getMonth()+1).padStart(2,'0')+'-'+String(v.getDate()).padStart(2,'0');
  }
  const s=String(v).trim();
  let m=s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if(m)return m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0');
  m=s.match(/(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})/);
  if(m)return m[3]+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0');
  const d=new Date(s);
  return isNaN(d)?'':d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}

function formatSummaryDateLabel(iso){
  const key=summaryDateKey(iso);
  const d=parseIsoLocalDate_(key);
  if(!d)return iso;
  const dayName=INDO_DAYS[d.getDay()];
  const dd=String(d.getDate()).padStart(2,'0');
  const mm=String(d.getMonth()+1).padStart(2,'0');
  const yyyy=d.getFullYear();
  return `${dayName}, ${dd}-${mm}-${yyyy}`;
}

function isWeekendIsoDate_(iso){
  const d=parseIsoLocalDate_(summaryDateKey(iso));
  if(!d)return false;
  const day=d.getDay();
  return day===0||day===6;
}

function mondayWeekNumberFromIso_(iso){
  const d=parseIsoLocalDate_(summaryDateKey(iso));
  if(!d)return 0;
  const utc=new Date(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate()));
  const dayNum=utc.getUTCDay()||7;
  utc.setUTCDate(utc.getUTCDate()+4-dayNum);
  const yearStart=new Date(Date.UTC(utc.getUTCFullYear(),0,1));
  return Math.ceil((((utc-yearStart)/86400000)+1)/7);
}

function weekFromIsoDate(iso){
  const wk=mondayWeekNumberFromIso_(iso);
  return wk?'Week '+wk:'';
}

function normalizeWeekLabel_(v){
  const s=String(v||'').trim();
  if(!s)return'';
  const m=s.match(/(\d+)/);
  if(!m)return s;
  return 'Week '+Number(m[1]);
}

function rowWeekLabel_(row){
  const rawW=String(row?.week||'').trim();
  if(rawW)return normalizeWeekLabel_(rawW);
  const iso=summaryDateKey(row?.date);
  return iso?weekFromIsoDate(iso):'';
}

function applyWeekendStyleToSelect_(sel){
  if(!sel)return;
  const selectedIso=sel.value||'';
  const selectedWeekend=selectedIso&&isWeekendIsoDate_(selectedIso);
  sel.style.color=selectedWeekend?'#dc2626':'#0f172a';
  sel.style.fontWeight=selectedWeekend?'700':'500';
  [...sel.options].forEach(opt=>{
    if(!opt.value){
      opt.style.color='#0f172a';
      opt.style.fontWeight='500';
      return;
    }
    if(isWeekendIsoDate_(opt.value)){
      opt.style.color='#dc2626';
      opt.style.fontWeight='700';
    }else{
      opt.style.color='#0f172a';
      opt.style.fontWeight='500';
    }
  });
}

function ensureDatePickerPopover_(sel){
  if(!sel||sel.dataset.weekendMenuBound)return;
  sel.dataset.weekendMenuBound='1';
  const parent=sel.parentElement;
  if(!parent)return;
  if(getComputedStyle(parent).position==='static')parent.style.position='relative';
  let menu=id('summaryDateCustomMenu');
  if(!menu){
    menu=document.createElement('div');
    menu.id='summaryDateCustomMenu';
    menu.style.cssText='position:absolute;top:calc(100% + 4px);left:0;min-width:225px;max-height:260px;overflow-y:auto;background:#fff;border:1px solid #cbd5e1;border-radius:10px;box-shadow:0 10px 25px rgba(15,23,42,.14);z-index:99999;padding:4px;display:none;';
    parent.append(menu);
  }
  const renderMenu=()=>{
    menu.innerHTML=[...sel.options].map(opt=>{
      const val=opt.value;
      const weekend=val&&isWeekendIsoDate_(val);
      const active=sel.value===val;
      const color=weekend?'#dc2626':'#0f172a';
      const weight=weekend||active?'700':'500';
      const bg=active?'#eff6ff':'transparent';
      return `<button type="button" data-val="${esc(val)}" style="display:flex;align-items:center;justify-content:space-between;width:100%;text-align:left;border:0;border-radius:7px;padding:8px 10px;background:${bg};color:${color};font-weight:${weight};font-size:12px;cursor:pointer;"><span>${esc(opt.textContent)}</span>${weekend?'<span style="font-size:10px;padding:1px 6px;border-radius:999px;background:#fee2e2;color:#dc2626;">Libur</span>':''}</button>`;
    }).join('');
    menu.querySelectorAll('button[data-val]').forEach(btn=>{
      btn.onmousedown=ev=>{
        ev.preventDefault();
        sel.value=btn.dataset.val;
        menu.style.display='none';
        sel.dispatchEvent(new Event('change',{bubbles:true}));
      };
    });
  };
  const canUseCustomMenu=()=>window.matchMedia&&window.matchMedia('(hover:hover) and (pointer:fine)').matches;
  sel.addEventListener('mousedown',ev=>{
    if(!canUseCustomMenu())return;
    ev.preventDefault();
    if(menu.style.display==='block'){
      menu.style.display='none';
      return;
    }
    renderMenu();
    bringDropdownToFront_(menu);
    menu.style.display='block';
  });
  document.addEventListener('click',ev=>{
    if(!menu.contains(ev.target)&&ev.target!==sel)menu.style.display='none';
  });
}

function populateSummaryDateOptions_(selectedWeek=''){
  const dateSel=id('summaryDate');
  if(!dateSel)return;
  ensureDatePickerPopover_(dateSel);
  const targetWeekNorm=normalizeWeekLabel_(selectedWeek);
  const targetWeekNum=num(targetWeekNorm);

  const sourceRows=SUMMARY.filter(x=>{
    const key=summaryDateKey(x.date);
    if(!key)return false;
    if(!targetWeekNorm)return true;
    const rw=rowWeekLabel_(x);
    return rw===targetWeekNorm||(targetWeekNum>0&&num(rw)===targetWeekNum);
  });

  const dates=[...new Set(sourceRows.map(x=>summaryDateKey(x.date)).filter(Boolean))].sort().reverse();
  const prevVal=dateSel.value;
  dateSel.innerHTML='<option value="">Semua Tanggal</option>'+dates.map(x=>{
    const weekend=isWeekendIsoDate_(x);
    const styleAttr=weekend?' style="color:#dc2626;font-weight:700;"':'';
    return `<option value="${esc(x)}"${styleAttr}>${esc(formatSummaryDateLabel(x))}</option>`;
  }).join('');
  dateSel.value=dates.includes(prevVal)?prevVal:'';
  applyWeekendStyleToSelect_(dateSel);
}

function extractSummaryArray(raw){
  if(Array.isArray(raw))return raw;
  if(raw&&typeof raw==='object'){
    if(Array.isArray(raw.rows))return raw.rows;
    if(raw.data&&typeof raw.data==='object'&&Array.isArray(raw.data.rows))return raw.data.rows;
  }
  const queue=[raw],seen=new Set();
  while(queue.length){
    const cur=queue.shift();
    if(!cur||typeof cur!=='object'||seen.has(cur))continue;
    seen.add(cur);
    if(Array.isArray(cur))return cur;
    for(const v of Object.values(cur)){
      if(Array.isArray(v))return v;
      if(v&&typeof v==='object')queue.push(v);
    }
  }
  return [];
}

function extractMasterCrewsFromSummary(raw){
  const src=(raw&&typeof raw==='object'&&Array.isArray(raw.masterCrews))
    ?raw.masterCrews
    :(raw&&raw.data&&typeof raw.data==='object'&&Array.isArray(raw.data.masterCrews)?raw.data.masterCrews:(DATA.crews||[]));
  return src.map(c=>({
    area:String(c.appArea||c.area||'').trim(),
    crewId:String(c.crewId||'').trim(),
    driver:String(c.driver||'').trim(),
    plate:plate(c.plate),
    unit:String(c.unit||'').trim(),
    schedule:Array.isArray(c.schedule)?c.schedule.slice():[]
  })).filter(c=>c.area&&(c.driver||c.crewId));
}

function extractAreaTotals(raw,masterCrews){
  const mapOut={};
  const masterMap=(masterCrews||[]).reduce((acc,c)=>{
    const a=String(c.area||'').trim();
    const u=plate(c.plate)||String(c.crewId||'').trim().toUpperCase()||String(c.driver||'').trim().toUpperCase();
    if(a&&u){
      if(!acc[a])acc[a]=new Set();
      acc[a].add(u);
    }
    return acc;
  },{});
  Object.keys(masterMap).forEach(a=>{mapOut[a]=masterMap[a].size});
  const src=(raw&&typeof raw==='object'&&raw.areaTotals&&typeof raw.areaTotals==='object')
    ?raw.areaTotals
    :(raw&&raw.data&&typeof raw.data==='object'&&raw.data.areaTotals&&typeof raw.data.areaTotals==='object'?raw.data.areaTotals:null);
  if(src){
    Object.keys(src).forEach(k=>{
      const areaName=String(k||'').trim();
      if(areaName)mapOut[areaName]=Number(src[k])||0;
    });
  }
  return mapOut;
}

function ensureUnreportPanel(){
  const drvTable=id('driverSummaryTable');
  if(!drvTable)return null;
  const drvPanel=drvTable.closest('.summaryPanel')||drvTable.parentElement;
  if(!drvPanel||!drvPanel.parentNode)return null;
  let panel=id('unreportSummaryPanel');
  if(!panel){
    panel=document.createElement('div');
    panel.id='unreportSummaryPanel';
    panel.className='summaryPanel';
    panel.innerHTML=`<div class="dashSectionHead"><div class="dashSectionTitle"><h2>Un-Report Driver!</h2><span id="unreportCountBadge" class="unreportBadge">0 Driver</span></div><button id="copyUnreportBtn" class="dashCopyBtn" type="button" title="Copy daftar driver belum report">⧉ Copy</button></div><div class="tableScroll"><table id="unreportDriverTable"></table></div>`;
    drvPanel.parentNode.insertBefore(panel,drvPanel);
  }
  return id('unreportDriverTable');
}

function ensureDriverFilterControl(){
  const drvTable=id('driverSummaryTable');
  if(!drvTable||id('summaryDriverFilter'))return;
  const wrap=document.createElement('div');
  wrap.style.cssText='display:flex;align-items:center;justify-content:flex-end;gap:8px;margin:6px 0 10px;flex-wrap:wrap;';
  wrap.innerHTML=`<label for="summaryDriverFilter" style="font-size:12px;font-weight:700;color:#163a5f;">Filter Driver:</label><select id="summaryDriverFilter" style="min-width:190px;padding:7px 10px;border-radius:8px;border:1px solid #cbd5e1;background:#fff;font-size:12px;color:#0f172a;"><option value="">Semua Driver</option></select>`;
  drvTable.parentNode.insertBefore(wrap,drvTable);
  id('summaryDriverFilter').onchange=renderSummary;
}

function ensureDashboardTabs(){
  const host=id('summaryContent');
  if(!host)return;
  ensureCallsheetDashboardPanel();
  ensureUnreportPanel();
  const areaTable=id('areaSummaryTable'),driverTable=id('driverSummaryTable');
  if(!areaTable||!driverTable)return;
  const areaPanel=areaTable.closest('.summaryPanel')||areaTable.parentElement;
  const driverPanel=driverTable.closest('.summaryPanel')||driverTable.parentElement;
  const unreportPanel=id('unreportSummaryPanel');
  const callsheetPanel=id('callsheetDashboardPanel');
  const kpi=host.querySelector('.kpiGrid');
  let shell=id('dashboardTabsShell');
  if(!shell){
    shell=document.createElement('div');shell.id='dashboardTabsShell';
    shell.innerHTML=`<div class="dashboardTabNav" role="tablist" aria-label="Menu Dashboard">
      <button type="button" class="dashboardTab active" data-dash-tab="callsheet">Daftar Callsheet</button>
      <button type="button" class="dashboardTab" data-dash-tab="area">Area's Summary</button>
      <button type="button" class="dashboardTab" data-dash-tab="unreport">Un-Report Driver</button>
      <button type="button" class="dashboardTab" data-dash-tab="overtime">Overtime &amp; Reimbursement</button>
    </div><div class="dashboardTabPane" data-dash-pane="callsheet"></div><div class="dashboardTabPane hidden" data-dash-pane="area"></div><div class="dashboardTabPane hidden" data-dash-pane="unreport"></div><div class="dashboardTabPane hidden" data-dash-pane="overtime"></div>`;
    host.insertBefore(shell,host.firstChild);
    shell.querySelectorAll('[data-dash-tab]').forEach(btn=>btn.addEventListener('click',()=>setDashboardTab(btn.dataset.dashTab)));
  }
  const pane=k=>shell.querySelector(`[data-dash-pane="${k}"]`);
  if(callsheetPanel&&callsheetPanel.parentElement!==pane('callsheet'))pane('callsheet').appendChild(callsheetPanel);
  if(areaPanel&&areaPanel.parentElement!==pane('area'))pane('area').appendChild(areaPanel);
  if(unreportPanel&&unreportPanel.parentElement!==pane('unreport'))pane('unreport').appendChild(unreportPanel);
  if(kpi&&kpi.parentElement!==pane('overtime'))pane('overtime').appendChild(kpi);
  if(driverPanel&&driverPanel.parentElement!==pane('overtime'))pane('overtime').appendChild(driverPanel);
  setDashboardTab(DASHBOARD_ACTIVE_TAB,false);
  const copy=id('copyUnreportBtn');
  if(copy&&!copy.dataset.bound){copy.dataset.bound='1';copy.addEventListener('click',copyUnreportDrivers);}
}

function setDashboardTab(key,scroll=true){
  const shell=id('dashboardTabsShell');if(!shell)return;
  const allowed=['callsheet','area','unreport','overtime'];
  DASHBOARD_ACTIVE_TAB=allowed.includes(key)?key:'callsheet';
  shell.querySelectorAll('[data-dash-tab]').forEach(b=>b.classList.toggle('active',b.dataset.dashTab===DASHBOARD_ACTIVE_TAB));
  shell.querySelectorAll('[data-dash-pane]').forEach(p=>p.classList.toggle('hidden',p.dataset.dashPane!==DASHBOARD_ACTIVE_TAB));
  if(scroll)shell.scrollIntoView({block:'nearest',behavior:'smooth'});
}

function buildUnreportCopyText(){
  const rows=DASHBOARD_UNREPORT_ROWS||[];
  const date=rows[0]?.date||formatSummaryDateLabel(id('summaryDate')?.value)||'Semua tanggal';
  const week=rows[0]?.week||id('summaryWeek')?.value||'Semua periode';
  const areaFilter=id('summaryArea')?.value||'Semua Area';
  const groups={};
  rows.forEach(x=>{const a=x.area||'Area tidak diketahui';(groups[a]||(groups[a]=[])).push(x.driver);});
  const lines=['*UN-REPORT DRIVER*',`Tanggal: ${date}`,`Periode: ${week}`,`Area: ${areaFilter}`,`Total: ${rows.length} Driver`,''];
  Object.keys(groups).sort((a,b)=>a.localeCompare(b,'id')).forEach((area,i)=>{
    lines.push(`*${area}*`);
    groups[area].sort((a,b)=>a.localeCompare(b,'id')).forEach((driver,n)=>lines.push(`${n+1}. ${driver}`));
    if(i<Object.keys(groups).length-1)lines.push('');
  });
  if(!rows.length)lines.push('Semua driver sudah report.');
  return lines.join('\n');
}

async function copyUnreportDrivers(){
  const text=buildUnreportCopyText();
  try{
    if(navigator.clipboard&&window.isSecureContext)await navigator.clipboard.writeText(text);
    else{
      const ta=document.createElement('textarea');ta.value=text;ta.style.position='fixed';ta.style.opacity='0';document.body.appendChild(ta);ta.select();
      const ok=document.execCommand('copy');ta.remove();if(!ok)throw new Error('Clipboard tidak tersedia.');
    }
    toast(`Berhasil copy ${DASHBOARD_UNREPORT_ROWS.length} driver. Siap paste ke WhatsApp.`);
  }catch(e){toast('Gagal copy otomatis. Coba buka aplikasi melalui HTTPS.');}
}

function applySummaryScreenLabels(){
  const screen=id('summaryScreen');
  if(!screen)return;
  ensureUnreportPanel();
  ensureDriverFilterControl();
  ensureDashboardTabs();
  screen.querySelectorAll('h2,h3,.sectionTitle,.blockTitle,b,strong').forEach(el=>{
    if(el.children.length)return;
    const txt=String(el.textContent||'').trim();
    if(txt==='Rekap Area'||txt==="Area's Summary"){
      el.textContent="Area's Summary";
      el.style.fontSize='13px';
      el.style.fontWeight='700';
      el.style.lineHeight='1.25';
    }else if(txt==='Detail Driver'||txt==='Overtime & Reimbursement'){
      el.textContent='Overtime & Reimbursement';
      el.style.fontSize='13px';
      el.style.fontWeight='700';
      el.style.lineHeight='1.25';
    }
  });
}

function openSummaryGate(){id('summaryPin').value='';id('summaryPinError').textContent='';const btn=id('summaryPinEnter');if(btn){btn.disabled=false;btn.dataset.originalText=btn.dataset.originalText||btn.textContent;btn.textContent=btn.dataset.originalText}id('summaryPinModal').classList.remove('hidden');setTimeout(()=>id('summaryPin').focus(),50)}
function closeSummaryPin(){id('summaryPinModal').classList.add('hidden')}

async function verifySummaryPin(){
  const pin=id('summaryPin').value.trim(),btn=id('summaryPinEnter');
  if(!pin){id('summaryPinError').textContent='Masukkan password terlebih dahulu.';return}
  if(btn){btn.disabled=true;btn.dataset.originalText=btn.dataset.originalText||btn.textContent;btn.innerHTML='<span class="inlineWait" aria-hidden="true"></span> Memeriksa...'}
  id('summaryPinError').textContent='';
  try{
    const auth=await api('dashboardAuth',{pin});
    if(!auth||!auth.ok||!auth.role){id('summaryPinError').textContent='Password salah atau akses ditolak.';return}
    DASHBOARD_ROLE=auth.role;
    closeSummaryPin();
    openSummaryUnlocked();
  }catch(e){id('summaryPinError').textContent='Gagal memverifikasi akses: '+e.message}
  finally{if(btn){btn.disabled=false;btn.textContent=btn.dataset.originalText||'Masuk Summary'}}
}

async function openSummaryUnlocked(){
  id('form').classList.add('hidden');
  id('progress').classList.add('hidden');
  id('summaryScreen').classList.remove('hidden');
  id('stepBadge').classList.add('hidden');
  applySummaryScreenLabels();
  ensureCallsheetDashboardPanel();
  ensureSummaryWorkerMonitorPanel();
  id('summaryContent').classList.remove('hidden');
  id('summaryLoading').textContent='Memuat data Summary dan daftar Callsheet...';
  id('summaryLoading').classList.remove('hidden');
  if(!DASHBOARD_ROWS.length) {
    const t=id('callsheetListTable');
    if(t)t.innerHTML='<tbody><tr><td colspan="6"><span class="inlineWait" aria-hidden="true"></span> Memuat daftar Callsheet...</td></tr></tbody>';
  }
  scrollTo({top:0,behavior:'instant'});
  Promise.allSettled([loadSummary(true),loadDashboardCallsheetRows(true)]);
  if(SUMMARY_AUTO_REFRESH_TIMER)clearInterval(SUMMARY_AUTO_REFRESH_TIMER);
  SUMMARY_AUTO_REFRESH_TIMER=setInterval(()=>{
    if(DASHBOARD_ROLE && !id('summaryScreen')?.classList.contains('hidden') && document.visibilityState==='visible') refreshDashboardAll();
  },60000);
}

function closeSummary(){if(SUMMARY_AUTO_REFRESH_TIMER)clearInterval(SUMMARY_AUTO_REFRESH_TIMER);SUMMARY_AUTO_REFRESH_TIMER=null;id('summaryScreen').classList.add('hidden');id('form').classList.remove('hidden');id('progress').classList.remove('hidden');id('stepBadge').classList.remove('hidden');DASHBOARD_ROLE='';scrollTo({top:0})}

let SUMMARY_WORKER_AUTH=false, SUMMARY_WORKER_DATA=null, SUMMARY_WORKER_REFRESH_TIMER=null;

function ensureSummaryWorkerMonitorPanel(){
  const host=id('summaryContent'); if(!host)return;
  let panel=id('summaryWorkerMonitorPanel');
  if(!panel){
    panel=document.createElement('section'); panel.id='summaryWorkerMonitorPanel';
    panel.className='summaryPanel'; panel.style.cssText='margin:0 0 16px;padding:16px;border:1px solid #dbe3ee;border-radius:16px;background:#fff;';
    panel.innerHTML=`<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px"><div><h2 style="margin:0;font-size:16px">⚙️ Callsheet • Worker Monitor</h2><small style="color:#64748b">Kontrol antrean dan Worker PDF</small></div><span id="summaryWorkerLockBadge" style="font-size:11px;font-weight:700;color:#92400e;background:#fef3c7;border-radius:20px;padding:5px 9px">PROTECTED</span></div>
    <div id="summaryWorkerGate" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><input id="summaryWorkerPin" type="password" inputmode="numeric" autocomplete="current-password" placeholder="Password Worker Monitor" style="flex:1;min-width:150px;padding:11px 12px;border:1px solid #cbd5e1;border-radius:10px"><button id="summaryWorkerUnlock" type="button" class="primary3d">Buka Monitor</button><div id="summaryWorkerGateError" style="width:100%;font-size:12px;color:#b91c1c"></div></div>
    <div id="summaryWorkerBody" style="display:none"><div id="summaryWorkerStats" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:12px 0"></div>
    <div class="summaryWorkerToolbar" style="display:flex;align-items:end;gap:6px;flex-wrap:nowrap;overflow-x:auto;overscroll-behavior-x:contain;padding:5px 1px 9px;margin:10px 0;-webkit-overflow-scrolling:touch"><label style="font-size:10px;font-weight:700;display:grid;gap:4px;flex:0 0 94px">Job per Run<input id="summaryWorkerCount" type="number" min="1" max="10" step="1" style="box-sizing:border-box;width:94px;height:34px;padding:6px 8px;border:1px solid #cbd5e1;border-radius:8px"></label><button id="summaryWorkerApplyCount" type="button" class="secondary3d" style="flex:0 0 auto;white-space:nowrap;padding:8px 11px;font-size:11px;min-height:34px">Terapkan</button><button id="summaryWorkerHealth" type="button" class="secondary3d" style="flex:0 0 auto;white-space:nowrap;padding:8px 11px;font-size:11px;min-height:34px">Health</button><button id="summaryWorkerRefresh" type="button" class="secondary3d" style="flex:0 0 auto;white-space:nowrap;padding:8px 11px;font-size:11px;min-height:34px">↻ Refresh</button><button id="summaryWorkerPlay" type="button" class="primary3d" style="flex:0 0 auto;white-space:nowrap;padding:8px 11px;font-size:11px;min-height:34px">▶ Start</button><button id="summaryWorkerStop" type="button" class="secondary3d" style="flex:0 0 auto;white-space:nowrap;padding:8px 11px;font-size:11px;min-height:34px">Ⅱ Pause</button><button id="summaryWorkerResume" type="button" class="secondary3d" style="flex:0 0 auto;white-space:nowrap;padding:8px 11px;font-size:11px;min-height:34px">▷ Resume</button><button id="summaryWorkerLock" type="button" class="secondary3d" style="flex:0 0 auto;white-space:nowrap;padding:8px 11px;font-size:11px;min-height:34px">Kunci</button></div>
    <div id="summaryWorkerHealthText" style="font-size:12px;color:#475569;margin:8px 0"></div><div id="summaryWorkerPoolStatus" style="font-size:13px;font-weight:700;margin:8px 0"></div>
    <div id="summaryWorkerMatrix" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:10px"></div></div>`;
    host.insertBefore(panel,host.firstChild);
    id('summaryWorkerUnlock').onclick=unlockSummaryWorkerMonitor;
    id('summaryWorkerPin').addEventListener('keydown',e=>{if(e.key==='Enter')unlockSummaryWorkerMonitor()});
    id('summaryWorkerApplyCount').onclick=applySummaryWorkerCount;
    id('summaryWorkerHealth').onclick=checkSummaryWorkerHealth;
    id('summaryWorkerRefresh').onclick=refreshSummaryWorkerMonitor;
    id('summaryWorkerPlay').onclick=()=>runSummaryWorkerAction('workerStart','Worker Pool berhasil dijalankan.');
    id('summaryWorkerStop').onclick=()=>runSummaryWorkerAction('workerPause','Worker Pool dihentikan sementara.');
    id('summaryWorkerResume').onclick=()=>runSummaryWorkerAction('workerResume','Worker Pool dilanjutkan.');
    id('summaryWorkerLock').onclick=lockSummaryWorkerMonitor;
  }
}

async function unlockSummaryWorkerMonitor(){
  const pin=id('summaryWorkerPin').value.trim(),err=id('summaryWorkerGateError'),btn=id('summaryWorkerUnlock');
  err.textContent=''; if(!pin){err.textContent='Masukkan password.';return}
  btn.disabled=true;btn.textContent='Memeriksa...';
  try{
    const r=await api('workerAuth',{pin}); if(!r||!r.ok)throw new Error(r&&r.message||'Password salah.');
    SUMMARY_WORKER_AUTH=true; id('summaryWorkerGate').style.display='none';id('summaryWorkerBody').style.display='block';id('summaryWorkerLockBadge').textContent='UNLOCKED';id('summaryWorkerLockBadge').style.cssText='font-size:11px;font-weight:700;color:#166534;background:#dcfce7;border-radius:20px;padding:5px 9px';
    await refreshSummaryWorkerMonitor();
    clearInterval(SUMMARY_WORKER_REFRESH_TIMER);SUMMARY_WORKER_REFRESH_TIMER=setInterval(()=>{if(SUMMARY_WORKER_AUTH)refreshSummaryWorkerMonitor(true)},15000);
  }catch(e){err.textContent=e.message}
  finally{btn.disabled=false;btn.textContent='Buka Monitor'}
}

function lockSummaryWorkerMonitor(){SUMMARY_WORKER_AUTH=false;clearInterval(SUMMARY_WORKER_REFRESH_TIMER);SUMMARY_WORKER_REFRESH_TIMER=null;id('summaryWorkerBody').style.display='none';id('summaryWorkerGate').style.display='flex';id('summaryWorkerPin').value='';id('summaryWorkerGateError').textContent='';id('summaryWorkerLockBadge').textContent='PROTECTED';id('summaryWorkerLockBadge').style.cssText='font-size:11px;font-weight:700;color:#92400e;background:#fef3c7;border-radius:20px;padding:5px 9px'}

async function workerApi(action,payload={}){if(!SUMMARY_WORKER_AUTH)throw new Error('Monitor terkunci.');return api(action,{...payload,pin:'994081'})}

async function refreshSummaryWorkerMonitor(silent=false){
  if(!SUMMARY_WORKER_AUTH)return;
  const el=id('summaryWorkerPoolStatus');
  if(el&&!silent)el.textContent='Menghubungi 11 Area Worker secara paralel...';
  try{
    const r=await workerApi('workerMonitor');
    if(!r||!r.ok)throw new Error(r&&r.message||'Gagal mengambil status Worker.');
    const d=r.data||{};
    if(!d.workers&&Array.isArray(r.shards)){
      d.counts=r.summary||{PENDING:0,PROCESSING:0,DONE:0,ERROR:0};
      d.workers=r.shards.map((x,i)=>({worker:i+1,area:x.area,enabled:true,ok:x.ok,state:x.ok?'ONLINE':'ERROR',displayState:x.ok?'ONLINE':'ERROR',counts:x.counts||{},detail:x.error||''}));
      d.workerCount=d.workers.length;d.pool=d.workers.filter(x=>x.ok).length+'/'+d.workers.length+' AREA ONLINE';
    }
    SUMMARY_WORKER_DATA=d;renderSummaryWorkerMonitor(d);
    if(!silent)toast('Worker Monitor diperbarui · '+(d.online==null?(d.workers||[]).filter(w=>w.ok).length:d.online)+' Area Online.');
  }catch(e){if(el)el.textContent='Gagal memuat Worker Monitor: '+e.message}
}

function renderSummaryWorkerMonitor(d){
  if(!d)return;
  const c=d.counts||{},stats=[['PENDING',c.PENDING||0,'#b45309'],['PROCESSING',c.PROCESSING||0,'#2563eb'],['DONE',c.DONE||0,'#15803d'],['ERROR',c.ERROR||0,'#b91c1c']];
  id('summaryWorkerStats').innerHTML=stats.map(x=>`<div style="padding:10px;border-radius:11px;background:#f8fafc;border:1px solid #e2e8f0"><div style="font-size:22px;font-weight:800;color:${x[2]}">${Number(x[1]).toLocaleString('id-ID')}</div><div style="font-size:10px;color:#64748b;font-weight:700">${x[0]}</div></div>`).join('');
  id('summaryWorkerCount').value=((d.workers||[]).find(w=>w.limit)?.limit)||1;
  id('summaryWorkerPoolStatus').textContent='Status: '+(d.pool||'UNKNOWN')+' · Online: '+(d.online??(d.workers||[]).filter(w=>w.ok).length)+'/'+(d.workerCount||0)+' Area · '+(d.durationMs||0)+' ms';
  const workers=d.workers||[];
  const tone=s=>{s=String(s||'UNKNOWN').toUpperCase();return s==='ONLINE'?'#dcfce7':s==='PAUSED'?'#fef3c7':s==='ERROR'?'#fee2e2':'#f1f5f9'};
  id('summaryWorkerMatrix').innerHTML=workers.map(w=>{
    const st=w.displayState||w.state||'UNKNOWN',wc=w.counts||{};
    return `<div style="min-width:0;padding:10px;border:1px solid #e2e8f0;border-radius:11px;background:#fff"><div style="display:flex;justify-content:space-between;align-items:center;gap:5px;margin-bottom:7px"><b style="font-size:12px">${esc(w.area||('Worker '+w.worker))}</b><span style="font-size:9px;font-weight:800;padding:4px 6px;border-radius:12px;background:${tone(st)};white-space:nowrap">${esc(st)}</span></div><div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px;font-size:10px;color:#64748b"><span>P: <b>${Number(wc.PENDING||0)}</b></span><span>Pr: <b>${Number(wc.PROCESSING||0)}</b></span><span>D: <b>${Number(wc.DONE||0)}</b></span><span>E: <b>${Number(wc.ERROR||0)}</b></span></div><div style="display:flex;justify-content:space-between;gap:4px;font-size:10px;color:#64748b;margin-top:6px"><span>Job/Run: ${Number(w.limit||0)||'—'}</span><b>${w.paused?'PAUSED':(w.ok?'CONNECTED':'OFFLINE')}</b></div>${w.lastUpdated?`<div style="font-size:9px;color:#64748b;margin-top:5px">Update: ${esc(w.lastUpdated)}</div>`:''}${w.detail?`<div style="font-size:9px;color:#b91c1c;margin-top:6px;overflow-wrap:anywhere">${esc(w.detail)}</div>`:''}</div>`;
  }).join('');
}

async function runSummaryWorkerAction(action,success){try{const r=await workerApi(action);if(!r||r.ok===false)throw new Error(r&&r.message||'Aksi gagal.');toast(success);await refreshSummaryWorkerMonitor(true)}catch(e){toast('Worker: '+e.message)}}
async function applySummaryWorkerCount(){const input=id('summaryWorkerCount'),n=Number(input.value);if(!Number.isInteger(n)||n<1||n>10){toast('Job per Run harus 1–10.');return}try{const r=await workerApi('workerSetLimit',{count:n,limit:n});if(!r||r.ok===false)throw new Error(r&&r.message||'Gagal mengubah jumlah Worker.');toast('Batas job per eksekusi disetel menjadi '+n+'.');await refreshSummaryWorkerMonitor(true)}catch(e){toast(e.message)}}
async function checkSummaryWorkerHealth(){const out=id('summaryWorkerHealthText');out.textContent='Memeriksa kondisi Worker...';try{const r=await workerApi('workerHealth');if(!r||!r.ok)throw new Error(r&&r.message||'Health check gagal.');const d=r.data||{};out.textContent='Health Check · Pool '+d.pool+' · Worker '+d.configuredWorkers+' · Trigger '+d.workerTriggers+' · Dicek '+new Date(d.checkedAt||Date.now()).toLocaleString('id-ID')+(d.warning?' · PERINGATAN: '+d.warning:' · Tidak ada peringatan trigger.');await refreshSummaryWorkerMonitor(true)}catch(e){out.textContent='Health Check gagal: '+e.message}}

function ensureCallsheetDashboardPanel(){
  const host=id('summaryContent');if(!host)return;
  let panel=id('callsheetDashboardPanel');
  if(!panel){
    panel=document.createElement('div');panel.id='callsheetDashboardPanel';panel.className='summaryPanel';
    panel.innerHTML=`<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;"><div><h2 style="margin:0 0 4px;">Daftar Callsheet</h2><small id="callsheetAccessLabel" style="color:#64748b;"></small></div><div style="display:flex;gap:8px;flex-wrap:wrap;"><button id="callsheetBulkBtn" type="button" class="primary3d" style="display:none;">⚙ Bulk Create PDF</button><button id="callsheetListRefresh" type="button" class="secondary3d">↻ Refresh</button></div></div><div id="callsheetBulkStatus" style="margin:10px 0;font-size:12px;color:#475569;"></div><div class="tableScroll"><table id="callsheetListTable"></table></div>`;
    host.insertBefore(panel,host.firstChild);
    id('callsheetListRefresh').onclick=refreshDashboardAll;
    id('callsheetBulkBtn').onclick=startDashboardBulkPdf;
  }
  const admin=DASHBOARD_ROLE==='ADMIN';
  id('callsheetAccessLabel').textContent=admin?'Akses Administrator: Download PDF, Hapus Data, dan Bulk PDF':'Akses Viewer: Download PDF';
  id('callsheetBulkBtn').style.display=admin?'inline-flex':'none';
}

async function loadDashboardCallsheetRows(silent=false){
  ensureCallsheetDashboardPanel();
  const table=id('callsheetListTable');if(!table)return;
  if(!silent&&!DASHBOARD_ROWS.length)table.innerHTML='<tbody><tr><td colspan="6">Memuat daftar Callsheet...</td></tr></tbody>';
  try{
    const res=await api('dashboardList',{pin:DASHBOARD_ROLE==='ADMIN'?'994081':'321123'});
    if(!res||res.ok===false)throw new Error(res&&res.message||'Gagal memuat daftar.');
    DASHBOARD_ROWS=Array.isArray(res.rows)?res.rows:[];
    renderDashboardCallsheetRows();
  }catch(e){
    if(!DASHBOARD_ROWS.length)table.innerHTML=`<tbody><tr><td colspan="6" style="color:#b91c1c;">Gagal memuat daftar: ${esc(e.message)}</td></tr></tbody>`;
    else toast('Refresh daftar Callsheet gagal: '+e.message);
  }
}

function renderDashboardCallsheetRows(){
  const table=id('callsheetListTable');if(!table)return;
  const admin=DASHBOARD_ROLE==='ADMIN';
  const selWeek=id('summaryWeek')?.value||'';
  const wNorm=normalizeWeekLabel_(selWeek);
  const wNum=num(wNorm);
  const rows=DASHBOARD_ROWS
    .filter(x=>{
      if(!wNorm)return true;
      const rw=rowWeekLabel_(x);
      return rw===wNorm||(wNum>0&&num(rw)===wNum);
    })
    .filter(x=>!id('summaryDate').value||summaryDateKey(x.date)===id('summaryDate').value)
    .filter(x=>!id('summaryArea').value||norm(x.area)===norm(id('summaryArea').value));
  table.innerHTML='<thead><tr><th>Tanggal</th><th>Area</th><th>Nama Driver</th><th>No. Polisi</th><th>Status PDF</th><th style="text-align:right;">Aksi</th></tr></thead><tbody>'+(rows.length?rows.map(x=>{
    const link=x.pdfUrl?`<a class="pdfBtn downloadBtn" target="_blank" rel="noopener" href="${esc(downloadUrl(x.pdfUrl))}" style="display:inline-flex;white-space:nowrap;">⬇ PDF</a>`:'<span style="color:#b45309;font-weight:700;">Belum ada PDF</span>';
    const del=admin?`<button type="button" data-delete-call="${esc(x.id)}" title="Hapus data" style="border:0;border-radius:9px;background:#fee2e2;color:#b91c1c;font-weight:900;font-size:15px;width:26px;height:25px;cursor:pointer;">×</button>`:'';
    const dateKey=summaryDateKey(x.date);
    const weekend=isWeekendIsoDate_(dateKey);
    const dateCell=weekend?`<span style="color:#dc2626;font-weight:700;">${esc(formatSummaryDateLabel(dateKey)||x.date)}</span>`:esc(formatSummaryDateLabel(dateKey)||x.date);
    return `<tr><td>${dateCell}</td><td>${esc(x.area)}</td><td><span class="driverInline"><b>${esc(x.driver)}</b><span class="driverInlineSep"> | </span><small>${esc(x.crewId||'')}</small></span></td><td>${esc(x.plate||'-')}</td><td>${x.pdfUrl?'<span style="color:#15803d;font-weight:700;">READY</span>':'<span style="color:#b45309;font-weight:700;">MISSING</span>'}</td><td><div style="display:flex;justify-content:flex-end;align-items:center;gap:7px;">${link}${del}</div></td></tr>`;
  }).join(''):'<tr><td colspan="6" style="text-align:center;color:#64748b;">Belum ada data pada filter ini.</td></tr>')+'</tbody>';
  table.querySelectorAll('[data-delete-call]').forEach(btn=>btn.onclick=()=>deleteDashboardCallsheet(btn.dataset.deleteCall));
}

async function deleteDashboardCallsheet(key){
  const item=DASHBOARD_ROWS.find(x=>x.id===key);if(!item)return;
  const ok=confirm(`Hapus data Callsheet ini dari Google Sheets?\n\n${item.driver} · ${item.area} · ${item.date}\n\nTindakan ini menghapus baris data terkait dan tidak dapat dibatalkan. File bukti/PDF di Google Drive tidak ikut dihapus.`);
  if(!ok)return;
  try{
    const res=await api('dashboardDelete',{pin:'994081',id:item.id,fingerprint:item.fingerprint});
    if(!res||!res.ok)throw new Error(res&&res.message||'Penghapusan gagal.');
    toast('Data Callsheet berhasil dihapus dari Sheet.');
    await refreshDashboardAll();
  }catch(e){toast('Gagal menghapus: '+e.message);}
}

async function startDashboardBulkPdf(){
  if(DASHBOARD_ROLE!=='ADMIN')return toast('Akses administrator diperlukan.');
  const btn=id('callsheetBulkBtn'),status=id('callsheetBulkStatus');
  btn.disabled=true;btn.textContent='Memulai Bulk PDF...';status.textContent='Mengirim perintah Bulk PDF ke server...';
  try{
    const res=await api('dashboardBulkStart',{pin:'994081'});
    if(!res||!res.ok)throw new Error(res&&res.message||'Bulk PDF tidak dapat dimulai.');
    status.textContent=res.message||'Bulk PDF masuk antrean server. Proses berjalan di latar belakang dan memprioritaskan Queue penginput baru.';
    toast('Bulk PDF berhasil dijadwalkan.');
  }catch(e){status.textContent='Gagal memulai Bulk PDF: '+e.message;toast(e.message);}
  finally{btn.disabled=false;btn.textContent='⚙ Bulk Create PDF';}
}

async function refreshDashboardAll(){
  if(DASHBOARD_REFRESHING)return;
  DASHBOARD_REFRESHING=true;
  const btn=id('summaryRefresh'),listBtn=id('callsheetListRefresh');
  if(btn){btn.disabled=true;btn.textContent='↻ Memuat...';}
  if(listBtn){listBtn.disabled=true;listBtn.textContent='↻';}
  try{
    const jobs=[loadSummary(true),loadDashboardCallsheetRows(true)];
    if(SUMMARY_WORKER_AUTH)jobs.push(refreshSummaryWorkerMonitor(true));
    const results=await Promise.allSettled(jobs);
    const failed=results.filter(x=>x.status==='rejected');
    if(failed.length)toast('Sebagian data belum berhasil diperbarui.');
  }finally{
    DASHBOARD_REFRESHING=false;
    if(btn){btn.disabled=false;btn.textContent='↻ Refresh';}
    if(listBtn){listBtn.disabled=false;listBtn.textContent='↻ Refresh';}
  }
}

async function loadSummary(silent=false){
  applySummaryScreenLabels();
  const hasSummary=SUMMARY.length>0;
  if(!hasSummary){
    id('summaryLoading').classList.remove('hidden');
    id('summaryContent').classList.remove('hidden');
  }else{
    id('summaryLoading').classList.add('hidden');
    id('summaryContent').classList.remove('hidden');
  }
  try{
    const raw=await api('summary');
    SUMMARY=extractSummaryArray(raw);
    SUMMARY_MASTER_CREWS=extractMasterCrewsFromSummary(raw);
    SUMMARY_AREA_TOTALS=extractAreaTotals(raw,SUMMARY_MASTER_CREWS);
    fillSummaryFilters();
    renderSummary();
    renderDashboardCallsheetRows();
    id('summaryLoading').classList.add('hidden');
    id('summaryContent').classList.remove('hidden');
  }catch(e){
    if(!SUMMARY.length)id('summaryLoading').textContent='Gagal memuat: '+e.message;
    else if(!silent)toast('Refresh summary gagal: '+e.message);
    throw e;
  }
}

function fillSummaryFilters(){
  const w=[...new Set(SUMMARY.map(x=>rowWeekLabel_(x)).filter(Boolean))].sort((a,b)=>num(a)-num(b)),
        a=[...new Set([...Object.keys(SUMMARY_AREA_TOTALS),...SUMMARY.map(x=>String(x.area||'').trim())].filter(Boolean))].sort(),
        oldW=normalizeWeekLabel_(id('summaryWeek').value),
        oldA=id('summaryArea').value;
  id('summaryWeek').innerHTML='<option value="">Semua Week</option>'+w.map(x=>`<option value="${esc(x)}">${esc(x)}</option>`).join('');
  id('summaryArea').innerHTML='<option value="">Semua Area</option>'+a.map(x=>`<option value="${esc(x)}">${esc(x)}</option>`).join('');
  id('summaryWeek').value=w.includes(oldW)?oldW:'';
  id('summaryArea').value=a.includes(oldA)?oldA:'';

  populateSummaryDateOptions_(id('summaryWeek').value);

  ensureDriverFilterControl();
  const drvSel=id('summaryDriverFilter');
  const oldDrv=drvSel?drvSel.value:'';
  const drivers=[...new Set(SUMMARY.filter(x=>(!id('summaryArea').value||String(x.area||'').trim()===id('summaryArea').value)&&x.driver&&String(x.driver).trim()!=='-').map(x=>String(x.driver).trim()))].sort((x,y)=>x.localeCompare(y,'id'));
  if(drvSel){
    drvSel.innerHTML='<option value="">Semua Driver</option>'+drivers.map(x=>`<option value="${esc(x)}">${esc(x)}</option>`).join('');
    drvSel.value=drivers.includes(oldDrv)?oldDrv:'';
  }
}

function renderSummary(){
  applySummaryScreenLabels();
  const dateSel=id('summaryDate');
  applyWeekendStyleToSelect_(dateSel);
  const selDate=dateSel.value,
        selWeek=normalizeWeekLabel_(id('summaryWeek').value),
        selWeekNum=num(selWeek),
        selArea=id('summaryArea').value,
        selDriver=id('summaryDriverFilter')?.value||'';

  const normKey=v=>String(v||'').trim().toLowerCase().replace(/\s+/g,' ');
  const matchWeek=x=>{
    if(!selWeek)return true;
    const rw=rowWeekLabel_(x);
    return rw===selWeek||(selWeekNum>0&&num(rw)===selWeekNum);
  };

  const areaBaseRows=SUMMARY.filter(x=>
    (!selDate||summaryDateKey(x.date)===selDate)
    &&matchWeek(x)
    &&(!selArea||norm(x.area)===norm(selArea))
  );
  const rows=areaBaseRows.filter(x=>!selDriver||normKey(x.driver)===normKey(selDriver));

  const trips=new Set(rows.map(x=>x.trip)),
        stores=new Set(rows.filter(x=>x.store).map(x=>x.area+'|'+x.store)),
        muts=new Set(rows.filter(x=>x.mutation&&/^(ya|yes|y|true|1)$/i.test(String(x.mutation).trim())).map(x=>x.trip||x.area+'|'+x.mutation));

  const kpiTrips=new Set();
  let totalKpiOt=0;
  rows.forEach(x=>{
    const tk=String(x.trip||[x.week,x.date,x.area,x.unit,x.driver,x.crewId,x.plate].join('|')).trim().toUpperCase();
    if(!kpiTrips.has(tk)){
      kpiTrips.add(tk);
      totalKpiOt+=Number(x.overtime||0);
    }
  });

  id('kpiUnit').textContent=trips.size;
  id('kpiOt').textContent=totalKpiOt;
  id('kpiStore').textContent=stores.size;
  id('kpiMutation').textContent=muts.size;
  id('kpiRp').textContent='Rp '+rp(rows.reduce((a,x)=>a+Number(x.reimbursement||0),0));

  const area={};
  areaBaseRows.forEach(x=>{
    const areaKey=String(x.area||'').trim();
    if(!areaKey)return;
    if(!area[areaKey])area[areaKey]={area:areaKey,tr:new Set,otTrips:new Set,ot:0,st:new Set,mu:new Set,rp:0};
    const a=area[areaKey];
    const tk=String(x.trip||[x.week,x.date,x.area,x.unit,x.driver,x.crewId,x.plate].join('|')).trim().toUpperCase();
    a.tr.add(x.trip);
    if(!a.otTrips.has(tk)){
      a.otTrips.add(tk);
      a.ot+=Number(x.overtime||0);
    }
    if(x.store)a.st.add(x.store);
    if(x.mutation&&/^(ya|yes|y|true|1)$/i.test(String(x.mutation).trim()))a.mu.add(x.trip||x.mutation);
    a.rp+=Number(x.reimbursement||0);
  });

  const sortedAreas=Object.values(area)
    .map(item=>{
      const days=new Set(areaBaseRows.filter(x=>norm(x.area)===norm(item.area)).map(x=>summaryDateKey(x.date)).filter(Boolean)).size||1;
      return {
        area:item.area,
        unitCount:item.tr.size,
        totalUnit:Number(SUMMARY_AREA_TOTALS[item.area]||0)*days,
        ot:item.ot,
        storeCount:item.st.size,
        mutCount:item.mu.size,
        rp:item.rp
      };
    })
    .sort((a,b)=>b.rp-a.rp||b.unitCount-a.unitCount||a.area.localeCompare(b.area,'id'));

  id('areaSummaryTable').innerHTML='<thead><tr><th>Area</th><th>Total Unit</th><th>Unit</th><th>Overtime</th><th>Toko</th><th>Mutasi</th><th>Reimbursement</th></tr></thead><tbody>'+sortedAreas.map(k=>{
    const isComplete=k.totalUnit>0&&k.unitCount>=k.totalUnit;
    const unitColor=isComplete?'#16a34a':'#dc2626';
    return `<tr><td>${esc(k.area)}</td><td>${k.totalUnit}</td><td><span style="color:${unitColor};font-weight:700;">${k.unitCount}</span></td><td>${k.ot}</td><td>${k.storeCount}</td><td>${k.mutCount}</td><td>Rp ${rp(k.rp)}</td></tr>`;
  }).join('')+'</tbody>';

  const unreportTable=ensureUnreportPanel();
  if(unreportTable){
    const reportScopeRows=SUMMARY.filter(x=>
      matchWeek(x)
      &&(!selArea||norm(x.area)===norm(selArea))
      &&(!selDate||summaryDateKey(x.date)===selDate)
    );
    const masterList=SUMMARY_MASTER_CREWS.length?SUMMARY_MASTER_CREWS:(DATA.crews||[]).map(c=>({
      area:String(c.appArea||c.area||'').trim(),
      crewId:String(c.crewId||'').trim(),
      driver:String(c.driver||'').trim()
    }));
    const activeDates=selDate?[selDate]:[...new Set(reportScopeRows.map(x=>summaryDateKey(x.date)).filter(Boolean))].sort().reverse();
    const datesToCheck=activeDates.length?activeDates:[new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Jakarta'})];
    const unreportRows=[];
    datesToCheck.forEach(dateIso=>{
      const dateRows=reportScopeRows.filter(x=>summaryDateKey(x.date)===dateIso);
      const reportedSet=new Set();
      dateRows.forEach(x=>{
        const ar=norm(x.area),drv=normKey(x.driver),cid=normKey(x.crewId);
        if(drv&&drv!=='-')reportedSet.add(ar+'|drv|'+drv);
        if(cid)reportedSet.add(ar+'|cid|'+cid);
      });
      const weekRow=dateRows.find(x=>x.week)||reportScopeRows.find(x=>x.week);
      const targetWeek=selWeek||(weekRow?normalizeWeekLabel_(weekRow.week):weekFromIsoDate(dateIso));
      const seenMasterDriver=new Set();
      masterList.forEach(m=>{
        const areaName=String(m.area||'').trim();
        const driverName=String(m.driver||'').trim();
        const crewCode=String(m.crewId||'').trim();
        if(!areaName||!driverName)return;
        if(selArea&&norm(areaName)!==norm(selArea))return;
        if(selDriver&&normKey(driverName)!==normKey(selDriver))return;
        const dedupKey=norm(areaName)+'|'+normKey(driverName);
        if(seenMasterDriver.has(dedupKey))return;
        seenMasterDriver.add(dedupKey);
        const isReported=reportedSet.has(norm(areaName)+'|drv|'+normKey(driverName))
          ||(crewCode&&reportedSet.has(norm(areaName)+'|cid|'+normKey(crewCode)));
        if(!isReported)unreportRows.push({week:targetWeek||'-',date:formatSummaryDateLabel(dateIso)||'-',dateIso,area:areaName,driver:driverName,reason:'Belum Report!'});
      });
    });
    unreportRows.sort((a,b)=>{
      const da=a.dateIso||'',db=b.dateIso||'';
      return db.localeCompare(da)||a.area.localeCompare(b.area,'id')||a.driver.localeCompare(b.driver,'id');
    });
    DASHBOARD_UNREPORT_ROWS=unreportRows.slice();
    const badge=id('unreportCountBadge');
    if(badge)badge.textContent=`${unreportRows.length} Data`;
    unreportTable.innerHTML='<thead><tr><th>Week</th><th>Date</th><th>Area</th><th>Nama Driver</th><th>Reason</th></tr></thead><tbody>'
      +(unreportRows.length
        ?unreportRows.map(u=>{
          const weekend=isWeekendIsoDate_(u.dateIso);
          const dHtml=weekend?`<span style="color:#dc2626;font-weight:700;">${esc(u.date)}</span>`:esc(u.date);
          return `<tr><td>${esc(u.week)}</td><td>${dHtml}</td><td>${esc(u.area)}</td><td>${esc(u.driver)}</td><td><span style="color:#dc2626;font-weight:800;">${esc(u.reason)}</span></td></tr>`;
        }).join('')
        :'<tr><td colspan="5" style="text-align:center;color:#16a34a;font-weight:700;">Semua driver sudah report!</td></tr>')
      +'</tbody>';
  }

  const drv={};
  rows.forEach(x=>{
    const k=[x.week,x.date,x.area,x.unit,x.driver].join('|');
    const tripKey=String(x.trip||[x.week,x.date,x.area,x.unit,x.driver,x.crewId,x.plate].join('|')).trim().toUpperCase();
    if(!drv[k])drv[k]={...x,ot:0,rp:0,_seenOtTrips:new Set()};
    if(!drv[k]._seenOtTrips.has(tripKey)){
      drv[k]._seenOtTrips.add(tripKey);
      drv[k].ot+=Number(x.overtime||0);
    }
    drv[k].rp+=Number(x.reimbursement||0);
  });

  const sortedDrivers=Object.values(drv).sort((a,b)=>
    String(a.area||'').localeCompare(String(b.area||''),'id')
    ||String(a.unit||'').localeCompare(String(b.unit||''),'id')
    ||String(a.driver||'').localeCompare(String(b.driver||''),'id')
  );
  id('driverSummaryTable').innerHTML='<thead><tr><th>Week</th><th>Date</th><th>Area</th><th>Tipe Unit</th><th>Driver</th><th>Overtime</th><th>Reimbursement</th></tr></thead><tbody>'+sortedDrivers.map(x=>{
    const dKey=summaryDateKey(x.date);
    const dLabel=formatSummaryDateLabel(dKey)||x.date;
    const dHtml=isWeekendIsoDate_(dKey)?`<span style="color:#dc2626;font-weight:700;">${esc(dLabel)}</span>`:esc(dLabel);
    return `<tr><td>${esc(x.week)}</td><td>${dHtml}</td><td>${esc(x.area)}</td><td>${esc(x.unit)}</td><td>${esc(x.driver)}</td><td>${x.ot}</td><td>Rp ${rp(x.rp)}</td></tr>`;
  }).join('')+'</tbody>';
  ensureDashboardTabs();
}

function fakePhoto(t){const c=document.createElement('canvas');c.width=700;c.height=400;const x=c.getContext('2d'),g=x.createLinearGradient(0,0,700,400);g.addColorStop(0,'#143e6a');g.addColorStop(1,'#43d4b1');x.fillStyle=g;x.fillRect(0,0,700,400);x.fillStyle='white';x.textAlign='center';x.font='bold 38px Arial';x.fillText('TEST EVIDENCE',350,180);x.font='24px Arial';x.fillText(t,350,230);return c.toDataURL('image/jpeg',.75)}
function openAdmin(){if(state.admin){state.admin=false;id('adminFill').classList.add('hidden');id('adminLock').textContent='🔒';toast('Mode Admin dikunci kembali.');return}id('adminPin').value='';id('adminError').textContent='';id('adminModal').classList.remove('hidden')}
function closeAdmin(){id('adminModal').classList.add('hidden')}
function verify(){if(id('adminPin').value!=='9940')return id('adminError').textContent='PIN salah.';state.admin=true;id('adminFill').classList.remove('hidden');id('adminLock').textContent='🔓';closeAdmin()}
function autofill(){const area=(DATA.areas||[]).find(a=>(DATA.crews||[]).some(c=>norm(c.appArea||c.area)===norm(a))&&(DATA.stores||[]).some(s=>norm(s.appArea||s.area)===norm(a)));id('area').value=area||'';refreshArea();const c=areaCrews()[0];if(!c)return toast('Data crew area tidak ditemukan.');id('date').value=new Date().toISOString().slice(0,10);id('crewId').value=c.crewId;pickCrew('crewId');id('helper').value='Admin Test';id('timeOut').value='17:00';id('kmStart').value='100000';id('kmEnd').value='100125';updateKmWarning();state.odo.start=fakePhoto('ODOMETER AWAL');state.odo.end=fakePhoto('ODOMETER AKHIR');id('odoStartPreview').src=state.odo.start;id('odoEndPreview').src=state.odo.end;id('odoStartPreview').classList.remove('hidden');id('odoEndPreview').classList.remove('hidden');const b=$$('.storeCard')[0],s=areaStores()[0];if(b&&s){b.querySelector('.sid').value=s.id;b.querySelector('.sname').value=s.name;applyStorePricing(b,s);const row=b.querySelector('[data-cost=tkbm]');row.querySelector('.cost').value='1.000';b._photos.tkbm=fakePhoto('TKBM');row.querySelector('.preview').src=b._photos.tkbm;row.querySelector('.preview').classList.remove('hidden')}syncRitase();toast('Autofill test selesai.')}

function computeMasterSignature(d){
  return JSON.stringify({
    areas:d.areas||[],
    routes:d.routes||[],
    crews:d.crews||[],
    stores:d.stores||[],
    overtimeReasons:d.overtimeReasons||[]
  });
}

function applyBootstrapData(rawData,fromCache=false){
  const prevSig=computeMasterSignature(DATA);
  const keepArea=id('area').value;
  const keepCrewId=id('crewId').value;
  const keepDriver=id('driver').value;
  const keepPlate=id('plate').value;
  const keepUnit=id('unit').value;
  const keepVendor=id('vendor').value;
  const keepTimeIn=id('timeIn').value;
  const keepOvertimeReason=id('overtimeReason')?.value||'';
  const keepMutFrom=id('mutationRows')?.querySelector('.mutFrom')?.value||'';
  const keepMutTos=[...(id('mutationRows')?.querySelectorAll('.mutTo')||[])].map(x=>x.value);
  const keepMutToll=id('mutationRows')?.querySelector('.mutToll')?.value||'0';
  const nextData={
    areas:Array.isArray(rawData?.areas)?rawData.areas:[],
    routes:Array.isArray(rawData?.routes)?rawData.routes:[],
    crews:Array.isArray(rawData?.crews)?rawData.crews:[],
    stores:Array.isArray(rawData?.stores)?rawData.stores:[],
    overtimeReasons:Array.isArray(rawData?.overtimeReasons)?rawData.overtimeReasons:[],
    masterVersion:String(rawData?.masterVersion||'')
  };
  const nextSig=computeMasterSignature(nextData);
  const changed=prevSig!==nextSig;
  if(!changed){
    DATA=nextData;
    if(!fromCache){
      try{sessionStorage.setItem(BOOT_CACHE_KEY,JSON.stringify({ts:Date.now(),data:DATA}))}catch(_){}
    }
    return;
  }
  DATA=nextData;
  id('area').innerHTML='<option value="">Pilih Area</option>'+DATA.areas.map(x=>`<option>${esc(x)}</option>`).join('');
  if(keepArea&&DATA.areas.some(x=>norm(x)===norm(keepArea))){
    id('area').value=keepArea;
    if(keepCrewId)id('crewId').value=keepCrewId;
    if(keepDriver)id('driver').value=keepDriver;
    if(keepPlate)id('plate').value=keepPlate;
    if(keepUnit)id('unit').value=keepUnit;
    if(keepVendor)id('vendor').value=keepVendor;
    if(keepTimeIn)id('timeIn').value=keepTimeIn;
  }
  refreshCrewLists();
  refreshStoreLists();
  if(id('mutation').checked){
    const mutRow=id('mutationRows').querySelector('.mutationRowV2');
    if(mutRow){
      const fromSel=mutRow.querySelector('.mutFrom');
      fromSel.innerHTML=mutationRouteOptions_('— Pilih Area Asal —');
      if(keepMutFrom&&(DATA.routes||[]).includes(keepMutFrom))fromSel.value=keepMutFrom;
      mutRow.querySelectorAll('.mutTo').forEach((sel,idx)=>{
        sel.innerHTML=mutationRouteOptions_('— Pilih Area Tujuan —');
        if(keepMutTos[idx]&&(DATA.routes||[]).includes(keepMutTos[idx]))sel.value=keepMutTos[idx];
      });
      if(mutRow.querySelector('.mutToll')&&keepMutToll)mutRow.querySelector('.mutToll').value=keepMutToll;
    }
  }
  renderOvertimeReasonOptions(DATA.overtimeReasons,keepOvertimeReason);
  if(!fromCache){
    try{sessionStorage.setItem(BOOT_CACHE_KEY,JSON.stringify({ts:Date.now(),data:DATA}))}catch(_){}
    if(changed&&id('app')&&!id('app').classList.contains('hidden')){
      toast('Data master crew & toko diperbarui.');
    }
  }
}

async function syncMasterRealtime(silent=true){
  if(state.syncingMaster)return;
  state.syncingMaster=true;
  try{
    const boot=await api('bootstrap');
    const rawData=(boot&&typeof boot==='object'&&boot.data&&typeof boot.data==='object')?boot.data:boot;
    applyBootstrapData(rawData,false);
  }catch(e){
    if(!silent)toast('Gagal sinkronisasi data master: '+e.message);
  }finally{
    state.syncingMaster=false;
  }
}

function startRealtimeMasterSync(){
  if(state.syncTimer)clearInterval(state.syncTimer);
  state.syncTimer=setInterval(()=>{
    if(document.visibilityState==='visible' && !state.syncingMaster){
      syncMasterRealtime(true);
    }
  },MASTER_SYNC_MS);
}

document.addEventListener('pointerdown',e=>{
  if(!e.target.closest('.storeLookupField')&&!e.target.closest('.crewLookupField'))hideAllLookupSuggests_();
});

setupCrewRealtimeLookup();
applyAdhocLocks_();
renderAdhocTable_();

id('choiceStore').onchange=()=>syncModeSelection('store');
id('choiceMutation').onchange=()=>syncModeSelection('mutation');
id('choiceStandby')?.addEventListener('change',()=>syncModeSelection('standby'));
id('choiceAdhoc')?.addEventListener('change',()=>syncModeSelection('adhoc'));
id('choiceSfp')?.addEventListener('change',()=>{syncModeSelection('sfp');refreshCrewLists();if(id('choiceSfp').checked&&!isSfpAreaAllowed())toast('Delivery SFP hanya untuk 6 area yang ditentukan (DPC Pondok Pinang, ADW Jakarta Timur A, ADW Jakarta Selatan, ADW Jakarta Pusat, ADW Bogor, dan DC Cikarang). Kembali ke Langkah 1 dan pilih salah satu area SFP.');});
if(id('standbyJobOrder'))id('standbyJobOrder').oninput=e=>{e.target.value=e.target.value.replace(/\D/g,'')};
id('overtimeReason').addEventListener('focus',()=>refreshOvertimeReasons(true));
id('overtimeReason').addEventListener('pointerdown',()=>refreshOvertimeReasons());
id('addStore').onclick=()=>{storeCard();syncRitase()};
id('area').onchange=refreshArea;
id('date').onchange=()=>{const c=areaCrews().find(x=>String(x.crewId||'').toLowerCase()===String(id('crewId').value||'').trim().toLowerCase());if(c)autoTime(c)};
id('helper').oninput=e=>e.target.value=proper(e.target.value);
id('plate').oninput=e=>e.target.value=plate(e.target.value);
id('timeIn').setAttribute('inputmode','numeric');
id('timeIn').oninput=e=>{let d=e.target.value.replace(/\D/g,'').slice(0,4);e.target.value=d.length>2?d.slice(0,2)+':'+d.slice(2):d;updateOvertimeReason()};
id('timeOut').placeholder='HH:MM (00:00–24:00)';
id('timeOut').setAttribute('inputmode','numeric');
id('timeOut').oninput=e=>{let d=e.target.value.replace(/\D/g,'').slice(0,4);e.target.value=d.length>2?d.slice(0,2)+':'+d.slice(2):d;updateOvertimeReason()};
['kmStart','kmEnd'].forEach(x=>id(x).oninput=e=>{e.target.value=e.target.value.replace(/\D/g,'');updateKmWarning()});

$$('.odoUpload').forEach(b=>b.onclick=()=>id(b.dataset.odo==='start'?'odoStartUpload':'odoEndUpload').click());
[['odoStartUpload','odoStartPreview','start'],['odoEndUpload','odoEndPreview','end']].forEach(([f,p,k])=>id(f).onchange=()=>setPhoto(id(f).files[0],id(p),null,k));

function setSubmitOverlayStage_(title, message){
  const overlay=id('overlay');
  if(!overlay)return;
  const titleEl=overlay.querySelector('b');
  const messageEl=overlay.querySelector('small');
  if(titleEl)titleEl.textContent=title||'Mengirim Data';
  if(messageEl)messageEl.textContent=message||'Mohon tunggu, jangan tutup aplikasi.';
  overlay.classList.remove('hidden');
  overlay.setAttribute('aria-busy','true');
}

function hideSubmitOverlay_(){
  const overlay=id('overlay');
  if(!overlay)return;
  overlay.classList.add('hidden');
  overlay.removeAttribute('aria-busy');
}

async function submitWithRecovery_(formPayload) {
  const requestId = (window.crypto && window.randomUUID)
    ? crypto.randomUUID()
    : ('req_' + Date.now() + '_' + Math.random().toString(36).slice(2));
  // Pastikan kontrak payload selalu konsisten, termasuk mode Mutasi tanpa input toko.
  const body = Object.assign({}, formPayload, {
    header: (formPayload && formPayload.header && typeof formPayload.header === 'object') ? formPayload.header : {},
    stores: (formPayload && Array.isArray(formPayload.stores)) ? formPayload.stores : [],
    mutation: (formPayload && formPayload.mutation && typeof formPayload.mutation === 'object')
      ? formPayload.mutation
      : { enabled:false, jobOrder:'', from:'', destinations:[], toll:0 },
    requestId
  });
  if (!Object.keys(body.header).length) {
    throw new Error('Data header belum terbentuk. Periksa data pengiriman sebelum submit.');
  }
  if (body.mutation.enabled) {
    body.mutation.destinations = Array.isArray(body.mutation.destinations) ? body.mutation.destinations : [];
    body.stores = Array.isArray(body.stores) ? body.stores : [];
  }
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  let accepted = false;
  let response;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      response = await api('submit', body);
      const st = String(response?.status || '').toUpperCase();
      if (st === 'QUEUED_NO_TRIGGER') {
        const err = new Error(response.message || 'Antrean tersimpan, tetapi worker belum aktif. Jalankan INSTALL_SUBMIT_QUEUE_WORKER() di project MASTER.');
        err.submitUncertain = true;
        throw err;
      }
      if (st === 'QUEUED' || st === 'PROCESSING' || st === 'AREA_QUEUED' || st === 'DONE') {
        accepted = true;
        break;
      }
      if (st === 'RETRY') {
        await sleep(1200 + attempt * 700);
        continue;
      }
      if (st === 'FAILED') throw new Error(response.message || 'Submit gagal.');
      throw new Error(response?.message || 'Server tidak mengonfirmasi antrean submit.');
    } catch (err) {
      if (err?.submitConfirmedFailed) throw err;
      const msg = String(err?.message || err || '');
      const transient = /timeout|melewati batas waktu|tidak dapat menghubungi|HTTP 502|HTTP 503|HTTP 504|Failed to fetch|NetworkError/i.test(msg);
      if (!transient) throw err;
      await sleep(1200);
      try {
        const check = await api('submitStatus', { requestId });
        const st = String(check?.status || '').toUpperCase();
        if (st === 'QUEUED' || st === 'PROCESSING' || st === 'AREA_QUEUED' || st === 'DONE') {
          response = check;
          accepted = true;
          break;
        }
        if (st === 'FAILED' || st === 'REVIEW_REQUIRED') throw new Error(check.message || st);
      } catch (statusErr) {
        if (/FAILED|REVIEW_REQUIRED/i.test(String(statusErr?.message || ''))) throw statusErr;
      }
    }
  }
  if (!accepted) throw new Error('Server belum mengonfirmasi antrean. Jangan membuat transaksi baru; periksa status request yang sama.');
  const started = Date.now();
  let delay = 1200;
  let lastStage = '';
  setSubmitOverlayStage_('Data masuk antrean', 'Menunggu Worker Area menerima dan memproses transaksi.');
  while (Date.now() - started < 10 * 60 * 1000) {
    const status = String(response?.status || '').toUpperCase();
    if ((status === 'AREA_QUEUED' || status === 'DONE') && response.jobId) return response;
    if (status === 'FAILED') throw new Error(response.message || 'Submit gagal diproses worker.');
    if (status === 'QUEUED_NO_TRIGGER') {
      const err = new Error(response.message || 'Antrean tersimpan, tetapi worker belum aktif. Jalankan INSTALL_SUBMIT_QUEUE_WORKER() di project MASTER.');
      err.submitUncertain = true;
      throw err;
    }
    if (status === 'REVIEW_REQUIRED') {
      const err = new Error(response.message || 'Status perlu diperiksa manual. Jangan submit ulang.');
      err.submitUncertain = true;
      throw err;
    }
    const overlaySmall = id('overlay')?.querySelector('small');
    const stageText = response?.stage || response?.message || 'Menunggu worker memproses transaksi';
    if (stageText !== lastStage) {
      setSubmitOverlayStage_('Data sedang diproses', stageText);
      lastStage = stageText;
    }
    await sleep(delay);
    try {
      response = await api('submitStatus', { requestId });
    } catch (err) {}
    delay = Math.min(5000, delay + 400);
  }
  const uncertain = new Error('Worker belum menyelesaikan pengiriman ke Area. Jangan tekan Submit ulang; periksa status transaksi terlebih dahulu.');
  uncertain.submitUncertain = true;
  throw uncertain;
}

id('next').onclick=()=>{if(step===1&&!validate1())return;if(step===2&&!validate2())return;show(step+1)};
id('back').onclick=()=>show(Math.max(1,step-1));
id('form').onsubmit=async e=>{e.preventDefault();if(!validate1()||!validate2())return;const submitBtn=id('form').querySelector('.submit3d');if(submitBtn.disabled)return;submitBtn.disabled=true;submitBtn.classList.add('submittedOk');submitBtn.textContent='Menyiapkan Foto...';setSubmitOverlayStage_('Mengoptimalkan Foto','Tunggu sampai seluruh foto selesai dikompresi. Jangan tutup aplikasi.');try{await waitForPhotoCompression();const photoPayloadCheck=payload();const missingPhotoPayload=[];if(id('odoStartUpload')?.files?.length&&!photoPayloadCheck.header.odometerPhotos?.start)missingPhotoPayload.push('Odometer awal');if(id('odoEndUpload')?.files?.length&&!photoPayloadCheck.header.odometerPhotos?.end)missingPhotoPayload.push('Odometer akhir');photoPayloadCheck.stores.forEach((store,i)=>{const card=$$('.storeCard')[i];card?.querySelectorAll('[data-cost]').forEach(row=>{const key=row.dataset.cost;const chosen=!!(row.querySelector('.fu')?.files?.length||row.querySelector('.fc')?.files?.length);if(chosen&&!store.photos?.[key])missingPhotoPayload.push('Rit '+(i+1)+' '+key);});});if(missingPhotoPayload.length)throw new Error('Foto belum masuk payload: '+missingPhotoPayload.join(', '));setSubmitOverlayStage_('Mengirim Data & Foto','Mengirim transaksi ke server dan menunggu konfirmasi antrean.');submitBtn.textContent='Mengirim Data...';const x=await submitWithRecovery_(photoPayloadCheck);if(!x||!x.jobId)throw new Error(x?.message||'Server tidak mengembalikan ID transaksi.');recordAdhocEntriesFromPayload_(photoPayloadCheck);id('result').classList.remove('hidden');id('result').innerHTML=`<b style="color:#15803d">✓ Data Berhasil di Submit!</b><p>Data tersimpan, Callsheet PDF tetap di buat di file data area!</p><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button type="button" class="secondary3d" id="dataOnlyBtn">Kirim Data Saja</button><button type="button" class="primary3d" id="makeCallsheetBtn">Buat Callsheet?</button></div><div id="pdfStatus" class="pdfLoadingText"></div>`;hideSubmitOverlay_();submitBtn.textContent='✓ Data Terkirim';id('dataOnlyBtn').onclick=()=>{const b=id('dataOnlyBtn');b.disabled=true;id('makeCallsheetBtn').disabled=true;id('pdfStatus').textContent='Data tersimpan. Kembali ke halaman utama...';window.location.reload()};id('makeCallsheetBtn').onclick=async()=>{const b=id('makeCallsheetBtn');if(b.disabled)return;b.disabled=true;b.textContent='Memeriksa PDF...';b.classList.add('is-disabled');b.style.background='#9ca3af';b.style.borderColor='#9ca3af';b.style.color='#ffffff';b.style.opacity='0.8';b.style.cursor='not-allowed';const status=id('pdfStatus');status.textContent='Mengambil status dan link PDF yang sudah tersimpan di Sheet Area...';try{const existing=await api('status',{jobId:x.jobId});if(existing&&String(existing.status||'').toUpperCase()==='DONE'&&existing.pdfUrl){const url=downloadUrl(existing.pdfUrl);status.innerHTML=`<b>PDF siap.</b><br><a class="pdfBtn downloadBtn pdfReadyBtn" href="${esc(url)}" target="_blank" rel="noopener">⬇ Download PDF</a>`;return;}if(existing&&String(existing.status||'').toUpperCase().startsWith('ERROR')){status.textContent='PDF gagal diproses: '+(existing.message||existing.status);return;}status.textContent='PDF belum tersedia. Memantau status file yang sama di Sheet Area...';poll(x.jobId);}catch(err){status.textContent='Belum bisa membaca status PDF. Mencoba memeriksa ulang data yang sama...';poll(x.jobId);}}; }catch(x){hideSubmitOverlay_();if(x&&x.submitUncertain){submitBtn.disabled=true;submitBtn.classList.add('submittedOk');submitBtn.textContent='Memeriksa Status Submit';toast(x.message||'Status submit belum pasti. Jangan kirim ulang.');}else{submitBtn.disabled=false;submitBtn.classList.remove('submittedOk');submitBtn.textContent='Submit & Proses Callsheet';toast(x.message||'Gagal mengirim data.')}}};

id('summaryBtn').onclick=openSummaryGate;
id('summaryPinCancel').onclick=closeSummaryPin;
id('summaryPinX').onclick=closeSummaryPin;
id('summaryPinEnter').onclick=verifySummaryPin;
id('summaryPinEye').onclick=()=>id('summaryPin').type=id('summaryPin').type==='password'?'text':'password';
id('summaryPin').onkeydown=e=>{if(e.key==='Enter')verifySummaryPin()};
id('summaryBack').onclick=closeSummary;
id('summaryRefresh').onclick=refreshDashboardAll;
id('summaryDate').onchange=()=>{renderSummary();renderDashboardCallsheetRows()};
id('summaryWeek').onchange=()=>{populateSummaryDateOptions_(id('summaryWeek').value);renderSummary();renderDashboardCallsheetRows()};
id('summaryArea').onchange=()=>{fillSummaryFilters();renderSummary();renderDashboardCallsheetRows()};
id('adminLock').onclick=openAdmin;
id('modalCancel').onclick=closeAdmin;
id('modalX').onclick=closeAdmin;
id('modalEnter').onclick=verify;
id('pinEye').onclick=()=>id('adminPin').type=id('adminPin').type==='password'?'text':'password';
id('adminPin').onkeydown=e=>{if(e.key==='Enter')verify()};
id('adminFill').onclick=autofill;

updateDeviceClock();
setInterval(updateDeviceClock,1000);
startRealtimeMasterSync();

(async()=>{
  if(!id('date').value)id('date').value=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Jakarta'});
  let cached=null;
  try{
    const rawCache=JSON.parse(sessionStorage.getItem(BOOT_CACHE_KEY)||'null');
    if(rawCache&&rawCache.data&&(Date.now()-(rawCache.ts||0))<30*1000)cached=rawCache.data;
  }catch(_){}
  if(cached){
    applyBootstrapData(cached,true);
    if(!$$('.storeCard').length)storeCard();
    show(1);
    id('boot').classList.add('hidden');
    id('app').classList.remove('hidden');
  }
  try{
    const boot=await api('bootstrap');
    const rawData=(boot&&typeof boot==='object'&&boot.data&&typeof boot.data==='object')?boot.data:boot;
    applyBootstrapData(rawData,false);
    if(!$$('.storeCard').length)storeCard();
    show(1);
    id('boot').classList.add('hidden');
    id('app').classList.remove('hidden');
    navigator.serviceWorker?.register('/sw.js').catch(()=>{});
  }catch(e){
    if(!cached){
      id('boot').innerHTML=`<b>Gagal memuat aplikasi</b><small>${esc(e.message)}</small>`;
    }else{
      toast('Sinkronisasi data awal gagal: '+e.message);
    }
  }
})();

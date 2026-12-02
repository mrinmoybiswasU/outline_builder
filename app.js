const FIX_ABBR = new Set(['e.g','i.e','vs','etc','cf','fig','eq','approx']);
const FIX_INPUT_BINDS = /^(objectives\.|meta\.courseTitle$|sections\.\d+\.teachers\.\d+\.(name|designation|specialization)$|additional\.)/;
/* =====================================================================
   APP — wiring, event delegation, completion tracking, init
   ===================================================================== */

const PANEL_RENDERERS = {
  info: renderInfoPanel,
  skill: renderSkillPanel,
  teaching: renderTeachingPanel,
  assessment: renderAssessmentPanel,
  references: renderReferencesPanel,
  additional: renderAdditionalPanel,
};

let activeTab = 'info';
let openDD = null; // id of currently open dropdown-checkbox panel, if any
let activeSectionId = null; // currently selected section tab inside Part A

function renderPanel(id){ PANEL_RENDERERS[id](); reopenDD(); autosizeAll(); decorateTextboxes(); }
function renderAll(){ Object.keys(PANEL_RENDERERS).forEach(id => PANEL_RENDERERS[id]()); reopenDD(); autosizeAll(); decorateTextboxes(); }

/* ---------- floating dropdown-checkbox portal ----------
   A single shared panel is appended to <body> and positioned with
   `position:fixed` coordinates computed from the toggle button's own
   bounding box, so it always floats above the page and is never clipped
   by a scrolling table or card (unlike an inline-positioned panel). */
function openDropdownPortal(ddid){
  const toggle = document.querySelector(`[data-dd-toggle="${ddid}"]`);
  const portal = document.getElementById('ddPortal');
  if(!toggle){ closeDropdownPortal(); return; }

  portal.innerHTML = buildDDPanelHTML(ddid);
  const cfgOpts = (DD_REGISTRY[ddid]||{}).opts || [];
  portal.classList.toggle('wide', !!(cfgOpts[0] && cfgOpts[0].items));
  portal.classList.add('open');
  openDD = ddid;

  // position, then clamp to viewport, flipping above the toggle if there's no room below
  const r = toggle.getBoundingClientRect();
  portal.style.left = '0px'; portal.style.top='0px'; // reset before measuring
  const pw = portal.offsetWidth, ph = portal.offsetHeight;
  let left = r.left;
  let top = r.bottom + 6;
  if(left + pw > window.innerWidth - 8) left = Math.max(8, window.innerWidth - pw - 8);
  if(top + ph > window.innerHeight - 8){
    top = r.top - ph - 6;
    if(top < 8) top = 8; // not enough room either side — just clamp to top
  }
  portal.style.left = left + 'px';
  portal.style.top = top + 'px';
}
function closeDropdownPortal(){
  const portal = document.getElementById('ddPortal');
  portal.classList.remove('open');
  portal.innerHTML = '';
  openDD = null;
}
function reopenDD(){
  if(!openDD) return;
  const id = openDD;
  openDD = null; // avoid stale state if toggle no longer exists
  openDropdownPortal(id);
}

/* ---------- tab list + switching ---------- */
function renderTabsList(){
  const list = document.getElementById('tabsList');
  const completion = computeCompletion();
  list.innerHTML = TABS.map((t,i)=>{
    const p = completion.perTab[t.id];
    const status = p.done ? 'done' : (p.filled>0 ? 'partial' : 'empty');
    const icon = status==='done' ? '✓' : (status==='partial' ? '•' : (i+1));
    return `
    <li class="tab-item ${activeTab===t.id?'active':''} ${status}" data-tab="${t.id}">
      <span class="tab-num">${icon}</span>
      <span class="tab-text">
        <span class="tab-part">${t.part}</span>
        <span class="tab-name">${t.label}</span>
      </span>
    </li>`;
  }).join('');
}

function switchTab(id){
  activeTab = id;
  openDD = null;
  document.querySelectorAll('.panel').forEach(p=> p.classList.toggle('active', p.dataset.panel===id));
  renderPanel(id);
  renderTabsList();
  window.scrollTo({top:0, behavior:'smooth'});
}

/* ---------- completion tracking ---------- */
function computeCompletion(){
  const perTab = {};

  // Part A
  const m = state.meta;
  const infoChecks = [
    !!m.program, !!m.courseCode, !!m.courseTitle, !!m.courseCategory, !!m.courseMode,
    !!m.level, !!m.sessionTerm, !!m.sessionYear, !!m.creditValue, !!m.contactHours,
    state.sections.some(sec=>sec.teachers.some(teacherComplete)), !!state.rationale.trim(),
    state.objectives.some(o=>o.trim()),
  ];
  perTab.info = tallyOf(infoChecks);

  // Part B
  const coTextFilled = state.cos.filter(c=>c.text.trim()).length;
  const poMapped = state.poMapping.filter(m=>m.po).length;
  perTab.skill = tallyOf([], state.cos.length*2, coTextFilled + poMapped);

  // Part C
  const planFilled = state.plan.filter(r=>plainText(r.topics).length>0).length;
  perTab.teaching = tallyOf([], state.plan.length, planFilled);

  // Part D
  perTab.assessment = tallyOf([Math.round(computeAssessmentTotal())===100]);

  // Part E
  // Part E: Recommended Readings is the ONLY mandatory field — everything else is optional.
  perTab.references = tallyOf([ hasValidReadings(state.references.recommended) ]);

  // Part F
  const coreAdd = ['programOutcome','obeCurriculum','courseCatalog','facultyInfo'];
  perTab.additional = tallyOf(coreAdd.map(k=>!!state.additional[k].trim()));

  let filled=0, required=0;
  Object.values(perTab).forEach(p=>{ filled+=p.filled; required+=p.required; });
  const percent = required? Math.round((filled/required)*100) : 0;
  return {perTab, percent};
}
/* "valid content" = real text; blank, whitespace/&nbsp;-only or a bare "N/A" doesn't count */
function hasValidReadings(html){
  const t = plainText(html).replace(/\u00a0/g,' ').trim();
  return t !== '' && !/^n\/a\.?$/i.test(t);
}
function tallyOf(boolArr, requiredOverride, filledOverride){
  const required = requiredOverride !== undefined ? requiredOverride : boolArr.length;
  const filled = filledOverride !== undefined ? filledOverride : boolArr.filter(Boolean).length;
  return {required, filled, done: required>0 && filled===required};
}

function updateProgressUI(){
  const {percent} = computeCompletion();
  document.getElementById('ringPercent').textContent = percent+'%';
  document.getElementById('miniProgressPercent').textContent = percent+'%';
  document.getElementById('miniProgressFill').style.width = percent+'%';
  const tier = percent>=80 ? 'ok' : (percent>=40 ? 'mid' : 'low');
  const tierColor = tier==='ok' ? 'var(--ok)' : (tier==='mid' ? 'var(--gold)' : 'var(--danger)');
  const ring = document.getElementById('ringFill');
  const circumference = 2*Math.PI*27;
  ring.style.strokeDasharray = circumference;
  ring.style.strokeDashoffset = circumference - (circumference*percent/100);
  ring.style.stroke = tierColor;
  document.getElementById('miniProgressFill').style.background = tierColor;
  const code = state.meta.courseCode ? state.meta.courseCode + (state.meta.courseTitle? ' — '+state.meta.courseTitle:'') : 'Untitled Outline';
  document.getElementById('headerCourseCode').textContent = code;
  renderTabsList();
}

function toast(msg){
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._tm);
  toast._tm = setTimeout(()=> t.classList.remove('show'), 2600);
}

/* ---------- generic bind handling (input/change events) ---------- */
function autosizeTextarea(el){ el.style.height='auto'; el.style.height = el.scrollHeight+'px'; }
function autosizeAll(){ document.querySelectorAll('textarea.autosize').forEach(autosizeTextarea); }

document.addEventListener('input', (e)=>{
  const t = e.target;
  if(t.matches('textarea.autosize')) autosizeTextarea(t);

  if(t.matches('[data-bind]')){
    const val = t.type==='checkbox' ? t.checked : t.value;
    setPath(state, t.dataset.bind, val);
    updateProgressUI();
    return;
  }
  if(t.matches('[data-bind-srow]')){
    const sec = findById(state.sections, t.dataset.sectionId);
    const row = sec ? findById(sec[t.dataset.bindSrow], t.dataset.rowId) : null;
    if(row) row[t.dataset.field] = t.value;
    return;
  }
  if(t.matches('[data-bind-mark]')){
    const key = t.dataset.bindMark;
    if(key==='attendance') state.assessment.attendanceMarks = t.value;
    else state.assessment.rowMarks[key] = t.value;
    updateAssessmentTotalUI();
    updateProgressUI();
    return;
  }
  if(t.matches('[data-rte-bind]')){
    setPath(state, t.dataset.rteBind, t.innerHTML);
    updateProgressUI();
    return;
  }
});

document.addEventListener('change', (e)=>{
  const t = e.target;
  if(t.matches('select[data-bind-srow]')){
    const sec = findById(state.sections, t.dataset.sectionId);
    const row = sec ? findById(sec[t.dataset.bindSrow], t.dataset.rowId) : null;
    if(row) row[t.dataset.field] = t.value;
    return;
  }
  if(t.matches('[data-bind]') && (t.tagName==='SELECT')){
    setPath(state, t.dataset.bind, t.value);
    renderPanel(activeTab); // course type / mode changes affect assessment + teaching derived options
    updateProgressUI();
    return;
  }
  if(t.matches('[data-po-select]')){
    const coId = t.dataset.poSelect;
    let m = state.poMapping.find(x=>x.coId===coId);
    if(!m){ m = {coId, po:''}; state.poMapping.push(m); }
    m.po = t.value;
    // KP/WK is never restricted or auto-changed by the PO: the PO only drives which
    // KPs are *highlighted* as recommended when the picker is re-rendered below.
    renderPanel(activeTab);
    updateProgressUI();
    return;
  }
  if(t.matches('[data-dd-action]')){
    handleDDToggle(t);
    renderPanel(activeTab);
    updateProgressUI();
    return;
  }
  if(t.matches('[data-dd-remove-custom]')){
    handleDDRemoveCustom(t);
    renderPanel(activeTab);
    updateProgressUI();
    return;
  }
});

function handleDDToggle(t){
  const ctx = JSON.parse(t.dataset.ddCtx);
  const action = t.dataset.ddAction;
  const value = t.dataset.ddValue;
  const checked = t.checked;
  const co = action.startsWith('toggleCo') ? findById(state.cos, ctx.coId) : null;
  const planRow = action==='togglePlanAssessment' || action==='togglePlanCO' ? findById(state.plan, ctx.rowId) : null;

  const toggleArr = (arr) => {
    const i = arr.indexOf(value);
    if(checked && i===-1) arr.push(value);
    if(!checked && i>-1) arr.splice(i,1);
  };

  if(action==='toggleCoArr') toggleArr(co[ctx.field]);
  else if(action==='toggleCoAT') toggleArr(co.at);
  else if(action==='toggleCoDMA') toggleArr(co.dma);
  else if(action==='toggleCoCPWP'){
    if(value==='NoCEP'){
      co.cpwp = checked ? ['NoCEP'] : [];
    } else if(value==='P1'){
      if(checked){
        const arr = co.cpwp.filter(c=>c!=='NoCEP');
        if(!arr.includes('P1')) arr.push('P1');
        // BAETE minimum: P1 plus at least 2 more — pre-fill P2 and P3 by default
        ['P2','P3'].forEach(p=>{ if(!arr.includes(p)) arr.push(p); });
        co.cpwp = arr;
      } else {
        co.cpwp = []; // unchecking P1 requires re-selecting everything (P2–P7 need P1)
      }
    } else {
      const arr = co.cpwp.filter(c=>c!=='NoCEP');
      const i = arr.indexOf(value);
      if(checked){
        if(i===-1) arr.push(value);
        co.cpwp = arr;
      } else if(i>-1){
        // once P1 is active, at least 3 total (P1 + 2 more) must stay selected
        const totalIfRemoved = arr.length - 1;
        if(arr.includes('P1') && totalIfRemoved < 3){
          toast('At least 3 complex problem attributes (including P1) are required while CEP is active.');
        } else {
          arr.splice(i,1);
          co.cpwp = arr;
        }
      }
    }
  }
  else if(action==='toggleCoCAEA'){
    if(value==='NoCAEA'){
      co.caea = checked ? ['NoCAEA'] : [];
    } else if(value==='A1'){
      if(checked){
        const arr = co.caea.filter(c=>c!=='NoCAEA');
        if(!arr.includes('A1')) arr.push('A1');
        // minimum: A1 plus at least 1 more — pre-fill A2 by default
        if(!arr.includes('A2')) arr.push('A2');
        co.caea = arr;
      } else {
        co.caea = []; // unchecking A1 requires re-selecting everything (A2–A5 need A1)
      }
    } else {
      const arr = co.caea.filter(c=>c!=='NoCAEA');
      const i = arr.indexOf(value);
      if(checked){
        if(i===-1) arr.push(value);
        co.caea = arr;
      } else if(i>-1){
        // once A1 is active, at least 2 total (A1 + 1 more) must stay selected
        const totalIfRemoved = arr.length - 1;
        if(arr.includes('A1') && totalIfRemoved < 2){
          toast('At least 2 complex activity attributes (including A1) are required.');
        } else {
          arr.splice(i,1);
          co.caea = arr;
        }
      }
    }
  }
  else if(action==='togglePlanAssessment') toggleArr(planRow.assessment);
  else if(action==='togglePlanCO') toggleArr(planRow.cos);
  else if(action==='toggleSchedule'){
    if(!state.assessment.schedule[ctx.toolCode]) state.assessment.schedule[ctx.toolCode] = [];
    toggleArr(state.assessment.schedule[ctx.toolCode]);
  }
}

function handleDDRemoveCustom(t){
  const ctx = JSON.parse(t.dataset.ddCtx);
  const action = t.dataset.ddRemoveCustom;
  const value = t.dataset.ddValue;
  const co = action.startsWith('toggleCo') ? findById(state.cos, ctx.coId) : null;
  const planRow = action==='togglePlanAssessment' ? findById(state.plan, ctx.rowId) : null;

  const removeFrom = (arr) => { const i=arr.indexOf(value); if(i>-1) arr.splice(i,1); };
  if(action==='toggleCoAT'){ removeFrom(co.atCustom); removeFrom(co.at); }
  else if(action==='toggleCoDMA'){ removeFrom(co.dmaCustom); removeFrom(co.dma); }
  else if(action==='togglePlanAssessment'){ removeFrom(planRow.assessmentCustom); removeFrom(planRow.assessment); }
}

/* ---------- click delegation: buttons, tab switching, dd toggles, rte toolbar ---------- */
document.addEventListener('click', (e)=>{
  const recInfo = e.target.closest('.rec-info');
  if(recInfo){
    e.preventDefault();          // the icon sits inside a <label> — don't toggle the checkbox
    e.stopPropagation();
    showRecTip(recInfo, true);
    return;
  }
  const secTab = e.target.closest('[data-section-tab]');
  if(secTab){
    closeDropdownPortal();
    activeSectionId = secTab.dataset.sectionTab;
    renderPanel('info');
    return;
  }
  const tabItem = e.target.closest('.tab-item');
  if(tabItem){ switchTab(tabItem.dataset.tab); return; }

  const helpBtn = e.target.closest('[data-help]');
  if(helpBtn){ openHelpModal(helpBtn.dataset.help); return; }

  const ddToggle = e.target.closest('[data-dd-toggle]');
  if(ddToggle){
    const id = ddToggle.dataset.ddToggle;
    if(openDD === id){ closeDropdownPortal(); }
    else { openDropdownPortal(id); }
    e.stopPropagation();
    return;
  }
  if(!e.target.closest('.dd-check') && !e.target.closest('#ddPortal')){
    closeDropdownPortal();
  }

  const addCustomBtn = e.target.closest('[data-dd-add-custom]');
  if(addCustomBtn){
    const ctx = JSON.parse(addCustomBtn.dataset.ddCtx);
    const action = addCustomBtn.dataset.ddAddCustom;
    const inputEl = document.querySelector(`[data-dd-custom-input="${addCustomBtn.dataset.ddInput}"]`);
    const val = inputEl.value.trim();
    if(val){
      const co = action.startsWith('toggleCo') ? findById(state.cos, ctx.coId) : null;
      const planRow = action==='togglePlanAssessment' ? findById(state.plan, ctx.rowId) : null;
      if(action==='toggleCoAT'){ if(!co.atCustom.includes(val)) co.atCustom.push(val); if(!co.at.includes(val)) co.at.push(val); }
      else if(action==='toggleCoDMA'){ if(!co.dmaCustom.includes(val)) co.dmaCustom.push(val); if(!co.dma.includes(val)) co.dma.push(val); }
      else if(action==='togglePlanAssessment'){ if(!planRow.assessmentCustom.includes(val)) planRow.assessmentCustom.push(val); if(!planRow.assessment.includes(val)) planRow.assessment.push(val); }
      openDD = addCustomBtn.dataset.ddInput;
      renderPanel(activeTab);
      updateProgressUI();
    }
    return;
  }

  const rteBtn = e.target.closest('[data-rte-cmd]');
  if(rteBtn){
    const wrap = rteBtn.closest('[data-rte-wrap]');
    const body = wrap.querySelector('.rte-body');
    body.focus();
    const cmd = rteBtn.dataset.rteCmd;
    if(cmd==='createLink'){
      const url = prompt('Enter URL:', 'https://');
      if(url) document.execCommand(cmd, false, url);
    } else {
      document.execCommand(cmd, false, null);
    }
    setPath(state, body.dataset.rteBind, body.innerHTML);
    return;
  }

  const actionEl = e.target.closest('[data-action]');
  if(actionEl){ handleAction(actionEl); return; }
});

function handleAction(el){
  const action = el.dataset.action;
  switch(action){
    case 'removePrereq':
      state.meta.prerequisites.splice(+el.dataset.idx, 1); break;
    case 'clearScheduleRow': {
      const sec = findById(state.sections, el.dataset.sectionId);
      const row = sec ? findById(sec[el.dataset.collection], el.dataset.rowId) : null;
      if(row){ row.day=''; row.start=''; row.end=''; }
      break;
    }

    /* ----- sections: each owns its own schedules + teachers ----- */
    case 'addSection': { addSections([el.dataset.name]); return; }
    case 'addSectionsFromInput': {
      const inp = document.getElementById('sectionInput');
      const names = inp.value.split(',').map(x=>x.trim()).filter(Boolean);
      if(!names.length){ toast('Type a section name first'); return; }
      addSections(names);
      focusLater('sectionInput');
      return;
    }
    case 'removeSection': {
      const sec = findById(state.sections, el.dataset.sectionId);
      if(!sec) return;
      if(sectionHasData(sec) && !confirm(`Remove Section ${sec.name}? Its Class Schedule, Counselling Schedule and Course Teacher data will be deleted.`)) return;
      const i = state.sections.indexOf(sec);
      state.sections.splice(i,1);
      if(activeSectionId===sec.id){
        const next = state.sections[Math.min(i, state.sections.length-1)];
        activeSectionId = next ? next.id : null;
      }
      break;
    }
    case 'addTeacher': {
      const sec = findById(state.sections, el.dataset.sectionId);
      if(sec) sec.teachers.push(newTeacher());
      break;
    }
    case 'removeTeacher': {
      const sec = findById(state.sections, el.dataset.sectionId);
      if(!sec) break;
      const i = indexById(sec.teachers, el.dataset.rowId);
      if(i>-1) sec.teachers.splice(i,1);
      break;
    }
    case 'addObjective': state.objectives.push(''); break;
    case 'removeObjective': state.objectives.splice(+el.dataset.idx, 1); break;

    case 'addCO': state.cos.push(newCO(state.cos.length+1)); relabelCOs(); state.poMapping.push({coId: state.cos[state.cos.length-1].id, po:'PO(a)'}); break;
    case 'removeCO': {
      const i = indexById(state.cos, el.dataset.rowId);
      if(i>-1){
        const removedId = state.cos[i].id;
        state.cos.splice(i,1);
        relabelCOs();
        const pmIdx = state.poMapping.findIndex(m=>m.coId===removedId);
        if(pmIdx>-1) state.poMapping.splice(pmIdx,1);
        state.plan.forEach(row => { row.cos = row.cos.filter(c => state.cos.some(co=>co.label===c)); });
      }
      break;
    }

    case 'addPlanRow': state.plan.push(newPlanRow(state.plan.length+1)); break;
    case 'removePlanRow': {
      const i = indexById(state.plan, el.dataset.rowId);
      if(i>-1) state.plan.splice(i,1);
      break;
    }

    default: return;
  }
  renderPanel(activeTab);
  updateProgressUI();
}

function relabelCOs(){ state.cos.forEach((c,i)=> c.label = 'CO'+(i+1)); }

/* ---------- sections ---------- */
function sectionHasData(sec){
  const sched = (rows)=> rows.some(r=>r.day||r.start||r.end);
  const teach = sec.teachers.some(t=> ['name','nameCode','designation','room','email','cell','specialization'].some(k=>String(t[k]||'').trim()));
  return sched(sec.classSchedule) || sched(sec.counselingSchedule) || teach;
}
function addSections(names){
  let added = 0, skipped = [];
  names.forEach(raw=>{
    const name = String(raw).trim();
    if(!name) return;
    if(sectionNameTaken(name)){ skipped.push(name); return; }
    const sec = newSection(name);
    state.sections.push(sec);
    activeSectionId = sec.id;   // jump to the newest section
    added++;
  });
  if(skipped.length) toast(`Already added: ${skipped.join(', ')}`);
  else if(added) toast(added===1 ? 'Section added' : added+' sections added');
  if(added){ renderPanel('info'); updateProgressUI(); }
  else if(skipped.length){ const inp=document.getElementById('sectionInput'); if(inp) inp.value=''; }
}
document.addEventListener('keydown', (e)=>{
  if(e.key==='Enter' && e.target.id==='sectionInput'){
    e.preventDefault();
    const names = e.target.value.split(',').map(x=>x.trim()).filter(Boolean);
    if(names.length){ addSections(names); focusLater('sectionInput'); }
  }
});

/* ---------- "Recommended for this PO" tooltip (hover / click / keyboard) ----------
   A floating element is used because the KP picker panel scrolls and would clip an inline tooltip. */
let recTipEl = null, recTipTimer = null;
function showRecTip(anchor, sticky){
  if(!recTipEl){
    recTipEl = document.createElement('div');
    recTipEl.className = 'rec-tip';
    recTipEl.setAttribute('role','tooltip');
    document.body.appendChild(recTipEl);
  }
  clearTimeout(recTipTimer);
  recTipEl.textContent = anchor.dataset.recTip || 'Recommended for this PO';
  recTipEl.classList.add('show');
  const r = anchor.getBoundingClientRect();
  const w = recTipEl.offsetWidth;
  recTipEl.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width/2 - w/2)) + 'px';
  recTipEl.style.top = (r.top - recTipEl.offsetHeight - 6) + 'px';
  if(sticky) recTipTimer = setTimeout(hideRecTip, 2200);
}
function hideRecTip(){ if(recTipEl) recTipEl.classList.remove('show'); }
document.addEventListener('mouseover', (e)=>{ const a = e.target.closest && e.target.closest('.rec-info'); if(a) showRecTip(a, false); });
document.addEventListener('mouseout', (e)=>{ if(e.target.closest && e.target.closest('.rec-info')) hideRecTip(); });
document.addEventListener('focusin', (e)=>{ if(e.target.classList && e.target.classList.contains('rec-info')) showRecTip(e.target, false); });
document.addEventListener('focusout', (e)=>{ if(e.target.classList && e.target.classList.contains('rec-info')) hideRecTip(); });
document.addEventListener('keydown', (e)=>{
  if((e.key==='Enter' || e.key===' ') && e.target.classList && e.target.classList.contains('rec-info')){ e.preventDefault(); showRecTip(e.target, true); }
});
window.addEventListener('scroll', hideRecTip, true);

/* ---------- toolbar actions ---------- */
document.getElementById('btnReset').addEventListener('click', ()=>{
  if(confirm('Clear every field and start a new outline? This cannot be undone.')){
    state = defaultState();
    activeSectionId = null;
    activeTab = 'info';
    renderAll();
    document.querySelectorAll('.panel').forEach(p=> p.classList.toggle('active', p.dataset.panel===activeTab));
    updateProgressUI();
    toast('Outline reset');
  }
});

document.getElementById('fileLoadJson').addEventListener('change', (e)=>{
  const file = e.target.files[0];
  if(!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try{
      const loaded = JSON.parse(reader.result);
      state = normalizeLoadedState(loaded);
      activeSectionId = state.sections.length ? state.sections[0].id : null;
      renderAll();
      document.querySelectorAll('.panel').forEach(p=> p.classList.toggle('active', p.dataset.panel===activeTab));
      updateProgressUI();
      toast('Outline loaded');
    }catch(err){
      alert('This file could not be read as a valid outline JSON.\n'+err.message);
    }
  };
  reader.readAsText(file);
  e.target.value = '';
});

document.getElementById('btnDownloadJson').addEventListener('click', ()=>{
  const clean = (v)=> String(v||'').replace(/[\\/:*?"<>|]+/g,' ').replace(/\s+/g,' ').trim();
  const name = [clean(state.meta.courseCode), clean(state.meta.courseTitle)].filter(Boolean).join(' - ') || 'course-outline';
  download(name+'.json', JSON.stringify(state, null, 2), 'application/json');
  toast('JSON downloaded');
});

document.getElementById('btnDownloadDocx').addEventListener('click', async ()=>{
  toast('Building Word document…');
  try{ await exportDocx(); toast('Word document downloaded'); }
  catch(err){ console.error(err); alert('Could not generate the Word document: '+err.message); }
});

document.getElementById('btnDownloadPdf').addEventListener('click', async ()=>{
  toast('Building PDF…');
  try{ await exportPdfFile(); toast('PDF downloaded'); }
  catch(err){ console.error(err); alert('Could not generate the PDF: '+err.message); }
});

document.getElementById('btnPreview').addEventListener('click', ()=>{
  buildPrintView();
  document.getElementById('printRoot').style.cssText = 'display:block;max-width:900px;margin:0 auto;background:#fff;padding:40px;border:1px solid var(--line);border-radius:12px;box-shadow:var(--shadow-lg);';
  document.querySelector('.app').style.display='none';
  const closeBar = document.createElement('div');
  closeBar.style.cssText='position:fixed;top:16px;right:16px;z-index:200;';
  closeBar.innerHTML = `<button class="btn btn-primary" id="closePreview">Close Preview</button>`;
  document.body.appendChild(closeBar);
  document.getElementById('closePreview').addEventListener('click', ()=>{
    document.getElementById('printRoot').style.cssText='display:none;';
    document.querySelector('.app').style.display='';
    closeBar.remove();
  });
});

window.addEventListener('scroll', ()=>{ if(openDD) closeDropdownPortal(); }, true);
window.addEventListener('resize', ()=>{ if(openDD) closeDropdownPortal(); });

/* ---------- (?) help modal — BAETE reference text ---------- */
function openHelpModal(key){
  const data = HELP_CONTENT[key];
  if(!data) return;
  document.getElementById('helpModalTitle').textContent = data.title;
  document.getElementById('helpModalBody').innerHTML = data.items.map(it => `
    <div class="help-item">
      <div class="help-item-code">${escapeHtml(it.code)}</div>
      <div class="help-item-text">${escapeHtml(it.text)}</div>
    </div>`).join('');
  document.getElementById('helpModal').classList.add('open');
}
function closeHelpModal(){ document.getElementById('helpModal').classList.remove('open'); }
document.getElementById('helpModalClose').addEventListener('click', closeHelpModal);
document.getElementById('helpModal').addEventListener('click', (e)=>{
  if(e.target.id==='helpModal') closeHelpModal();
});

/* ---------- about / version popover ---------- */
document.getElementById('btnAbout').addEventListener('click', (e)=>{
  e.stopPropagation();
  document.getElementById('aboutPopover').classList.toggle('open');
});
document.addEventListener('click', (e)=>{
  const pop = document.getElementById('aboutPopover');
  if(pop.classList.contains('open') && !e.target.closest('#aboutPopover') && !e.target.closest('#btnAbout')){
    pop.classList.remove('open');
  }
});
document.addEventListener('keydown', (e)=>{
  if(e.key==='Escape'){
    closeHelpModal();
    document.getElementById('aboutPopover').classList.remove('open');
  }
});

/* ---------- init ---------- */
renderAll();
document.querySelectorAll('.panel').forEach(p=> p.classList.toggle('active', p.dataset.panel===activeTab));
updateProgressUI();
document.getElementById('aboutDeveloper').textContent = 'Developed by '+APP_DEVELOPER;
document.getElementById('aboutVersion').textContent = 'Version '+APP_VERSION;


/* ---------- Fix formatting (per textbox) ---------- */

function fixPunct(s){
  const src0 = s.replace(/ +([,;:!?.])(?=\s|$|[A-Za-z])/g,'$1');
  const src = src0.split(' ').map(tok=> /:\/\/|@|^www\./i.test(tok) ? tok :
      tok.replace(/([,;:!?])(?=[A-Za-z])/g,'$1 ').replace(/([a-z0-9)])\.(?=[A-Z][a-z])/g,'$1. ')).join(' ').replace(/ {2,}/g,' ');
  return src.replace(/\.(\s+)((?:\*\*|["'(\[])?)([a-z])/g,(m,sp,pre,ch,off)=>{
    const b = src.slice(0,off).match(/(\S+)$/);
    const w = b ? b[1].toLowerCase().replace(/^[^a-z]+/,'') : '';
    return FIX_ABBR.has(w) ? m : '.'+sp+pre+ch.toUpperCase();
  });
}
function fixText(str){
  return fixPunct(String(str==null?'':str).replace(/\s+/g,' ').trim());
}
function fixRte(body){
  body.querySelectorAll('br').forEach(br=> br.replaceWith(document.createTextNode(' ')));
  if(!body.querySelector('ul,ol')){
    body.querySelectorAll('div,p').forEach(el=>{
      el.before(document.createTextNode(' '));
      while(el.firstChild) el.before(el.firstChild);
      el.remove();
    });
  }
  body.normalize();
  const nodes = [];
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  while(walker.nextNode()) nodes.push(walker.currentNode);
  let tail = '';
  nodes.forEach(n=>{
    let t = n.nodeValue.replace(/\s+/g,' ');
    if(tail==='' || tail.endsWith(' ')) t = t.replace(/^ /,'');
    t = fixPunct(t);
    const m = tail.match(/(\S+)\.\s*$/);
    if(m && !FIX_ABBR.has(m[1].toLowerCase().replace(/^[^a-z]+/,'')) && /^[a-z]/.test(t.replace(/^(\*\*|["'(\[])/,''))){
      t = t.replace(/[a-z]/, c=>c.toUpperCase());
    }
    n.nodeValue = t;
    tail = (tail+t).slice(-40);
  });
  for(let i=nodes.length-1;i>=0;i--){
    nodes[i].nodeValue = nodes[i].nodeValue.replace(/\s+$/,'');
    if(nodes[i].nodeValue) break;
  }
}

function decorateTextboxes(){
  const mk = (rte)=>{
    const b = document.createElement('button');
    b.type='button'; b.className='fmt-btn'; b.tabIndex=-1;
    b.dataset.fixFmt = rte ? 'rte' : 'field';
    b.title='Fix formatting (remove line breaks, extra spaces; fix spacing after punctuation; capitalize after periods)';
    b.textContent='Aa✓';
    return b;
  };
  document.querySelectorAll('.rte-toolbar').forEach(tb=>{
    if(!tb.querySelector('[data-fix-fmt]')) tb.appendChild(mk(true));
  });
  document.querySelectorAll('textarea, input[type=text][data-bind]').forEach(el=>{
    if(el.parentElement.classList.contains('fmt-wrap')) return;
    if(el.tagName==='INPUT' && !FIX_INPUT_BINDS.test(el.dataset.bind||'')) return;
    const w = document.createElement('div');
    w.className='fmt-wrap';
    if(el.style.flex) w.style.flex = el.style.flex;
    el.before(w); w.appendChild(el); w.appendChild(mk(false));
  });
}

document.addEventListener('click', (e)=>{
  const b = e.target.closest('[data-fix-fmt]');
  if(!b) return;
  if(b.dataset.fixFmt==='rte'){
    const body = b.closest('[data-rte-wrap]').querySelector('.rte-body');
    fixRte(body);
    body.dispatchEvent(new Event('input',{bubbles:true}));
  } else {
    const el = b.parentElement.querySelector('input,textarea');
    el.value = fixText(el.value);
    el.dispatchEvent(new Event('input',{bubbles:true}));
  }
  toast('Formatting fixed');
});


/* ---------- Global Formatting ----------
   Runs the same fixText / fixRte used by the per-field "Aa✓" buttons over every
   formattable field in the STATE (not just what's currently on screen), so every
   section tab — including ones that are not the active tab — is covered.
   Part E (References) is deliberately excluded. Only whitespace/punctuation spacing/
   sentence capitalisation changes; wording never does. */
function fixRteHTML(html){
  const d = document.createElement('div');
  d.innerHTML = html || '';
  fixRte(d);
  return d.innerHTML;
}
function applyGlobalFormatting(){
  let changed = 0;
  const text = (obj, key)=>{
    const before = obj[key];
    if(typeof before !== 'string' || !before.trim()) return;
    const after = fixText(before);
    if(after !== before){ obj[key] = after; changed++; }
  };
  const rich = (obj, key)=>{
    const before = obj[key];
    if(typeof before !== 'string' || !plainText(before)) return;
    const after = fixRteHTML(before);
    if(after !== before){ obj[key] = after; changed++; }
  };

  text(state.meta, 'courseTitle');
  text(state, 'rationale');
  rich(state, 'courseContents');
  state.objectives.forEach((_,i)=> text(state.objectives, i));
  state.sections.forEach(sec=> sec.teachers.forEach(t=>{
    text(t,'name'); text(t,'designation'); text(t,'specialization');   // not nameCode / room / email / phone
  }));
  state.cos.forEach(co=> text(co,'text'));
  state.plan.forEach(r=>{ rich(r,'topics'); rich(r,'activity'); });
  Object.keys(state.additional).forEach(k=> text(state.additional, k));
  // state.references.* — intentionally NOT formatted

  renderAll();
  updateProgressUI();
  toast(changed ? `Global formatting applied to ${changed} field${changed===1?'':'s'} (References excluded)` : 'Everything is already formatted (References excluded)');
}
document.getElementById('btnGlobalFormat').addEventListener('click', applyGlobalFormatting);

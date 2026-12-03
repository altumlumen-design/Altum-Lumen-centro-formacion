'use strict';
const endpoint='https://script.google.com/macros/s/AKfycbxmkUxD9CrJQ4WkEPQnCFfu9x32HiJZOAZMKSkEcs9S9lFB3xSdRE8AzSJhbGC3mhVl/exec';
const limit=20*1024*1024;
const page=document.body.dataset.page;
const portal = 'centro-formacion';
const app=document.querySelector('#app');
const field=(name,label,attributes='required')=>`<label>${label}<input name="${name}" ${attributes}></label>`;
const select=(name,label,options)=>`<label>${label}<select name="${name}" required>${options.map(([value,text])=>`<option value="${value}">${text}</option>`).join('')}</select></label>`;
const captcha=`<div class="captcha"><label><span id="question" aria-live="polite">Comprobación de seguridad</span><input name="answer" inputmode="numeric" pattern="[0-9]{1,2}" required autocomplete="off"></label><button type="button" id="refresh" class="secondary">Actualizar comprobación</button></div>`;
const message='<p id="message" role="status" aria-live="polite"></p>';
const docs=['Carta','Solicitud','Oficio','Informe','Escrito','Otro'];
const claimForm=page==='libro';
const procedure=claimForm?'reclamo o queja':'trámite';
const person=`<fieldset><legend>${claimForm?'Identificación del consumidor':'Datos de quien presenta'}</legend><div class="grid">
${select('person','¿Quién presenta '+(claimForm?'la reclamación?':'el trámite?'),[['','Selecciona una opción'],['natural','Persona natural'],['juridica','Persona jurídica (empresa u organización)']])}
${field('name','<span id="name-label">Nombres y apellidos</span>','maxlength="160" required autocomplete="name"')}
<div class="wide grid" id="company" hidden>${field('company','Razón social','maxlength="180" autocomplete="organization"')}${field('ruc','RUC','inputmode="numeric" pattern="[0-9]{11}" maxlength="11"')}</div>
${select('idType','Documento de identidad',[['DNI','DNI'],['CE','Carné de extranjería'],['Pasaporte','Pasaporte']])}
${field('idNumber','Número de identificación','maxlength="20" required')}
${field('address','Dirección','maxlength="240" required autocomplete="street-address"')}
${field('phone','Teléfono','type="tel" maxlength="30" required autocomplete="tel"')}
${claimForm?field('representative','Padre, madre o representante (si corresponde)','maxlength="160"'):''}
</div><div class="grid email-fields">
${field('email','Correo electrónico','type="email" maxlength="180" required autocomplete="email" autocapitalize="none" spellcheck="false" aria-describedby="email-use"')}
${field('confirmEmail','Confirma el correo electrónico','type="email" maxlength="180" required autocomplete="off" autocapitalize="none" spellcheck="false" aria-describedby="email-use"')}
</div><p class="support" id="email-use">Consigna un correo al que tengas acceso. ${claimForm?'Al final del formulario elige cómo recibir la respuesta.':'Al final del formulario autoriza las notificaciones a ese correo.'}</p></fieldset>`;
const intake=`<fieldset><legend>Datos del documento</legend><div class="grid">
${select('docType','Tipo de documento',docs.map(v=>[v,v]))}
${field('number','Número del documento (si corresponde)','maxlength="80"')}
<div id="other" hidden>${field('other','Especifica el tipo de documento','maxlength="80"')}</div>
${field('addressee','Persona u oficina a quien diriges el documento (opcional)','maxlength="120" aria-describedby="intake-office"')}
</div><p class="support" id="intake-office">Indica la persona u oficina del Centro de Formación a quien diriges tu documento, si la conoces.</p>
${field('subject','Asunto','maxlength="300" required')}
<label>Detalle <textarea name="detail" maxlength="3750" required></textarea></label></fieldset>`;
const claim=`<fieldset><legend>Tipo de reclamación</legend>
${select('claimType','¿Qué deseas registrar?',[['','Selecciona una opción'],['Reclamo','Reclamo'],['Queja','Queja']])}</fieldset>
<fieldset><legend>Producto o servicio</legend><div class="grid">
${select('productType','Tipo',[['','Selecciona una opción'],['Producto','Producto'],['Servicio','Servicio'],['No aplica','No aplica']])}
${field('amount','Monto reclamado en soles (opcional)','inputmode="decimal" maxlength="16" pattern="[0-9]{1,12}([.,][0-9]{1,2})?"')}
${field('product','Descripción del producto, servicio o atención','maxlength="220" required')}
</div></fieldset>
<fieldset><legend>Detalle y pedido</legend>
${field('subject','Asunto','maxlength="300" required')}
<label>Describe lo ocurrido <textarea name="detail" maxlength="2300" required></textarea></label>
<label>¿Qué solución solicitas? <textarea name="request" maxlength="950" required></textarea></label></fieldset>`;
const permissions=`<fieldset class="permissions"><legend>Datos personales y notificaciones</legend>
<p>ALTUM LUMEN S.A.C., a través de su Centro de Formación, utilizará los datos y documentos que proporciones para registrar, atender y dar seguimiento a este ${procedure}. Consulta la <a href="privacidad.html" target="_blank" rel="noopener">Política de privacidad</a>.</p>
<label class="check-option"><input type="checkbox" name="privacyConsent" value="si" required><span>Autorizo el tratamiento de mis datos personales para la gestión de este ${procedure}.</span></label>
${claimForm?`<div role="group" aria-labelledby="notification-help">
<p class="support" id="notification-help">Elige cómo deseas recibir la respuesta y las comunicaciones de tu reclamo o queja.</p>
<label class="check-option"><input type="radio" name="emailNotifications" value="si" required><span>Autorizo que me las envíen al correo electrónico consignado.</span></label>
<label class="check-option"><input type="radio" name="emailNotifications" value="no" required><span>Solicito recibirlas por carta en el domicilio consignado.</span></label>
</div>`:`<label class="check-option"><input type="checkbox" name="emailNotifications" value="si" required aria-describedby="notification-help"><span>Autorizo que me envíen la respuesta y las futuras comunicaciones de este trámite al correo electrónico consignado.</span></label>
<p class="support" id="notification-help">Marca esta autorización para registrar el expediente.</p>`}</fieldset>`;
const serviceStatus='<p class="panel service-status" id="service-status" role="status" hidden></p>';
app.innerHTML=serviceStatus+(page==='consulta'?`<form id="form" aria-labelledby="form-title"><div class="form-heading"><h2 id="form-title">Datos del expediente</h2></div><div class="grid">
${field('expediente','Número de expediente','placeholder="EXP-2026-000001" maxlength="32" required autocomplete="off"')}
<div class="password-row">${field('password','Contraseña de consulta','type="password" maxlength="48" required autocomplete="off" autocapitalize="none" spellcheck="false"')}<button type="button" class="secondary" id="toggle-password" aria-label="Mostrar contraseña de consulta" aria-pressed="false">Mostrar</button></div>
</div><div class="check-area">${captcha}${message}<button id="send">Consultar</button></div></form><section class="panel" id="result" hidden tabindex="-1"></section>`:
`<form id="form" class="intake-form" aria-labelledby="form-title" autocomplete="off">
<div class="form-heading"><h2 id="form-title">${claimForm?'Hoja de Reclamación':'Presentación de documentos'}</h2><p>Completa los campos. Los opcionales están indicados.</p></div>
${person}${claimForm?claim:intake}
<fieldset><legend>Documentos adjuntos</legend>
${page==='mesa'?'<label>Documento principal (PDF obligatorio) <small>Un archivo de hasta 20 MB.</small><input id="principal" type="file" accept=".pdf,application/pdf" required></label>':''}
<label>Copias y anexos (PDF opcionales) <small>Hasta 20 MB en conjunto. Puedes agregarlos uno por uno.</small><input id="annex" type="file" accept=".pdf,application/pdf" multiple></label>
<p id="attachment-feedback" role="status"></p>
<ol id="files" aria-label="Documentos que se enviarán"></ol></fieldset>
${permissions}
<div class="form-submit">${captcha}${message}<button id="send">${claimForm?'Registrar reclamo o queja':'Registrar expediente'}</button></div></form>
<section class="panel" id="result" hidden tabindex="-1"></section>`);
const serviceNotice=document.querySelector('#service-status');
const form=document.querySelector('#form'),send=document.querySelector('#send'),result=document.querySelector('#result'),feedback=document.querySelector('#message');
const refreshButton=document.querySelector('#refresh');
let challenge,annexes=[],operation;
let busy=false,challengePending=false;
const formControls=()=>[...form.querySelectorAll('input, select, textarea, button')].filter(control=>control!==send&&control!==refreshButton);
function status(text,error=false){feedback.textContent=text;feedback.classList.toggle('error',error);}
function serviceStatusMessage(message,error=true){
  serviceNotice.textContent=message;
  serviceNotice.classList.toggle('error',error);
  serviceNotice.hidden=!message;
}
async function rpc(action,payload={}){
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),120000);
  try{
    const response=await fetch(endpoint,{method:'POST',credentials:'omit',headers:{'Content-Type':'text/plain'},body:JSON.stringify({protocol:'sgd-mpv-v1',action,portal,...payload}),signal:controller.signal});
    const body=await response.json().catch(()=>null);
    if(!body?.ok)throw Error(body?.error||'El servicio del Centro no está disponible en este momento.');
    return body.data;
  }catch(error){
    if(error.name==='AbortError')throw Error('El servicio tardó demasiado en responder. Vuelve a intentarlo.');
    if(error instanceof TypeError)throw Error('No se pudo conectar con el servicio del Centro. Vuelve a intentarlo.');
    throw error;
  }finally{clearTimeout(timeout);}
}
async function refresh(){
  if(challengePending)return;
  challengePending=true;
  refreshButton.disabled=true;
  send.disabled=true;
  challenge=null;
  form.elements.answer.value='';
  const question=document.querySelector('#question');
  question.textContent='Cargando comprobación…';
  try{
    const check=await rpc('challenge');
    if(check?.portal!==portal||!check.token||!check.question)throw Error('El servicio del Centro no está disponible en este momento.');
    challenge=check.token;
    serviceStatusMessage('');
    question.textContent='¿Cuánto es '+check.question+'?';
  }catch(error){
    question.textContent='Actualiza la comprobación para continuar';
    serviceStatusMessage(error.message);
    throw error;
  }finally{
    challengePending=false;
    refreshButton.disabled=busy;
    send.disabled=busy||!challenge;
  }
}
function randomKey(){return [...crypto.getRandomValues(new Uint8Array(16))].map(n=>n.toString(16).padStart(2,'0')).join('').toUpperCase();}
function fileBase64(file){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result.split(',')[1]);
    reader.onerror=()=>reject(Error('No se pudo leer '+file.name));
    reader.readAsDataURL(file);
  });
}
function element(tag,text){const el=document.createElement(tag);el.textContent=text;return el;}
function attachmentError(files,max){
  if(files.some(f=>f.size<8||f.size>limit||f.name.length>180||!/\.pdf$/i.test(f.name)))return 'Selecciona archivos PDF de hasta 20 MB con nombres de hasta 180 caracteres.';
  if(files.length>max)return 'Puedes agregar hasta '+max+' archivos en este campo.';
  if(files.reduce((sum,file)=>sum+file.size,0)>limit)return 'Las copias y los anexos juntos pueden pesar hasta 20 MB.';
  return '';
}
function attachmentStatus(text){
  document.querySelector('#attachment-feedback').textContent=text;
}
function filesList(){
  const list=document.querySelector('#files');
  const primary=document.querySelector('#principal')?.files[0];
  list.replaceChildren();
  if(primary)list.append(element('li','Principal · '+primary.name));
  annexes.forEach((file,i)=>{
    const li=element('li','Anexo '+(i+1)+' · '+file.name),button=element('button','Quitar');
    button.type='button';button.className='secondary';button.setAttribute('aria-label','Quitar '+file.name);
    button.addEventListener('click',()=>{annexes.splice(i,1);filesList();});
    li.append(button);list.append(li);
  });
}
if(page!=='consulta'){
  const {email,confirmEmail,claimType,productType}=form.elements;
  const matchEmail=()=>{
    const mismatch=confirmEmail.value&&email.value.trim().toLowerCase()!==confirmEmail.value.trim().toLowerCase();
    confirmEmail.setCustomValidity(mismatch?'Los correos electrónicos deben coincidir.':'');
  };
  email.addEventListener('input',matchEmail);
  confirmEmail.addEventListener('input',matchEmail);
  if(claimForm){
    const notApplicable=productType.querySelector('option[value="No aplica"]');
    const syncComplaintType=()=>{
      const isComplaint=claimType.value==='Queja';
      if(!isComplaint&&productType.value===notApplicable.value)productType.value='';
      notApplicable.disabled=!isComplaint;
      notApplicable.hidden=!isComplaint;
    };
    claimType.addEventListener('change',syncComplaintType);
    syncComplaintType();
  }
  const synchronize=()=>{
    const company=form.elements.person.value==='juridica';
    document.querySelector('#company').hidden=!company;
    document.querySelector('#name-label').textContent=company?'Nombres y apellidos del representante':'Nombres y apellidos';
    const dni=form.elements.idType.value==='DNI';
    form.elements.idNumber.inputMode=dni?'numeric':'text';
    form.elements.idNumber.pattern=dni?'[0-9]{8}':'[A-Za-z0-9\\-]{4,20}';
    form.elements.idNumber.maxLength=dni?8:20;
    for(const name of ['company','ruc']){form.elements[name].required=company;form.elements[name].disabled=!company;}
    if(page==='mesa'){
      const other=form.elements.docType.value==='Otro';
      document.querySelector('#other').hidden=!other;
      form.elements.other.required=other;form.elements.other.disabled=!other;
    }
  };
  form.elements.person.addEventListener('change',synchronize);
  form.elements.idType.addEventListener('change',synchronize);
  form.elements.docType?.addEventListener('change',synchronize);
  synchronize();
  document.querySelector('#principal')?.addEventListener('change',e=>{
    const file=e.target.files[0],error=file?attachmentError([file],1):'';
    if(error)e.target.value='';
    filesList();
    attachmentStatus(error);
  });
  document.querySelector('#annex').addEventListener('change',e=>{
    const next=[...annexes,...e.target.files],error=attachmentError(next,page==='mesa'?29:30);
    e.target.value='';
    attachmentStatus(error);
    if(error)return;
    annexes=next;
    filesList();
  });
}else{
  const toggle=document.querySelector('#toggle-password');
  toggle.addEventListener('click',()=>{
    const input=form.elements.password,visible=input.type==='password';
    input.type=visible?'text':'password';
    toggle.textContent=visible?'Ocultar':'Mostrar';
    toggle.setAttribute('aria-label',visible?'Ocultar contraseña de consulta':'Mostrar contraseña de consulta');
    toggle.setAttribute('aria-pressed',String(visible));
  });
}
function presentTrack(data){
  const details=element('dl','');
  details.append(element('dt','Estado'),element('dd',data.status));
  if(data.offices.length)details.append(element('dt','Oficina'),element('dd',data.offices.join(' · ')));
  result.replaceChildren(element('h2',data.expediente),details,element('h3','Movimientos'));
  if(!data.events.length){result.append(element('p','No hay movimientos registrados.'));return;}
  const list=element('ol','');
  for(const movement of data.events)list.append(element('li',[movement.status,movement.office,movement.date].filter(Boolean).join(' · ')));
  result.append(list);
}
function receiptPdf(exp,password,date,url){
  const literal=value=>{
    const encoded=String(value).normalize('NFC').replace(/[^\x20-\xff]/g,' ').replace(/[\\()]|[\x7f-\xff]/g,char=>
      char.charCodeAt(0)<127?'\\'+char:'\\'+char.charCodeAt(0).toString(8).padStart(3,'0')
    );
    return '('+encoded+')';
  };
  const text=(value,x,y,size=12,style='F1',color='0.08 0.22 0.32')=>
    color+' rg BT /'+style+' '+size+' Tf '+x+' '+y+' Td '+literal(value)+' Tj ET';
  const content=[
    '0.93 0.96 0.98 rg 36 412 523 394 re f',
    '0.043 0.161 0.251 rg 36 686 523 120 re f',
    '0.85 0.66 0.39 rg 36 686 4 120 re f',
    text('CENTRO DE FORMACIÓN Y CAPACITACIÓN PROFESIONAL',62,775,10,'F2','1 1 1'),
    text('ALTUM LUMEN S.A.C.',62,755,10,'F1','1 1 1'),
    text('Acuse de ingreso',62,728,29,'F2','1 1 1'),
    text('EXPEDIENTE',62,653,10,'F2'),text(exp,62,628,20,'F2'),
    text('FECHA DE INGRESO',62,590,10,'F2'),text(date+' (Lima)',62,568,13),
    '0.86 0.92 0.96 rg 58 484 479 62 re f',
    text('CONTRASEÑA DE CONSULTA',72,524,10,'F2'),text(password,72,501,15,'F2'),
    text('Consultar expediente en el portal del Centro',62,452,13,'F2','0.06 0.31 0.47'),
    '0.06 0.31 0.47 RG 62 449 m 353 449 l S',
    text('Conserva este acuse para revisar el estado de tu trámite.',62,431,10)
  ].join('\n')+'\n';
  const entries=[
    '<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 7 0 R >> >> /Contents 5 0 R /Annots [6 0 R] >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Length '+content.length+' >>\nstream\n'+content+'endstream',
    '<< /Type /Annot /Subtype /Link /Rect [60 443 360 468] /Border [0 0 0] /A << /S /URI /URI '+literal(url)+' >> >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'
  ];
  return pdfBlob(entries);
}
function pdfBlob(entries){
  let pdf='%PDF-1.4\n';
  const offsets=entries.map((entry,i)=>{const offset=pdf.length;pdf+=(i+1)+' 0 obj\n'+entry+'\nendobj\n';return offset;});
  const xref=pdf.length;
  const count=entries.length+1;
  pdf+='xref\n0 '+count+'\n0000000000 65535 f \n'+offsets.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+count+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
  return new Blob([pdf],{type:'application/pdf'});
}
function receipt(data,password){
  const url=new URL('consultar-expediente.html',location.href).href;
  const formatted=password.match(/.{4}/g).join('-'),details=element('dl','');
  for(const [label,value] of [['Expediente',data.expediente],['Fecha de ingreso',data.date],['Contraseña de consulta',formatted]])details.append(element('dt',label),element('dd',value));
  details.append(element('dt','Medio indicado'),element('dd',operation.communications));
  const download=element('a','Descargar acuse en PDF');
  download.className='button';download.download='Acuse-'+data.expediente+'.pdf';
  download.href=URL.createObjectURL(receiptPdf(data.expediente,formatted,data.date,url));
  window.addEventListener('pagehide',event=>{if(!event.persisted)URL.revokeObjectURL(download.href);});
  const track=element('a','Consultar expediente');track.href=url;
  const actions=element('div','');actions.className='actions';actions.append(download,track);
  result.replaceChildren(element('h2','Expediente ingresado'),details,actions);
  if(claimForm)appendComplaintDownload(actions,{id:operation.id,password});
  form.reset();annexes=[];operation=null;form.hidden=true;
}
function appendComplaintDownload(actions,auth){
  const button=element('button','Descargar Hoja de Reclamación');
  const feedback=element('p','');
  button.type='button';
  feedback.className='download-status';
  feedback.setAttribute('role','status');
  actions.prepend(button);
  actions.after(feedback);
  button.addEventListener('click',async()=>{
    button.disabled=true;
    feedback.textContent='Descargando';
    try{
      const file=await rpc('complaintCopy',auth);
      const bytes=Uint8Array.from(atob(file.base64),char=>char.charCodeAt(0));
      const link=element('a','Descargar Hoja de Reclamación');
      link.href=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
      link.download=file.name;
      link.className='button';
      window.addEventListener('pagehide',event=>{if(!event.persisted)URL.revokeObjectURL(link.href);});
      button.replaceWith(link);
      feedback.textContent='';
      link.focus();
      link.click();
    }catch(error){
      feedback.textContent='No se pudo descargar la hoja. Vuelve a intentarlo.';
      button.disabled=false;
    }
  });
}
function submissionData(fields,communications){
  const {confirmEmail,privacyConsent,emailNotifications,detail,...data}=fields;
  if(claimForm)return {...data,detail:detail.trim(),kind:page,channel:'oficial',privacyConsent,emailNotifications};
  // La Mesa de Partes conserva las autorizaciones en el detalle de la ficha.
  const parts=[detail.trim()];
  parts.push('Autorización de tratamiento de datos para este trámite: '+(privacyConsent==='si'?'Sí.':'No.'),
    'Autoriza notificaciones por correo para este trámite: '+(emailNotifications==='si'?'Sí.':'No.'),
    'Medio indicado para las comunicaciones: '+communications+'.');
  return {...data,detail:parts.join('\n\n'),kind:page};
}
async function submit(e){
  e.preventDefault();
  if(busy||challengePending||(!challenge&&!operation?.commitPending))return;
  const fields=Object.fromEntries(new FormData(form)),proof={challenge,answer:fields.answer};
  delete fields.answer;
  busy=true;send.disabled=true;refreshButton.disabled=true;result.hidden=true;
  const enabled=formControls().filter(control=>!control.disabled);
  enabled.forEach(control=>{control.disabled=true;});
  try{
    if(operation?.commitPending){
      status('Confirmando el registro anterior…');
      const {id,password}=operation;
      receipt(await rpc('commit',{id,password}),password);
    }else if(page==='consulta'){
      status('Consultando expediente…');
      presentTrack(await rpc('track',{...proof,...fields}));
      form.elements.password.value='';
    }else{
      const main=document.querySelector('#principal')?.files[0];
      if(page==='mesa'&&!main)throw Error('Selecciona el documento principal en PDF.');
      const files=main?[main,...annexes]:[...annexes];
      if(files.length>30)throw Error('Puedes enviar hasta 30 documentos.');
      const error=(main&&attachmentError([main],1))||attachmentError(annexes,page==='mesa'?29:30);
      if(error)throw Error(error);
      const manifest=files.map(f=>({name:f.name,size:f.size})),snapshot=JSON.stringify([fields,manifest,files.map(f=>f.lastModified)]);
      if(!operation||operation.snapshot!==snapshot){
        const communications=fields.emailNotifications==='si'?'Correo electrónico':'Domicilio consignado';
        operation={snapshot,id:randomKey(),password:randomKey(),communications};
      }
      const {id,password}=operation,auth={id,password};
      status('Preparando ingreso…');
      const data=submissionData(fields,operation.communications);
      const start=await rpc('begin',{...proof,...auth,data,files:manifest});
      if(start.state!=='REGISTRADO'){
        for(const [index,file] of files.entries()){
          if(start.files.includes(String(index)))continue;
          status('Cargando documento '+(index+1)+' de '+files.length+'…');
          await rpc('upload',{...auth,index,base64:await fileBase64(file)});
        }
      }
      status('Registrando expediente…');
      operation.commitPending=true;
      receipt(await rpc('commit',auth),password);
    }
    status('');result.hidden=false;result.focus();
  }catch(error){status(error.message||'Inténtalo de nuevo.',true);}
  finally{
    if(operation?.commitPending){
      send.textContent='Confirmar registro';
      status('No se pudo confirmar el registro. Pulsa «Confirmar registro» para recuperar el mismo expediente.',true);
    }else{
      enabled.forEach(control=>{control.disabled=false;});
      if(!form.hidden)await refresh().catch(error=>{if(!feedback.textContent)status(error.message,true);});
    }
    busy=false;
    refreshButton.disabled=Boolean(operation?.commitPending);
    send.disabled=!challenge&&!operation?.commitPending;
  }
}
form.addEventListener('submit',submit);
refreshButton.addEventListener('click',()=>{if(!busy&&!operation?.commitPending)refresh().catch(error=>status(error.message,true));});
async function start(){
  send.disabled=true;
  if(claimForm){
    form.hidden=true;
    serviceStatusMessage('Comprobando disponibilidad…',false);
    try{
      const config=await rpc('config');
      if(config?.portal!==portal||!config.provider?.trim()){
        serviceStatusMessage('El Libro de Reclamaciones del Centro no está disponible en este momento.');
        return;
      }
      document.querySelector('#provider-address').textContent=config.provider.trim();
      form.hidden=false;
      serviceStatusMessage('');
    }catch(error){
      serviceStatusMessage(error.message);
      return;
    }
  }
  try{
    await refresh();
  }catch(error){status(error.message,true);}
  finally{send.disabled=!challenge;}
}
start();

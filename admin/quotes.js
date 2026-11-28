"use strict";
window.UbaranasQuoteMath = (() => {
  function units(value, scale) {
    const text=String(value).trim();
    if (!new RegExp(`^\\d+(?:\\.\\d{1,${scale}})?$`).test(text)) throw new Error("Informe quantidades e valores válidos, sem notação científica.");
    const [whole,fraction=""]=text.split(".");
    return BigInt(whole)*10n**BigInt(scale)+BigInt(fraction.padEnd(scale,"0"));
  }
  function calculate(items, adjustments={}) {
    if (!Array.isArray(items)||!items.length||items.length>100) throw new Error("Informe entre 1 e 100 itens.");
    let cents=0n;
    const normalized=items.map(item=>{
      const description=String(item.descricao||"").trim();
      const qty=units(item.quantidade,3),price=units(item.valor_unitario,2);
      if(!description||description.length>500||qty<1n||qty>1000000000n||price>1000000000n)throw new Error("Revise a descrição, quantidade e valor unitário dos itens.");
      const total=(qty*price+500n)/1000n;cents+=total;
      return{descricao:description,quantidade:Number(qty)/1000,valor_unitario:Number(price)/100,total_centavos:Number(total),unidade:item.unidade,grupo:item.grupo,sinapi:item.sinapi};
    });
    const bdi=units(adjustments.bdi??0,2);
    const expenses=units(adjustments.despesas??0,2);
    const discount=units(adjustments.desconto??0,2);
    if(bdi>99999n||expenses>999999999n||discount>10000n)throw new Error("Revise BDI, despesas e desconto.");
    const afterAdjustments=cents+(cents*bdi+5000n)/10000n+expenses;
    const total=afterAdjustments-(afterAdjustments*discount+5000n)/10000n;
    if(total>999999999999n)throw new Error("O total excede o limite permitido.");
    return{items:normalized,total:Number(total)/100};
  }
  return{calculate,money:value=>new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"}).format(value)};
})();
window.UbaranasQuotes = (() => {
 let context,quotes=[],works=[],saving=false;
 let defaults={validity:15,uf:"SP",regime:"nao_desonerado"},latestMonth="2026-10";
 const math=window.UbaranasQuoteMath;
 const conditionFields=["escopo","pagamento","prazo","materiais","garantia","responsabilidades_cliente","consideracoes_gerais"];
 const initialTerms={
  responsabilidades_cliente:"Liberar o acesso ao local da obra.\nDisponibilizar um sanitário para a equipe de trabalho.",
  consideracoes_gerais:"Esta proposta abrange os serviços e materiais discriminados no escopo.\nServiços ou materiais adicionais serão objeto de orçamento complementar, sujeito à aprovação do cliente antes da execução."
 };
 const termKeys=Object.keys(initialTerms);
 let commercialDefaults={...initialTerms},usesNewQuoteDefaults=false;
 const referenceByRow=new WeakMap();
 const escape=value=>String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
 const open=order=>["rascunho","pendente","andamento"].includes(order.status);
 const byId=id=>document.getElementById(id);
 const catalogColumns="competencia,uf,regime,codigo,descricao,unidade,preco,preco_mao_obra";
 const referencePrice=(row,mode)=>mode==="mao_obra"?row.preco_mao_obra:row.preco;
 const settingsKey=()=>`ubaranas:orcamentos:preferencias:${context.user?.id||"local"}`;
 function loadSettings(){
  try{
   const saved=JSON.parse(localStorage.getItem(settingsKey()));
   if(Number.isInteger(saved?.validity)&&saved.validity>=1&&saved.validity<=365
    &&["SP","RJ"].includes(saved.uf)&&["nao_desonerado","desonerado"].includes(saved.regime))defaults=saved;
  }catch{/* Keep defaults if storage is unavailable. */}
  byId("quoteDefaultValidity").value=defaults.validity;
  byId("quoteDefaultState").value=defaults.uf;
  byId("quoteDefaultRegime").value=defaults.regime;
 }
 function saveSettings(event){
  event.preventDefault();
  const values={validity:Number(byId("quoteDefaultValidity").value),uf:byId("quoteDefaultState").value,regime:byId("quoteDefaultRegime").value};
  try{
   localStorage.setItem(settingsKey(),JSON.stringify(values));
   defaults=values;
   context.notify("Configurações salvas","As preferências se aplicam aos próximos formulários neste navegador.","success");
  }catch{context.notify("Configurações indisponíveis","O navegador não permitiu salvar as preferências.","warning");}
 }
 async function loadCommercialDefaults(){
  commercialDefaults={...initialTerms};
  if(context.user?.id){
   const {data,error}=await window.supabaseClient.from("orcamento_padroes_condicoes")
    .select(termKeys.join(",")).eq("usuario_id",context.user.id).maybeSingle();
   if(error)context.notify("Textos padrão indisponíveis","O formulário foi aberto com os textos iniciais. Atualize o painel para tentar carregar seus textos salvos.","warning");
   else if(data)for(const key of termKeys)commercialDefaults[key]=data[key];
  }
  for(const key of termKeys)byId("quoteDefault_"+key).value=commercialDefaults[key];
 }
 async function saveCommercialDefaults(event){
  event.preventDefault();
  const button=event.currentTarget.querySelector("button[type=submit]");
  if(button.disabled)return;
  button.disabled=true;
  const previous=commercialDefaults;
  const values=Object.fromEntries(termKeys.map(key=>[key,byId("quoteDefault_"+key).value.trim()]));
  try{
   const {error}=await window.supabaseClient.from("orcamento_padroes_condicoes")
    .upsert({usuario_id:context.user.id,...values},{onConflict:"usuario_id"});
   if(error)throw error;
   commercialDefaults=values;
   for(const key of termKeys){
    const field=byId("quoteCondition_"+key);
    if(usesNewQuoteDefaults&&field.value===previous[key])field.value=values[key];
   }
   context.notify("Textos padrão salvos","Os próximos orçamentos usarão esses textos em qualquer dispositivo.","success");
  }catch{context.notify("Textos padrão não salvos","Tente novamente antes de sair do painel.","warning");}
  finally{button.disabled=false;}
 }
 function quoteAuthor(quote){
  const saved=quote.criado_por_nome;
  return quote.criado_por===context.user?.id&&context.profile?.nome&&saved?.trim().toLowerCase()==="administrador"
   ?context.profile.nome:saved;
 }
 async function loadLatestMonth(){
  const {data,error}=await window.supabaseClient.from("sinapi_referencias").select("competencia").order("competencia",{ascending:false}).limit(1);
  if(error||!data?.length)return;
  const month=String(data[0].competencia).slice(0,7);
  if(!/^\d{4}-\d{2}$/.test(month))return;
  if(byId("sinapiMonth").value===latestMonth)byId("sinapiMonth").value=month;
  latestMonth=month;
 }
 function refreshOrders(){
  if(!context)return;
  const select=byId("quoteOrder"),selected=select.value;
  select.innerHTML='<option value="">Sem vínculo com OS</option>'+context.getOrders().filter(open).map(order=>`<option value="${escape(order.id)}">${escape(order.numero)} · ${escape(order.cliente)} · ${escape(order.servico)}</option>`).join("");
  select.value=selected;
  byId("quoteClients").replaceChildren(...[...new Set(context.getOrders().map(order=>order.cliente).filter(Boolean))].sort().map(client=>new Option(client)));
  if(quotes.length)render();
 }
 function syncWorkFields(){
  const standalone=!byId("quoteOrder").value;
  byId("quoteStandalone").hidden=!standalone;
  byId("quoteWork").required=standalone;
  byId("quoteTitle").required=standalone;
 }
 async function loadWorks(){
  const {data,error}=await window.supabaseClient.from("obras_orcamento").select("id,nome,cliente,endereco").order("nome");
  if(error){byId("quoteWorkList").textContent="Não foi possível carregar as obras.";return;}
  works=data||[];
  const select=byId("quoteWork"),selected=select.value;
  select.replaceChildren(new Option("Selecione uma obra",""),...works.map(work=>new Option(work.nome+" · "+work.cliente,work.id)));
  select.value=selected;
  byId("quoteWorkList").replaceChildren(...works.map(work=>{
   const li=document.createElement("li");li.textContent=[work.nome,work.cliente,work.endereco].join(" · ");return li;
  }));
 }
 async function saveWork(event){
  event.preventDefault();
  const form=event.currentTarget,button=form.querySelector("button");
  if(button.disabled)return;
  button.disabled=true;
  try{
   const {data,error}=await window.supabaseClient.from("obras_orcamento").insert({
    nome:byId("workName").value.trim(),cliente:byId("workClient").value.trim(),endereco:byId("workAddress").value.trim()
   }).select("id").single();
   if(error)throw error;
   form.reset();await loadWorks();
   if(!byId("quoteId").value&&!byId("quoteOrder").value)byId("quoteWork").value=data.id;
   context.notify("Obra cadastrada","A obra está disponível para novos orçamentos.","success");
  }catch{
   context.notify("Revise a obra","Não foi possível cadastrar. Verifique os campos e tente novamente.","warning");
  }finally{button.disabled=false;}
 }
 function addItem(item={descricao:"",quantidade:1,valor_unitario:0}){
  if(byId("quoteItems").children.length>=100)return;
  const row=document.createElement("div");row.className="quote-item-row";
  row.innerHTML=`<div class="quote-description"><label>Descrição do item<input class="form-control" data-field="descricao" required maxlength="500" aria-label="Descrição do item" value="${escape(item.descricao)}"></label></div><div><label>Quantidade<input class="form-control" data-field="quantidade" type="number" min="0.001" max="1000000" step="0.001" required aria-label="Quantidade" value="${escape(item.quantidade)}"></label></div><div><label>Valor unitário (R$)<input class="form-control" data-field="valor_unitario" type="number" min="0" max="10000000" step="0.01" required aria-label="Valor unitário" value="${escape(item.valor_unitario)}"></label></div><button type="button" class="btn btn-secondary" data-remove-item aria-label="Remover item">Remover</button>`;
  const description=row.querySelector(".quote-description");
  description.insertAdjacentHTML("beforeend",`<label>Unidade<input class="form-control" data-field="unidade" maxlength="30" value="${escape(item.unidade)}" ${item.sinapi?"readonly":""}></label><label>Etapa, ambiente ou especialidade<input class="form-control" data-field="grupo" maxlength="120" value="${escape(item.grupo)}"></label>`);
  if(item.sinapi){
   const ref=item.sinapi;
   referenceByRow.set(row,{sinapi:ref});
   const label=document.createElement("small");
   label.className="document-help";
   label.textContent=`SINAPI ${ref.codigo} · ${ref.uf} · ${ref.competencia.slice(0,7)} · ${math.money(ref.preco_original)} / ${item.unidade}`;
   row.querySelector(".quote-description").append(label);
  }
  byId("quoteItems").append(row);syncMode();updateTotal();
 }
 function readItems(){return[...byId("quoteItems").children].map(row=>({
  ...Object.fromEntries([...row.querySelectorAll("[data-field]")].map(input=>[input.dataset.field,input.value])),
  ...referenceByRow.get(row)
 }));}
 function syncMode(){
  byId("quoteMode").disabled=readItems().some(item=>item.sinapi);
 }
 function addCatalogItem(item){
  const current=readItems();
  if(current.length===1&&!current[0].descricao.trim()&&!current[0].sinapi&&Number(current[0].valor_unitario)===0)byId("quoteItems").replaceChildren();
  if(byId("quoteItems").children.length>=100)return false;
  addItem(item);
  return true;
 }
 async function loadCustomServices(){
  const list=byId("quoteCustomList");
  const {data,error}=await window.supabaseClient.from("servicos_personalizados").select("descricao,unidade,valor_unitario").order("descricao");
  list.replaceChildren();
  if(error){list.textContent="Não foi possível carregar os serviços personalizados.";return;}
  for(const service of data){
   const entry=document.createElement("p"),button=document.createElement("button");
   button.type="button";
   button.className="btn btn-secondary";
   button.textContent="Adicionar ao orçamento";
   button.addEventListener("click",()=>{
    if(!addCatalogItem({...service,quantidade:1})){context.notify("Limite de itens","O orçamento aceita até 100 itens.","warning");return;}
    byId("quoteEditor").open=true;
    byId("quoteItems").lastElementChild.scrollIntoView({block:"nearest"});
   });
   entry.append(document.createTextNode(service.descricao+" · "+math.money(service.valor_unitario)+" / "+service.unidade+" "),button);
   list.append(entry);
  }
 }
 async function saveCustomService(event){
  event.preventDefault();
  const form=event.currentTarget,button=form.querySelector("button");
  if(button.disabled)return;
  button.disabled=true;
  try{
   const {error}=await window.supabaseClient.from("servicos_personalizados").insert({
    descricao:byId("customDescription").value.trim(),unidade:byId("customUnit").value.trim(),
    valor_unitario:byId("customPrice").value
   });
   if(error)throw error;
   form.reset();await loadCustomServices();
  }catch{context.notify("Serviço não cadastrado","Revise os campos e tente novamente.","warning");}
  finally{button.disabled=false;}
 }
 async function searchSinapi(){
  const month=byId("sinapiMonth").value,term=byId("sinapiTerm").value.trim();
  const mode=byId("quoteMode").value;
  const results=byId("sinapiResults"),status=byId("sinapiStatus"),button=byId("sinapiSearch");
  results.replaceChildren();
  if(!month||term.length<2){status.textContent="Informe a competência e pelo menos dois caracteres.";return;}
  button.disabled=true;status.textContent="Buscando composições…";
  try{
   let query=window.supabaseClient.from("sinapi_referencias")
    .select(catalogColumns)
    .eq("competencia",month+"-01").eq("uf",byId("sinapiState").value)
    .eq("regime",byId("sinapiRegime").value).eq("tipo","composicao");
   if(/^\d{2,9}$/.test(term))query=query.eq("codigo",Number(term));
   else query=query.ilike("descricao","%"+term.replace(/[\\%_*]/g,"\\$&")+"%");
   const {data,error}=await query.order("codigo").limit(20);
   if(error)throw error;
   status.textContent=data.length?`${data.length} resultado(s) · até 20 por busca`:"Nenhuma composição com preço encontrada.";
   for(const row of data){
    const {competencia,uf,regime,codigo,descricao,unidade}=row;
    const preco=referencePrice(row,mode);
    const entry=document.createElement("p"),add=document.createElement("button");
    add.type="button";
    add.className="btn btn-secondary";
    add.textContent="Adicionar";
    add.disabled=preco==null;
    add.addEventListener("click",()=>{
     if(byId("quoteMode").value!==mode){status.textContent="A modalidade mudou. Faça uma nova busca.";return;}
     if(!addCatalogItem({descricao,unidade,quantidade:1,valor_unitario:preco,sinapi:{competencia,uf,regime,codigo,preco_original:preco}}))
      status.textContent="O orçamento aceita até 100 itens.";
    });
    const priceLabel=preco==null?"Sem custo de mão de obra publicado":math.money(preco)+" / "+unidade;
    entry.append(document.createTextNode(`${codigo} · ${descricao} · ${priceLabel} `),add);
    results.append(entry);
   }
  }catch{status.textContent="Não foi possível consultar o SINAPI.";}
  finally{button.disabled=false;}
 }
 const adjustments=()=>({bdi:byId("quoteBDI").value,despesas:byId("quoteExpenses").value,desconto:byId("quoteDiscount").value});
 function updateTotal(){try{byId("quoteTotal").textContent=math.money(math.calculate(readItems(),adjustments()).total)}catch{byId("quoteTotal").textContent="Revise os itens e os ajustes";}}
 async function repriceCopy(){
  const items=readItems(),codes=[...new Set(items.filter(item=>item.sinapi).map(item=>item.sinapi.codigo))];
  const month=byId("sinapiMonth").value,uf=byId("sinapiState").value,regime=byId("sinapiRegime").value;
  const mode=byId("quoteMode").value;
  const replaceOverrides=byId("sinapiReplaceOverrides").checked;
  const status=byId("sinapiStatus"),button=byId("sinapiReprice");
  if(!codes.length||!month){status.textContent="Selecione uma competência e adicione itens SINAPI.";return;}
  button.disabled=true;
  try{
   const {data,error}=await window.supabaseClient.from("sinapi_referencias")
    .select(catalogColumns)
    .eq("competencia",month+"-01").eq("uf",uf).eq("regime",regime)
    .eq("tipo","composicao").in("codigo",codes);
   if(error)throw error;
   const matches=new Map(data.map(row=>[row.codigo,row]));
   const missing=codes.filter(code=>!matches.has(code)||referencePrice(matches.get(code),mode)==null);
   if(missing.length){status.textContent="Sem preço na tabela selecionada: "+missing.join(", ")+". Confira os itens e tente novamente.";return;}
   if(byId("sinapiRepriceControls").hidden||JSON.stringify(items)!==JSON.stringify(readItems())){
    status.textContent="O formulário mudou durante a consulta. Tente novamente.";return;
   }
   const updated=items.map(item=>{
    if(!item.sinapi)return item;
    const row=matches.get(item.sinapi.codigo);
    const {competencia,uf,regime,codigo,unidade}=row,preco=referencePrice(row,mode);
    const adjusted=Number(item.valor_unitario)!==Number(item.sinapi.preco_original);
    return {...item,unidade,valor_unitario:adjusted&&!replaceOverrides?item.valor_unitario:preco,
      sinapi:{competencia,uf,regime,codigo,preco_original:preco}};
   });
   byId("quoteItems").replaceChildren();
   updated.forEach(addItem);
   status.textContent="Cópia recalculada para "+uf+" · "+month+".";
  }catch{status.textContent="Não foi possível recalcular a cópia.";}
  finally{button.disabled=false;}
 }
 function reset(){
  byId("quoteForm").reset();byId("quoteId").value="";byId("quoteItems").replaceChildren();
  usesNewQuoteDefaults=true;
  for(const key of termKeys)byId("quoteCondition_"+key).value=commercialDefaults[key];
  byId("sinapiRepriceControls").hidden=true;byId("sinapiResults").replaceChildren();byId("sinapiStatus").textContent="";
  const validity=new Date();validity.setDate(validity.getDate()+defaults.validity);byId("quoteValidity").value=`${validity.getFullYear()}-${String(validity.getMonth()+1).padStart(2,"0")}-${String(validity.getDate()).padStart(2,"0")}`;
  byId("sinapiMonth").value=latestMonth;
  byId("sinapiState").value=defaults.uf;
  byId("sinapiRegime").value=defaults.regime;
  byId("quoteOrder").disabled=false;byId("quoteWork").disabled=false;refreshOrders();syncWorkFields();addItem();
 }
 async function load(){
  const {data,error}=await window.supabaseClient.from("orcamentos").select("*").order("criado_em",{ascending:false});
  if(error){byId("quoteList").textContent="Não foi possível carregar os orçamentos. Use Atualizar para tentar novamente.";return;}
  quotes=data||[];render();
 }
 function render(){
  byId("quoteList").innerHTML=quotes.length?quotes.map(quote=>{
   const order=context.getOrders().find(order=>order.id===quote.ordem_id);
   const action=(key,label)=>`<button class="btn btn-secondary" type="button" data-quote-action="${key}" data-quote-id="${escape(quote.id)}">${label}</button>`;
   return `<article class="quote-card"><header><h4>${escape(quote.numero)}</h4><strong>${math.money(quote.total)}</strong></header><p>${escape(quote.cliente)} · ${escape(order?.numero||quote.obra_nome||"OS vinculada")}</p><p>Cadastrado por: ${escape(quoteAuthor(quote))} · Validade: ${escape(String(quote.validade).split("-").reverse().join("/"))}</p>${action("pdf","Proposta detalhada")}${action("global","Proposta com valor global")}${(!quote.ordem_id||order&&open(order))?action("edit","Editar orçamento"):""}${action("duplicate","Duplicar")}</article>`;
  }).join(""):"<p class=\"document-help\">Nenhum orçamento cadastrado.</p>";
 }
 function fillEditor(quote,duplicate){
  reset();
  usesNewQuoteDefaults=false;
  byId("sinapiRepriceControls").hidden=!duplicate||!quote.itens.some(item=>item.sinapi);
  if(!byId("sinapiRepriceControls").hidden)byId("sinapiRepriceControls").closest("details").open=true;
  byId("quoteId").value=duplicate?"":quote.id;
  byId("quoteOrder").value=quote.ordem_id||"";
  byId("quoteWork").value=quote.obra_id||"";
  byId("quoteOrder").disabled=!duplicate;
  byId("quoteWork").disabled=!duplicate;
  byId("quoteTitle").value=quote.servico;
  byId("quoteMode").value=quote.condicoes?.modalidade||"completo";
  byId("quoteNotes").value=quote.observacoes||"";
  if(!duplicate)byId("quoteValidity").value=quote.validade;
  for(const key of conditionFields)byId("quoteCondition_"+key).value=quote.condicoes?.[key]||"";
  const financial=quote.condicoes?.financeiro;
  byId("quoteBDI").value=financial?.bdi??0;
  byId("quoteExpenses").value=financial?.despesas??0;
  byId("quoteDiscount").value=financial?.desconto??0;
  syncWorkFields();
  byId("quoteItems").replaceChildren();
  quote.itens.forEach(addItem);
  byId("quoteEditor").open=true;
  byId("quoteEditor").scrollIntoView({behavior:"smooth",block:"start"});
 }
 async function save(event){
  event.preventDefault();if(saving)return;
  try{
   const financial=adjustments();
   const calculated=math.calculate(readItems(),financial);const orderId=byId("quoteOrder").value;
   if(orderId&&!context.getOrders().some(order=>order.id===orderId&&open(order)))throw new Error("Selecione uma OS em aberto.");
   const payload={ordem_id:orderId||null,obra_id:orderId?null:byId("quoteWork").value||null,servico:orderId?null:byId("quoteTitle").value.trim(),validade:byId("quoteValidity").value,itens:calculated.items.map(({total_centavos,...item})=>item),observacoes:byId("quoteNotes").value.trim()||null,condicoes:Object.fromEntries(conditionFields.map(key=>[key,byId("quoteCondition_"+key).value.trim()]))};
   saving=true;byId("saveQuote").disabled=true;
   payload.condicoes.financeiro=financial;
   payload.condicoes.modalidade=byId("quoteMode").value;
   const id=byId("quoteId").value;
   const query=id?window.supabaseClient.from("orcamentos").update(payload).eq("id",id):window.supabaseClient.from("orcamentos").insert(payload);
   const{error}=await query.select("*").single();
   if(error)throw new Error("Não foi possível salvar. Confira a obra ou a OS vinculada e as permissões da sua conta.");
   await load();reset();context.notify("Orçamento salvo","O total e a autoria foram registrados no banco.","success");
  }catch(error){context.notify("Revise o orçamento",error.message,"warning");}
  finally{saving=false;byId("saveQuote").disabled=false;}
 }
 async function init(options){
  context=options;
  loadSettings();
  await loadCommercialDefaults();
  byId("quoteSettingsForm").addEventListener("submit",saveSettings);
  byId("quoteCommercialDefaultsForm").addEventListener("submit",saveCommercialDefaults);
  byId("quoteNavigation").addEventListener("click",event=>{
   const button=event.target.closest("[data-quote-target]");
   if(!button)return;
   const target=byId(button.dataset.quoteTarget);
   if(target.id==="quoteReference")byId("quoteEditor").open=true;
   if(target.matches("details"))target.open=true;
   target.scrollIntoView({behavior:"smooth",block:"start"});
  });
  byId("quoteOrder").addEventListener("change",syncWorkFields);
  byId("quoteWorkForm").addEventListener("submit",saveWork);
  byId("quoteCustomForm").addEventListener("submit",saveCustomService);
  byId("sinapiSearch").addEventListener("click",searchSinapi);
  byId("sinapiReprice").addEventListener("click",repriceCopy);
  byId("sinapiTerm").addEventListener("keydown",event=>{
   if(event.key==="Enter"){event.preventDefault();byId("sinapiSearch").click();}
  });
  byId("addQuoteItem").addEventListener("click",()=>addItem());
  byId("quoteItems").addEventListener("input",updateTotal);
  for(const id of ["quoteBDI","quoteExpenses","quoteDiscount"])byId(id).addEventListener("input",updateTotal);
  byId("quoteItems").addEventListener("click",event=>{const button=event.target.closest("[data-remove-item]");if(button){button.closest(".quote-item-row").remove();syncMode();updateTotal();}});
  byId("resetQuote").addEventListener("click",reset);byId("quoteForm").addEventListener("submit",save);
  byId("quoteList").addEventListener("click",event=>{
   const button=event.target.closest("[data-quote-action]");if(!button)return;
   const quote=quotes.find(quote=>quote.id===button.dataset.quoteId);if(!quote)return;
   const action=button.dataset.quoteAction;
   if(action==="pdf"||action==="global"){
    const order=context.getOrders().find(order=>order.id===quote.ordem_id);
    if(!window.UbaranasDocuments.open(window.UbaranasProposal.render({...quote,criado_por_nome:quoteAuthor(quote)},order,{global:action==="global"}),"proposal",`Proposta ${quote.numero}`))context.notify("Janela bloqueada","Permita a abertura da proposta para imprimir ou salvar em PDF.","warning");
   }else{
    fillEditor(quote,action==="duplicate");
   }
  });
  reset();await Promise.all([loadWorks(),load(),loadCustomServices(),loadLatestMonth()]);
 }
 return{init,refreshOrders,load};
})();

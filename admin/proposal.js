"use strict";
window.UbaranasProposal = (() => {
 const escape=value=>String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
 const date=value=>{if(!value)return "Não informado";const text=String(value);const iso=text.includes("T")?new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date(text)):text;return escape(iso.split("-").reverse().join("/"));};
 const quantity=value=>new Intl.NumberFormat("pt-BR",{maximumFractionDigits:3}).format(value);
 function render(quote,order,{global=false}={}){
  const math=window.UbaranasQuoteMath,calculated=math.calculate(quote.itens);
  const conditions=quote.condicoes||{},payment=quote.dados_pagamento||{};
  const commercialTerms=[
   ["responsabilidades_cliente","Serviços por conta do cliente"],
   ["consideracoes_gerais","Considerações gerais"]
  ].filter(([key])=>String(conditions[key]??"").trim())
   .map(([key,label])=>`<div class="commercial-terms"><h3>${label}</h3><p>${escape(conditions[key])}</p></div>`).join("");
  const groups=new Map();
  for(const item of calculated.items){
   const group=item.grupo||"";
   if(!groups.has(group))groups.set(group,[]);
   groups.get(group).push(item);
  }
  let lineNumber=0;
  const lineRows=[...groups].map(([group,items])=>
   (group?`<tr class="quote-group"><td colspan="5"><strong>${escape(group)}</strong></td></tr>`:"")+
   items.map(item=>`<tr><td class="item-no">${String(++lineNumber).padStart(2,"0")}</td><td class="description"><strong>${escape(item.descricao)}</strong></td><td class="qty">${quantity(item.quantidade)}${item.unidade?` ${escape(item.unidade)}`:""}</td><td class="money">${math.money(item.valor_unitario)}</td><td class="money">${math.money(item.total_centavos/100)}</td></tr>`).join("")
  ).join("");
  return `<article class="paper"><div class="brandbar"></div><header class="head"><div class="brand"><span class="brand-mark"><img src="${escape(new URL("/assets/logo/logo.png",window.location.origin).href)}" alt="Logo Grupo Ubaranas"></span><div><strong>GRUPO<br>UBARANAS</strong><small>Elétrica · Automação · Segurança eletrônica</small></div></div><div class="contact">(21) 97743-3837<br>contato@grupoubaranas.com.br<br>grupoubaranas.com.br<br>CNPJ: 49.187.630/0001-06</div></header>
<div class="content"><div class="title-row"><div><p class="label">Proposta técnica e comercial</p><h1>Proposta de serviços</h1><p class="subtitle">${escape(quote.servico)}</p></div><div class="ref"><strong>${escape(quote.numero)}</strong>Emissão: ${date(quote.criado_em)}<br>Validade: ${date(quote.validade)}<br>${order?.numero?`OS de referência: ${escape(order.numero)}`:""}</div></div>
<section class="client"><div><p class="label">Preparado para</p><strong>${escape(quote.cliente)}</strong>${quote.obra_nome?`<p>${escape(quote.obra_nome)}</p>`:""}${(quote.obra_endereco||order?.endereco)?`<p>${escape(quote.obra_endereco||order.endereco)}</p>`:""}</div><div><p class="label">Seu contato no Grupo Ubaranas</p><strong>${escape(quote.criado_por_nome)}</strong></div></section>
<section class="scope"><h2><span class="section-number">01</span>O que será realizado</h2><p>${escape(conditions.escopo||quote.servico)}</p></section>
<section><h2><span class="section-number">02</span>Serviços e investimento</h2>${global?"":`<table><thead><tr><th>ITEM</th><th>DESCRIÇÃO</th><th class="qty">QTD.</th><th class="money">UNITÁRIO</th><th class="money">TOTAL</th></tr></thead><tbody>${lineRows}</tbody></table>`}<div class="total-wrap"><div class="total"><span>INVESTIMENTO TOTAL</span><strong>${math.money(quote.total)}</strong></div></div></section>
<section><h2><span class="section-number">03</span>Condições da proposta</h2><div class="conditions">${[["pagamento","Pagamento"],["prazo","Prazo de execução"],["materiais","Materiais e equipamentos"],["garantia","Garantia e atendimento"]].map(([key,label])=>`<div class="condition"><strong>${label}</strong><p>${escape(conditions[key]||"Não informado nesta proposta.")}</p></div>`).join("")}</div>${commercialTerms}</section>
${payment.pix||payment.conta?`<section class="payment"><h2><span class="section-number">04</span>Dados para pagamento</h2><div class="payment-grid"><p class="beneficiary"><strong>Favorecido:</strong> ${escape(payment.favorecido)}</p><div><p><strong>Pix · chave CNPJ</strong></p><p class="pix-key">${escape(payment.pix)}</p></div><div><p><strong>Depósito / transferência · ${escape(payment.banco)}</strong></p><p>Agência: <strong>${escape(payment.agencia)}</strong> &nbsp;·&nbsp; Conta corrente: <strong>${escape(payment.conta)}</strong></p></div></div><small>Pagamento conforme as condições e os vencimentos acordados nesta proposta.</small></section>`:""}${quote.observacoes?`<p class="notice"><strong>Observações:</strong> ${escape(quote.observacoes)}</p>`:""}
<div class="approval"><div><strong>Vamos colocar seu projeto em prática?</strong><p>Fale com nossa equipe para aprovar ou esclarecer dúvidas.</p></div><div class="signature">Aceite do cliente · Nome e data</div></div><footer class="footer"><span>Elaborado por: ${escape(quote.criado_por_nome)} · Grupo Ubaranas</span><span>Proposta ${escape(quote.numero)}</span></footer></div>
</article>`;
 }
 return {render};
})();

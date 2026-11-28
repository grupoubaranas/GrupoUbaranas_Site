"use strict";

window.UbaranasProposalPdf = (() => {
  let library;
  const navy = "#142b43";
  const blue = "#087ba3";
  const pale = "#f3f7fa";
  const ink = "#172b43";
  const left = 12;
  const right = 198;
  const bottom = 277;
  const printable = value => String(value ?? "").replace(/[^\x20-\x7E\xA0-\xFF\n]/g, char =>
    ({ "–": "-", "—": "-", "’": "'", "‘": "'", "“": '"', "”": '"' })[char] || "?");
  const textOf = element => element?.textContent.trim() || "";
  const rgb = hex => [1, 3, 5].map(offset => (parseInt(hex.slice(offset, offset + 2), 16) / 255).toFixed(6));

  function getLibrary() {
    if (library) return library;
    library = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "/admin/vendor/jspdf-4.2.1.min.js";
      script.onload = () => window.jspdf?.jsPDF ? resolve(window.jspdf.jsPDF) : reject(new Error("Biblioteca indisponível"));
      script.onerror = () => reject(new Error("Não foi possível carregar o gerador"));
      document.head.append(script);
    }).catch(error => {
      library = undefined;
      throw error;
    });
    return library;
  }

  async function create(paper) {
    const JsPdf = await getLibrary();
    const logo = paper.querySelector(".brand img");
    await logo.decode();
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 400 / Math.max(logo.naturalWidth, logo.naturalHeight));
    canvas.width = Math.max(1, Math.round(logo.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(logo.naturalHeight * scale));
    canvas.getContext("2d").drawImage(logo, 0, 0, canvas.width, canvas.height);
    const logoData = canvas.toDataURL("image/png");
    const pdf = new JsPdf({ unit: "mm", format: "a4", compress: true, putOnlyUsedFonts: true });
    let y;
    const box = (x, top, width, height, color) => pdf.setFillColor(...rgb(color)).rect(x, top, width, height, "F");
    function line(value, x, top, { size = 9, bold = false, color = ink, align = "left" } = {}) {
      pdf.setFont("helvetica", bold ? "bold" : "normal").setFontSize(size).setTextColor(...rgb(color));
      pdf.text(printable(value), x, top, { align });
    }
    function page(first) {
      if (!first) pdf.addPage();
      box(0, 0, 210, 297, "#ffffff");
      box(0, 0, 210, 2, blue);
      box(0, 2, 210, first ? 23 : 13, navy);
      const aspect = canvas.width / canvas.height;
      const badgeWidth = first ? 31 : 18, badgeHeight = first ? 19 : 10;
      const badgeY = first ? 4 : 3.5;
      const height = Math.min(badgeHeight-2, (badgeWidth-2)/aspect);
      box(left,badgeY,badgeWidth,badgeHeight,"#ffffff");
      pdf.addImage(logoData,"PNG",left+(badgeWidth-height*aspect)/2,badgeY+(badgeHeight-height)/2,height*aspect,height,"marca");
      line("GRUPO UBARANAS", left + (first ? 36 : 22), first ? 12 : 10.5, { size: first ? 14 : 10, bold: true, color: "#ffffff" });
      if (first) {
        line("Elétrica · Automação · Segurança eletrônica", left + 36, 17, { color: "#dce7f0" });
        line("(21) 97743-3837 · grupoubaranas.com.br", right, 9, { size: 8, color: "#ffffff", align: "right" });
        line("contato@grupoubaranas.com.br", right, 13, { size: 8, color: "#ffffff", align: "right" });
        line("CNPJ 49.187.630/0001-06", right, 17, { size: 8, color: "#ffffff", align: "right" });
      } else {
        line(textOf(paper.querySelector(".ref strong")), right, 10.5, { size: 10, bold:true, color: "#ffffff", align: "right" });
      }
      y = first ? 34 : 23;
    }
    const reserve = amount => { if (y + amount > bottom) page(false); };
    function paragraph(value, options = {}) {
      if (!value) return;
      const { size = 9, bold = false, before = 0, after = 0 } = options;
      pdf.setFont("helvetica", bold ? "bold" : "normal").setFontSize(size);
      const step = size * 0.45;
      const lines = pdf.splitTextToSize(printable(value), right - left);
      reserve(before + step + after);
      y += before;
      for (const text of lines) {
        reserve(step);
        line(text, left, y, { size, bold });
        y += step;
      }
      y += after;
    }
    function wrap(value, width, size = 9, bold = false) {
      pdf.setFont("helvetica", bold ? "bold" : "normal").setFontSize(size);
      return value ? pdf.splitTextToSize(printable(value), width) : [];
    }
    function drawLines(lines, x, top, options = {}, step = 4) {
      for (const [index, text] of lines.entries()) line(text, x, top+index*step, options);
    }
    const el = selector => paper.querySelector(selector);
    function words(element) {
      return element ? [...element.childNodes].map(node => node.nodeName === "BR" ? "\n" : node.textContent + (node.nodeName === "STRONG" ? "\n" : "")).join("").trim() : "";
    }
    const columns = [
      { x: 14, width: 8 }, { x: 24, width: 102 }, { x: 128, width: 16 },
      { x: 146, width: 25 }, { x: 174, width: 22 }
    ];
    function tableHeader() {
      box(left, y, right-left, 7, navy);
      ["ITEM", "DESCRIÇÃO", "QTD.", "UNITÁRIO", "TOTAL"].forEach((title, i) =>
        line(title, columns[i].x, y+4.8, { size: 8, bold: true, color: "#ffffff" }));
      y += 7;
    }
    page(true);
    const titleLines = wrap(textOf(el("h1")),115,19,true);
    const subtitleLines = wrap(textOf(el(".subtitle")),115);
    const [referenceNumber,...referenceDetails] = words(el(".ref")).split("\n");
    const referenceLines = wrap(referenceDetails.join("\n"),62);
    drawLines(titleLines,left,y,{size:19,bold:true},8);
    drawLines(subtitleLines,left,y+titleLines.length*8);
    line(referenceNumber,right,y-3,{size:12,bold:true,color:navy,align:"right"});
    drawLines(referenceLines,right,y+2,{align:"right"});
    y += Math.max(titleLines.length*8+subtitleLines.length*4,referenceLines.length*4+5)+3;

    const clientColumns = [...paper.querySelectorAll(".client > div")].map(entry => ({
      label: textOf(entry.firstElementChild),
      values: [...entry.children].slice(1).flatMap(value => wrap(textOf(value),85))
    }));
    const clientHeight = 11+4*Math.max(0,...clientColumns.map(column => column.values.length));
    reserve(clientHeight);
    box(left,y,right-left,clientHeight-2,pale);
    for (const [column,entry] of clientColumns.entries()) {
      const x = left+4+column*93;
      line(entry.label,x,y+4.5,{size:8,bold:true,color:blue});
      drawLines(entry.values,x,y+9);
    }
    y += clientHeight;
    paragraph("Escopo dos serviços", { size: 12, bold: true, before: 3 });
    paragraph(textOf(el(".scope > p")), { after: 5 });

    const rows = [...paper.querySelectorAll("tbody tr")];
    reserve(rows.length ? 23 : 17);
    paragraph("Serviços e investimento", { size: 12, bold: true });
    if (rows.length) {
      reserve(15);
      tableHeader();
      const measured = rows.map(row => {
        const cells = [...row.cells].map(textOf);
        const group = cells.length === 1;
        pdf.setFont("helvetica", group ? "bold" : "normal").setFontSize(8);
        const wrapped = cells.map((cell, i) => pdf.splitTextToSize(printable(cell), group ? 180 : columns[i].width));
        const height = Math.max(...wrapped.map(value => value.length)) * 3.2 + 2.4;
        return {group,wrapped,height};
      });
      for (const [index,{group,wrapped,height}] of measured.entries()) {
        const followingSpace = (group ? measured[index+1]?.height ?? 0 : 0)
          + (index === rows.length-1 || (group && index === rows.length-2) ? 19 : 0);
        if (y + height + followingSpace > bottom) { page(false); tableHeader(); }
        if (group || index % 2 === 0) box(left, y, right-left, height, pale);
        for (const [i, values] of wrapped.entries()) {
          for (const [j, value] of values.entries()) line(value, columns[i].x, y+3.5+j*3.2, { size: 8, bold: group });
        }
        y += height;
      }
    }
    reserve(19);
    box(right-89, y+2, 89, 11, blue);
    line("INVESTIMENTO TOTAL", right-85, y+9, { size: 8, bold: true, color: "#ffffff" });
    line(textOf(el(".total strong")), right-4, y+9.5, { size: 12, bold: true, color: "#ffffff", align: "right" });
    y += 19;
    reserve(13);
    paragraph("Condições da proposta", { size: 12, bold: true });
    const conditions = [...paper.querySelectorAll(".condition")].map(condition => ({
      title: textOf(condition.querySelector("strong")),
      text: textOf(condition.querySelector("p"))
    }));
    const columnWidth = (right-left-12)/2;
    for (let index = 0; index < conditions.length; index += 2) {
      const pair = conditions.slice(index,index+2).map(condition => ({
        ...condition, lines:wrap(condition.text,columnWidth)
      }));
      if (pair.some(condition => condition.lines.length>7)) {
        for (const condition of pair) {
          reserve(12);
          paragraph(condition.title,{bold:true,before:1});
          paragraph(condition.text,{after:2});
        }
      } else {
        const height = 7+Math.max(...pair.map(condition=>condition.lines.length))*4;
        reserve(height);
        for (const [column,condition] of pair.entries()) {
          const x = left+column*(columnWidth+12);
          line(condition.title,x,y+1,{bold:true});
          drawLines(condition.lines,x,y+5);
        }
        y += height;
      }
    }
    const terms = [...paper.querySelectorAll(".commercial-terms")].map(term => ({
      title: textOf(term.querySelector("h3")),
      text: textOf(term.querySelector("p"))
    }));
    const shortTerms = terms.map(term => wrap(term.text,columnWidth));
    if (terms.length===2 && shortTerms.every(lines => lines.length<=5)) {
      const height = 6+Math.max(...shortTerms.map(lines=>lines.length))*3.8;
      reserve(height);
      for (const [column,term] of terms.entries()) {
        const x = left+column*(columnWidth+12);
        line(term.title,x,y+1,{bold:true});
        drawLines(shortTerms[column],x,y+5,{},3.8);
      }
      y += height;
    } else {
      for (const term of terms) {
        const height = 12+wrap(term.text,right-left).length*4.05;
        reserve(height <= bottom-23 ? height : 16);
        paragraph(term.title,{size:10,bold:true,before:2});
        paragraph(term.text,{after:3});
      }
    }
    const approvalTitle = wrap(textOf(el(".approval strong")),110,9,true);
    const approvalText = wrap(textOf(el(".approval p")),110);
    const signature = wrap(textOf(el(".signature")),58,8);
    const closingHeight = 7+4*Math.max(approvalTitle.length+approvalText.length,signature.length);
    const notice = textOf(el(".notice"));
    const noticeHeight = notice ? 4+wrap(notice,right-left).length*4.2 : 0;
    if (el(".payment")) {
      const payment = el(".payment");
      const inset = 4;
      const x = left+inset;
      const gap = 10;
      const width = right-left-2*inset;
      const methodWidth = (width-gap)/2;
      const beneficiary = wrap(textOf(payment.querySelector(".beneficiary")),width);
      const methods = [...payment.querySelectorAll(".payment-grid > div")].map(method =>
        [...method.querySelectorAll("p")].flatMap(entry => wrap(textOf(entry),methodWidth)));
      const details = Math.max(0,...methods.map(method => method.length));
      const note = wrap(textOf(payment.querySelector("small")),width,8);
      const height = 12+(beneficiary.length+details+note.length)*4;
      if (height <= bottom-23) {
        const closingBlock = height+noticeHeight+closingHeight;
        reserve(closingBlock <= bottom-23 ? closingBlock : height);
        box(left,y,right-left,height-3,pale);
        line("Dados para pagamento",x,y+5.5,{size:11,bold:true});
        drawLines(beneficiary,x,y+10);
        const methodY = y+11+beneficiary.length*4;
        for (const [column,method] of methods.entries()) drawLines(method,x+column*(methodWidth+gap),methodY);
        drawLines(note,x,methodY+details*4,{size:8});
        y += height;
      } else {
        reserve(13);
        paragraph("Dados para pagamento",{size:12,bold:true});
        for (const entry of payment.querySelectorAll("p, small")) paragraph(textOf(entry));
      }
    }
    paragraph(notice, { before: 4 });
    reserve(closingHeight);
    drawLines(approvalTitle,left,y+4,{bold:true});
    drawLines(approvalText,left,y+4+approvalTitle.length*4);
    if (signature.length) {
      pdf.setDrawColor(...rgb(navy)).setLineWidth(0.15).line(right-58,y+5,right,y+5);
      drawLines(signature,right-29,y+9,{size:8,align:"center"});
    }
    const pages = pdf.getNumberOfPages();
    pdf.setFont("helvetica","normal").setFontSize(8);
    const author = pdf.splitTextToSize(printable(textOf(el(".footer span:first-child"))), 125);
    for (let number = 1; number <= pages; number++) {
      pdf.setPage(number);
      for (const [i, text] of author.entries()) line(text, left, 287+i*3, { size: 8 });
      line(textOf(el(".footer span:last-child"))+` · ${number}/${pages}`, right, 287, { size: 8, align: "right" });
    }
    return pdf.output("blob");
  }

  return { create };
})();

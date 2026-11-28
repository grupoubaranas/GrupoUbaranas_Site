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
      const height = Math.min(first ? 15 : 8, (first ? 28 : 17) / aspect);
      pdf.addImage(logoData, "PNG", left, first ? 6 : 4, height * aspect, height, "marca");
      line("GRUPO UBARANAS", left + (first ? 32 : 20), first ? 12 : 10.5, { size: first ? 14 : 10, bold: true, color: "#ffffff" });
      if (first) {
        line("Elétrica · Automação · Segurança eletrônica", left + 32, 17, { color: "#dce7f0" });
        line("(21) 97743-3837 · grupoubaranas.com.br", right, 9, { size: 8, color: "#ffffff", align: "right" });
        line("contato@grupoubaranas.com.br", right, 13, { size: 8, color: "#ffffff", align: "right" });
        line("CNPJ 49.187.630/0001-06", right, 17, { size: 8, color: "#ffffff", align: "right" });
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
    const el = selector => paper.querySelector(selector);
    function words(element) {
      return element ? [...element.childNodes].map(node => node.nodeName === "BR" ? "\n" : node.textContent + (node.nodeName === "STRONG" ? "\n" : "")).join("").trim() : "";
    }
    const columns = [
      { x: 14, width: 9 }, { x: 26, width: 95 }, { x: 124, width: 17 },
      { x: 145, width: 24 }, { x: 173, width: 23 }
    ];
    function tableHeader() {
      box(left, y, right-left, 7, navy);
      ["ITEM", "DESCRIÇÃO", "QTD.", "UNITÁRIO", "TOTAL"].forEach((title, i) =>
        line(title, columns[i].x, y+4.8, { size: 8, bold: true, color: "#ffffff" }));
      y += 7;
    }
    page(true);
    paragraph(textOf(el("h1")), { size: 19, bold: true });
    paragraph(textOf(el(".subtitle")));
    paragraph(words(el(".ref")), { after: 3 });
    for (const entry of paper.querySelectorAll(".client > div")) {
      paragraph([...entry.children].map(textOf).join("\n"), { after: 3 });
    }
    paragraph("Escopo dos serviços", { size: 12, bold: true, before: 3 });
    paragraph(textOf(el(".scope > p")), { after: 5 });

    const rows = [...paper.querySelectorAll("tbody tr")];
    reserve(rows.length ? 23 : 17);
    paragraph("Serviços e investimento", { size: 12, bold: true });
    if (rows.length) {
      reserve(15);
      tableHeader();
      for (const [index, row] of rows.entries()) {
        const cells = [...row.cells].map(textOf);
        const group = cells.length === 1;
        pdf.setFont("helvetica", group ? "bold" : "normal").setFontSize(8);
        const wrapped = cells.map((cell, i) => pdf.splitTextToSize(printable(cell), group ? 180 : columns[i].width));
        const height = Math.max(...wrapped.map(value => value.length)) * 3.6 + 3;
        if (y + height + (group ? 8 : 0) > bottom) { page(false); tableHeader(); }
        if (group || index % 2 === 0) box(left, y, right-left, height, pale);
        for (const [i, values] of wrapped.entries()) {
          for (const [j, value] of values.entries()) line(value, columns[i].x, y+4+j*3.6, { size: 8, bold: group });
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
    for (const condition of paper.querySelectorAll(".condition")) {
      reserve(12);
      paragraph(textOf(condition.querySelector("strong")), { bold: true, before: 1 });
      paragraph(textOf(condition.querySelector("p")), { after: 2 });
    }
    if (el(".payment")) {
      reserve(13);
      paragraph("Dados para pagamento", { size: 12, bold: true, before: 3 });
      for (const entry of paper.querySelectorAll(".payment p, .payment small")) paragraph(textOf(entry));
    }
    paragraph(textOf(el(".notice")), { before: 4 });
    paragraph(textOf(el(".approval strong")), { before: 4, bold: true });
    paragraph(textOf(el(".approval p")));
    paragraph(textOf(el(".signature")), { before: 8 });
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

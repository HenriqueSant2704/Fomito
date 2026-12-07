/* ==========================================================================
   FOMITO · FUNÇÕES UTILITÁRIAS
   Pequenas funções usadas por todas as telas. Depende de icones.js e ilustracoes.js.
   ========================================================================== */

window.Fomito = window.Fomito || {};

/* Texto que vai para dentro do HTML (conteúdo ou atributo entre aspas): nunca vira código.
   Use sempre esta, no lugar de escapes locais em cada tela. */
Fomito.esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* Valor em reais digitado na tela → número. Aceita vírgula ou ponto como decimal:
   "50,00" e "50.00" → 50 · "1.500,00" e "1.500" → 1500 · "R$ 12,5" → 12.5
   (antes "50.00" virava 5000: o ponto era sempre tratado como milhar) */
Fomito.valor = (texto) => {
  const t = String(texto ?? "").replace(/R\$|\s/g, "");
  if (t.includes(",")) return parseFloat(t.replace(/\./g, "").replace(",", ".")) || 0; // 1.500,00
  if (/^\d{1,3}(\.\d{3})+$/.test(t)) return parseFloat(t.replace(/\./g, "")) || 0; // 1.500 (milhar)
  return parseFloat(t) || 0; // 50.00 ou 50
};

/* Taxa de entrega: R$ 0 vira "Frete grátis" */
Fomito.taxaTexto = (valor) => (Number(valor) > 0 ? Fomito.moeda(Number(valor)) : "Frete grátis");

/* Formata número como moeda: 24.9 -> "R$ 24,90".
   Design (lote 1): negativo sempre "− R$ 10,00" (sinal de menos e espaço que não quebra), em todas as telas.
   É o único formatador de negativo: as telas não montam o sinal à mão (use Fomito.moeda(-valor)).
   Revisão do design: o sinal segue o valor arredondado (−0,004 sai "R$ 0,00"; −0,005 sai "− R$ 0,01"). */
Fomito.moeda = (valor) => {
  const reais = (v) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const centavos = Math.round(Math.abs(valor) * 100);
  if (valor < 0 && centavos > 0) return `−\u00a0${reais(Math.abs(valor))}`;
  return reais(centavos === 0 ? 0 : valor);
};

/* ---------- Componentes compartilhados (Design, lote 2; guia em docs/qualidade/GUIA-DESIGN.md) ---------- */

/** Estado vazio: Fomito.vazio("Nenhum pedido.", { icone: "pedidos", titulo: "…", acao: "<button…>", classe: "estado-vazio--compacto" }).
    texto e titulo são HTML (quem chama escapa os dados). */
Fomito.vazio = (texto, { icone = "", titulo = "", acao = "", classe = "" } = {}) =>
  `<div class="estado-vazio ${classe}">${icone ? `<span class="estado-vazio__icone">${Fomito.icone(icone)}</span>` : ""}${titulo ? `<span class="estado-vazio__titulo">${titulo}</span>` : ""}${texto ? `<span>${texto}</span>` : ""}${acao}</div>`;

/** Carregando: Fomito.carregando("Carregando os convênios…") */
Fomito.carregando = (texto = "Carregando…") => `<p class="estado-carregando" role="status">${texto}</p>`;

/** Menu "Exportar" (o mesmo em Movimentações, Fechamentos e Relatórios). itens: [{ texto, icone, title, href, download, novaAba, dados }]
    Com href vira link; sem href vira botão com os atributos de "dados" (ex.: 'data-fech-csv'). Fecha ao clicar fora ou ao escolher.
    { titulo } separa grupos (Relatórios: um título por relatório da aba). */
Fomito.menuExportar = (itens) => `<details class="menu-exportar">
    <summary class="btn btn--contorno btn--sm">${Fomito.icone("nota", "ic--sm")} Exportar ${Fomito.icone("baixo", "ic--sm")}</summary>
    <div class="menu-exportar__menu">${itens.map((i) => (i.titulo ? `<span class="menu-exportar__titulo">${Fomito.esc(i.titulo)}</span>` : i.href
      ? `<a href="${i.href}" ${i.download ? "download" : ""} ${i.novaAba ? `target="_blank" rel="noopener"` : ""} title="${Fomito.esc(i.title || "")}">${Fomito.icone(i.icone || "nota", "ic--sm")} ${i.texto}</a>`
      : `<button type="button" ${i.dados || ""} title="${Fomito.esc(i.title || "")}">${Fomito.icone(i.icone || "nota", "ic--sm")} ${i.texto}</button>`)).join("")}</div>
  </details>`;
document.addEventListener("click", (e) => {
  document.querySelectorAll(".menu-exportar[open]").forEach((d) => { if (!d.contains(e.target) || e.target.closest(".menu-exportar__menu a, .menu-exportar__menu button")) d.removeAttribute("open"); });
});

/** Campo de valor em reais com o "R$" dentro: Fomito.campoMoeda('<input class="input num" …>') */
Fomito.campoMoeda = (input) => `<div class="campo-moeda"><span>R$</span>${input}</div>`;

/* Atalhos para selecionar elementos */
Fomito.$ = (seletor, raiz = document) => raiz.querySelector(seletor);
Fomito.$$ = (seletor, raiz = document) => [...raiz.querySelectorAll(seletor)];

/* Mostra uma mensagem rápida no rodapé da tela */
Fomito.toast = (mensagem, icone = "check") => {
  document.querySelector(".toast")?.remove();
  const el = document.createElement("div");
  /* Design (lote 1): ícone que não existe (ex.: "alerta") vira o aviso ("info"), em laranja */
  if (!Fomito.icones?.[icone]) icone = "info";
  el.className = icone === "info" ? "toast toast--aviso" : "toast"; // aviso/erro em laranja, confirmação em verde
  /* Segurança final (07/12): a mensagem é texto (leva nomes de produto e de cliente); só o ícone é HTML */
  el.innerHTML = Fomito.icone(icone, "ic--sm");
  /* Design (lote 1): todo aviso termina com ponto final (frase completa), mesmo os montados com nomes e valores */
  const texto = String(mensagem ?? "").trim();
  el.append(texto && !/[.!?…:]$/.test(texto) ? `${texto}.` : texto);
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2600);
  /* Tocou em qualquer lugar da tela: o aviso sai na hora (não fica na frente do que a pessoa vai usar) */
  setTimeout(() => document.addEventListener("pointerdown", () => el.remove(), { once: true, capture: true }), 300);
};

/* Texto para busca: sem acento, maiúscula, traço, ponto ou espaço; "cheese" vira "x"
   e "burguer" vira "burger" ("cheeseburger" acha o X-Burguer). Usado em todas as buscas. */
Fomito.paraBusca = (texto) => String(texto || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/cheese|chis/g, "x").replace(/burguer/g, "burger").replace(/[^a-z0-9]/g, "");

/* HTML do logo do restaurante (símbolo + nome), vindo das Configurações */
Fomito.logo = (claro = false) => {
  const marca = Fomito.config.ler().marca;
  return `
  <span class="logo ${claro ? "logo--claro" : ""}">
    ${Fomito.config.simbolo(marca)}
    <span class="logo__nome">${Fomito.esc(marca.nome)}</span>
  </span>`;
};

/* Uma foto da galeria: imagem enviada pelo dono (src) ou ilustração (desenho + cena).
   Produto ainda sem foto: um fundo "papel de parede" com desenhinhos variados, que não
   representa produto nenhum, só mostra que a foto ainda não foi colocada. */
Fomito.fotoProvisoria = () =>
  `<span class="foto-provisoria" aria-label="Foto em breve"><span class="foto-provisoria__texto">Foto em breve</span></span>`;
Fomito.imagemFoto = (foto, categoria) => {
  if (foto?.src) return `<img class="foto__img" src="${Fomito.esc(foto.src)}" alt="${Fomito.esc(foto.legenda || "")}" loading="lazy">`;
  if (foto?.desenho && Fomito.cena) return Fomito.cena(foto.desenho, foto.cena, categoria);
  return Fomito.fotoProvisoria();
};

/* Miniatura do produto: usa a primeira foto da galeria (a capa) */
Fomito.foto = (produto, tamanho = 56) =>
  `<div class="foto" style="width:${tamanho}px;height:${tamanho}px">${Fomito.imagemFoto(produto.fotos?.[0], produto.cat)}</div>`;

/* Soma o total de uma lista de itens [{id, qtd}] */
Fomito.totalItens = (itens) =>
  itens.reduce((soma, item) => soma + Fomito.precoBase(Fomito.produto(item.id), item.tam) * item.qtd, 0);

/* Tab e Shift+Tab ficam dentro da janela aberta (do último campo volta ao primeiro e vice-versa).
   Com uma janela por cima de outra, só a de cima prende o foco. */
Fomito.prenderFoco = (e, raiz) => {
  if (e.key !== "Tab") return;
  const camadas = document.querySelectorAll(".sobreposicao");
  if (camadas.length && !camadas[camadas.length - 1].contains(raiz)) return;
  const focaveis = [...raiz.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
    .filter((el) => el.offsetParent !== null || el === document.activeElement);
  if (!focaveis.length) return;
  const primeiro = focaveis[0];
  const ultimo = focaveis.at(-1);
  if (!raiz.contains(document.activeElement)) { e.preventDefault(); primeiro.focus(); }
  else if (e.shiftKey && document.activeElement === primeiro) { e.preventDefault(); ultimo.focus(); }
  else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primeiro.focus(); }
};

/* ---------- Janelas no estilo do sistema (no lugar de prompt, alert e confirm) ----------
   Fomito.dialogo({ titulo, texto, topo, campos: [{ id, rotulo, valor, tipo, placeholder, obrigatorio, ajuda }],
                    confirmar, cancelar, perigo, aoDigitar(valores, camada), foco }, aoAbrir(camada))
   tipo: "select", "textarea", "moeda" (R$ dentro), "numero" (decimal, sem R$), "inteiro" (teclado numérico) ou texto.
   → Promise com os valores { id: valor } (ou true sem campos), ou null se cancelou. */
Fomito.dialogo = ({ titulo, texto = "", topo = "", campos = [], confirmar = "Confirmar", cancelar = "Cancelar", perigo = false, aoDigitar, foco = true } = {}, aoAbrir) =>
  new Promise((resolver) => {
    const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
    const camada = document.createElement("div");
    camada.className = "sobreposicao sobreposicao--centro dialogo";
    camada.innerHTML = `
      <form class="folha dialogo__folha" novalidate>
        <div class="folha__topo"><h2>${titulo}</h2><button type="button" class="btn-icone" data-cancelar aria-label="Fechar">${Fomito.icone("fechar")}</button></div>
        ${topo}
        ${texto ? `<p class="suave dialogo__texto">${texto}</p>` : ""}
        ${campos.map((c) => `
          <div class="campo">
            <label for="dlg-${c.id}">${c.rotulo}${c.obrigatorio ? ` <span class="obrigatorio">*</span>` : ""}</label>
            ${c.tipo === "select"
              ? `<select id="dlg-${c.id}" class="input" data-campo-dialogo="${c.id}">${(c.opcoes || []).map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(c.valor) ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>`
              : c.tipo === "textarea"
              ? `<textarea id="dlg-${c.id}" class="input" rows="2" data-campo-dialogo="${c.id}" placeholder="${esc(c.placeholder)}" maxlength="${c.max || 200}">${esc(c.valor)}</textarea>`
              : c.tipo === "moeda"
              ? Fomito.campoMoeda(`<input id="dlg-${c.id}" class="input num" data-campo-dialogo="${c.id}" value="${esc(c.valor)}" placeholder="${esc(c.placeholder || "0,00")}" maxlength="${c.max || 120}" inputmode="decimal" autocomplete="off">`)
              : `<input id="dlg-${c.id}" class="input ${c.tipo === "numero" || c.tipo === "inteiro" ? "num" : ""}" data-campo-dialogo="${c.id}" value="${esc(c.valor)}" placeholder="${esc(c.placeholder)}" maxlength="${c.max || 120}" ${c.tipo === "numero" ? `inputmode="decimal"` : c.tipo === "inteiro" ? `inputmode="numeric"` : ""} autocomplete="off">`}
            ${c.ajuda ? `<span class="pequeno fraco">${c.ajuda}</span>` : ""}
          </div>`).join("")}
        <p class="form-erro" hidden></p>
        <div class="dialogo__acoes">
          ${cancelar ? `<button type="button" class="btn btn--contorno" data-cancelar>${cancelar}</button>` : ""}
          <button type="submit" class="btn ${perigo ? "btn--perigo" : "btn--primario"}">${confirmar}</button>
        </div>
      </form>`;
    document.body.appendChild(camada);
    aoAbrir?.(camada); // para quem quer pôr algo a mais na janela (ex.: prévia da mensagem)
    const form = camada.querySelector("form");
    const valores = () => Object.fromEntries(campos.map((c) => [c.id, form.querySelector(`[data-campo-dialogo="${c.id}"]`).value.trim()]));
    const fechar = (resultado) => { document.removeEventListener("keydown", tecla, true); camada.remove(); resolver(resultado); };
    const tecla = (e) => { if (e.key === "Escape") { e.stopPropagation(); fechar(null); } else Fomito.prenderFoco(e, camada); };
    document.addEventListener("keydown", tecla, true);
    camada.addEventListener("click", (e) => { if (e.target === camada || e.target.closest("[data-cancelar]")) fechar(null); });
    form.addEventListener("input", () => { form.querySelector(".form-erro").hidden = true; aoDigitar?.(valores(), camada); });
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const v = valores();
      const faltando = campos.find((c) => c.obrigatorio && !v[c.id]);
      const erro = faltando ? `Preencha: ${faltando.rotulo.toLowerCase()}.` : campos.map((c) => c.validar?.(v[c.id])).find(Boolean);
      if (erro) { const el = form.querySelector(".form-erro"); el.textContent = erro; el.hidden = false; return; }
      fechar(campos.length ? v : true);
    });
    /* foco: false → não abre o teclado do celular sozinho (ex.: personalizar item no garçom) */
    if (foco) (form.querySelector("[data-campo-dialogo]") || form.querySelector("[type=submit]")).focus();
  });

/** Pergunta sim/não. Ex.: if (!(await Fomito.confirmar("Cancelar pedido?", "...", "Cancelar pedido"))) return; */
/* Design (lote 1): desistir de uma janela é sempre "Cancelar"; a ação destrutiva leva o nome dela ("Cancelar pedido", "Excluir") */
Fomito.confirmar = (titulo, texto, botao = "Confirmar", perigo = true) =>
  Fomito.dialogo({ titulo, texto, confirmar: botao, cancelar: "Cancelar", perigo }).then(Boolean);

/* ---------- Funcionamento e localização da loja (Configurações → Loja e entrega) ---------- */
Fomito.DIAS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

/** "18:00" → "18h", "23:30" → "23h30" */
const horaCurta = (h) => {
  const [hh, mm] = String(h || "").split(":");
  return hh ? `${Number(hh)}h${mm && mm !== "00" ? mm : ""}` : "";
};

/** Dias abertos em texto: "Todos os dias", "Qua a Dom" (seguidos, mesmo passando do sábado) ou "Seg, Qua e Sex" */
Fomito.textoDias = (dias) => {
  const lista = [...new Set((dias || []).map(Number))].filter((d) => d >= 0 && d <= 6);
  if (!lista.length) return "";
  if (lista.length === 7) return "Todos os dias";
  /* Procura um começo de onde todos os dias seguem em sequência (ex.: Qua, Qui, Sex, Sáb, Dom) */
  for (const inicio of lista) {
    const seq = lista.map((_, i) => (inicio + i) % 7);
    if (seq.every((d) => lista.includes(d)) && lista.length > 2) return `${Fomito.DIAS[inicio]} a ${Fomito.DIAS[seq.at(-1)]}`;
  }
  const nomes = [1, 2, 3, 4, 5, 6, 0].filter((d) => lista.includes(d)).map((d) => Fomito.DIAS[d]);
  return nomes.length > 1 ? `${nomes.slice(0, -1).join(", ")} e ${nomes.at(-1)}` : nomes[0];
};

/** "Qua a Dom · 18h às 23h30" (usa o texto livre antigo se não houver dias marcados) */
Fomito.textoFuncionamento = (loja) => {
  const dias = Fomito.textoDias(loja.dias);
  const horas = loja.abre && loja.fecha ? `${horaCurta(loja.abre)} às ${horaCurta(loja.fecha)}` : "";
  return [dias, horas].filter(Boolean).join(" · ") || loja.horario || "";
};

/** Link que abre o mapa no ponto exato: o link colado pelo dono ou a busca pelo endereço */
Fomito.linkMapa = (loja) => {
  if (/^https:\/\//i.test(loja.mapa || "")) return loja.mapa;
  return loja.endereco ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(loja.endereco)}` : "";
};

/* Fileiras que deslizam para o lado: marca as bordas que ainda têm conteúdo,
   para o CSS esmaecer e o usuário perceber que dá para arrastar */
(() => {
  const SEL = ".filtros, .abas, .filtros-forma, .categorias, .miniaturas, .destaques__trilho, .tabela-rolagem";
  const marcar = (el) => {
    const max = el.scrollWidth - el.clientWidth;
    el.classList.toggle("rola-x", max > 2);
    el.toggleAttribute("data-mais-esq", max > 2 && el.scrollLeft > 2);
    el.toggleAttribute("data-mais-dir", max > 2 && el.scrollLeft < max - 2);
    /* Na primeira vez que cada fileira aparece cortada, ela dá uma "espiadinha" para o lado
       e volta: mostra que dá para arrastar (uma vez por fileira, por visita) */
    const chave = `${el.closest("[data-secao]")?.dataset.secao || ""}|${el.className.replace(/ rola-x/g, "")}`;
    if (max > 24 && el.scrollLeft === 0 && !espiadas.has(chave) && el.getBoundingClientRect().top < innerHeight) {
      espiadas.add(chave);
      setTimeout(() => {
        el.scrollTo({ left: Math.min(48, max), behavior: "smooth" });
        setTimeout(() => el.scrollTo({ left: 0, behavior: "smooth" }), 520);
      }, 450);
    }
  };
  const espiadas = new Set();
  let pendente = false;
  const todas = () => {
    if (pendente) return;
    pendente = true;
    requestAnimationFrame(() => { pendente = false; document.querySelectorAll(SEL).forEach(marcar); });
  };
  document.addEventListener("scroll", (e) => { if (e.target.matches?.(SEL)) marcar(e.target); else if (e.target === document) todas(); }, true);
  window.addEventListener("resize", todas);
  const iniciar = () => { todas(); new MutationObserver(todas).observe(document.body, { childList: true, subtree: true }); };
  if (document.body) iniciar(); else document.addEventListener("DOMContentLoaded", iniciar);
})();

/* Fileiras que deslizam para o lado, no COMPUTADOR (só mouse): sem isto não dava para ver
   as categorias escondidas à direita (pedido do Miguel, 01/12).
     • roda do mouse em cima da fileira → rola para o lado (no fim dela, volta a rolar a página);
     • clicar e arrastar → rola para o lado (o clique do arrasto não aperta o botão embaixo);
     • a barrinha de rolagem fica à vista (base.css, "Computador com mouse"). */
(() => {
  const SEL = ".filtros, .abas, .filtros-forma, .categorias, .miniaturas, .destaques__trilho";
  const fileira = (alvo) => {
    const el = alvo?.closest?.(SEL);
    return el && el.scrollWidth - el.clientWidth > 2 ? el : null;
  };

  document.addEventListener("wheel", (e) => {
    if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; // zoom, ou touchpad já rolando para o lado
    const el = fileira(e.target);
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    const passo = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY; // roda "por linhas" (Firefox)
    if ((passo < 0 && el.scrollLeft <= 0) || (passo > 0 && el.scrollLeft >= max - 1)) return;
    e.preventDefault();
    el.scrollLeft += passo;
  }, { passive: false });

  let arrasto = null; // { el, x, inicio, moveu }
  document.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    const el = fileira(e.target);
    if (el) arrasto = { el, x: e.clientX, inicio: el.scrollLeft, moveu: false };
  });
  document.addEventListener("pointermove", (e) => {
    if (!arrasto) return;
    const dx = e.clientX - arrasto.x;
    if (!arrasto.moveu && Math.abs(dx) < 6) return;
    if (!arrasto.moveu) { arrasto.moveu = true; arrasto.el.classList.add("arrastando"); }
    arrasto.el.scrollLeft = arrasto.inicio - dx;
  });
  const soltar = () => {
    if (!arrasto) return;
    const { el, moveu } = arrasto;
    arrasto = null;
    el.classList.remove("arrastando");
    if (!moveu) return;
    /* Arrastou: o clique que vem em seguida não vale (não troca de categoria sem querer) */
    const engolir = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
    document.addEventListener("click", engolir, { capture: true, once: true });
    setTimeout(() => document.removeEventListener("click", engolir, { capture: true }), 0);
  };
  document.addEventListener("pointerup", soltar);
  document.addEventListener("pointercancel", soltar);
  /* Não deixa o navegador "arrastar" o texto ou a imagem do botão no lugar de rolar */
  document.addEventListener("dragstart", (e) => { if (fileira(e.target)) e.preventDefault(); });
})();

/* ---------- Máscaras: telefone e CPF em todos os campos ----------
   Telefone: (00) 00000-0000 (ou (00) 0000-0000 no fixo), no máximo 11 números.
   CPF: 000.000.000-00, no máximo 11 números. O sistema guarda só os números.
   Vale para qualquer campo com inputmode="tel"/type="tel" ou data-mascara="telefone"|"cpf". */
(() => {
  const so = (v) => String(v || "").replace(/\D/g, "").slice(0, 11);
  Fomito.mascaraTelefone = (v) => {
    const d = so(v);
    if (!d) return "";
    if (d.length <= 2) return `(${d}`;
    if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
    if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
    return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  };
  Fomito.mascaraCpf = (v) => {
    const d = so(v);
    return [d.slice(0, 3), d.slice(3, 6), d.slice(6, 9)].filter(Boolean).join(".") + (d.length > 9 ? `-${d.slice(9)}` : "");
  };
  const TEL = 'input[inputmode="tel"], input[type="tel"], input[data-mascara="telefone"]';
  const CPF = 'input[data-mascara="cpf"]';
  const aplicar = (el) => {
    const mascara = el.matches(CPF) ? Fomito.mascaraCpf : el.matches(TEL) ? Fomito.mascaraTelefone : null;
    if (!mascara) return;
    el.maxLength = el.matches(CPF) ? 14 : 15;
    const novo = mascara(el.value);
    if (novo !== el.value) el.value = novo;
  };
  /* Na fase de captura: as telas já leem o valor formatado */
  document.addEventListener("input", (e) => { if (e.target.matches?.(`${TEL}, ${CPF}`)) aplicar(e.target); }, true);
  document.addEventListener("focusin", (e) => { if (e.target.matches?.(`${TEL}, ${CPF}`)) aplicar(e.target); });
})();

/* Documento do convênio: CPF (000.000.000-00) ou CNPJ (00.000.000/0000-00), pela quantidade de números */
(() => {
  Fomito.mascaraDocumento = (v) => {
    const d = String(v || "").replace(/\D/g, "").slice(0, 14);
    if (d.length <= 11) return Fomito.mascaraCpf(d);
    return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}${d.length > 12 ? `-${d.slice(12)}` : ""}`;
  };
  const DOC = 'input[data-mascara="documento"]';
  const aplicar = (el) => {
    el.maxLength = 18;
    const novo = Fomito.mascaraDocumento(el.value);
    if (novo !== el.value) el.value = novo;
  };
  document.addEventListener("input", (e) => { if (e.target.matches?.(DOC)) aplicar(e.target); }, true);
  document.addEventListener("focusin", (e) => { if (e.target.matches?.(DOC)) aplicar(e.target); });
})();

/* ---------- O que o cliente mudou em cada item: adicionais, ingredientes tirados e observação ----------
   Aceita o item do pedido ([id, qtd, extras, obs, preço, nome, sem]) ou o da mesa ({ id, extras, obs, sem }).
   O servidor junta o que foi tirado no começo da observação ("SEM cebola, SEM tomate · bem passada"),
   porque a observação já aparece em todo lugar. Aqui separa de novo, para cada coisa ter o seu destaque. */
Fomito.ajustesDoItem = (item) => {
  const [id, , extras = [], obsBruta = "", , , semGuardado] = Array.isArray(item)
    ? item : [item.id, item.qtd, item.extras, item.obs, null, null, item.sem];
  const adicionais = Fomito.adicionaisEscolhidos(Fomito.produto(id), extras); // com a quantidade de cada ("2x Ovo")
  let partes = String(obsBruta || "").split(" · ");
  let sem = [];
  const primeira = partes[0].split(", ");
  if (partes[0] && primeira.every((x) => /^SEM /.test(x))) { sem = primeira.map((x) => x.slice(4)); partes = partes.slice(1); }
  if (Array.isArray(semGuardado) && semGuardado.length) sem = semGuardado.map((x) => String(x).toLowerCase());
  /* Escolha incluída no preço (ex.: o espeto da jantinha): o servidor grava "INCLUSO Espeto de Frango" logo depois do SEM */
  let incluso = "";
  if (/^INCLUSO /.test(partes[0] || "")) { incluso = partes[0].slice(8); partes = partes.slice(1); }
  /* Linha ainda não enviada (Lançar pedido, garçom): só tem o código do produto escolhido */
  if (!incluso && !Array.isArray(item) && item.escolha) incluso = Fomito.produto(Number(item.escolha))?.nome || "";
  return { adicionais, sem, incluso, obs: partes.join(" · ").trim() };
};

/**
 * Adicionais, ingredientes removidos e observação do cliente de um item, no mesmo desenho no painel
 * e no garçom. Os títulos "Adicionais" e "Remover" são etiquetas pequenas (verde e vermelha, ajuste
 * item 15 do Miguel) para a cozinha bater o olho; os itens embaixo continuam em texto, um por linha.
 *   [Adicionais]     [Remover]       Observação:
 *   + Ovo            − Tomate        Cortar o pão no meio
 *   + Bacon          − Alface
 * "completo" (detalhe) mostra o preço de cada adicional.
 */
/* semValores (perfil Cozinha, 07/12): sem o preço dos adicionais */
Fomito.ajustesItemHtml = (item, { completo = false, semValores = false } = {}) => {
  const { adicionais, sem, incluso, obs } = Fomito.ajustesDoItem(item);
  if (!adicionais.length && !sem.length && !incluso && !obs) return "";
  const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const maiuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  /* tipo "mais"/"menos" vira etiqueta colorida; a observação fica só com o título em negrito */
  const bloco = (titulo, linhas, tipo = "") => `<div class="ajuste${tipo ? ` ajuste--${tipo}` : ""}">${tipo
    ? `<span class="ajuste__etiqueta">${titulo}</span>` : `<b>${titulo}:</b>`}${linhas.map((l) => `<div class="ajuste__linha">${l}</div>`).join("")}</div>`;
  return `<div class="ajustes${completo ? " ajustes--completo" : ""}">${[
    incluso ? bloco("Incluso", [`<span class="ajuste__sinal">✓</span> ${esc(incluso)}`], "incluso") : "",
    adicionais.length ? bloco("Adicionais", adicionais.map((a) => `<span class="ajuste__sinal">+</span> ${a.qtd > 1 ? `<b class="ajuste__qtd">${a.qtd}x</b> ` : ""}${esc(a.nome)}${completo && a.preco && !semValores ? ` <span class="ajuste__preco">${Fomito.moeda(a.preco * a.qtd)}</span>` : ""}`), "mais") : "",
    sem.length ? bloco("Remover", sem.map((x) => `<span class="ajuste__sinal">−</span> ${esc(maiuscula(x))}`), "menos") : "",
    obs ? bloco("Observação", [esc(obs)]) : "",
  ].join("")}</div>`;
};

/* ---------- Adicional com quantidade (02/12): "Ovo  + R$ 2,00  [− 2 +]" ----------
   Usado no cardápio do cliente e no Personalizar do painel/garçom. Com 0 aparece só o "+";
   tocar no nome também coloca 1. Quem chama cuida do clique em [data-adicional-passo]. */
Fomito.adicionalQtdHtml = (a, qtd = 0, classe = "adicional") => {
  const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const max = qtd >= Fomito.MAX_POR_ADICIONAL;
  return `
    <div class="${classe} adicional-qtd${qtd ? " adicional-qtd--tem" : ""}" data-adicional="${esc(a.id)}">
      <span class="adicional-qtd__texto">
        <span class="adicional-qtd__nome">${esc(a.nome)}</span>
        <span class="suave num adicional-qtd__preco" data-preco="${a.preco}">${Fomito.precoAdicionalTexto(a.preco, qtd)}</span>
      </span>
      <div class="qtd qtd--sm adicional-qtd__botoes" role="group" aria-label="Quantidade de ${esc(a.nome)}">
        <button type="button" data-adicional-passo="-1" aria-label="Tirar um ${esc(a.nome)}">${Fomito.icone("menos", "ic--sm")}</button>
        <span class="adicional-qtd__n" aria-live="polite">${qtd}</span>
        <button type="button" data-adicional-passo="1" aria-label="Mais um ${esc(a.nome)}" ${max ? "disabled" : ""}>${Fomito.icone("mais", "ic--sm")}</button>
      </div>
    </div>`;
};
/** "+ R$ 4,50" ou, com 2 ou mais, "+ R$ 4,50 cada · R$ 9,00" */
Fomito.precoAdicionalTexto = (preco, qtd) => (qtd > 1 ? `+ ${Fomito.moeda(preco)} cada · ${Fomito.moeda(preco * qtd)}` : `+ ${Fomito.moeda(preco)}`);
/** Atualiza as linhas de adicional já desenhadas (sem redesenhar a tela) */
Fomito.pintarAdicionaisQtd = (raiz, extras) => {
  const q = Fomito.qtdAdicionais(extras);
  raiz.querySelectorAll("[data-adicional]").forEach((linha) => {
    const n = q[linha.dataset.adicional] || 0;
    linha.classList.toggle("adicional-qtd--tem", n > 0);
    linha.querySelector(".adicional-qtd__n").textContent = n;
    const preco = linha.querySelector(".adicional-qtd__preco");
    preco.textContent = Fomito.precoAdicionalTexto(Number(preco.dataset.preco), n);
    linha.querySelector('[data-adicional-passo="1"]').disabled = n >= Fomito.MAX_POR_ADICIONAL;
  });
};
/** Clique numa linha de adicional: devolve a nova lista de extras, ou null se o clique não foi ali */
Fomito.cliqueAdicionalQtd = (e, extras) => {
  const linha = e.target.closest("[data-adicional]");
  if (!linha) return null;
  const id = linha.dataset.adicional;
  const botao = e.target.closest("[data-adicional-passo]");
  if (botao) return Fomito.mudarAdicional(extras, id, Number(botao.dataset.adicionalPasso));
  /* Tocou no nome ou no preço: com 0, coloca 1 (como marcar a caixinha antes) */
  return Fomito.qtdAdicionais(extras)[id] ? null : Fomito.mudarAdicional(extras, id, 1);
};

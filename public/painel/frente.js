/* ==========================================================================
   FOMITO · PAINEL › FRENTE DE CAIXA (Etapa 3, lotes 6 e 7)
   --------------------------------------------------------------------------
   Carregado antes do painel.js (usa moeda, icone, $, toast, dados, usuarioLogado... de lá, só dentro das funções).
     1. Página: topo (caixa do operador, Nova movimentação, Lançar pedido) e abas
     2. Busca no cardápio com sugestões (Nova venda e "Acrescentar item")
     3. Nova venda: itens, cliente, desconto ou acréscimo e "Receber"
     4. Janela de receber (várias formas, falta receber, troco, caixa por forma)
     5. Contas para receber: mesas e retiradas não pagas, reserva "em recebimento", acrescentar e receber
        5b. Receber várias contas juntas, num pagamento só (07/12)
     6. Aviso de conta pedida, saída da página e cliques

   Regras do servidor (src/servicos.js, seção FRENTE DE CAIXA):
     • a venda é um pedido já concluído (POST /frente/vender) com a CHAVE gerada uma vez por venda: se a rede falhar,
       o reenvio usa a mesma chave e o servidor devolve a venda já gravada (nunca cobra duas vezes);
     • item que vai para a cozinha, com escolha incluída ou esgotado não entra (o servidor também recusa);
     • as contas (mesa e retirada) mandam o total que a tela mostrava (esperado): mudou, 409 "A conta mudou";
     • abrir uma conta reserva por 2 minutos (POST /frente/reservar), renovada a cada 60 s e liberada ao sair;
     • com a conta reservada, "Acrescentar item" (só sem cozinha): na mesa, rodada já servida; na retirada não paga (07/12),
       o item entra no pedido (POST /frente/pedidos/:num/acrescentar, com a chave de envio) e pode ser tirado com motivo.
   ========================================================================== */

/* Etapa 5 · lote 8: nomes e ícones das formas pelo cadastro (as listas fixas saíram) */
const FR_FORMAS = Fomito.NOMES_FORMAS;
const FR_ICONES = new Proxy({}, { get: (_, k) => (typeof k === "string" ? Fomito.iconeForma(k) : undefined) });
const FR_RENOVAR_MS = 40 * 1000; // a reserva vale 2 minutos no servidor
const FR_TEMPO_MS = 25 * 1000; // envio sem resposta nesse tempo: tratado como "sem resposta" (AbortController no api.js)
const FR_MAX_A_MAIS = 200; // igual ao servidor (regras.MAX_A_MAIS)
const frArred = (n) => Math.round(n * 100) / 100;
const frEsc = (t) => Fomito.esc(t);
const frCampo = (n) => n.toFixed(2).replace(".", ",");

const frAjusteNovo = () => ({ tipo: "desconto", modo: "valor", valor: "", motivo: "" });
const frVendaNova = () => ({ linhas: [], cliente: null, ajuste: frAjusteNovo(), chave: null, pendente: null, pendenteImprimir: true });

const frente = {
  aba: "venda",
  venda: frVendaNova(),
  /* Conta aberta em "Contas para receber": { tipo: "mesa" | "pedido", id, estado: "reservando" | "minha" | "outro" | "erro", por, msg } */
  conta: null,
  contaAjuste: frAjusteNovo(),
  renovar: null,
  assinaturaLista: "",
  assinaturaDetalhe: "",
  assinaturaVenda: "",
  /* Conta que esta tela acabou de receber: some da lista sem o aviso "fechada em outro aparelho" */
  recebida: null,
  /* Receber várias contas juntas (07/12): { marcadas: ["pedido:12", "mesa:3"], reservadas: [...], renovar } ou null */
  juntas: null,
};

/* Chave da venda (letras, números e traço, 8 a 80): crypto.randomUUID só existe em https/localhost */
function frChave() {
  if (crypto.randomUUID) { try { return crypto.randomUUID(); } catch { /* endereço sem https */ } }
  const b = crypto.getRandomValues(new Uint8Array(16));
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}

/* Reserva, renovação e liberação da conta pelo Fomito.api (Lote 3): mesmo prazo, mesma conferência de "sem internet" e as
   mesmas marcas de erro (naoEnviado, semResposta, status, respondeu) do resto do sistema. semTravar: a renovação de 40 s
   não deixa a página "ocupada". manter (saída da página, pagehide): keepalive e sem prazo; o api.js chama o fetch na hora,
   ainda dentro do pagehide (/frente/liberar não é rota crítica: não há conferência antes). Só sem internet no aparelho
   o envio espera a conferência do servidor e pode não sair: aí a reserva vence sozinha no servidor (2 minutos). */
const frPost = (url, corpo, { manter = false } = {}) =>
  Fomito.api("POST", url, corpo || {}, { semTravar: true, ...(manter ? { manter: true } : { prazo: FR_TEMPO_MS }) });

/* ---------- 1. PÁGINA ---------- */
const frSecao = () => $('[data-secao="frente"].secao');
const frVisivel = () => !!frSecao() && !frSecao().hidden;
const frEu = () => Fomito.estado.sessao?.usuario || usuarioLogado.usuario;

/* "às 07:30" (hoje) ou "em 04/12 às 22:10" */
function frQuando(ms) {
  const d = new Date(ms);
  const h = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? `às ${h}` : `em ${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} às ${h}`;
}
/* "há 5 min", "há 2 h" */
function frHa(ms) {
  const min = Math.max(0, Math.round((Date.now() - ms) / 60000));
  return min < 60 ? `há ${min} min` : `há ${Math.floor(min / 60)} h`;
}

/* O caixa do operador: o que recebe dinheiro e é dele (regra de caixas-receber), com quem abriu e quando */
function frLinhaCaixa() {
  const CR = Fomito.caixasReceber;
  const k = CR.padrao(CR.agora(), "dinheiro", usuarioLogado.nome) || CR.agora()[0];
  if (!k) return `<span class="suave">Nenhum caixa aberto para receber. <button type="button" class="link" data-ir-secao="caixa">Abrir um caixa em Caixas</button></span>`;
  const s = (Fomito.caixa.estado().novo?.caixas || []).find((x) => x.id === k.id)?.sessao;
  return `<span class="suave">Caixa <b class="frente-topo__caixa">${frEsc(k.nome)}</b>${s ? ` · aberto${s.abertaPor ? ` por ${frEsc(s.abertaPor)}` : ""} ${frQuando(s.abertaEm)}` : k.abreEFecha ? "" : " · sempre aberto"}</span>`;
}

function renderFrente() {
  const secao = frSecao();
  const n = frContas().length;
  secao.innerHTML = `
    <div class="frente-topo">
      <div id="frCaixa">${frLinhaCaixa()}</div>
      <div class="frente-topo__acoes">
        <button type="button" class="btn btn--contorno btn--sm" data-fr-movimentacao>${icone("movimentos", "ic--sm")} Nova movimentação</button>
        <button type="button" class="btn btn--contorno btn--sm" data-fr-lancar>${icone("pedidos", "ic--sm")} Lançar pedido</button>
      </div>
    </div>
    <nav class="abas" role="tablist">
      <button type="button" class="aba ${frente.aba === "venda" ? "ativo" : ""}" role="tab" aria-selected="${frente.aba === "venda"}" data-fr-aba="venda">${icone("sacola", "ic--sm")}Nova venda</button>
      <button type="button" class="aba ${frente.aba === "contas" ? "ativo" : ""}" role="tab" aria-selected="${frente.aba === "contas"}" data-fr-aba="contas">${icone("conta", "ic--sm")}Contas para receber <b class="frente-contador" id="frContador" ${n ? "" : "hidden"}>${n}</b></button>
    </nav>
    <div id="frCorpo">${frente.aba === "venda" ? frCorpoVenda() : frCorpoContas()}</div>`;
  if (frente.aba === "venda") frente.assinaturaVenda = frAssinaturaVenda();
  else { frente.assinaturaLista = frAssinaturaLista(); frente.assinaturaDetalhe = frAssinaturaDetalhe(); }
}

function frTrocarAba(aba) {
  if (frente.aba === aba) return;
  if (aba !== "contas") { frSoltarConta(); frSairJuntas(); }
  frente.aba = aba;
  renderFrente();
  if (aba === "venda") $("#frBuscaVenda")?.focus();
}

/* ---------- 2. BUSCA NO CARDÁPIO (mesma lógica de selecao.js: palavras, sem acento) ----------
   Uma linha por tamanho. Itens que vão para a cozinha, com escolha incluída ou esgotados aparecem desativados, com o motivo. */
function frOpcoesCardapio() {
  const cats = Object.fromEntries((dados.categorias || []).map((c) => [c.id, c.nome]));
  return (dados.produtos || []).filter(Fomito.vendeSozinho).flatMap((p) => {
    const motivo = p.esgotado ? "Esgotado"
      : p.cozinha !== false ? "Lance pelo pedido para ir à cozinha"
      : p.escolha?.cat ? "Tem item incluso para escolher. Lance pelo pedido" : ""; // como o servidor: a escolha existe mesmo com as opções esgotadas
    const tams = Fomito.todosTamanhosDo(p); // o tamanho em falta (23/12) aparece desativado, como o produto esgotado
    /* Promoção (07/12): o preço que vale agora (o promocional, quando tem); "promo" na busca acha os itens em promoção */
    const lista = tams.length ? tams.map((t) => ({ tam: t.id, nome: Fomito.nomeComTamanho(p, t.id), emFalta: t.esgotado, preco: Fomito.precoDoTamanho(p, t), promo: Fomito.promocao?.precoPromo(p, t) != null })) : [{ tam: null, nome: p.nome, preco: Fomito.precoBase(p, null), promo: Fomito.emPromocao(p) }];
    return lista.map(({ emFalta, ...o }) => ({ ...o, id: p.id, cat: cats[p.cat] || "", motivo: motivo || (emFalta ? "Esgotado" : ""), chave: Fomito.paraBusca(`${o.nome} ${cats[p.cat] || ""}${o.promo ? " promocao promocoes" : ""}`) }));
  });
}
/** Motivo de um item não poder ser vendido direto agora (o cardápio pode mudar com a venda aberta) */
function frMotivoItem(id, tam = null) {
  const p = dados.produtos.find((x) => x.id === Number(id));
  if (!p) return "Item fora do cardápio";
  if (p.esgotado || Fomito.tamanhoDo(p, tam)?.esgotado) return "Esgotado";
  if (p.cozinha !== false) return "Lance pelo pedido para ir à cozinha";
  if (p.escolha?.cat) return "Tem item incluso para escolher. Lance pelo pedido";
  return "";
}
function frBuscarCardapio(texto) {
  const palavras = String(texto || "").split(/\s+/).map(Fomito.paraBusca).filter(Boolean);
  if (!palavras.length) return [];
  const achados = frOpcoesCardapio().filter((o) => palavras.every((p) => o.chave.includes(p)));
  const pode = achados.filter((o) => !o.motivo);
  return [...pode.filter((o) => o.promo), ...pode.filter((o) => !o.promo), ...achados.filter((o) => o.motivo)].slice(0, 8).map((o) => ({ // promoção primeiro (07/12)
    ...o,
    desligada: !!o.motivo,
    html: `<span class="frente-sug__nome"><b>${frEsc(o.nome)}</b>${o.cat ? ` <span class="fraco pequeno">· ${frEsc(o.cat)}</span>` : ""}${o.promo ? `<span class="tag tag--laranja tag-promocao">Promoção</span>` : ""}${o.motivo ? `<span class="frente-sug__motivo">${frEsc(o.motivo)}</span>` : ""}</span><span class="num">${moeda(o.preco)}</span>`,
  }));
}

/* Cliente: pelo nome (palavras) ou pelo celular (4 números ou mais). Celular completo sem cadastro também serve. */
function frBuscarClientes(texto) {
  const t = String(texto || "").trim();
  if (!t) return [];
  const digitos = t.replace(/\D/g, "");
  const porCelular = digitos.length >= 4 && !/[a-zà-ú]/i.test(t);
  const palavras = t.split(/\s+/).map(Fomito.paraBusca).filter(Boolean);
  const lista = Fomito.clientes.lista().filter((c) => (porCelular ? String(c.telefone).includes(digitos) : palavras.every((p) => Fomito.paraBusca(c.nome).includes(p)))).slice(0, 6);
  const op = lista.map((c) => ({
    cliente: { telefone: c.telefone, nome: c.nome, convenio: c.convenio?.ativo ? c.convenio : null },
    html: `<span class="frente-sug__nome"><b>${frEsc(c.nome)}</b> <span class="fraco pequeno">· ${Fomito.clientes.formatarTelefone(c.telefone)}</span></span>${c.convenio?.ativo ? `<span class="tag tag--roxo">Convênio${c.convenio.empresa ? ` ${frEsc(c.convenio.empresa)}` : ""}</span>` : ""}`,
  }));
  if (porCelular && (digitos.length === 10 || digitos.length === 11) && !lista.some((c) => c.telefone === digitos)) {
    op.push({ cliente: { telefone: digitos, nome: "", convenio: null, semCadastro: true }, html: `<span class="frente-sug__nome">Usar o celular <b>${Fomito.clientes.formatarTelefone(digitos)}</b> <span class="fraco pequeno">· sem cadastro</span></span>` });
  }
  return op;
}

/* Cada campo de busca: venda (Nova venda), conta ("Acrescentar item") e cliente */
const FR_BUSCAS = {
  venda: { buscar: frBuscarCardapio, escolher: (o) => frAdicionarNaVenda(o), vazio: "Nenhum item encontrado." },
  conta: { buscar: frBuscarCardapio, escolher: (o) => frAcrescentar(o), vazio: "Nenhum item encontrado." },
  cliente: { buscar: frBuscarClientes, escolher: (o) => frEscolherCliente(o.cliente), vazio: "Nenhum cliente encontrado. Para usar um celular sem cadastro, digite o número completo com DDD." },
};
const frBuscaEstado = {}; // { [tipo]: { resultados, ativo } }

function frCampoBusca(tipo, { id, rotulo, placeholder, grande = false }) {
  return `
    <div class="frente-busca" data-fr-busca-caixa="${tipo}">
      ${rotulo ? `<label class="rotulo-campo" for="${id}">${rotulo}</label>` : ""}
      <input id="${id}" class="input frente-busca__campo ${grande ? "frente-busca__campo--grande" : ""}" data-fr-busca="${tipo}" placeholder="${placeholder}" ${rotulo ? "" : `aria-label="${placeholder}"`}
        autocomplete="off" spellcheck="false" role="combobox" aria-expanded="false" aria-autocomplete="list" aria-controls="${id}Lista">
      <ul class="frente-sugestoes" id="${id}Lista" role="listbox" hidden></ul>
    </div>`;
}
/* Próximo item que pode ser escolhido (os desativados ficam de fora das setas) */
function frProximo(lista, de, passo) {
  for (let i = de + passo; i >= 0 && i < lista.length; i += passo) if (!lista[i].desligada) return i;
  return de;
}
function frPintarSugestoes(campo) {
  const tipo = campo.dataset.frBusca;
  const ul = campo.parentElement.querySelector(".frente-sugestoes");
  const st = frBuscaEstado[tipo] ||= { resultados: [], ativo: -1 };
  const texto = campo.value.trim();
  if (!texto) { ul.hidden = true; campo.setAttribute("aria-expanded", "false"); campo.removeAttribute("aria-activedescendant"); return; }
  ul.innerHTML = st.resultados.length
    ? st.resultados.map((o, i) => `<li class="frente-sug ${i === st.ativo ? "ativa" : ""} ${o.desligada ? "frente-sug--desligada" : ""}" role="option" id="${ul.id}-${i}" data-fr-sug="${i}" aria-selected="${i === st.ativo}" ${o.desligada ? 'aria-disabled="true"' : ""}>${o.html}</li>`).join("")
    : `<li class="frente-sug frente-sug--vazio" role="option" aria-disabled="true">${FR_BUSCAS[tipo].vazio}</li>`;
  ul.hidden = false;
  campo.setAttribute("aria-expanded", "true");
  if (st.ativo >= 0) { campo.setAttribute("aria-activedescendant", `${ul.id}-${st.ativo}`); ul.querySelector(".ativa")?.scrollIntoView({ block: "nearest" }); }
  else campo.removeAttribute("aria-activedescendant");
}
function frDigitouBusca(campo) {
  const tipo = campo.dataset.frBusca;
  const resultados = FR_BUSCAS[tipo].buscar(campo.value);
  frBuscaEstado[tipo] = { resultados, ativo: frProximo(resultados, -1, 1) };
  if (frBuscaEstado[tipo].ativo === -1 && resultados[0] && !resultados[0].desligada) frBuscaEstado[tipo].ativo = 0;
  frPintarSugestoes(campo);
}
function frEscolherSugestao(campo, i) {
  const tipo = campo.dataset.frBusca;
  const o = frBuscaEstado[tipo]?.resultados[i];
  if (!o) return;
  if (o.desligada) return toast(`${o.nome}: ${o.motivo}.`, "info");
  campo.value = "";
  frBuscaEstado[tipo] = { resultados: [], ativo: -1 };
  frPintarSugestoes(campo);
  FR_BUSCAS[tipo].escolher(o);
}
function frTeclaBusca(e, campo) {
  const tipo = campo.dataset.frBusca;
  const st = frBuscaEstado[tipo];
  const aberta = campo.getAttribute("aria-expanded") === "true";
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    if (!st?.resultados.length) return;
    e.preventDefault();
    if (!aberta) return frPintarSugestoes(campo);
    st.ativo = st.ativo < 0 ? frProximo(st.resultados, -1, 1) : frProximo(st.resultados, st.ativo, e.key === "ArrowDown" ? 1 : -1);
    return frPintarSugestoes(campo);
  }
  if (e.key === "Enter") {
    e.preventDefault();
    if (!aberta || !st?.resultados.length) return;
    if (st.ativo >= 0) return frEscolherSugestao(campo, st.ativo);
    const so = st.resultados[0];
    if (so?.desligada) toast(`${so.nome}: ${so.motivo}.`, "info");
    return;
  }
  if (e.key === "Escape" && (aberta || campo.value)) {
    e.preventDefault();
    e.stopPropagation();
    campo.value = "";
    frBuscaEstado[tipo] = { resultados: [], ativo: -1 };
    frPintarSugestoes(campo);
  }
}

/* ---------- 3. NOVA VENDA ---------- */
const frPrecoLinha = (l) => Fomito.precoBase(Fomito.produto(l.id), l.tam);
const frSubtotalVenda = () => frArred(frente.venda.linhas.reduce((s, l) => s + frPrecoLinha(l) * l.qtd, 0));
const frQtdItens = () => frente.venda.linhas.reduce((s, l) => s + l.qtd, 0);

function frCorpoVenda() {
  return `
    <div class="frente-corpo">
      <section class="frente-coluna">
        ${frCampoBusca("venda", { id: "frBuscaVenda", rotulo: "Adicionar item do cardápio", placeholder: "Buscar pelo nome do item", grande: true })}
        <div class="card frente-lista" id="frListaVenda">${frListaVenda()}</div>
      </section>
      <aside class="card frente-resumo" data-fr-ctx="venda" aria-label="Resumo da venda">
        <div class="entre"><h2 class="frente-resumo__titulo">Resumo da venda</h2><button type="button" class="link frente-link" data-fr-limpar>Limpar</button></div>
        <div id="frClienteVenda">${frBlocoCliente()}</div>
        ${frBlocoAjuste("venda")}
        <div id="frTotaisVenda">${frTotais("venda")}</div>
      </aside>
    </div>`;
}

function frListaVenda() {
  const v = frente.venda;
  if (!v.linhas.length) return Fomito.vazio("Busque pelo nome do item para adicionar.", { icone: "sacola", titulo: "Nenhum item na venda" });
  return `
    <div class="tabela-rolagem">
      <table class="tabela frente-tabela">
        <thead><tr><th>Item</th><th>Quantidade</th><th class="dir">Unitário</th><th class="dir">Total</th><th aria-label="Remover"></th></tr></thead>
        <tbody>${v.linhas.map((l, i) => {
          const p = Fomito.produto(l.id);
          const nome = Fomito.nomeComTamanho(p, l.tam) || l.nome;
          const motivo = frMotivoItem(l.id, l.tam);
          const preco = frPrecoLinha(l);
          return `
          <tr>
            <td><span class="forte">${frEsc(nome)}</span>${motivo ? `<span class="frente-sug__motivo">${frEsc(motivo)}. Remova o item para continuar.</span>` : ""}</td>
            <td><div class="qtd qtd--sm" role="group" aria-label="Quantidade de ${frEsc(nome)}">
              <button type="button" data-fr-qtd="${i}" data-passo="-1" aria-label="Diminuir ${frEsc(nome)}" ${l.qtd <= 1 ? "disabled" : ""}>${icone("menos", "ic--sm")}</button>
              <span aria-live="polite">${l.qtd}</span>
              <button type="button" data-fr-qtd="${i}" data-passo="1" aria-label="Aumentar ${frEsc(nome)}" ${l.qtd >= 99 ? "disabled" : ""}>${icone("mais", "ic--sm")}</button>
            </div></td>
            <td class="dir num suave">${moeda(preco)}</td>
            <td class="dir num forte">${moeda(preco * l.qtd)}</td>
            <td class="dir"><button type="button" class="btn-icone btn-icone--sm" data-fr-remover="${i}" aria-label="Remover ${frEsc(nome)}" title="Remover">${icone("fechar", "ic--sm")}</button></td>
          </tr>`;
        }).join("")}</tbody>
      </table>
    </div>`;
}

/* A lista e o total mudam juntos; os campos (busca, cliente, desconto) ficam como estão, com o cursor no lugar */
function frPintarVenda() {
  if (frente.aba !== "venda" || !frVisivel()) return;
  const lista = $("#frListaVenda");
  if (lista) lista.innerHTML = frListaVenda();
  frPintarTotais("venda");
  frente.assinaturaVenda = frAssinaturaVenda();
}
const frAssinaturaVenda = () => JSON.stringify(frente.venda.linhas.map((l) => [l.id, l.tam, l.qtd, frPrecoLinha(l), frMotivoItem(l.id, l.tam)]));

function frAdicionarNaVenda(o) {
  if (frVendaTravada()) return;
  const v = frente.venda;
  const igual = v.linhas.find((l) => l.id === o.id && (l.tam || null) === (o.tam || null));
  if (igual) igual.qtd = Math.min(99, igual.qtd + 1);
  else v.linhas.push({ id: o.id, tam: o.tam || null, qtd: 1, nome: o.nome });
  frPintarVenda();
}

/* Cliente opcional: em branco, "Consumidor final" (o servidor completa) */
function frBlocoCliente() {
  const c = frente.venda.cliente;
  if (!c) {
    return `
      ${frCampoBusca("cliente", { id: "frBuscaCliente", rotulo: `<span title="Em branco, a venda sai como Consumidor final.">Cliente <span class="fraco">(opcional)</span></span>`, placeholder: "Buscar por nome ou celular" })}`;
  }
  /* Celular sem cadastro: o nome é digitado aqui (fica só na venda; ao concluir, a tela pergunta se quer cadastrar) */
  if (c.semCadastro) {
    return `
      <div class="frente-cliente frente-cliente--novo">
        <div class="pilha gap-6 min-0 flex-1">
          <span class="entre"><span class="pequeno fraco">Cliente sem cadastro · <span class="num">${Fomito.clientes.formatarTelefone(c.telefone)}</span></span><button type="button" class="link frente-link" data-fr-cliente-trocar>Trocar</button></span>
          <input class="input" id="frClienteNome" data-fr-cliente-nome maxlength="80" placeholder="Nome do cliente (opcional)" value="${frEsc(c.nome)}" autocomplete="off" aria-label="Nome do cliente">
        </div>
      </div>`;
  }
  return `
    <div class="frente-cliente">
      <div class="pilha gap-2 min-0">
        <span class="pequeno fraco">Cliente</span>
        <span class="forte corta">${frEsc(c.nome || "Cliente sem cadastro")}</span>
        <span class="pequeno suave num">${Fomito.clientes.formatarTelefone(c.telefone)}</span>
        ${c.convenio ? `<span class="tag tag--roxo frente-cliente__conv">Convênio${c.convenio.empresa ? ` ${frEsc(c.convenio.empresa)}` : ""}</span>` : ""}
      </div>
      <button type="button" class="btn btn--contorno btn--sm" data-fr-cliente-trocar>Trocar</button>
    </div>`;
}
function frEscolherCliente(c) {
  if (frVendaTravada()) return;
  frente.venda.cliente = c;
  $("#frClienteVenda").innerHTML = frBlocoCliente();
  frPintarTotais("venda");
  if (c.semCadastro) $("#frClienteNome")?.focus();
}

/* Venda que ficou sem resposta do servidor (pode ter sido gravada): até confirmar, o conteúdo não muda e o reenvio
   leva EXATAMENTE o mesmo corpo, com a mesma chave (o servidor devolve a venda, se ela já existir). */
function frVendaTravada() {
  if (!frente.venda.pendente) return false;
  toast("A última tentativa de receber ficou sem resposta do servidor. Use Confirmar a venda antes de alterá-la.", "info");
  return true;
}

/* ---------- Desconto ou acréscimo (só com Fomito.ajusteValor.permitido(): o administrador ou quem tem "Dar desconto ou
   acréscimo", com o desconto até o limite em % da pessoa, que aparece embaixo do total) ----------
   R$ ou %, com motivo. Vai para o servidor como { cobrado, motivo } (o servidor confere de novo: regras.conferirAjuste). */
const frAjusteDe = (ctx) => (ctx === "venda" ? frente.venda.ajuste : frente.contaAjuste);
function frCalcAjuste(a, total) {
  const n = Fomito.valor(a.valor);
  if (!String(a.valor).trim() || !(n > 0)) return { ativo: false, dif: 0, cobrado: total, erro: null };
  const v = a.modo === "percentual" ? frArred((total * n) / 100) : frArred(n);
  const nome = a.tipo === "desconto" ? "desconto" : "acréscimo";
  let erro = null;
  if (a.modo === "percentual" && !(n < 100)) erro = "Informe uma porcentagem maior que 0 e menor que 100.";
  else if (!(v > 0)) erro = `Informe o valor do ${nome}.`;
  else if (a.tipo === "desconto" && v >= total) erro = `O desconto deve ser menor que o valor da conta (${moeda(total)}).`;
  else if (a.tipo === "acrescimo" && v > FR_MAX_A_MAIS) erro = `O acréscimo não pode passar de ${moeda(FR_MAX_A_MAIS)}.`;
  else if (a.motivo.trim().length < 3) erro = `Informe o motivo do ${nome}.`;
  else if (a.tipo === "desconto") erro = Fomito.ajusteValor.passaDoLimite(total, v); // o limite da pessoa (Etapa 4)
  const dif = a.tipo === "desconto" ? -v : v;
  return { ativo: true, dif, cobrado: frArred(total + dif), erro };
}

function frBlocoAjuste(ctx) {
  if (!Fomito.ajusteValor.permitido()) return "";
  const a = frAjusteDe(ctx);
  const seg = (campo, valor, texto) => `<button type="button" class="filtro ${a[campo] === valor ? "ativo" : ""}" data-fr-ajuste-${campo}="${valor}" aria-pressed="${a[campo] === valor}">${texto}</button>`;
  return `
    <div class="frente-ajuste" data-fr-ajuste>
      <div class="entre"><span class="rotulo-campo">Desconto ou acréscimo</span><button type="button" class="link frente-link" data-fr-ajuste-limpar ${a.valor || a.motivo ? "" : "hidden"}>Remover</button></div>
      <div class="frente-ajuste__linha">
        <div class="filtros">${seg("tipo", "desconto", "Desconto")}${seg("tipo", "acrescimo", "Acréscimo")}</div>
        <div class="filtros">${seg("modo", "valor", "R$")}${seg("modo", "percentual", "%")}</div>
        <input class="input num frente-ajuste__valor" data-fr-ajuste-valor inputmode="decimal" placeholder="${a.modo === "percentual" ? "0 %" : "0,00"}" value="${frEsc(a.valor)}" aria-label="Valor do ${a.tipo === "desconto" ? "desconto" : "acréscimo"}${a.modo === "percentual" ? " em porcentagem" : " em reais"}">
      </div>
      <input class="input" data-fr-ajuste-motivo maxlength="200" placeholder="Motivo (obrigatório)" value="${frEsc(a.motivo)}" aria-label="Motivo do desconto ou acréscimo">
    </div>`;
}

/* Total, ajuste e o botão "Receber": a única parte do resumo que se redesenha enquanto a pessoa digita */
function frBaseDe(ctx) {
  if (ctx === "venda") return frSubtotalVenda();
  const alvo = frAlvoConta();
  return alvo ? alvo.total : 0;
}
function frTotais(ctx) {
  const base = frBaseDe(ctx);
  const permitido = Fomito.ajusteValor.permitido() && (ctx === "venda" || !frAlvoConta()?.ajusteFixo);
  const aj = permitido ? frCalcAjuste(frAjusteDe(ctx), base) : { ativo: false, dif: 0, cobrado: base, erro: null };
  const venda = ctx === "venda";
  const alvo = venda ? null : frAlvoConta();
  const vazio = venda ? !frente.venda.linhas.length : !alvo;
  const bloqueado = venda ? frente.venda.linhas.some((l) => frMotivoItem(l.id, l.tam)) : frente.conta?.estado !== "minha";
  /* Lote 9c (revisão): conta da mesa com o serviço ligado → consumo e serviço em linhas à parte; com a conta reservada,
     dá para retirar ou incluir o serviço antes de receber (o mesmo botão do painel, Mesas) */
  const sv = alvo?.tipo === "mesa" ? Fomito.comandas.servico(alvo.c) : null;
  const linhas = [
    ...(sv ? [
      `<div class="entre suave"><span>Consumo</span><span class="num">${moeda(Fomito.comandas.total(alvo.c))}</span></div>`,
      `<div class="entre suave frente-servico"><span>${frEsc(Fomito.comandas.textoServico(sv))}${sv.aplicado ? "" : " · retirado"}${bloqueado ? "" : ` <button type="button" class="link frente-link" data-fr-servico="${sv.aplicado ? 0 : 1}">${sv.aplicado ? "Retirar" : "Incluir"}</button>`}</span><span class="num">${moeda(sv.valor || 0)}</span></div>`,
    ] : [`<div class="entre suave"><span>${venda ? `Subtotal · ${frQtdItens()} ${frQtdItens() === 1 ? "item" : "itens"}` : "Subtotal"}</span><span class="num">${moeda(base)}</span></div>`]),
    ...(alvo?.ajusteFixo ? [`<div class="entre pequeno ${alvo.ajusteFixo.dif < 0 ? "texto-desconto" : "texto-amais"}"><span>${frEsc(alvo.ajusteFixo.texto)}</span><span class="num">${alvo.ajusteFixo.dif < 0 ? "−" : "+"} ${moeda(Math.abs(alvo.ajusteFixo.dif))}</span></div>`] : []),
    ...(aj.ativo && !aj.erro ? [`<div class="entre pequeno ${aj.dif < 0 ? "texto-desconto" : "texto-amais"}"><span>${aj.dif < 0 ? "Desconto" : "Acréscimo"}</span><span class="num">${aj.dif < 0 ? "−" : "+"} ${moeda(Math.abs(aj.dif))}</span></div>`] : []),
  ];
  const cobrar = alvo?.ajusteFixo ? alvo.cobrarFixo : aj.cobrado;
  /* 12/12 (decisão do dono): a conta da mesa só fecha com tudo servido (o servidor confere de novo) */
  const faltam = alvo?.tipo === "mesa" ? (Fomito.comandas.faltaServir?.(alvo.c).length || 0) : 0;
  if (venda && frente.venda.pendente) {
    return `
    <div class="aviso frente-aviso">${icone("info", "ic--sm")}<span>A última tentativa de receber ficou sem resposta do servidor. Confirme a mesma venda antes de alterá-la.</span></div>
    <button type="button" class="btn btn--primario btn--bloco frente-receber-btn" data-fr-receber="venda">Confirmar a venda</button>`;
  }
  return `
    <div class="frente-totais">${linhas.join("")}</div>
    ${aj.erro ? `<p class="form-erro" role="alert">${aj.erro}</p>` : ""}
    ${permitido && Fomito.ajusteValor.textoLimite(base) ? `<p class="pequeno suave">${Fomito.ajusteValor.textoLimite(base)}</p>` : ""}
    <div class="entre frente-total"><span class="forte">Total</span><span class="frente-total__valor num">${moeda(cobrar)}</span></div>
    ${faltam ? `<div class="aviso frente-aviso">${icone("relogio", "ic--sm")}<span>${faltam === 1 ? "Falta servir 1 pedido" : `Faltam servir ${faltam} pedidos`} desta mesa. A conta só fecha depois que tudo for servido (o garçom marca no celular ou em Comandas). Se o cliente desistiu, tire o item da conta em Comandas.</span></div>` : ""}
    <button type="button" class="btn btn--primario btn--bloco frente-receber-btn" data-fr-receber="${ctx}" ${vazio || aj.erro || bloqueado || faltam ? "disabled" : ""}>${faltam ? "Falta servir" : `Receber ${moeda(cobrar)}`}</button>`;
}
function frPintarTotais(ctx) {
  const el = $(ctx === "venda" ? "#frTotaisVenda" : "#frTotaisConta");
  if (el) el.innerHTML = frTotais(ctx);
}

async function frLimparVenda() {
  const v = frente.venda;
  if (!v.linhas.length && !v.cliente && !v.ajuste.valor && !v.pendente) return;
  /* A última tentativa ficou sem resposta: a venda pode ter sido gravada. Limpar descarta a venda (e a chave). */
  if (v.pendente && !(await Fomito.confirmar("Limpar a venda?", "A última tentativa de receber ficou sem resposta do servidor e a venda pode ter sido registrada. Confira em Pedidos › Concluídos antes de limpar.", "Limpar a venda"))) return;
  frente.venda = frVendaNova();
  renderFrente();
  $("#frBuscaVenda")?.focus();
}

/* Envia a venda. Regras da chave (revisões do servidor e final):
     • uma chave que deu certo nunca é usada de novo (a venda seguinte começa sem chave);
     • o servidor RESPONDEU que não gravou (4xx com a mensagem dele): a chave é descartada e a próxima tentativa gera outra;
     • qualquer outra falha é "sem resposta": rede, tempo esgotado (25 s), 5xx (ex.: o proxy do Render reiniciando depois
       de a venda ter sido gravada) ou resposta sem JSON. A venda fica "pendente" e o reenvio leva EXATAMENTE o mesmo
       corpo, com a mesma chave (o servidor devolve a venda, se ela já existir).
     • Lote 3: nada saiu do aparelho (err.naoEnviado: sem internet, ou servidor fora numa rota crítica): a chave fica,
       a venda NÃO vira pendente e a mensagem é a do api.js ("Nada foi enviado..."). */
const frServidorRecusou = (err) => err.status >= 400 && err.status < 500 && err.respondeu;
async function frEnviarVenda(corpo) {
  const v = frente.venda;
  let feito;
  try {
    feito = await Fomito.acao("POST", "/frente/vender", corpo, { tempo: FR_TEMPO_MS });
  } catch (err) {
    if (frServidorRecusou(err)) { v.pendente = null; v.chave = null; throw err; }
    if (err.naoEnviado) throw err; // nada foi enviado: mesma chave na próxima tentativa, sem marcar como pendente
    feito = null;
  }
  if (feito?.num) { v.pendente = null; return feito; }
  v.pendente = { corpo };
  throw Object.assign(new Error("Sem resposta do servidor. A venda pode ter sido registrada: use Confirmar a venda. Ela não será cobrada duas vezes."), { rede: true });
}

/* Venda concluída: comprovante (se marcado), aviso, venda limpa e, para celular sem cadastro, a pergunta "Cadastrar este cliente?"
   (depois da venda e do comprovante: a pergunta nunca segura a venda) */
function frVendaConcluida(resultado, imprimir, cliente) {
  const p = Fomito.pedidos.completar(resultado);
  const troco = (resultado.pagamentos || []).reduce((s, x) => s + (Number(x.troco) || 0), 0);
  frente.venda = frVendaNova();
  if (frVisivel()) { renderFrente(); $("#frBuscaVenda")?.focus(); }
  if (imprimir) alertas.imprimirCupom(p);
  if (resultado.repetida) toast(`Esta venda já estava registrada como #${p.num} (${moeda(Fomito.pedidos.valorPago(p))}). Confira antes de cobrar novamente.`, "info");
  else toast(`Venda #${p.num} registrada${troco ? ` · troco ${moeda(troco)}` : ""}`, "check");
  const nome = String(cliente?.nome || "").trim();
  if (cliente?.semCadastro && nome.length >= 2 && !Fomito.clientes.buscar(cliente.telefone)) {
    Fomito.dialogo({
      titulo: "Cadastrar este cliente?",
      texto: `<b>${frEsc(nome)}</b> · ${Fomito.clientes.formatarTelefone(cliente.telefone)}<br>A venda já foi registrada. Se preferir não cadastrar agora, o nome e o celular ficam só nesta venda.`,
      confirmar: "Cadastrar", cancelar: "Agora não", perigo: false,
    }).then((sim) => { if (sim) janelaNovoCliente({ nome, telefone: cliente.telefone }); });
  }
}

/* "Receber" da Nova venda: abre a janela de receber; a venda vai em um POST só, com a chave da venda e o total mostrado (esperado) */
async function frReceberVenda() {
  const v = frente.venda;
  /* Venda sem resposta: reenvia o mesmo corpo (o servidor devolve a venda se ela já foi gravada). Sem a conferência de turno
     da tela: quem decide é o servidor (a venda pode já estar gravada mesmo que o caixa tenha mudado depois). */
  if (v.pendente) {
    const c = v.pendente.corpo;
    const total = c.ajuste ? c.ajuste.cobrado : c.esperado;
    if (!(await Fomito.dialogo({ titulo: "Confirmar a venda", texto: `A última tentativa de receber <b>${moeda(total)}</b> ficou sem resposta do servidor. O sistema vai reenviar a mesma venda: se ela já foi registrada, nada é cobrado de novo.`, confirmar: "Reenviar a venda", cancelar: "Cancelar", perigo: false }))) return;
    const cliente = v.cliente;
    let feito;
    try { feito = await frEnviarVenda(c); } catch (err) { renderFrente(); return toast(err.message, "info"); }
    return frVendaConcluida(feito, v.pendenteImprimir !== false, cliente);
  }
  if (!v.linhas.length) return;
  if (!Fomito.turno.conferir({ novo: true })) return;
  const base = frSubtotalVenda();
  const permitido = Fomito.ajusteValor.permitido();
  const aj = permitido ? frCalcAjuste(v.ajuste, base) : { ativo: false, dif: 0, cobrado: base };
  if (aj.erro) return toast(aj.erro, "info");
  const ajuste = aj.ativo && Math.abs(aj.dif) >= 0.005 ? { cobrado: aj.cobrado, motivo: v.ajuste.motivo.trim() } : null;
  const resumo = [[`Subtotal · ${frQtdItens()} ${frQtdItens() === 1 ? "item" : "itens"}`, base], ...(ajuste ? [[aj.dif < 0 ? "Desconto" : "Acréscimo", aj.dif]] : [])];
  const conv = v.cliente?.convenio;
  const cliente = v.cliente ? { ...v.cliente } : null;
  let imprimirEscolhido = true;
  const r = await janelaReceber({
    titulo: "Receber · Nova venda",
    resumo,
    total: aj.cobrado,
    convenio: conv && !ajuste ? { tipo: "venda", nome: v.cliente.nome } : null,
    semConvenio: ajuste ? "Venda com desconto ou acréscimo não pode ir para o convênio." : "O convênio aparece com o cliente conveniado identificado na venda.",
    comprovante: true,
    botao: "Concluir venda",
    enviar: (partes, imprimir) => {
      imprimirEscolhido = imprimir;
      v.chave ||= frChave(); // uma por venda; nova só depois de concluir ou quando o servidor disse que não gravou
      return frEnviarVenda({
        itens: v.linhas.map((l) => ({ id: l.id, qtd: l.qtd, ...(l.tam ? { tam: l.tam } : {}) })),
        telefone: v.cliente?.telefone || "",
        cliente: String(v.cliente?.nome || "").trim(),
        pagamentos: partes.map((x) => (x.forma === "convenio" ? { forma: "convenio" } : { forma: x.forma, valor: x.valor, ...(x.forma === "dinheiro" ? { recebido: x.recebido } : {}), caixa: x.caixa })),
        ajuste,
        esperado: base, // o total dos itens que a tela mostrava (o desconto vai em "ajuste")
        chave: v.chave,
      });
    },
    /* Sem resposta: a janela fecha e a venda fica travada até reenviar o mesmo corpo */
    aoErro: (err) => {
      if (!err.rede) return false;
      v.pendenteImprimir = imprimirEscolhido;
      toast(err.message, "info");
      if (frVisivel()) renderFrente();
      return true;
    },
  });
  if (!r) return;
  frVendaConcluida(r.resultado, r.imprimir, cliente);
}

/* ---------- 4. JANELA DE RECEBER ----------
   Várias formas acumuladas ("Falta receber"), troco no dinheiro, caixa por forma (Fomito.caixasReceber) e o convênio
   (venda: o cliente conveniado da venda, forma única; mesa: escolher o conveniado). O envio é UM só, com todas as
   partes, no "Concluir": se o servidor recusar, a janela continua aberta com as partes já registradas.
     umaForma: retirada em preparo (POST /pedidos/:num/pagar aceita uma forma só).
     aoErro(err): true quando quem chamou tratou o erro (a janela fecha). */
function janelaReceber({ titulo, resumo = [], total, umaForma = false, convenio = null, semConvenio = "", comprovante = false, botao = "Receber", enviar, aoErro, canal = "frente" }) {
  return new Promise((resolver) => {
    const CR = Fomito.caixasReceber;
    const pessoa = usuarioLogado.nome;
    /* Lote 8: as formas ligadas do canal no cadastro (Frente de caixa e retirada = balcão; conta da mesa = mesa).
       Vários canais (receber juntas, 07/12): só as formas que valem em todos */
    const formas = (Array.isArray(canal) ? canal : [canal]).map((k) => Fomito.formasDoCanal(k).map((f) => f.id)).reduce((a, b) => a.filter((x) => b.includes(x)));
    const conveniados = convenio?.tipo === "mesa" ? Fomito.clientes.lista().filter((c) => c.convenio?.ativo) : [];
    const st = { partes: [], forma: formas[0] || "dinheiro", valor: "", recebido: "", caixa: null, convTel: "", imprimir: comprovante, enviando: false };
    st.caixa = CR.acertar(null, st.forma, pessoa);

    const pago = () => frArred(st.partes.reduce((s, x) => s + x.valor, 0));
    const falta = () => frArred(total - pago());
    const convUnico = convenio?.tipo === "venda";
    const podeConvenio = () => !!convenio && (convenio.tipo === "mesa" ? conveniados.length > 0 : !st.partes.length);
    /* Valor desta forma: dinheiro = o que o cliente entregou, até o que falta (o resto é troco); as outras, o digitado ou o que falta */
    const valorDaForma = () => {
      if (!st.forma) return 0;
      if (st.forma === "dinheiro") return st.recebido.trim() ? frArred(Math.min(Fomito.valor(st.recebido), falta())) : 0;
      if (umaForma || (st.forma === "convenio" && convUnico)) return falta();
      return st.valor.trim() === "" ? falta() : frArred(Fomito.valor(st.valor));
    };
    const fecha = () => falta() - valorDaForma() < 0.005;
    const troco = () => (st.forma === "dinheiro" && st.recebido.trim() ? frArred(Math.max(0, Fomito.valor(st.recebido) - falta())) : 0);

    function problema() {
      if (falta() < 0.005) return null;
      if (!st.forma) return "Escolha a forma de pagamento do que falta receber.";
      const v = valorDaForma();
      if (st.forma === "dinheiro") {
        if (!st.recebido.trim()) return "Informe o valor recebido em dinheiro.";
        if (!(Fomito.valor(st.recebido) > 0)) return "Informe o valor recebido em dinheiro.";
        if (umaForma && Fomito.valor(st.recebido) < falta() - 0.005) return `O valor recebido é menor que o total (${moeda(falta())}).`;
      } else {
        if (!(v > 0)) return "Informe o valor desta forma de pagamento.";
        if (v > falta() + 0.005) return `O valor é maior que o que falta receber (${moeda(falta())}).`;
      }
      if (st.forma === "convenio") {
        if (!podeConvenio() && !(convenio?.tipo === "mesa")) return "O convênio só recebe a venda inteira.";
        if (convenio?.tipo === "mesa" && !st.convTel) return "Escolha o cliente do convênio.";
      } else {
        const cx = CR.problema(st.forma, st.caixa, pessoa);
        if (cx) return cx;
      }
      return null;
    }

    const camada = document.createElement("div");
    camada.className = "sobreposicao sobreposicao--centro";
    camada.innerHTML = `<div class="folha frente-receber" role="dialog" aria-modal="true" aria-labelledby="frRecTitulo"></div>`;
    const folha = camada.firstElementChild;
    document.body.appendChild(camada);

    const notas = () => {
      const v = falta();
      return [...new Set([Math.ceil(v / 10) * 10, Math.ceil(v / 50) * 50, Math.ceil(v / 100) * 100])].filter((n) => n > v + 0.005).slice(0, 3);
    };
    function blocoForma() {
      if (falta() < 0.005) return `<div class="diferenca diferenca--ok"><span>Valor coberto</span><strong>${moeda(total)}</strong></div>`;
      /* Convênio: na venda, aparece sempre (desativado sem o cliente conveniado, com o motivo); na mesa, só se houver conveniado */
      const mostraConvenio = convenio?.tipo === "mesa" ? conveniados.length > 0 : !!(convenio || semConvenio);
      const botoesFormas = [...formas, ...(mostraConvenio ? ["convenio"] : [])].map((f) => {
        const desligada = f === "convenio" && !podeConvenio();
        return `<button type="button" class="opcao frente-forma ${st.forma === f ? "ativa" : ""}" data-fr-forma="${f}" ${desligada ? `disabled title="${frEsc(convenio && convUnico && st.partes.length ? "O convênio recebe a venda inteira, em uma forma só." : semConvenio || "O convênio recebe a venda inteira, em uma forma só.")}"` : ""} aria-pressed="${st.forma === f}"><span class="opcao__icone">${icone(FR_ICONES[f], "ic--sm")}</span><span class="opcao__titulo pequeno">${frEsc(FR_FORMAS[f] || f)}</span></button>`;
      }).join("");
      const convDica = convenio && convUnico && st.partes.length && !podeConvenio() ? `<span class="pequeno fraco">Remova as outras formas para usar o convênio.</span>` : "";
      let campos = "";
      if (st.forma === "dinheiro") {
        campos = `
          <div class="frente-receber__grade">
            <div class="campo"><label for="frRecRecebido">Valor recebido <span class="obrigatorio">*</span></label>
              <div class="campo-moeda"><span>R$</span><input id="frRecRecebido" class="input num frente-receber__campo" data-fr-rec-recebido inputmode="decimal" placeholder="0,00" value="${frEsc(st.recebido)}" autocomplete="off"></div></div>
            <div class="campo"><span class="rotulo-campo">Troco</span><div class="frente-troco num" id="frRecTroco">${moeda(troco())}</div></div>
          </div>
          <div class="notas frente-notas"><button type="button" data-fr-nota="${falta()}">Valor exato</button>${notas().map((n) => `<button type="button" data-fr-nota="${n}">${moeda(n)}</button>`).join("")}</div>`;
      } else if (st.forma === "convenio") {
        campos = convenio?.tipo === "mesa"
          ? `<div class="campo"><label for="frRecConv">Cliente do convênio</label>
               <select id="frRecConv" class="input" data-fr-rec-conv><option value="">Escolha o cliente</option>${conveniados.map((c) => `<option value="${frEsc(c.telefone)}" ${st.convTel === c.telefone ? "selected" : ""}>${frEsc(c.nome)}${c.convenio.empresa ? ` · ${frEsc(c.convenio.empresa)}` : ""}</option>`).join("")}</select></div>
             <div class="campo"><label for="frRecValor">Valor no convênio</label><div class="campo-moeda"><span>R$</span><input id="frRecValor" class="input num frente-receber__campo" data-fr-rec-valor inputmode="decimal" value="${frEsc(st.valor || frCampo(falta()))}" autocomplete="off"></div></div>`
          : `<div class="troco-painel">Sem cobrança agora: ${moeda(falta())} vão para a conta do convênio de <b>${frEsc(convenio?.nome || "")}</b>, cobrada pela loja no fechamento.</div>`;
      } else if (!umaForma) {
        campos = `<div class="campo"><label for="frRecValor">Valor nesta forma</label><div class="campo-moeda"><span>R$</span><input id="frRecValor" class="input num frente-receber__campo" data-fr-rec-valor inputmode="decimal" value="${frEsc(st.valor || frCampo(falta()))}" autocomplete="off"></div>
          <span class="pequeno fraco">Para receber em mais de uma forma, informe só a parte desta forma.</span></div>`;
      }
      return `
        <div class="campo">
          <span class="rotulo-campo">${st.partes.length ? `Falta receber <b class="frente-receber__falta num">${moeda(falta())}</b> · ${st.forma ? "forma de pagamento" : "escolha a forma de pagamento"}` : "Forma de pagamento"}</span>
          <div class="frente-formas">${botoesFormas}</div>
          ${convDica}
        </div>
        ${st.forma && st.forma !== "convenio" ? CR.html(st.forma, pessoa, st.caixa) : ""}
        ${campos}`;
    }
    /* 07/12: sem valor nesta forma (ex.: Dinheiro sem o recebido) o botão pede o valor e fica desligado, em vez de "Adicionar R$ 0,00" */
    const semValor = () => !!st.forma && falta() >= 0.005 && !(valorDaForma() > 0);
    const botaoDesligado = () => (!st.forma && falta() >= 0.005) || semValor();
    const rotuloBotao = () => (!st.forma && falta() >= 0.005 ? "Escolha a forma de pagamento" : semValor() ? (st.forma === "dinheiro" ? "Informe o valor recebido" : "Informe o valor") : falta() < 0.005 || fecha() ? botao : `Adicionar ${moeda(valorDaForma())} e continuar`);
    function render() {
      st.travaEnter = Date.now() + 400; // o Enter que fez a janela redesenhar não confirma a próxima forma
      folha.innerHTML = `
        <div class="folha__topo"><h2 id="frRecTitulo">${frEsc(titulo)}</h2><button type="button" class="btn-icone" data-fr-rec-fechar aria-label="Fechar">${icone("fechar")}</button></div>
        <div class="frente-receber__resumo">
          ${resumo.map(([rot, v]) => `<div class="entre suave"><span>${frEsc(rot)}</span><span class="num">${moeda(v)}</span></div>`).join("")}
          <div class="entre frente-total"><span class="forte">Total</span><span class="frente-total__valor num">${moeda(total)}</span></div>
        </div>
        ${st.partes.length ? `<div class="frente-partes">${st.partes.map((x, i) => `
          <div class="frente-parte">
            <span class="pilha min-0" style="gap:1px"><span><b>${frEsc(FR_FORMAS[x.forma] || x.forma)}</b>${x.caixaNome ? ` <span class="pequeno fraco">· ${frEsc(x.caixaNome)}</span>` : ""}${x.forma === "convenio" && x.nome ? ` <span class="pequeno fraco">· ${frEsc(x.nome)}</span>` : ""}</span>${x.forma === "dinheiro" ? `<span class="pequeno suave">recebido ${moeda(x.recebido)} · troco ${moeda(x.troco)}</span>` : ""}</span>
            <span class="linha gap-10"><b class="num">${moeda(x.valor)}</b><button type="button" class="link frente-link" data-fr-rec-remover="${i}">Remover</button></span>
          </div>`).join("")}</div>` : ""}
        <div id="frRecForma" class="frente-receber__forma">${blocoForma()}</div>
        ${comprovante ? `<label class="check-linha frente-receber__imprimir"><input type="checkbox" data-fr-rec-imprimir ${st.imprimir ? "checked" : ""}> Imprimir comprovante</label>` : ""}
        <p class="form-erro" id="frRecErro" role="alert" hidden></p>
        <button type="button" class="btn btn--destaque btn--bloco frente-receber__ok" data-fr-rec-ok ${botaoDesligado() ? "disabled" : ""}>${rotuloBotao()}</button>`;
    }
    /* Digitou: só o troco, o "falta" e o nome do botão mudam (o cursor fica no campo) */
    function atualizar() {
      const t = $("#frRecTroco", folha);
      if (t) t.textContent = moeda(troco());
      const ok = $("[data-fr-rec-ok]", folha);
      ok.textContent = rotuloBotao();
      ok.disabled = botaoDesligado();
      $("#frRecErro", folha).hidden = true;
    }
    const erro = (msg) => { const el = $("#frRecErro", folha); el.textContent = msg; el.hidden = false; };
    const focarCampo = () => ($("[data-fr-rec-recebido], [data-fr-rec-valor]", folha) || (!st.forma && $("[data-fr-forma]:not([disabled])", folha)) || $("[data-fr-rec-ok]", folha))?.focus();
    const fechar = (resultado = null) => {
      document.removeEventListener("keydown", tecla, true);
      camada.remove();
      resolver(resultado);
    };
    const tecla = (e) => {
      if (e.key === "Escape") { e.stopPropagation(); if (!st.enviando) fechar(null); return; }
      Fomito.prenderFoco(e, folha);
    };
    document.addEventListener("keydown", tecla, true);

    function parteAtual() {
      const v = valorDaForma();
      const p = { forma: st.forma, valor: v };
      if (st.forma === "convenio") {
        const c = conveniados.find((x) => x.telefone === st.convTel);
        if (c) Object.assign(p, { telefone: c.telefone, nome: c.nome });
        if (convUnico) p.nome = convenio.nome;
        return p;
      }
      const k = CR.agora().find((x) => x.id === st.caixa);
      Object.assign(p, { caixa: st.caixa, caixaNome: k?.nome || "" });
      if (st.forma === "dinheiro") Object.assign(p, { recebido: frArred(Fomito.valor(st.recebido)), troco: troco() });
      return p;
    }
    async function confirmar() {
      if (st.enviando) return;
      const msg = problema();
      if (msg) { erro(msg); return focarCampo(); }
      const parte = falta() >= 0.005 ? parteAtual() : null;
      if (parte && !fecha()) {
        /* Parte de várias formas: fica registrada na janela; a próxima forma recebe o que falta */
        /* Nenhuma forma fica marcada: a pessoa escolhe a próxima (um segundo Enter não fecha a venda numa forma não recebida) */
        st.partes.push(parte);
        Object.assign(st, { forma: null, valor: "", recebido: "", convTel: "" });
        render();
        toast(`${moeda(parte.valor)} em ${FR_FORMAS[parte.forma].toLowerCase()} registrado. Falta receber ${moeda(falta())}.`, "check");
        return focarCampo();
      }
      const todas = parte ? [...st.partes, parte] : [...st.partes];
      if (!todas.length) return;
      st.enviando = true;
      try {
        const resultado = await enviar(todas, st.imprimir);
        fechar({ resultado, partes: todas, imprimir: st.imprimir });
      } catch (err) {
        st.enviando = false;
        if (aoErro?.(err)) return fechar(null);
        erro(err.message || "Não foi possível concluir a operação. Tente novamente.");
      }
    }

    camada.addEventListener("click", (e) => {
      if (e.target === camada || e.target.closest("[data-fr-rec-fechar]")) return st.enviando ? null : fechar(null);
      const f = e.target.closest("[data-fr-forma]");
      if (f && !f.disabled) {
        st.forma = f.dataset.frForma;
        Object.assign(st, { valor: "", recebido: "" });
        st.caixa = CR.acertar(st.caixa, st.forma, pessoa);
        $("#frRecForma", folha).innerHTML = blocoForma();
        atualizar();
        return focarCampo();
      }
      const cx = e.target.closest("[data-caixa-receber]");
      if (cx) { st.caixa = Number(cx.dataset.caixaReceber); $("#frRecForma", folha).innerHTML = blocoForma(); return atualizar(); }
      const nota = e.target.closest("[data-fr-nota]");
      if (nota) {
        st.recebido = frCampo(Number(nota.dataset.frNota));
        const campo = $("[data-fr-rec-recebido]", folha);
        if (campo) campo.value = st.recebido;
        return atualizar();
      }
      const rem = e.target.closest("[data-fr-rec-remover]");
      if (rem) { st.partes.splice(Number(rem.dataset.frRecRemover), 1); render(); return focarCampo(); }
      if (e.target.closest("[data-fr-rec-ok]")) confirmar();
    });
    camada.addEventListener("input", (e) => {
      if (e.target.matches("[data-fr-rec-recebido]")) st.recebido = e.target.value;
      else if (e.target.matches("[data-fr-rec-valor]")) st.valor = e.target.value;
      else return;
      atualizar();
    });
    camada.addEventListener("change", (e) => {
      if (e.target.matches("[data-fr-rec-imprimir]")) st.imprimir = e.target.checked;
      if (e.target.matches("[data-fr-rec-conv]")) { st.convTel = e.target.value; atualizar(); }
    });
    camada.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      /* Logo depois de redesenhar (ex.: "Adicionar e continuar"), o Enter não vale: nem no campo nem num botão focado */
      if (Date.now() < st.travaEnter) { e.preventDefault(); e.stopPropagation(); return; }
      if (e.target.matches("input:not([type=checkbox])")) { e.preventDefault(); confirmar(); }
    }, true);
    render();
    focarCampo();
  });
}

/* ---------- 5. CONTAS PARA RECEBER ----------
   Mesas com a conta aberta ("Pediu a conta" primeiro) e retiradas ainda não pagas (novo, preparo ou pronto, sem convênio).
   Entrega não entra (o pagamento é do motoboy). */
function frRecebendoOutro(x) {
  const r = x?.recebendo;
  return r && r.quem !== frEu() && Number(r.ate) > Date.now() ? r : null;
}
function frContas() {
  const mesas = Fomito.comandas.abertas().filter((c) => c.rodadas?.length && !Fomito.comandas.jaPagoAntes(c)) // 18/12: com parte paga, recebe em Comandas
    .sort((a, b) => (b.pediuConta ? 1 : 0) - (a.pediuConta ? 1 : 0) || (a.pediuConta ? (a.contaPedidaEm || 0) - (b.contaPedidaEm || 0) : (a.abertaEm || 0) - (b.abertaEm || 0)))
    .map((c) => ({ chave: `mesa:${c.mesa}`, tipo: "mesa", id: c.mesa, c }));
  const retiradas = Fomito.pedidos.lista()
    .filter((p) => p.modo === "local" && p.origem !== "frente" && ["novo", "preparo", "pronto"].includes(p.status) && !Fomito.pedidos.pagoAntes(p) && !p.pagoCom && p.pag !== "convenio" && !p.adiantado) // 18/12: com parte paga, recebe em Pedidos
    .sort((a, b) => a.criadoEm - b.criadoEm)
    .map((p) => ({ chave: `pedido:${p.num}`, tipo: "pedido", id: p.num, p }));
  return [...mesas, ...retiradas];
}
/* Garçom da mesa: quem lançou por último (sem o QR e sem o caixa) */
const frGarcomDaMesa = (c) => [...(c.rodadas || [])].reverse().find((r) => r.por !== "qr" && r.por !== "caixa" && r.quem)?.quem || "";
const FR_STATUS_RETIRADA = { novo: "ainda não iniciado", preparo: "em preparo", pronto: "pronto para entregar" };

/* O que a conta aberta mostra e cobra: itens, total e o desconto que o pedido já tinha */
function frAlvoConta() {
  const k = frente.conta;
  if (!k) return null;
  if (k.tipo === "mesa") {
    const c = Fomito.comandas.daMesa(k.id);
    if (!c || Fomito.comandas.jaPagoAntes(c)) return null;
    return { tipo: "mesa", c, titulo: Fomito.comandas.mesaTexto(c.mesa), total: frArred(Fomito.comandas.totalComServico(c)), recebendo: frRecebendoOutro(c) }; // lote 9: com o serviço
  }
  const p = Fomito.pedidos.doNumero(k.id);
  if (!p || !["novo", "preparo", "pronto"].includes(p.status) || Fomito.pedidos.pagoAntes(p) || p.pagoCom || p.adiantado) return null; // 18/12: com parte paga, não
  const a = p.ajustePedido;
  const dif = Fomito.pedidos.difAjuste(p);
  return {
    tipo: "pedido", p, titulo: `Pedido #${p.num}`, total: frArred(Fomito.pedidos.total(p)), recebendo: frRecebendoOutro(p),
    ...(a ? { ajusteFixo: { dif, texto: `${a.tipo === "acrescimo" ? "Acréscimo" : "Desconto"} · ${a.motivo || ""}` }, cobrarFixo: Fomito.pedidos.aCobrar(p) } : {}),
  };
}

function frCorpoContas() {
  return `
    <div class="frente-corpo">
      <section class="frente-coluna" id="frContasLista">${frListaContas()}</section>
      <aside class="card frente-resumo" data-fr-ctx="conta" id="frContaDetalhe" aria-label="Conta para receber">${frDetalheConta()}</aside>
    </div>`;
}

function frListaContas() {
  const lista = frContas();
  frAcertarJuntas(lista);
  if (!lista.length) return `<div class="card">${Fomito.vazio("As mesas abertas e as retiradas ainda não pagas aparecem aqui.", { icone: "conta", titulo: "Nenhuma conta para receber no momento" })}</div>`;
  /* Receber juntas (07/12): com duas contas ou mais, o modo de marcar; marcada, a conta fica selecionada */
  const juntas = frente.juntas;
  const barra = lista.length < 2 ? "" : juntas
    ? `<div class="frente-juntas-barra" title="Selecione as contas que o cliente vai pagar juntas."><span></span><button type="button" class="link frente-link" data-fr-juntas-sair>Cancelar</button></div>`
    : `<div class="frente-juntas-barra"><span></span><button type="button" class="btn btn--contorno btn--sm" data-fr-juntas>${icone("conta", "ic--sm")} Receber várias juntas</button></div>`;
  return barra + lista.map((x) => {
    const sel = juntas ? juntas.marcadas.includes(x.chave) : frente.conta && frente.conta.tipo === x.tipo && frente.conta.id === x.id;
    const marca = juntas ? `<span class="frente-conta__marca ${sel ? "marcada" : ""}" aria-hidden="true">${sel ? icone("check", "ic--sm") : ""}</span>` : "";
    const outro = frRecebendoOutro(x.c || x.p);
    if (x.tipo === "mesa") {
      const c = x.c;
      const garcom = frGarcomDaMesa(c);
      const sub = c.pediuConta
        ? (c.contaPedidaPor && c.contaPedidaPor.tipo !== "cliente"
          ? `Enviada ao caixa ${c.contaPedidaEm ? frHa(c.contaPedidaEm) : ""}${c.contaPedidaPor.quem ? ` por ${frEsc(c.contaPedidaPor.quem)}` : ""}`
          : `Pediu a conta ${c.contaPedidaEm ? frHa(c.contaPedidaEm) : ""}${garcom ? ` · garçom ${frEsc(garcom)}` : ""}`)
        : `Aberta ${c.abertaEm ? frHa(c.abertaEm) : ""}${c.nome ? ` · ${frEsc(c.nome)}` : ""}${garcom ? ` · garçom ${frEsc(garcom)}` : ""}`;
      return `
        <button type="button" class="frente-conta ${sel ? "ativa" : ""} ${c.pediuConta ? "frente-conta--pediu" : ""}" data-fr-conta="mesa:${c.mesa}" aria-pressed="${!!sel}">
          <span class="pilha gap-4 min-0">
            <span class="linha gap-8 quebra">${marca}<b class="frente-conta__nome">${Fomito.comandas.mesaTexto(c.mesa)}</b>${c.pediuConta ? `<span class="tag tag--azul">Pediu a conta</span>` : ""}${(Fomito.comandas.faltaServir?.(c).length || 0) ? `<span class="tag tag--amarelo" title="A conta só fecha depois que tudo for servido">Falta servir</span>` : ""}${outro ? `<span class="tag tag--cinza">Em recebimento · ${frEsc(outro.por)}</span>` : ""}</span>
            <span class="pequeno fraco">${sub}</span>
          </span>
          <b class="num frente-conta__valor">${moeda(Fomito.comandas.totalComServico(c))}</b>
        </button>`;
    }
    const p = x.p;
    return `
      <button type="button" class="frente-conta ${sel ? "ativa" : ""}" data-fr-conta="pedido:${p.num}" aria-pressed="${!!sel}">
        <span class="pilha gap-4 min-0">
          <span class="linha gap-8 quebra">${marca}<b class="frente-conta__nome">Pedido #${p.num}</b>${p.status === "pronto" ? `<span class="tag tag--verde">Pronto</span>` : ""}${outro ? `<span class="tag tag--cinza">Em recebimento · ${frEsc(outro.por)}</span>` : ""}</span>
          <span class="pequeno fraco">Retirada · ${FR_STATUS_RETIRADA[p.status]} · ${frEsc(nomeDoCliente(p))}</span>
        </span>
        <b class="num frente-conta__valor">${moeda(Fomito.pedidos.aCobrar(p))}</b>
      </button>`;
  }).join("");
}

/* Itens agrupados pelo nome: "2× X-Salada" */
function frLinhasItens(itens) {
  const g = new Map();
  for (const it of itens) {
    const k = `${it.nome}|${it.unit}`;
    const x = g.get(k) || { nome: it.nome, qtd: 0, valor: 0 };
    x.qtd += it.qtd;
    x.valor += it.valor;
    g.set(k, x);
  }
  return [...g.values()].map((x) => `<div class="frente-item"><span class="linha gap-10 min-0"><b class="num frente-item__qtd">${x.qtd}×</b><span class="corta">${frEsc(x.nome)}</span></span><span class="num">${moeda(x.valor)}</span></div>`).join("");
}
/* Retirada (07/12): os itens que o caixa acrescentou (p.acrescimos, ainda não tirados) separados dos itens do pedido.
   Cada acréscimo é o último trecho igual da lista de itens, como o servidor procura ao tirar. Se o pedido foi editado
   depois e o trecho mudou, os itens ficam junto com os do pedido (e o acréscimo não pode ser tirado por aqui). */
function frAcrescimosDoPedido(p) {
  const doPedido = [...(p.itens || [])];
  const acrescimos = [];
  for (const a of p.acrescimos || []) {
    if (a.tirado || !a.itens?.length) continue;
    const alvo = JSON.stringify(a.itens);
    let pos = -1;
    for (let j = doPedido.length - a.itens.length; j >= 0 && pos < 0; j--) if (JSON.stringify(doPedido.slice(j, j + a.itens.length)) === alvo) pos = j;
    if (pos < 0) continue;
    doPedido.splice(pos, a.itens.length);
    acrescimos.push(a);
  }
  return { doPedido, acrescimos };
}
const frNomesAcrescimo = (a) => a.itens.map((i) => `${i[1]}× ${i[5] || Fomito.produto(i[0])?.nome || "Item"}`).join(", ");
const frValorAcrescimo = (a) => frArred(a.itens.reduce((s, i) => s + Fomito.pedidos.precoItem(i), 0));
function frItensConta(alvo) {
  if (alvo.tipo === "pedido") {
    const linha = (i) => ({ nome: i[5] || Fomito.produto(i[0]).nome, qtd: i[1], unit: i[4], valor: Fomito.pedidos.precoItem(i) });
    const { doPedido, acrescimos } = frAcrescimosDoPedido(alvo.p);
    if (!acrescimos.length) return frLinhasItens(alvo.p.itens.map(linha));
    /* Tirar um acréscimo: quem está com a conta e tem "Cancelar pedidos e mesas" (a mesma regra de tirar da mesa um item servido) */
    const tirar = frente.conta?.estado === "minha" && pode("pedidos.cancelar") && pode("tela.pedidos");
    const quem = [...new Set(acrescimos.map((a) => a.por).filter(Boolean))].join(", ");
    return `
      <span class="rotulo">Do pedido</span>${frLinhasItens(doPedido.map(linha))}
      <span class="rotulo frente-itens__rotulo">Lançado pelo caixa${quem ? ` (${frEsc(quem)})` : ""}</span>
      ${acrescimos.map((a) => `
        <div class="frente-item">
          <span class="corta">${frEsc(frNomesAcrescimo(a))} <span class="fraco pequeno">${frQuando(a.em)}</span></span>
          <span class="linha gap-10" style="flex-shrink:0"><span class="num">${moeda(frValorAcrescimo(a))}</span>${tirar ? `<button type="button" class="link frente-link" data-fr-tirar-acrescimo="${frEsc(a.id)}">Remover</button>` : ""}</span>
        </div>`).join("")}`;
  }
  const doc = (r) => r.itens.map((it) => ({ nome: it.nome || Fomito.produto(it.id).nome, qtd: it.qtd, unit: it.preco, valor: Fomito.comandas.precoItem(it) }));
  const daComanda = alvo.c.rodadas.filter((r) => r.por !== "caixa").flatMap(doc);
  const doCaixa = alvo.c.rodadas.filter((r) => r.por === "caixa").flatMap(doc);
  const quem = [...new Set(alvo.c.rodadas.filter((r) => r.por === "caixa" && r.quem).map((r) => r.quem))].join(", ");
  return `
    ${daComanda.length ? `<span class="rotulo">Da comanda</span>${frLinhasItens(daComanda)}` : ""}
    ${doCaixa.length ? `<span class="rotulo frente-itens__rotulo">Lançado pelo caixa${quem ? ` (${frEsc(quem)})` : ""}</span>${frLinhasItens(doCaixa)}` : ""}`;
}

function frDetalheConta() {
  if (frente.juntas) return frDetalheJuntas();
  const alvo = frAlvoConta();
  if (!alvo) return Fomito.vazio("Escolha uma conta na lista para conferir os itens e receber.", { icone: "conta", classe: "estado-vazio--compacto" });
  const k = frente.conta;
  const minha = k.estado === "minha";
  const sub = alvo.tipo === "mesa"
    ? `${alvo.c.nome ? `${frEsc(alvo.c.nome)} · ` : ""}aberta ${alvo.c.abertaEm ? frQuando(alvo.c.abertaEm) : ""}`
    : `${frEsc(nomeDoCliente(alvo.p))} · Retirada ${FR_STATUS_RETIRADA[alvo.p.status]}`;
  return `
    <div class="entre"><h2 class="frente-resumo__titulo">${alvo.titulo}</h2><button type="button" class="link frente-link" data-fr-conta-fechar>Fechar</button></div>
    <div id="frContaSituacao">${frSituacaoConta()}</div>
    <span class="pequeno suave" id="frContaSub">${sub}</span>
    <div class="frente-itens" id="frContaItens">${frItensConta(alvo)}</div>
    ${minha && (alvo.tipo === "mesa" || pode("tela.pedidos")) ? frCampoBusca("conta", { id: "frBuscaConta", placeholder: "Acrescentar item do cardápio" }) : ""}
    ${minha && !alvo.ajusteFixo ? frBlocoAjuste("conta") : ""}
    <div id="frTotaisConta">${frTotais("conta")}</div>`;
}
function frSituacaoConta() {
  const k = frente.conta;
  if (!k) return "";
  if (k.estado === "reservando") return `<span class="pequeno fraco">Reservando a conta para receber…</span>`;
  if (k.estado === "outro") {
    return `<div class="aviso frente-aviso">${icone("cadeado", "ic--sm")}<span>Em recebimento no caixa por <b>${frEsc(k.por || "outra pessoa")}</b>.${pode("financeiro.gerenciar") ? "" : " Aguarde ou peça ao administrador para assumir."}</span>${pode("financeiro.gerenciar") ? `<button type="button" class="btn btn--contorno btn--sm" data-fr-assumir>Assumir</button>` : ""}</div>`;
  }
  if (k.estado === "erro") return `<div class="aviso aviso--erro">${icone("info", "ic--sm")}<span>${frEsc(k.msg)} <button type="button" class="link frente-link" data-fr-reservar>Tentar novamente</button></span></div>`;
  return "";
}

/* Assinaturas: a lista e o detalhe só se redesenham quando algo deles mudou (a atualização de 3 s não tira o clique nem o foco) */
const frAssinaturaLista = () => JSON.stringify(frContas().map((x) => [x.chave, x.c ? Fomito.comandas.totalComServico(x.c) : Fomito.pedidos.aCobrar(x.p), x.c?.pediuConta, x.p?.status, frRecebendoOutro(x.c || x.p)?.por || "", frente.conta?.tipo, frente.conta?.id, frente.juntas?.marcadas.join(","), Math.floor(Date.now() / 60000)]));
function frAssinaturaDetalhe() {
  if (frente.juntas) return JSON.stringify(["juntas", frAlvosJuntas().map((x) => [x.chave, x.valor, x.umaForma])]);
  const a = frAlvoConta();
  if (!a) return `vazio|${frente.conta?.tipo}|${frente.conta?.id}`;
  const itens = a.tipo === "mesa" ? a.c.rodadas.map((r) => [r.por, r.itens.map((i) => [i.id, i.qtd, i.preco])])
    : [a.p.itens, a.p.status, a.p.ajustePedido?.em, (a.p.acrescimos || []).map((x) => [x.id, !!x.tirado])];
  return JSON.stringify([a.titulo, a.total, itens, frente.conta.estado, frente.conta.por]);
}
function frPintarContas({ forcar = false } = {}) {
  if (frente.aba !== "contas" || !frVisivel()) return;
  const lista = frAssinaturaLista();
  if (forcar || lista !== frente.assinaturaLista) { $("#frContasLista").innerHTML = frListaContas(); frente.assinaturaLista = lista; }
  const det = frAssinaturaDetalhe();
  if (!forcar && det === frente.assinaturaDetalhe) return;
  frente.assinaturaDetalhe = det;
  const caixa = $("#frContaDetalhe");
  /* Com o cursor na busca ou no desconto, só os itens, a situação e o total mudam */
  if (!forcar && caixa.contains(document.activeElement) && document.activeElement.matches("input") && frAlvoConta()) {
    $("#frContaSituacao").innerHTML = frSituacaoConta();
    $("#frContaItens").innerHTML = frItensConta(frAlvoConta());
    frPintarTotais("conta");
    return;
  }
  caixa.innerHTML = frDetalheConta();
}

/* Abrir uma conta: reserva ("em recebimento no caixa", 2 minutos no servidor), renovada a cada 40 s enquanto está aberta */
async function frAbrirConta(tipo, id) {
  if (frente.conta?.tipo === tipo && frente.conta.id === id) return;
  frSoltarConta();
  frente.conta = { tipo, id, estado: "reservando" };
  frente.contaAjuste = frAjusteNovo();
  frPintarContas({ forcar: true });
  await frReservar(false);
}
async function frReservar(assumir) {
  const k = frente.conta;
  if (!k) return;
  try {
    await frPost("/frente/reservar", { [k.tipo]: k.id, ...(assumir ? { assumir: true } : {}) });
    if (frente.conta !== k) { frPost("/frente/liberar", { [k.tipo]: k.id }).catch(() => {}); return; } // trocou de conta enquanto esperava
    const era = k.estado;
    Object.assign(k, { estado: "minha", por: null, msg: "" });
    clearInterval(frente.renovar);
    frente.renovar = setInterval(frRenovar, FR_RENOVAR_MS);
    if (assumir) toast("Conta assumida. Agora ela está em recebimento com você.", "check");
    if (era !== "minha") frPintarContas({ forcar: true });
  } catch (err) {
    if (frente.conta !== k) return;
    if (err.status === 404 && err.respondeu) { // 404 do proxy (sem a mensagem do servidor) não é "a conta não existe"
      frente.conta = null;
      toast(err.message, "info");
    } else if (err.status === 409 && FR_SENDO_RECEBIDA.test(err.message)) {
      Object.assign(k, { estado: "outro", por: frQuemRecebe(err.message), msg: err.message });
    } else if (err.semResposta) {
      /* Sem resposta: a reserva é segura de repetir (o texto do api.js, "pode ter sido registrada", é para vendas e pagamentos) */
      Object.assign(k, { estado: "erro", msg: "Sem conexão com o servidor. Verifique a internet e tente novamente." });
    } else Object.assign(k, { estado: "erro", msg: err.message }); // ex.: pedido já pago, caixa fechado, sem internet (nada enviado)
    frPintarContas({ forcar: true });
  }
}
/* 409 "A Mesa 07 está sendo recebida no caixa por Ana." (os outros 409 não são "outra pessoa") */
const FR_SENDO_RECEBIDA = /sendo recebid/;
const frQuemRecebe = (msg) => (String(msg).match(/ por (.+?)\.?$/) || [])[1] || "";
/* Renovação: se o administrador assumiu a conta, a tela mostra quem está recebendo */
async function frRenovar() {
  const k = frente.conta;
  if (!k || k.estado !== "minha") return;
  try { await frPost("/frente/reservar", { [k.tipo]: k.id }); } catch (err) {
    if (frente.conta !== k) return;
    if (err.status === 409 && FR_SENDO_RECEBIDA.test(err.message)) {
      Object.assign(k, { estado: "outro", por: frQuemRecebe(err.message), msg: err.message });
      clearInterval(frente.renovar);
      toast(err.message, "info");
      frPintarContas({ forcar: true });
    } else if (err.status === 404 && err.respondeu) {
      clearInterval(frente.renovar);
    }
  }
}
/* Fechar a conta na tela, trocar de conta, de aba ou de página: libera o aviso para o garçom e os outros caixas */
function frSoltarConta({ pagina = false } = {}) {
  const k = frente.conta;
  clearInterval(frente.renovar);
  frente.renovar = null;
  if (!k) return;
  if (!pagina) frente.conta = null;
  if (k.estado === "minha" || k.estado === "reservando") frPost("/frente/liberar", { [k.tipo]: k.id }, { manter: pagina }).catch(() => {});
}
/** Chamado pelo painel.js ao sair da página Frente de caixa */
function sairDaFrente() {
  frSoltarConta();
  frSairJuntas();
  frente.assinaturaLista = "";
  frente.assinaturaDetalhe = "";
}

/* "Acrescentar item" (só itens sem cozinha). Mesa: rodada já servida, lançada pelo caixa. Retirada não paga (07/12): o item
   entra no pedido, em qualquer status antes de concluir, com a chave de envio (sem resposta, o mesmo toque não acrescenta
   em dobro). Depois, a tela já tem o pedido novo: o total e o "esperado" do receber acompanham. */
async function frAcrescentar(o) {
  const k = frente.conta;
  if (!k || k.estado !== "minha") return;
  if (!Fomito.turno.conferir({ novo: true })) return;
  const item = { id: o.id, qtd: 1, ...(o.tam ? { tam: o.tam } : {}) };
  let r = null;
  try {
    if (k.tipo === "mesa") await Fomito.acao("POST", "/frente/acrescentar", { mesa: k.id, itens: [item] }, { tempo: FR_TEMPO_MS });
    else r = await Fomito.comChave(`frente-acrescentar-${k.id}`, { itens: [item] }, (corpo, op) => Fomito.acao("POST", `/frente/pedidos/${k.id}/acrescentar`, corpo, { ...op, tempo: FR_TEMPO_MS }));
  } catch (err) {
    /* Outra pessoa assumiu a conta: a tela mostra quem está recebendo */
    if (frente.conta === k && err.status === 409 && FR_SENDO_RECEBIDA.test(err.message)) {
      Object.assign(k, { estado: "outro", por: frQuemRecebe(err.message) });
      clearInterval(frente.renovar);
      frPintarContas({ forcar: true });
    }
    return toast(err.message, "info");
  }
  const onde = k.tipo === "mesa" ? `na ${Fomito.comandas.mesaTexto(k.id)}` : `no pedido #${k.id}`;
  if (r?.repetido) toast(`${o.nome} já estava acrescentado ${onde} ${frQuando(r.repetidoEm)}. Confira antes de acrescentar novamente.`, "info");
  else toast(`${o.nome} acrescentado ${onde}`, "check");
  frPintarContas();
  $("#frBuscaConta")?.focus();
}

/* Tirar um item acrescentado na retirada (07/12), com motivo: "Cancelar pedidos e mesas" (o servidor confere de novo) */
async function frTirarAcrescimo(id) {
  const k = frente.conta;
  const alvo = frAlvoConta();
  if (!k || k.tipo !== "pedido" || k.estado !== "minha" || !alvo) return;
  const a = (alvo.p.acrescimos || []).find((x) => x.id === id && !x.tirado);
  if (!a) return;
  const nomes = frNomesAcrescimo(a);
  const resp = await Fomito.dialogo({
    titulo: `Tirar do pedido #${k.id}?`,
    topo: `
      <div class="cancelar-mesa">
        <div class="cancelar-mesa__itens">${frEsc(nomes)}</div>
        <div class="entre"><span>Valor retirado do pedido</span><strong class="num">− ${moeda(frValorAcrescimo(a))}</strong></div>
      </div>
      <p class="suave dialogo__texto">O item sai do pedido e o total é atualizado. Ficam registrados quem tirou, o horário e o motivo.</p>`,
    campos: [{ id: "motivo", rotulo: "Motivo", tipo: "textarea", obrigatorio: true, max: 200, placeholder: "Ex.: o cliente desistiu do item" }],
    confirmar: "Remover do pedido", cancelar: "Cancelar", perigo: true,
  });
  if (!resp) return;
  try {
    await Fomito.acao("POST", `/frente/pedidos/${k.id}/tirar`, { acrescimo: id, motivo: resp.motivo }, { tempo: FR_TEMPO_MS });
  } catch (err) { return toast(err.message, "info"); }
  toast(`${nomes} removido do pedido #${k.id}`, "check");
  frPintarContas({ forcar: true });
}

/* Receber a conta aberta: mesa → fechar a comanda; retirada em preparo → pagar (uma forma); retirada pronta → avançar
   com as formas. Sempre com o total mostrado (esperado). 409 (a conta mudou ou outra pessoa está recebendo): recarrega e avisa. */
async function frReceberConta() {
  const k = frente.conta;
  const alvo = frAlvoConta();
  if (!k || !alvo || k.estado !== "minha") return;
  if (!Fomito.turno.conferir({ novo: false })) return;
  const permitido = Fomito.ajusteValor.permitido() && !alvo.ajusteFixo;
  const aj = permitido ? frCalcAjuste(frente.contaAjuste, alvo.total) : { ativo: false, dif: 0, cobrado: alvo.cobrarFixo ?? alvo.total };
  if (aj.erro) return toast(aj.erro, "info");
  const ajuste = aj.ativo && Math.abs(aj.dif) >= 0.005 ? { cobrado: aj.cobrado, motivo: frente.contaAjuste.motivo.trim() } : null;
  const total = alvo.ajusteFixo ? alvo.cobrarFixo : aj.cobrado;
  const esperado = alvo.tipo === "mesa" ? alvo.total : Fomito.pedidos.aCobrar(alvo.p);
  const sv = alvo.tipo === "mesa" ? Fomito.comandas.servico(alvo.c) : null; // lote 9c: o serviço em linha à parte
  const resumo = [...(sv ? [["Consumo", Fomito.comandas.total(alvo.c)], [Fomito.comandas.textoServico(sv) + (sv.aplicado ? "" : " · retirado"), sv.valor || 0]] : [["Subtotal", alvo.total]]), ...(alvo.ajusteFixo ? [[alvo.ajusteFixo.dif < 0 ? "Desconto do pedido" : "Acréscimo do pedido", alvo.ajusteFixo.dif]] : []), ...(ajuste ? [[aj.dif < 0 ? "Desconto" : "Acréscimo", aj.dif]] : [])];
  const umaForma = alvo.tipo === "pedido" && alvo.p.status !== "pronto";
  const limpa = (x) => (x.forma === "convenio" ? { forma: "convenio", valor: x.valor, telefone: x.telefone } : { forma: x.forma, valor: x.valor, ...(x.forma === "dinheiro" ? { recebido: x.recebido } : {}), caixa: x.caixa });
  const r = await janelaReceber({
    titulo: `Receber · ${alvo.titulo}`,
    resumo,
    total,
    umaForma,
    canal: alvo.tipo === "mesa" ? "mesa" : "balcao",
    convenio: alvo.tipo === "mesa" && !ajuste ? { tipo: "mesa" } : null,
    comprovante: true,
    botao: alvo.tipo === "mesa" ? "Receber e fechar a conta" : alvo.p.status === "pronto" ? "Receber e entregar" : "Registrar pagamento",
    enviar: async (partes) => {
      frente.recebida = `${k.tipo}:${k.id}`; // a lista atualiza antes da resposta: sem o aviso "fechada em outro aparelho"
      const op = { tempo: FR_TEMPO_MS };
      try {
        if (alvo.tipo === "mesa") return await Fomito.acao("POST", `/comandas/${alvo.c.mesa}/fechar`, { pagamentos: partes.map(limpa), pessoas: 1, ajuste, esperado, abertaEm: alvo.c.abertaEm }, op); // Lote 3C: qual comanda
        if (umaForma) {
          const x = partes[0];
          return await Fomito.acao("POST", `/pedidos/${alvo.p.num}/pagar`, { forma: x.forma, recebido: x.recebido, caixa: x.caixa, ajuste, esperado }, op);
        }
        return await Fomito.acao("POST", `/pedidos/${alvo.p.num}/avancar`, { de: "pronto", pagamentos: partes.map(limpa), ajuste, esperado }, op);
      } catch (err) {
        frente.recebida = null; // não recebeu: se a conta sumir depois, o aviso "fechada em outro aparelho" volta a valer
        throw err;
      }
    },
    /* A janela fecha só quando a conta mudou, outra pessoa está recebendo ou a conta não existe mais (404).
       Os outros erros (ex.: limite do convênio, caixa sem a forma) aparecem na janela, com as partes mantidas. */
    aoErro: (err) => {
      const fecha = err.status === 404 || (err.status === 409 && (/A conta mudou|fechada e reaberta/.test(err.message) || FR_SENDO_RECEBIDA.test(err.message)));
      if (!fecha) return false;
      toast(err.message, "info");
      frente.assinaturaDetalhe = "";
      Fomito.sincronizar().catch(() => {}).then(() => {
        if (err.status === 404) frente.conta = null;
        else if (FR_SENDO_RECEBIDA.test(err.message)) Object.assign(k, { estado: "outro", por: frQuemRecebe(err.message) });
        frPintarContas({ forcar: true });
      });
      return true;
    },
  });
  if (!r) return;
  clearInterval(frente.renovar);
  frente.conta = null;
  frente.recebida = null; // já usada (a atualização da lista chegou durante o envio)
  frente.contaAjuste = frAjusteNovo();
  const troco = r.partes.reduce((s, x) => s + (x.troco || 0), 0);
  if (alvo.tipo === "pedido") {
    pedidosSincronizados();
    if (r.imprimir) alertas.imprimirCupom(Fomito.pedidos.completar(r.resultado));
  } else if (r.imprimir) alertas.imprimirConta(r.resultado); // a comanda fechada: mesa, itens, total, formas, recebido e troco
  toast(`${alvo.titulo} ${alvo.tipo === "mesa" ? "paga e liberada" : umaForma ? "paga" : "paga e entregue"}${troco ? ` · troco ${moeda(troco)}` : ""}`, "check");
  frPintarContas({ forcar: true });
}

/* ---------- 5b. RECEBER VÁRIAS CONTAS JUNTAS (decisão do dono, 07/12; PLANO, seção 26) ----------
   "Receber várias juntas" liga o modo de marcar: a pessoa marca duas ou mais contas (retiradas não pagas e mesas) e recebe
   num pagamento só, na janela de receber de sempre (várias formas, falta receber, troco, caixa por forma), com o total
   somado e a lista das contas. O servidor (POST /frente/receber-juntas) recebe tudo numa transação e divide o pagamento
   entre as contas (regra em src/servicos.js, dividirPartes: a mais antiga primeiro, forma por forma, o dinheiro por último).
   Todas as marcadas são reservadas por quem recebe, com a renovação de sempre; a que está em recebimento em outro computador
   fica de fora e a tela diz qual. Ao sair (fechar a janela, Cancelar, trocar de aba ou de página), libera todas.
   Sem desconto ou acréscimo na hora e sem convênio no conjunto; com retirada ainda não pronta, uma forma só. */
const FR_JUNTAS_REGRAS = "No recebimento conjunto não há desconto, acréscimo nem convênio. Para isso, receba a conta sozinha.";
function frAlvoJunta(x) {
  if (x.tipo === "mesa") return { ...x, rotulo: Fomito.comandas.mesaTexto(x.id), valor: frArred(Fomito.comandas.totalComServico(x.c)), desde: x.c.abertaEm || 0, umaForma: false };
  return { ...x, rotulo: `Pedido #${x.id}`, valor: Fomito.pedidos.aCobrar(x.p), desde: x.p.criadoEm || 0, umaForma: x.p.status !== "pronto" };
}
/** As contas marcadas que ainda estão na lista, na ordem do servidor (a mais antiga primeiro) */
function frAlvosJuntas() {
  if (!frente.juntas) return [];
  return frContas().filter((x) => frente.juntas.marcadas.includes(x.chave)).map(frAlvoJunta).sort((a, b) => a.desde - b.desde);
}
/** Tira das marcadas as contas que saíram da lista (pagas ou fechadas em outro aparelho) */
function frAcertarJuntas(lista) {
  if (!frente.juntas) return;
  const chaves = new Set(lista.map((x) => x.chave));
  frente.juntas.marcadas = frente.juntas.marcadas.filter((k) => chaves.has(k));
}
/* Dinheiro final (07/12, A2): no máximo uma retirada não pronta no conjunto (o servidor recusa mais: a fixa da taxa
   precisa ficar numa conta que não se cancela). Devolve o aviso, ou "" quando está tudo certo. */
function frJuntasNaoProntas(alvos) {
  const nums = alvos.filter((x) => x.umaForma).map((x) => `#${x.id}`);
  if (nums.length < 2) return "";
  return `Os pedidos ${nums.slice(0, -1).join(", ")} e ${nums[nums.length - 1]} ainda não estão prontos. No recebimento conjunto entra só uma retirada que não está pronta: desmarque as outras e receba-as sozinhas ou quando ficarem prontas.`;
}
function frDetalheJuntas() {
  const alvos = frAlvosJuntas();
  const total = frArred(alvos.reduce((s, x) => s + x.valor, 0));
  const umaForma = alvos.some((x) => x.umaForma);
  const demais = frJuntasNaoProntas(alvos);
  const porServir = alvos.filter((x) => x.tipo === "mesa" && (Fomito.comandas.faltaServir?.(x.c).length || 0)).map((x) => x.rotulo);
  const bloqueio = alvos.length < 2 ? "Marque pelo menos duas contas" : demais ? "Deixe só uma retirada não pronta" : porServir.length ? "Falta servir" : "";
  return `
    <div class="entre"><h2 class="frente-resumo__titulo">Receber juntas</h2><button type="button" class="link frente-link" data-fr-juntas-sair>Cancelar</button></div>
    ${alvos.length
    ? `<div class="frente-itens">${alvos.map((x) => `<div class="frente-item"><span class="corta">${frEsc(x.rotulo)}${x.tipo === "pedido" ? ` <span class="fraco pequeno">· ${frEsc(nomeDoCliente(x.p))}</span>` : ""}</span><span class="num">${moeda(x.valor)}</span></div>`).join("")}</div>`
    : Fomito.vazio("Marque na lista as contas que o cliente vai pagar juntas.", { icone: "conta", classe: "estado-vazio--compacto" })}
    <span class="pequeno fraco" title="${frEsc(FR_JUNTAS_REGRAS + (umaForma ? " Com retirada ainda não pronta, o pagamento é em uma forma só." : ""))}">Sem desconto, acréscimo ou convênio${umaForma ? " · pagamento em uma forma só" : ""}.</span>
    ${demais ? `<p class="form-erro" role="alert">${frEsc(demais)}</p>` : ""}
    ${porServir.length ? `<p class="form-erro" role="alert">${frEsc(porServir.join(", "))} ainda ${porServir.length === 1 ? "tem" : "têm"} pedido para servir. A conta da mesa só fecha depois que tudo for servido: desmarque a mesa ou espere servir.</p>` : ""}
    <div class="entre frente-total"><span class="forte">Total</span><span class="frente-total__valor num">${moeda(total)}</span></div>
    <button type="button" class="btn btn--destaque btn--bloco" data-fr-juntas-receber ${bloqueio ? "disabled" : ""}>${bloqueio || `Receber juntas (${alvos.length}) · ${moeda(total)}`}</button>`;
}
function frEntrarJuntas() {
  frSoltarConta();
  frente.contaAjuste = frAjusteNovo();
  frente.juntas = { marcadas: [], reservadas: [], renovar: null, enviando: false };
  frPintarContas({ forcar: true });
}
function frMarcarJunta(chave) {
  const j = frente.juntas;
  if (!j || j.enviando) return;
  j.marcadas = j.marcadas.includes(chave) ? j.marcadas.filter((k) => k !== chave) : [...j.marcadas, chave];
  frPintarContas({ forcar: true });
}
/** Libera as contas reservadas pelo conjunto (fechou a janela, saiu da aba ou da página) */
function frSoltarJuntas({ pagina = false } = {}) {
  const j = frente.juntas;
  if (!j) return;
  clearInterval(j.renovar);
  j.renovar = null;
  for (const x of j.reservadas) frPost("/frente/liberar", { [x.tipo]: x.id }, { manter: pagina }).catch(() => {});
  j.reservadas = [];
}
function frSairJuntas({ pintar = false } = {}) {
  if (!frente.juntas || frente.juntas.enviando) return;
  frSoltarJuntas();
  frente.juntas = null;
  if (pintar) frPintarContas({ forcar: true });
}
/** Reserva as contas marcadas; devolve as reservadas e diz quais ficaram de fora (ex.: em recebimento em outro computador) */
async function frReservarJuntas(alvos) {
  const j = frente.juntas;
  const ok = [];
  const fora = [];
  for (const x of alvos) {
    try {
      await frPost("/frente/reservar", { [x.tipo]: x.id });
      ok.push(x);
    } catch (err) {
      fora.push(FR_SENDO_RECEBIDA.test(err.message) ? `${x.rotulo} (em recebimento com ${frQuemRecebe(err.message) || "outra pessoa"})` : `${x.rotulo} (${err.message})`);
    }
  }
  j.reservadas = ok.map((x) => ({ tipo: x.tipo, id: x.id }));
  if (fora.length) {
    j.marcadas = j.marcadas.filter((k) => ok.some((x) => x.chave === k));
    toast(`Fora do recebimento conjunto: ${fora.join("; ")}`, "info");
  }
  return ok;
}
/* As formas que valem em todas as contas do conjunto: Frente de caixa, mesa (com mesa) e balcão (com retirada não pronta) */
/* Revisão (07/12): só mesas, as formas da mesa (como no servidor) */
const frCanaisJuntas = (alvos) => (alvos.every((x) => x.tipo === "mesa") ? ["mesa"]
  : ["frente", ...(alvos.some((x) => x.tipo === "mesa") ? ["mesa"] : []), ...(alvos.some((x) => x.umaForma) ? ["balcao"] : [])]);

async function frReceberJuntas() {
  const j = frente.juntas;
  if (!j || j.enviando) return;
  if (frAlvosJuntas().length < 2) return toast("Marque pelo menos duas contas para receber juntas.", "info");
  if (frJuntasNaoProntas(frAlvosJuntas())) return toast(frJuntasNaoProntas(frAlvosJuntas()), "info");
  if (!Fomito.turno.conferir({ novo: false })) return;
  j.enviando = true;
  let reservadas;
  try { reservadas = await frReservarJuntas(frAlvosJuntas()); } finally { j.enviando = false; }
  if (reservadas.length < 2) {
    frSoltarJuntas();
    toast("Para receber juntas, marque pelo menos duas contas livres.", "info");
    return frPintarContas({ forcar: true });
  }
  clearInterval(j.renovar);
  j.renovar = setInterval(() => { for (const x of j.reservadas) frPost("/frente/reservar", { [x.tipo]: x.id }).catch(() => {}); }, FR_RENOVAR_MS);
  frPintarContas({ forcar: true });
  const alvos = frAlvosJuntas(); // os valores de agora
  const total = frArred(alvos.reduce((s, x) => s + x.valor, 0));
  /* Revisão (07/12): a mesa leva qual comanda a tela mostrava (abertaEm): fechada e reaberta com o mesmo total, 409 */
  const contas = alvos.map((x) => ({ tipo: x.tipo, id: x.id, esperado: x.valor, ...(x.tipo === "mesa" && x.c.abertaEm ? { abertaEm: x.c.abertaEm } : {}) }));
  const limpa = (x) => ({ forma: x.forma, valor: x.valor, ...(x.forma === "dinheiro" ? { recebido: x.recebido } : {}), caixa: x.caixa });
  j.enviando = true;
  const r = await janelaReceber({
    titulo: `Receber juntas · ${alvos.length} contas`,
    resumo: alvos.map((x) => [x.rotulo, x.valor]),
    total,
    umaForma: alvos.some((x) => x.umaForma),
    canal: frCanaisJuntas(alvos),
    comprovante: true,
    botao: "Receber as contas",
    /* Com a chave de envio: sem resposta, o mesmo envio devolve o que já foi gravado e nunca cobra duas vezes */
    enviar: (partes) => Fomito.comChave("frente-juntas", { contas, pagamentos: partes.map(limpa) },
      (corpo, op) => Fomito.acao("POST", "/frente/receber-juntas", corpo, { ...op, tempo: FR_TEMPO_MS })),
    /* A janela fecha quando uma conta mudou, outra pessoa está recebendo ou a conta não existe mais (nada foi gravado) */
    aoErro: (err) => {
      const fecha = err.status === 404 || (err.status === 409 && (/A conta mudou|fechada e reaberta/.test(err.message) || FR_SENDO_RECEBIDA.test(err.message)));
      if (!fecha) return false;
      toast(err.message, "info");
      Fomito.sincronizar().catch(() => {}).then(() => frPintarContas({ forcar: true }));
      return true;
    },
  });
  j.enviando = false;
  if (!r) { frSoltarJuntas(); return frPintarContas({ forcar: true }); }
  clearInterval(j.renovar);
  frente.juntas = null;
  const troco = r.partes.reduce((s, x) => s + (x.troco || 0), 0);
  pedidosSincronizados();
  if (r.imprimir) alertas.imprimirJuntas(r.resultado);
  toast(r.resultado?.repetido
    ? `Já estava registrado: as ${alvos.length} contas foram recebidas juntas ${frQuando(r.resultado.recebidoJunto?.em)}. Nada foi cobrado de novo.`
    : `${alvos.length} contas recebidas juntas${troco ? ` · troco ${moeda(troco)}` : ""}`, r.resultado?.repetido ? "info" : "check");
  frPintarContas({ forcar: true });
}

/* ---------- 6. AVISOS, ATUALIZAÇÃO E CLIQUES ---------- */
/* Mesa pediu a conta: aviso na tela e o som do painel (se o som estiver ligado), em qualquer página do painel */
let frMesasConta = null;
function frAvisarContaPedida() {
  const comConta = Fomito.comandas.abertas().filter((c) => c.pediuConta);
  const agora = new Set(comConta.map((c) => c.mesa));
  if (frMesasConta) {
    /* Quem mandou a conta pelo painel (ou pelo garçom embutido) não recebe o próprio aviso (revisão do lote 10) */
    const novas = comConta.filter((c) => !frMesasConta.has(c.mesa) && !(c.contaPedidaPor?.tipo !== "cliente" && c.contaPedidaPor?.quem && c.contaPedidaPor.quem === usuarioLogado.nome));
    if (novas.length) {
      const tocou = alertas.tocarAlerta();
      const som = Fomito.config.ler().som.ativo;
      const texto = (c) => (contaEnviadaPor(c) ? `${Fomito.comandas.mesaTexto(c.mesa)} enviada ao caixa por ${contaEnviadaPor(c)}` : `${Fomito.comandas.mesaTexto(c.mesa)} pediu a conta`);
      toast(`${novas.map(texto).join(" · ")}${som && !tocou ? " (clique na tela para liberar o som)" : ""}`, "conta");
    }
  }
  frMesasConta = agora;
}

document.addEventListener("fomito:estado", () => {
  frAvisarContaPedida();
  if (!frVisivel()) return;
  const caixa = $("#frCaixa");
  if (caixa) { const html = frLinhaCaixa(); if (caixa.innerHTML !== html) caixa.innerHTML = html; }
  const n = frContas().length;
  const cont = $("#frContador");
  if (cont) { cont.textContent = n; cont.hidden = !n; }
  if (frente.aba === "venda") {
    if (frAssinaturaVenda() !== frente.assinaturaVenda) frPintarVenda();
    return;
  }
  /* A conta aberta sumiu (paga ou fechada em outro aparelho) */
  if (frente.conta && !frAlvoConta()) {
    const chave = `${frente.conta.tipo}:${frente.conta.id}`;
    const titulo = frente.conta.tipo === "mesa" ? Fomito.comandas.mesaTexto(frente.conta.id) : `pedido #${frente.conta.id}`;
    clearInterval(frente.renovar);
    frente.conta = null;
    if (frente.recebida !== chave) toast(`A conta da ${titulo} foi recebida ou fechada em outro aparelho.`, "info");
    frente.recebida = null;
  }
  frPintarContas();
});
/* O "há 5 min" da lista anda sozinho */
setInterval(() => { if (frente.aba === "contas" && frVisivel()) frPintarContas(); }, 30000);

/* Fechou a aba ou o navegador: libera a conta (o servidor também solta sozinho em 2 minutos) */
window.addEventListener("pagehide", () => { frSoltarConta({ pagina: true }); frSoltarJuntas({ pagina: true }); });
/* Voltou para a página guardada pelo navegador (pageshow com persisted): a conta que estava aberta é reservada de novo */
window.addEventListener("pageshow", (e) => {
  if (!e.persisted || !frente.conta || !frVisivel()) return;
  frente.conta.estado = "reservando";
  frPintarContas({ forcar: true });
  frReservar(false);
});

document.addEventListener("input", (e) => {
  if (!e.target.closest?.('[data-secao="frente"].secao')) return;
  if (e.target.matches("[data-fr-busca]")) return frDigitouBusca(e.target);
  if (e.target.matches("[data-fr-cliente-nome]")) { if (frente.venda.cliente && !frente.venda.pendente) frente.venda.cliente.nome = e.target.value; return; }
  const ctx = e.target.closest("[data-fr-ctx]")?.dataset.frCtx;
  if (!ctx) return;
  if (ctx === "venda" && frente.venda.pendente) return;
  const a = frAjusteDe(ctx);
  if (e.target.matches("[data-fr-ajuste-valor]")) a.valor = e.target.value;
  else if (e.target.matches("[data-fr-ajuste-motivo]")) a.motivo = e.target.value;
  else return;
  const limpar = e.target.closest("[data-fr-ajuste]")?.querySelector("[data-fr-ajuste-limpar]");
  if (limpar) limpar.hidden = !(a.valor || a.motivo);
  frPintarTotais(ctx);
});
document.addEventListener("keydown", (e) => {
  if (e.target.matches?.("[data-fr-busca]")) frTeclaBusca(e, e.target);
});
/* As sugestões fecham quando o campo perde o foco (o clique numa sugestão não tira o foco: mousedown abaixo) */
document.addEventListener("focusout", (e) => {
  if (!e.target.matches?.("[data-fr-busca]")) return;
  const campo = e.target;
  setTimeout(() => {
    if (document.activeElement === campo) return;
    const ul = campo.parentElement?.querySelector(".frente-sugestoes");
    if (ul) ul.hidden = true;
    campo.setAttribute("aria-expanded", "false");
  }, 120);
});
document.addEventListener("focusin", (e) => {
  if (e.target.matches?.("[data-fr-busca]") && e.target.value.trim()) frDigitouBusca(e.target);
});
document.addEventListener("mousedown", (e) => {
  if (e.target.closest?.(".frente-sugestoes")) e.preventDefault();
});

document.addEventListener("click", (e) => {
  if (!e.target.closest?.('[data-secao="frente"].secao')) return;
  const sug = e.target.closest("[data-fr-sug]");
  if (sug) {
    const campo = sug.closest("[data-fr-busca-caixa]").querySelector("[data-fr-busca]");
    return frEscolherSugestao(campo, Number(sug.dataset.frSug));
  }
  const aba = e.target.closest("[data-fr-aba]");
  if (aba) return frTrocarAba(aba.dataset.frAba);
  if (e.target.closest("[data-fr-movimentacao]")) return janelaNovaMov();
  if (e.target.closest("[data-fr-lancar]")) return abrirLancarPedido({ modo: "balcao" });

  /* Nova venda */
  const passo = e.target.closest("[data-fr-qtd]");
  if (passo) {
    if (frVendaTravada()) return;
    const l = frente.venda.linhas[Number(passo.dataset.frQtd)];
    if (l) l.qtd = Math.max(1, Math.min(99, l.qtd + Number(passo.dataset.passo)));
    return frPintarVenda();
  }
  const rem = e.target.closest("[data-fr-remover]");
  if (rem) { if (frVendaTravada()) return; frente.venda.linhas.splice(Number(rem.dataset.frRemover), 1); frPintarVenda(); return $("#frBuscaVenda")?.focus(); }
  if (e.target.closest("[data-fr-limpar]")) return frLimparVenda();
  if (e.target.closest("[data-fr-cliente-trocar]")) {
    if (frVendaTravada()) return;
    frente.venda.cliente = null;
    $("#frClienteVenda").innerHTML = frBlocoCliente();
    frPintarTotais("venda");
    return $("#frBuscaCliente")?.focus();
  }

  /* Desconto ou acréscimo (Nova venda e conta) */
  const ctx = e.target.closest("[data-fr-ctx]")?.dataset.frCtx;
  const segTipo = e.target.closest("[data-fr-ajuste-tipo]");
  const segModo = e.target.closest("[data-fr-ajuste-modo]");
  if (ctx && (segTipo || segModo)) {
    if (ctx === "venda" && frVendaTravada()) return;
    const a = frAjusteDe(ctx);
    if (segTipo) a.tipo = segTipo.dataset.frAjusteTipo;
    if (segModo) a.modo = segModo.dataset.frAjusteModo;
    const bloco = e.target.closest("[data-fr-ajuste]");
    bloco.outerHTML = frBlocoAjuste(ctx);
    frPintarTotais(ctx);
    return $(`[data-fr-ctx="${ctx}"] [data-fr-ajuste-valor]`)?.focus();
  }
  if (ctx && e.target.closest("[data-fr-ajuste-limpar]")) {
    if (ctx === "venda" && frVendaTravada()) return;
    if (ctx === "venda") frente.venda.ajuste = frAjusteNovo(); else frente.contaAjuste = frAjusteNovo();
    e.target.closest("[data-fr-ajuste]").outerHTML = frBlocoAjuste(ctx);
    return frPintarTotais(ctx);
  }
  const receber = e.target.closest("[data-fr-receber]");
  if (receber) return receber.dataset.frReceber === "venda" ? frReceberVenda() : frReceberConta();

  /* Contas para receber */
  if (e.target.closest("[data-fr-juntas]")) return frEntrarJuntas();
  if (e.target.closest("[data-fr-juntas-sair]")) return frSairJuntas({ pintar: true });
  if (e.target.closest("[data-fr-juntas-receber]")) return frReceberJuntas();
  const conta = e.target.closest("[data-fr-conta]");
  if (conta && frente.juntas) return frMarcarJunta(conta.dataset.frConta);
  if (conta) { const [tipo, id] = conta.dataset.frConta.split(":"); return frAbrirConta(tipo, Number(id)); }
  if (e.target.closest("[data-fr-conta-fechar]")) { frSoltarConta(); frente.contaAjuste = frAjusteNovo(); return frPintarContas({ forcar: true }); }
  if (e.target.closest("[data-fr-assumir]")) return frReservar(true);
  const tirarAcrescimo = e.target.closest("[data-fr-tirar-acrescimo]");
  if (tirarAcrescimo) return frTirarAcrescimo(tirarAcrescimo.dataset.frTirarAcrescimo);
  const servico = e.target.closest("[data-fr-servico]");
  if (servico && frente.conta?.tipo === "mesa" && frente.conta.estado === "minha") {
    const aplicar = servico.dataset.frServico === "1";
    servico.disabled = true;
    return Fomito.comandas.servicoNaConta(frente.conta.id, aplicar)
      .then(() => { toast(aplicar ? "Serviço incluído na conta" : "Serviço retirado da conta", "check"); frPintarContas({ forcar: true }); })
      .catch((err) => { servico.disabled = false; toast(err.message, "info"); });
  }
  if (e.target.closest("[data-fr-reservar]")) { frente.conta.estado = "reservando"; frPintarContas({ forcar: true }); return frReservar(false); }
});

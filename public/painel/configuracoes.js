/* ==========================================================================
   FOMITO · CONFIGURAÇÕES: AS ABAS E O "SALVAR ALTERAÇÕES" (reorganização de 07/12/2026, pedido do dono)
   --------------------------------------------------------------------------
   Sem tela (nada de DOM): quem vê cada aba, os rascunhos e o que o botão "Salvar alterações" manda para cada rota.
   Testado em test/telas-configuracoes.test.js. As telas das abas ficam em painel.js (Loja, Impressora e som, WhatsApp e
   Sua marca), formas.js (Pagamentos e Mesa) e financeiro.js (Caixas). Carregado antes deles.

   Uma linha de abas, na ordem de montar a loja. Cada aba aparece só para quem pode usá-la:
     • Pagamentos (formas de pagamento e "Como mostrar a taxa"): só o administrador (rotas /financeiro/formas e
       /financeiro/taxa-modo; decidem em qual caixa o dinheiro entra e quanto sai de taxa);
     • as outras: quem tem "Configurações" (tela.configuracoes), a mesma permissão das rotas delas.
   A antiga página "Configurações › Caixa" (seção contas) virou a aba Caixas: ?secao=contas abre esta aba (painel.js).

   Um jeito só de salvar: os campos simples (Loja, "Como mostrar a taxa", Mesa, Impressora e som, WhatsApp e Sua marca)
   vão pela faixa "Salvar alterações"; os cadastros (formas, caixas e categorias) continuam em janela.
   Cada rascunho guarda o valor de quando foi criado ("de"). O Salvar só manda o que a pessoa mudou; o que ela não mexeu vai
   com o valor de agora do servidor. Assim um rascunho velho nunca regrava a taxa (ou o serviço, ou o horário) antiga.
   ========================================================================== */

/* [id, ícone, nome, quem vê ("admin" = só o administrador; "config" = quem tem Configurações)] */
const ABAS_CONFIG = [
  ["loja", "loja", "Loja", "config"],
  ["pagamentos", "cartao", "Pagamentos", "admin"],
  ["caixas", "dinheiro", "Caixas", "config"],
  ["mesa", "mesa", "Mesa", "config"],
  ["impressao", "impressora", "Impressora e som", "config"],
  ["whatsapp", "whatsapp", "WhatsApp", "config"],
  ["marca", "paleta", "Sua marca", "config"],
];
/* Abas com a faixa "Salvar alterações" (Caixas só tem cadastros, que salvam na janela) */
const ABAS_COM_FAIXA = ["loja", "pagamentos", "mesa", "impressao", "whatsapp", "marca"];
/* Abas que mostram cadastros do caixa (fin.contas, fin.categorias e fin.formasCfg, de financeiro.js) */
const ABAS_COM_CADASTRO = ["pagamentos", "caixas"];

/** A pessoa pode usar esta aba? */
function podeAbaConfig(id) {
  const aba = ABAS_CONFIG.find(([x]) => x === id);
  if (!aba) return false;
  return aba[3] === "admin" ? souAdmin() : pode("tela.configuracoes");
}
/** As abas que a pessoa vê, na ordem (nenhuma: a página não abre) */
const abasConfigVisiveis = () => ABAS_CONFIG.filter(([id]) => podeAbaConfig(id));

/* ---------- Valores ---------- */
/* Taxa em reais: só números, com até 2 casas depois da vírgula (o mesmo formato que o servidor exige) */
const TAXA_EM_REAIS = /^\d+([.,]\d{1,2})?$/;
const centavosDe = (t) => Math.round(Number(String(t).replace(",", ".")) * 100);
const reaisCampo = (n) => (Number(n) || 0).toFixed(2).replace(".", ",");
/** "10" · "12,5" · "12.5%" → pontos-base (1000 = 10%); NaN se inválido */
function pontosBase(t) {
  const s = String(t ?? "").trim().replace("%", "").trim().replace(",", ".");
  if (!s) return NaN;
  return /^\d+(\.\d{1,2})?$/.test(s) ? Math.round(Number(s) * 100) : NaN;
}
const pctCampo = (bp) => String((Number(bp) || 0) / 100).replace(".", ",");
const SERVICO_MAX = 3000; // 30%, o mesmo limite do servidor (src/servico.js)

/* ---------- Rascunhos (um por rota) ---------- */
/* Loja › Contato e endereço e Horário (PUT /cardapio, como antes). O endereço vai sempre inteiro: mexeu na rua, vão
   rua, número, bairro e cidade (o servidor monta o endereço completo com os quatro) */
const CAMPOS_ENDERECO = ["rua", "numero", "bairro", "cidade"];
const CAMPOS_LOJA = [...CAMPOS_ENDERECO, "telefone", "abre", "fecha", "dias", "mapa"];
const valorLoja = (campo, v) => (campo === "dias" ? JSON.stringify([...(v || [])].map(Number).sort()) : String(v ?? ""));

/** Os campos da loja para a tela. Endereço antigo num campo só ("Av. Brasil, 1500, Centro") é separado em rua, número e bairro */
function lojaParaTela(lanchonete) {
  const l = lanchonete || {};
  const campos = Object.fromEntries(CAMPOS_LOJA.map((c) => [c, c === "dias" ? [...(l.dias || [])] : l[c] ?? ""]));
  if (!campos.rua && l.endereco) {
    const m = l.endereco.match(/^(.*?),\s*(\d+\w*|s\/?n)\s*(?:,\s*(.*))?$/i);
    if (m) Object.assign(campos, { rua: m[1].trim(), numero: m[2], bairro: (m[3] || "").trim() });
    /* Endereço que era só a cidade ("Jaborandi/SP"): não vira rua (aparecia "Jaborandi/SP, Jaborandi/SP") */
    else if (l.endereco.trim() !== String(l.cidade || "").trim()) campos.rua = l.endereco;
  }
  return campos;
}
const novoRascunhoLoja = (lanchonete) => { const campos = lojaParaTela(lanchonete); return { ...structuredClone(campos), de: campos }; };
/** Campos da loja que a pessoa mudou ({} = nada). Mexeu em algum do endereço: vão os quatro */
function lojaMudada(r) {
  if (!r) return {};
  const mudou = (c) => valorLoja(c, r[c]) !== valorLoja(c, r.de[c]);
  const campos = CAMPOS_LOJA.filter(mudou);
  if (campos.some((c) => CAMPOS_ENDERECO.includes(c))) campos.push(...CAMPOS_ENDERECO.filter((c) => !campos.includes(c)));
  return Object.fromEntries(campos.map((c) => [c, c === "dias" ? [...r[c]].map(Number) : String(r[c] ?? "").trim()]));
}

/* Loja › Entrega (PUT /loja/entrega): taxa única para a cidade e tempo estimado */
function novoRascunhoEntrega(lanchonete) {
  const de = { taxaEntrega: Number(lanchonete?.taxaEntrega || 0), tempoEntrega: String(lanchonete?.tempoEntrega || "") };
  return { taxaEntrega: reaisCampo(de.taxaEntrega), tempoEntrega: de.tempoEntrega, de };
}
const taxaMudada = (r) => { const t = String(r.taxaEntrega ?? "").trim(); return !TAXA_EM_REAIS.test(t) || centavosDe(t) !== Math.round(r.de.taxaEntrega * 100); };
const tempoMudado = (r) => String(r.tempoEntrega ?? "").trim() !== String(r.de.tempoEntrega).trim();

/* Mesa › Serviço da mesa (PUT /config/servico; só os campos mudados) */
function novoRascunhoServico(servico) {
  const de = { ativo: servico?.ativo === true, bp: Number.isFinite(Number(servico?.bp)) ? Number(servico.bp) : 1000, modo: servico?.modo === "opcional" ? "opcional" : "incluso" };
  return { ativo: de.ativo, pct: pctCampo(de.bp), modo: de.modo, de };
}
/* Pagamentos › Como mostrar a taxa (PUT /financeiro/taxa-modo) */
const modoDaTaxa = (m) => (m === "relatorio" ? "relatorio" : "lancar");
const novoRascunhoTaxa = (modo) => ({ modo: modoDaTaxa(modo), de: modoDaTaxa(modo) });

/* As outras abas (Impressora e som, WhatsApp, Sua marca): a configuração inteira (PUT /config). O liga/desliga do som não
   entra na conta nem vai do rascunho: fica no sino do topo, neste computador (o PUT manda o valor que o servidor já tem) */
const marcaDaConfig = (c) => JSON.stringify({ ...c, som: { ...(c?.som || {}), ativo: undefined } });

/**
 * O rascunho volta a mostrar o servidor nos campos que a pessoa não mexeu (alguém mudou em outro aparelho).
 * Os campos mexidos ficam como ela deixou. Chamado ao desenhar a aba.
 */
function acompanharServidor({ loja, entrega, servico, taxa }, agora) {
  if (loja && agora.lanchonete) {
    const atual = lojaParaTela(agora.lanchonete);
    const intocado = (c) => valorLoja(c, loja[c]) === valorLoja(c, loja.de[c]);
    const grupos = [CAMPOS_ENDERECO, ...CAMPOS_LOJA.filter((c) => !CAMPOS_ENDERECO.includes(c)).map((c) => [c])];
    for (const grupo of grupos) {
      if (!grupo.every(intocado)) continue;
      for (const c of grupo) { loja[c] = structuredClone(atual[c]); loja.de[c] = structuredClone(atual[c]); }
    }
  }
  if (entrega && agora.lanchonete) {
    const taxaAgora = Number(agora.lanchonete.taxaEntrega || 0), tempoAgora = String(agora.lanchonete.tempoEntrega || "");
    if (!taxaMudada(entrega)) { entrega.de.taxaEntrega = taxaAgora; entrega.taxaEntrega = reaisCampo(taxaAgora); }
    if (!tempoMudado(entrega)) { entrega.de.tempoEntrega = tempoAgora; entrega.tempoEntrega = tempoAgora; }
  }
  if (servico && agora.servico) {
    const s = novoRascunhoServico(agora.servico).de;
    if (servico.ativo === servico.de.ativo) { servico.ativo = s.ativo; servico.de.ativo = s.ativo; }
    if (pontosBase(servico.pct) === servico.de.bp) { servico.pct = pctCampo(s.bp); servico.de.bp = s.bp; }
    if (servico.modo === servico.de.modo) { servico.modo = s.modo; servico.de.modo = s.modo; }
  }
  if (taxa && agora.taxaModo !== undefined && taxa.modo === taxa.de) { taxa.modo = modoDaTaxa(agora.taxaModo); taxa.de = taxa.modo; }
}

/**
 * O que o "Salvar alterações" manda, na ordem: Entrega, Serviço da mesa, modo da taxa, configuração e loja.
 * Tudo é conferido antes de enviar: com a taxa, o tempo ou o percentual inválidos, nada é salvo.
 * r: { loja, entrega, servico, taxa, config, configBase } (null: aba não aberta)
 * agora: { lanchonete, somAtivo } (o que o servidor tem agora)
 * Devolve { erro } ou { passos: [{ qual, metodo, url, corpo }] } (passos vazio: nada mudou).
 */
function planoSalvarConfig(r, agora) {
  const passos = [];
  const e = r.entrega;
  if (e && (taxaMudada(e) || tempoMudado(e))) {
    const taxa = String(e.taxaEntrega ?? "").trim(), tempo = String(e.tempoEntrega ?? "").trim();
    if (taxaMudada(e) && !taxa) return { erro: "Informe a taxa de entrega. Para frete grátis, use 0." };
    if (taxaMudada(e) && !TAXA_EM_REAIS.test(taxa)) return { erro: "Informe a taxa em reais, por exemplo 7,50." };
    const l = agora.lanchonete || {};
    passos.push({ qual: "entrega", metodo: "PUT", url: "/loja/entrega", corpo: {
      taxaEntrega: taxaMudada(e) ? taxa : Number(l.taxaEntrega || 0),
      tempoEntrega: tempoMudado(e) ? tempo : String(l.tempoEntrega || ""),
    } });
  }
  const s = r.servico;
  if (s) {
    const corpo = {};
    if (s.ativo !== s.de.ativo) corpo.ativo = s.ativo === true;
    const bp = pontosBase(s.pct);
    if (bp !== s.de.bp) {
      if (!Number.isFinite(bp) || bp > SERVICO_MAX) return { erro: "Informe o percentual do serviço entre 0 e 30, por exemplo 10." };
      corpo.bp = bp;
    }
    if (s.modo !== s.de.modo) corpo.modo = s.modo;
    if (Object.keys(corpo).length) passos.push({ qual: "servico", metodo: "PUT", url: "/config/servico", corpo });
  }
  if (r.taxa && r.taxa.modo !== r.taxa.de) passos.push({ qual: "taxa", metodo: "PUT", url: "/financeiro/taxa-modo", corpo: { modo: r.taxa.modo } });
  if (r.config && marcaDaConfig(r.config) !== r.configBase) {
    passos.push({ qual: "config", metodo: "PUT", url: "/config", corpo: { ...r.config, som: { ...r.config.som, ativo: agora.somAtivo !== false } } });
  }
  const loja = lojaMudada(r.loja);
  if (Object.keys(loja).length) passos.push({ qual: "loja", metodo: "PUT", url: "/cardapio", corpo: loja });
  return { passos };
}

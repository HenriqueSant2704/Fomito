/* ==========================================================================
   FOMITO · CONFIGURAÇÕES: AS ABAS E O "SALVAR ALTERAÇÕES" (reorganização de 07/12/2026, pedido do dono)
   --------------------------------------------------------------------------
   Sem tela (nada de DOM): quem vê cada aba, os rascunhos e o que o botão "Salvar alterações" manda para cada rota.
   Testado em test/telas-configuracoes.test.js. As telas das abas ficam em painel.js (Loja, Impressora e som, WhatsApp e
   Sua marca), formas.js (Pagamentos e Mesa) e financeiro.js (Caixas). Carregado antes deles.

   Uma linha de abas, na ordem de montar a loja. Cada aba aparece só para quem pode usá-la:
     • Pagamentos (formas de pagamento e "Como mostrar a taxa"): só o administrador (rotas /financeiro/formas e
       /financeiro/taxa-modo; decidem em qual caixa o dinheiro entra e quanto sai de taxa);
     • Financeiro (a chave que liga este sistema ao neorq Controle; mensalidade.js): só o administrador;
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
  ["financeiro", "conta", "Financeiro", "admin"],
];
/* Abas com a faixa "Salvar alterações" (Caixas só tem cadastros, que salvam na janela; Financeiro tem o botão Conectar) */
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
/* Loja › Contato e endereço e Horário (PUT /loja/funcionamento, com "Configurações"; decisão do dono de 07/12). O endereço
   vai sempre inteiro: mexeu na rua, vão rua, número, bairro e cidade (o servidor monta o endereço completo com os quatro);
   os que a pessoa não mexeu vão com o valor de agora do servidor */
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
/** Campos da loja que a pessoa mudou ({} = nada). Mexeu em algum do endereço: vão os quatro (os não mexidos, como estão
    no servidor agora: agoraLanchonete) */
function lojaMudada(r, agoraLanchonete) {
  if (!r) return {};
  const mudou = (c) => valorLoja(c, r[c]) !== valorLoja(c, r.de[c]);
  const campos = CAMPOS_LOJA.filter(mudou);
  const servidor = lojaParaTela(agoraLanchonete || r.de);
  const valor = (c) => (mudou(c) ? r[c] : servidor[c]);
  if (campos.some((c) => CAMPOS_ENDERECO.includes(c))) campos.push(...CAMPOS_ENDERECO.filter((c) => !campos.includes(c)));
  return Object.fromEntries(campos.map((c) => [c, c === "dias" ? [...valor(c)].map(Number) : String(valor(c) ?? "").trim()]));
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

/* As outras abas (Impressora e som, WhatsApp, Sua marca): a configuração (PUT /config, que grava a configuração inteira).
   O rascunho guarda a cópia de quando foi criado (base). No Salvar vão só as partes que a pessoa mudou (cada texto,
   cada cor, o volume...), sobre a configuração de agora do servidor: o que outro computador mudou nesse meio-tempo fica.
   O liga/desliga do som não conta: fica no sino do topo, neste computador (o PUT manda o valor que o servidor já tem) */
const ehObjeto = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const semSomAtivo = (c) => ({ ...c, som: { ...(c?.som || {}), ativo: undefined } });
/** Onde a cópia difere da base, folha por folha (as listas contam inteiras): [["marca", "corPrincipal"], ...] */
function diferencas(base, novo, caminho = [], saida = []) {
  if (ehObjeto(base) && ehObjeto(novo)) {
    for (const k of new Set([...Object.keys(base), ...Object.keys(novo)])) diferencas(base[k], novo[k], [...caminho, k], saida);
  } else if (JSON.stringify(base) !== JSON.stringify(novo)) saida.push(caminho);
  return saida;
}
function colocar(destino, caminho, valor) {
  let o = destino;
  caminho.slice(0, -1).forEach((k) => { if (!ehObjeto(o[k])) o[k] = {}; o = o[k]; });
  o[caminho.at(-1)] = structuredClone(valor);
}
const pegar = (obj, caminho) => caminho.reduce((o, k) => (o == null ? undefined : o[k]), obj);
/** As mudanças da pessoa (rascunho × base) aplicadas sobre a configuração de agora */
function configComMudancas(rascunho, base, agora) {
  const novo = structuredClone(agora);
  for (const c of diferencas(semSomAtivo(base), semSomAtivo(rascunho))) colocar(novo, c, pegar(rascunho, c));
  return novo;
}
const configMudou = (rascunho, base) => !!rascunho && !!base && diferencas(semSomAtivo(base), semSomAtivo(rascunho)).length > 0;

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

/* Nome de cada parte do Salvar nas mensagens, e quem pode gravá-la (a mesma regra da rota) */
const PARTES_SALVAR = {
  entrega: ["Entrega", "config"], servico: ["serviço da mesa", "config"], taxa: ["modo da taxa", "admin"],
  config: ["configurações", "config"], loja: ["contato, endereço e horário", "config"],
};

/**
 * O que o "Salvar alterações" manda, na ordem: Entrega, Serviço da mesa, modo da taxa, configuração e loja.
 * Tudo é conferido antes de enviar: com a taxa, o tempo ou o percentual inválidos, nada é salvo.
 * r: { loja, entrega, servico, taxa, config, configBase } (null: aba não aberta)
 * agora: { lanchonete, config, somAtivo } (o que o servidor tem agora)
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
  if (configMudou(r.config, r.configBase)) {
    const corpo = configComMudancas(r.config, r.configBase, agora.config || r.configBase);
    corpo.som = { ...(corpo.som || {}), ativo: agora.somAtivo !== false };
    passos.push({ qual: "config", metodo: "PUT", url: "/config", corpo });
  }
  const loja = lojaMudada(r.loja, agora.lanchonete);
  if (Object.keys(loja).length) passos.push({ qual: "loja", metodo: "PUT", url: "/loja/funcionamento", corpo: loja });
  return { passos };
}

/** As partes que a pessoa não pode gravar (a rota recusaria): nada é enviado se houver alguma */
const passosSemPermissao = (passos, { admin, podeConfig }) => passos.filter((p) => !(PARTES_SALVAR[p.qual][1] === "admin" ? admin : podeConfig));

/**
 * Envia os passos em ordem (enviar(passo) devolve a resposta ou lança o erro). Para no primeiro erro: os seguintes não vão.
 * aoSalvar(passo, resposta) é chamado a cada parte gravada (o painel tira essa parte do rascunho).
 * Devolve { salvos: [qual], falhou: qual|null, erro: mensagem|null }
 */
async function executarPlano(passos, enviar, aoSalvar = () => {}) {
  const salvos = [];
  for (const p of passos) {
    try {
      const resposta = await enviar(p);
      salvos.push(p.qual);
      aoSalvar(p, resposta);
    } catch (err) {
      return { salvos, falhou: p.qual, naoForam: passos.slice(passos.indexOf(p) + 1).map((x) => x.qual), erro: err?.message || "Não foi possível salvar. Tente novamente." };
    }
  }
  return { salvos, falhou: null, naoForam: [], erro: null };
}
const listaDePartes = (quais) => { const n = quais.map((q) => PARTES_SALVAR[q][0]); return n.length > 1 ? `${n.slice(0, -1).join(", ")} e ${n.at(-1)}` : n[0] || ""; };
/** "Salvo: Entrega e configurações. Não salvo: contato, endereço e horário (motivo)." */
function mensagemDoSalvar({ salvos, falhou, naoForam = [], erro }) {
  if (!falhou) return "Configurações salvas e aplicadas em todo o sistema";
  const motivo = String(erro || "").replace(/\.$/, "");
  return `${salvos.length ? `Salvo: ${listaDePartes(salvos)}. ` : ""}Não salvo: ${listaDePartes([falhou, ...naoForam])} (${motivo}).`;
}

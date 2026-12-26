// Etapa 4 · Permissões · lote 2: proteção das rotas e dos serviços, lerSessao com permissões e estado filtrado.
//   • Mapa de rotas: toda rota declara a guarda (src/auth.js) e ela bate com a tabela fixa abaixo.
//   • Matriz de equivalência: em TODAS as rotas, o atendente migrado (e o sem perfil) passa ou não passa como antes;
//     administrador, garçom, motoboy e quem não entrou também.
//   • Mudança de permissão vale na próxima requisição, sem novo login.
//   • Sem "Ver saldos" (caixa.saldos): nenhuma resposta leva saldo, esperado nem os totais do caixa aberto.
//   • financeiro.gerenciar, caixa.todos, estado filtrado (Visão geral, Configurações, Cardápio) e os perfis prontos.
// Atenção: zerar() não limpa "usuarios" nem "perfis": o teste limpa o que cria.
const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { zerar, pular, abrirGaveta } = require('./ajuda-banco');
const catalogo = require('../public/compartilhado/js/permissoes.js');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

const SUFIXO = String(Date.now()).slice(-6);

/* Rota → guarda de ANTES (commit f3b5029, antes deste lote) → guarda nova.
   Antes: publica (sem guarda), logado (qualquer pessoa da equipe), admin, balcao (admin e atendente),
   garcom (garçom, atendente e admin), motoboy (motoboy e admin). */
const TABELA = [
  ['GET /estado',                                        'publica', 'publica'],
  /* Visão geral redesenhada (07/12): os números saíram do /estado (antes iam só para quem tinha a Visão geral; o atendente migrado não tem) */
  ['GET /visao-geral',                                   'admin', 'pode tela.visao_geral'],
  ['POST /login',                                        'publica', 'publica'],
  ['POST /logout',                                       'publica', 'publica'],
  /* Notificações push (11/12): o aparelho liga, desliga e testa; o cliente sem login e a equipe usam as mesmas rotas */
  ['GET /push/chave',                                    'publica', 'publica'],
  ['POST /push/inscrever',                               'publica', 'publica'],
  ['POST /push/soltar-conta',                            'publica', 'publica'],
  ['POST /push/sair',                                    'publica', 'publica'],
  ['POST /push/teste',                                   'publica', 'publica'],
  ['POST /conta/senha',                                  'logado', 'perfis admin,atendente,garcom,motoboy'],
  ['POST /conta/sair-de-todos',                          'logado', 'perfis admin,atendente,garcom,motoboy'],
  ['GET /conta/ajuda',                                   'logado', 'perfis admin,atendente,garcom,motoboy'],
  ['POST /usuarios',                                     'admin', 'perfis admin'],
  ['PUT /usuarios/:usuario',                             'admin', 'perfis admin'],
  ['DELETE /usuarios/:usuario',                          'admin', 'perfis admin'],
  ['GET /usuarios',                                      'nova-admin', 'perfis admin'],
  /* Mensalidade do Fomito (15/12): só o administrador; desde 17/12 também quem tem "mensalidade.ver" (fora do padrão do atendente) */
  ['GET /mensalidade',                                   'nova-admin', 'pode mensalidade.ver'],
  ['GET /mensalidade/conexao',                           'nova-admin', 'perfis admin'],
  ['POST /mensalidade/conexao',                          'nova-admin', 'perfis admin'],
  ['POST /mensalidade/faturas/:id/comprovante',          'nova-admin', 'pode mensalidade.ver'],
  ['GET /mensalidade/faturas/:id/comprovante',           'nova-admin', 'pode mensalidade.ver'],
  ['GET /perfis',                                        'nova-admin', 'perfis admin'],
  ['POST /perfis',                                       'nova-admin', 'perfis admin'],
  ['PUT /perfis/:id',                                    'nova-admin', 'perfis admin'],
  ['DELETE /perfis/:id',                                 'nova-admin', 'perfis admin'],
  ['PUT /config',                                        'admin', 'pode tela.configuracoes'],
  ['PUT /cardapio',                                      'admin', 'pode tela.cardapio'],
  /* Etapa 5 (junção com a Etapa 4): serviço da mesa e aba Entrega de Configurações */
  ['PUT /config/servico',                                'admin', 'pode tela.configuracoes'],
  ['PUT /loja/entrega',                                  'admin', 'pode tela.configuracoes'],
  /* Configurações reorganizadas (decisão do dono, 07/12): contato, endereço e horário da aba Loja, com aviso às telas */
  ['PUT /loja/funcionamento',                            'admin', 'pode tela.configuracoes'],
  ['POST /loja/mesas',                                   'balcao', 'pode tela.comandas'],
  ['POST /loja/aberta',                                  'balcao', 'pode tela.pedidos'],
  ['GET /mesas/:numero/qr.svg',                          'balcao', 'pode tela.comandas'],
  ['GET /mesas/imprimir',                                'balcao', 'pode tela.comandas'],
  ['POST /whatsapp/conectar',                            'admin', 'pode tela.configuracoes'],
  ['GET /whatsapp/status',                               'admin', 'pode tela.configuracoes'],
  ['GET /whatsapp/envios',                               'admin', 'pode tela.configuracoes'],
  ['POST /whatsapp/desconectar',                         'admin', 'pode tela.configuracoes'],
  ['POST /whatsapp/teste',                               'admin', 'pode tela.configuracoes'],
  ['POST /cliente/entrar',                               'publica', 'publica'],
  ['POST /cliente/conferir',                             'publica', 'publica'],
  ['POST /cliente/senha/codigo',                         'publica', 'publica'],
  ['POST /cliente/cadastro/codigo',                      'publica', 'publica'], // cadastro com código (07/12)
  ['POST /cliente/senha',                                'publica', 'publica'],
  ['POST /cliente/sair',                                 'publica', 'publica'],
  ['PUT /cliente/nome',                                  'publica', 'publica'],
  ['GET /cliente/convenio',                              'publica', 'publica'], // Meu convênio (11/12): só a conta da sessão
  ['POST /cliente/telefone/codigo',                      'publica', 'publica'],
  ['POST /cliente/telefone/confirmar',                   'publica', 'publica'],
  ['POST /clientes/buscar',                              'publica', 'equipe(loja) tela.clientes|tela.frente|tela.pedidos'],
  ['POST /clientes',                                     'publica', 'equipe(loja) tela.clientes|tela.frente|tela.pedidos'],
  ['POST /clientes/novo',                                'balcao', 'pode tela.clientes|tela.frente'],
  ['DELETE /clientes/:telefone/enderecos/:id',           'balcao', 'pode tela.clientes'],
  ['POST /clientes/:telefone/bloquear',                  'admin', 'pode clientes.gerenciar'], // 11/12: bloquear e excluir cliente
  ['POST /clientes/:telefone/desbloquear',               'admin', 'pode clientes.gerenciar'],
  ['POST /clientes/:telefone/excluir',                   'admin', 'pode clientes.gerenciar'],
  ['GET /clientes/:telefone/historico',                  'balcao', 'pode tela.clientes'],
  ['GET /clientes/sumidos',                              'admin', 'pode clientes.reativacao'],
  ['POST /clientes/sumidos/enviar',                      'admin', 'pode clientes.reativacao'],
  ['POST /pedidos',                                      'publica', 'equipe(painel) tela.pedidos'],
  ['GET /pedidos/:num/impressao',                        'balcao', 'pode tela.pedidos'], // 07/12: a notinha completa (revisão do perfil Cozinha)
  ['POST /pedidos/:num/avancar',                         'balcao', 'pode tela.pedidos'],
  ['POST /pedidos/:num/ajuste',                          'admin', 'pode pedidos.desconto'],
  ['POST /pedidos/:num/pagar',                           'balcao', 'pode tela.pedidos'],
  ['POST /pedidos/:num/editar',                          'balcao', 'pode tela.pedidos'],
  ['POST /pedidos/:num/mesclar',                         'balcao', 'pode tela.pedidos'],
  ['GET /pedidos/:num/devolucao',                        'balcao', 'pode pedidos.cancelar'],
  ['POST /pedidos/:num/cancelar',                        'balcao', 'pode pedidos.cancelar'],
  ['POST /pedidos/sair',                                 'motoboy', 'perfis motoboy,admin'],
  ['POST /pedidos/:num/entregar',                        'motoboy', 'perfis motoboy,admin'],
  ['GET /avaliacoes/resumo',                             'publica', 'publica'],
  ['GET /avaliacoes/comentarios',                        'publica', 'publica'],
  ['POST /avaliacoes/comanda/:numero',                   'publica', 'publica'],
  ['POST /avaliacoes/:num',                              'publica', 'publica'],
  ['GET /avaliacoes',                                    'balcao', 'pode tela.avaliacoes'],
  ['POST /avaliacoes/:id/ocultar',                       'admin', 'pode avaliacoes.ocultar'],
  ['POST /comandas/lancar',                              'publica', 'equipe(salao) tela.comandas'],
  ['POST /comandas/entrar',                              'publica', 'publica'],
  ['POST /comandas/:mesa/palavra',                       'garcom', 'salao tela.comandas'],
  ['POST /comandas/:mesa/liberar',                       'garcom', 'salao tela.comandas'],
  ['POST /comandas/:mesa/rodadas/:i',                    'garcom', 'salao tela.comandas'],
  ['POST /comandas/conta',                               'publica', 'equipe(salao) tela.comandas|tela.frente'],
  ['POST /comandas/:mesa/rodadas/:i/itens/:j/tirar',     'balcao', 'pode tela.comandas'],
  ['POST /comandas/:mesa/rodadas/:i/cancelar',           'balcao', 'pode pedidos.cancelar'],
  ['POST /comandas/:mesa/cancelar',                      'balcao', 'pode pedidos.cancelar'],
  ['POST /comandas/:mesa/fechar',                        'garcom', 'salao tela.comandas|tela.frente'],
  ['POST /comandas/:mesa/receber-parte',                 'garcom', 'salao tela.comandas|tela.frente'],
  ['POST /comandas/:mesa/pagar-parte',                   'garcom', 'salao tela.comandas|tela.frente'], // 18/12: uma parte agora, o resto depois
  ['POST /comandas/:mesa/rodadas/:r/itens/:i/dividir',   'garcom', 'salao tela.comandas|tela.frente'],
  ['POST /comandas/:mesa/servico',                       'garcom', 'salao tela.comandas|tela.frente'], // Etapa 5: incluir ou retirar o serviço
  ['GET /convenios',                                     'balcao', 'pode tela.convenios'],
  ['GET /convenios/nomes',                               'garcom', 'salao tela.convenios|tela.pedidos|tela.comandas|tela.frente'],
  ['GET /convenios/:telefone',                           'balcao', 'pode tela.convenios'],
  ['PUT /convenios/:telefone',                           'admin', 'pode convenios.gerenciar'],
  ['POST /convenios/:telefone/receber',                  'balcao', 'pode tela.convenios'],
  ['POST /convenios/:telefone/estornar',                 'admin', 'pode convenios.gerenciar'],
  ['POST /convenios/:telefone/enviar',                   'balcao', 'pode tela.convenios'],
  ['POST /convenios/:telefone/comprovante/:id',          'balcao', 'pode tela.convenios'],
  ['POST /caixa/abrir',                                  'balcao', 'pode caixa.abrir_fechar'],
  ['POST /caixa/fechar',                                 'balcao', 'pode caixa.abrir_fechar'],
  ['POST /caixa/juntar',                                 'balcao', 'pode caixa.abrir_fechar'],
  ['POST /caixa/venda-rapida',                           'balcao', 'pode tela.frente|caixa.movimentar'],
  ['POST /caixa/venda-rapida/desfazer',                  'balcao', 'pode pagamentos.corrigir'],
  ['POST /caixa/corrigir',                               'balcao', 'pode pagamentos.corrigir'],
  ['POST /caixa/redividir',                              'balcao', 'pode pagamentos.corrigir'],
  ['POST /frente/vender',                                'balcao', 'pode tela.frente'],
  ['GET /frente/:num/desfazer',                          'balcao', 'pode pagamentos.corrigir'],
  ['POST /frente/desfazer',                              'balcao', 'pode pagamentos.corrigir'],
  ['POST /frente/reservar',                              'balcao', 'pode tela.frente'],
  ['POST /frente/liberar',                               'balcao', 'pode tela.frente'],
  ['POST /frente/acrescentar',                           'balcao', 'pode tela.frente'],
  ['POST /frente/pedidos/:num/acrescentar',              'balcao', 'pode tela.frente'], // 07/12: acrescentar na retirada (tela.pedidos no serviço, revisão)
  ['POST /frente/pedidos/:num/tirar',                    'balcao', 'pode tela.frente'], // 07/12: tirar o acréscimo (pedidos.cancelar e tela.pedidos no serviço)
  ['POST /frente/receber-juntas',                        'balcao', 'pode tela.frente'], // 07/12: receber várias contas juntas (retirada: tela.pedidos no serviço)
  ['GET /caixa/pagamentos',                              'balcao', 'pode tela.caixas|tela.fechamentos'],
  ['GET /caixa/fechamentos',                             'balcao', 'pode tela.fechamentos'],
  ['GET /caixa/fechamentos/:id',                         'balcao', 'pode tela.fechamentos'],
  ['GET /estoque/itens',                                 'balcao', 'pode tela.estoque'],
  ['POST /estoque/itens',                                'balcao', 'pode tela.estoque'],
  ['PUT /estoque/itens/:id',                             'balcao', 'pode tela.estoque'],
  ['DELETE /estoque/itens/:id',                          'admin', 'pode estoque.gerenciar'],
  ['POST /estoque/itens/:id/ajuste',                     'balcao', 'pode tela.estoque'],
  ['POST /estoque/contagem',                             'balcao', 'pode tela.estoque'],
  ['POST /estoque/lote',                                 'balcao', 'pode tela.estoque'],
  ['PUT /estoque/modo',                                  'admin', 'pode estoque.gerenciar'],
  ['GET /estoque/movimentos',                            'balcao', 'pode tela.estoque'],
  ['GET /estoque/relatorio',                             'balcao', 'pode tela.estoque'],
  ['GET /estoque/fornecedores',                          'balcao', 'pode tela.estoque'],
  ['POST /estoque/fornecedores',                         'balcao', 'pode tela.estoque'],
  ['PUT /estoque/fornecedores/:id',                      'balcao', 'pode tela.estoque'],
  ['DELETE /estoque/fornecedores/:id',                   'admin', 'pode estoque.gerenciar'],
  ['GET /estoque/compras',                               'balcao', 'pode tela.estoque'],
  ['POST /estoque/compras',                              'balcao', 'pode tela.estoque'],
  ['POST /estoque/compras/nota',                         'balcao', 'pode tela.estoque'],
  ['POST /estoque/compras/:id/cancelar',                 'admin', 'pode estoque.gerenciar'],
  ['GET /financeiro/contas',                             'balcao', 'pode tela.caixas|tela.movimentacoes|tela.fechamentos|tela.relatorios|tela.configuracoes|tela.frente'],
  ['POST /financeiro/contas',                            'admin', 'pode tela.configuracoes'],
  ['PUT /financeiro/contas/:id',                         'admin', 'pode tela.configuracoes'],
  ['POST /financeiro/contas/:id/excluir',                'admin', 'pode tela.configuracoes'],
  ['GET /financeiro/categorias',                         'balcao', 'pode tela.caixas|tela.movimentacoes|tela.fechamentos|tela.relatorios|tela.configuracoes|tela.frente'],
  ['POST /financeiro/categorias',                        'admin', 'pode tela.configuracoes'],
  ['PUT /financeiro/categorias/:id',                     'admin', 'pode tela.configuracoes'],
  ['GET /financeiro/movimentos',                         'balcao', 'pode tela.movimentacoes'],
  ['GET /financeiro/movimentos/usuarios',                'balcao', 'pode tela.movimentacoes'],
  ['GET /financeiro/movimentos/exportar',                'balcao', 'todas tela.movimentacoes+exportar'],
  ['POST /financeiro/movimentos/:id/anexos',             'balcao', 'pode tela.movimentacoes'],
  ['GET /financeiro/anexos/:id',                         'balcao', 'pode tela.movimentacoes'],
  ['POST /financeiro/anexos/:id/remover',                'admin', 'pode financeiro.gerenciar'],
  ['GET /financeiro/movimentos/:id',                     'balcao', 'pode tela.movimentacoes'],
  ['POST /financeiro/movimentos',                        'balcao', 'pode caixa.movimentar'],
  ['PUT /financeiro/movimentos/:id',                     'balcao', 'pode caixa.movimentar'],
  ['POST /financeiro/movimentos/:id/cancelar',           'balcao', 'pode caixa.movimentar'],
  ['POST /financeiro/repasses',                          'balcao', 'pode caixa.movimentar'],
  ['GET /financeiro/sessoes',                            'balcao', 'pode tela.fechamentos|tela.caixas'],
  ['GET /financeiro/sessoes/:id',                        'balcao', 'pode tela.fechamentos|tela.caixas'],
  ['POST /financeiro/sessoes/:id/ajustar',               'balcao', 'pode tela.fechamentos'],
  ['POST /financeiro/sessoes/:id/ajustes/:mov/desfazer', 'balcao', 'pode tela.fechamentos'],
  ['PUT /financeiro/ajustes/quem',                       'admin', 'perfis admin'],
  /* Etapa 5 (junção com a Etapa 4): formas de pagamento e modo da taxa (Configurações) e "A receber" (Caixas ou Relatórios) */
  /* Lote 10b (revisão final; a confirmar com o dono): formas e modo da taxa só o administrador (decidem o dinheiro) */
  ['GET /financeiro/formas',                             'admin', 'perfis admin'],
  ['POST /financeiro/formas',                            'admin', 'perfis admin'],
  ['PUT /financeiro/formas/:codigo',                     'admin', 'perfis admin'],
  ['PUT /financeiro/taxa-modo',                          'admin', 'perfis admin'],
  ['GET /financeiro/receber',                            'balcao', 'pode tela.caixas|tela.relatorios'],
  ['POST /financeiro/sessoes/:id/revisar',               'admin', 'pode financeiro.gerenciar'],
  ['GET /financeiro/travas',                             'balcao', 'pode tela.caixas|tela.movimentacoes|tela.fechamentos|tela.relatorios|tela.configuracoes|tela.frente'],
  ['GET /financeiro/travas/:mes',                        'admin', 'pode financeiro.gerenciar'],
  ['POST /financeiro/travas',                            'admin', 'pode financeiro.gerenciar'],
  ['POST /financeiro/travas/:mes/destravar',             'admin', 'pode financeiro.gerenciar'],
  ['GET /financeiro/relatorios/:tipo/exportar',          'admin', 'todas tela.relatorios+caixa.saldos+exportar'],
  ['GET /financeiro/relatorios/:tipo',                   'admin', 'todas tela.relatorios+caixa.saldos'],
  ['GET /financeiro/conferir',                           'admin', 'todas financeiro.gerenciar+caixa.saldos'],
];

/* Quem passava em cada guarda de antes */
const PASSAVA = {
  publica: ['anonimo', 'admin', 'atendente', 'garcom', 'motoboy'],
  logado: ['admin', 'atendente', 'garcom', 'motoboy'],
  admin: ['admin'],
  balcao: ['admin', 'atendente'],
  garcom: ['admin', 'atendente', 'garcom'],
  motoboy: ['admin', 'motoboy'],
  'nova-admin': ['admin'], // rota nova do lote 4 (Equipe e Perfis): só o administrador
};

const descrever = (g) => {
  if (!g) return 'SEM GUARDA';
  if (g.tipo === 'publica') return 'publica';
  if (g.tipo === 'perfis') return `perfis ${g.perfis.join(',')}`;
  if (g.tipo === 'pode') return `pode ${g.chaves.join('|')}`;
  if (g.tipo === 'todas') return `todas ${g.chaves.join('+')}`;
  if (g.tipo === 'salao') return `salao ${g.chaves.join('|')}`;
  if (g.tipo === 'equipe') return `equipe(${g.quem}) ${g.chaves.join('|')}`;
  return JSON.stringify(g);
};

/**
 * Lê as rotas de um roteador, descendo em todo sub-roteador (layer com handle.stack). Revisão de segurança do lote 2:
 * antes só os dois roteadores conhecidos eram lidos, e uma rota num sub-roteador novo escapava do teste.
 *   conhecidos: Map(roteador → prefixo). Sub-roteador fora da lista é um problema (declare o prefixo aqui).
 * Devolve { rotas: Map("MÉTODO /caminho" → primeiro passo), problemas: [texto] }.
 */
function lerMapa(raiz, conhecidos) {
  const rotas = new Map();
  const finais = new Map(); // "MÉTODO /caminho" → o último passo (o que responde; leva a marca do aviso, A2)
  const problemas = [];
  const ler = (router, prefixo) => {
    for (const layer of router.stack) {
      if (layer.route) {
        for (const metodo of Object.keys(layer.route.methods)) {
          const k = `${metodo.toUpperCase()} ${prefixo}${layer.route.path}`;
          if (rotas.has(k)) problemas.push(`rota repetida: ${k}`);
          rotas.set(k, layer.route.stack[0].handle);
          finais.set(k, layer.route.stack.at(-1).handle);
        }
      } else if (layer.handle && Array.isArray(layer.handle.stack)) {
        if (!conhecidos.has(layer.handle)) { problemas.push(`sub-roteador não listado (em ${prefixo || '/'}): ${layer.regexp}`); continue; }
        ler(layer.handle, conhecidos.get(layer.handle));
      }
    }
  };
  ler(raiz, '');
  return { rotas, finais, problemas };
}
const roteadores = () => new Map([[require('../src/caixa').rotas, '/financeiro']]);
/** Todas as rotas da API: "MÉTODO /caminho" → a guarda (o primeiro passo da rota) */
function rotasDeVerdade() {
  const { rotas, problemas } = lerMapa(require('../src/rotas'), roteadores());
  assert.deepEqual(problemas, []);
  return rotas;
}

/** A guarda deixa passar esta pessoa? (as guardas não consultam o banco). corpo.painel: o "Lançar pedido" do painel */
const passa = (guarda, usuario) => {
  let r;
  guarda({ usuario, get: () => undefined, headers: {}, body: { painel: true } }, {}, (err) => { r = !err; });
  return r;
};

test('mapa de rotas: toda rota tem a guarda declarada e ela bate com a tabela fixa', { skip: pular }, () => {
  const rotas = rotasDeVerdade();
  const naTabela = new Map(TABELA.map(([k, , nova]) => [k, nova]));
  assert.equal(naTabela.size, TABELA.length, 'tabela sem rota repetida');
  for (const [k, guarda] of rotas) {
    assert.ok(guarda.guarda, `${k}: o primeiro passo da rota não é uma guarda declarada`);
    assert.ok(naTabela.has(k), `${k}: rota nova fora da tabela (declare a guarda e acrescente na tabela)`);
    assert.equal(descrever(guarda.guarda), naTabela.get(k), k);
  }
  for (const k of naTabela.keys()) assert.ok(rotas.has(k), `${k}: está na tabela e não existe mais`);
  /* Toda chave usada numa guarda existe no catálogo */
  for (const [, guarda] of rotas) for (const c of guarda.guarda.chaves || []) assert.ok(catalogo.existe(c), c);
});

/* Segurança antes da publicação (A2): o aviso às telas ("mudou") sai só das rotas que gravam.
   Toda escrita (POST, PUT, DELETE) da tabela avisa, menos as da lista abaixo, cada uma com o motivo. Nenhuma leitura avisa. */
const NAO_AVISAM = {
  'POST /login': 'abre a sessão; nada muda nas telas',
  'POST /logout': 'fecha a sessão deste aparelho',
  'POST /cliente/sair': 'fecha a sessão do cliente deste aparelho',
  'POST /cliente/conferir': 'só consulta se o celular tem cadastro',
  'POST /clientes/buscar': 'só consulta o cadastro',
  'POST /cliente/senha/codigo': 'manda o código no WhatsApp; nenhuma tela mostra',
  'POST /cliente/cadastro/codigo': 'manda o código do cadastro novo no WhatsApp; a conta só nasce no /cliente/entrar',
  'POST /cliente/telefone/codigo': 'manda o código no WhatsApp; nenhuma tela mostra',
  'POST /cliente/senha': 'troca só a senha do cliente; nenhuma tela mostra',
  'POST /whatsapp/teste': 'manda a mensagem de teste; nada muda',
  'POST /estoque/compras/nota': 'só lê o XML da nota; a compra é gravada no POST /estoque/compras',
  'POST /push/inscrever': 'liga as notificações deste aparelho; nenhuma tela mostra',
  'POST /push/soltar-conta': 'o aparelho deixa de receber os avisos da conta; nenhuma tela mostra',
  'POST /push/sair': 'desliga as notificações deste aparelho; nenhuma tela mostra',
  'POST /push/teste': 'manda o aviso de teste para este aparelho; nada muda',
  'POST /mensalidade/conexao': 'guarda a chave que liga este sistema ao neorq Controle; quem conectou já vê o resultado',
  'POST /mensalidade/faturas/:id/comprovante': 'manda o comprovante ao controle central da equipe Fomito; nada do restaurante muda',
};
/* Avisam por dentro, só quando gravam: o cadastro novo do cliente (entrar numa conta que já existe não avisa) */
const AVISAM_POR_DENTRO = { 'POST /cliente/entrar': 'clientes' };
/* Avisam as telas e refazem a lista de clientes por dentro, só se a última recarga tiver mais de 1 s (correções da revisão) */
const CLIENTES_POR_DENTRO = ['PUT /cliente/nome'];
/* Mudam o cadastro de cliente ou os pedidos: refazem também a lista de clientes do painel */
const MUDAM_CLIENTES = [
  'POST /cliente/telefone/confirmar', 'POST /clientes', 'POST /clientes/novo', 'DELETE /clientes/:telefone/enderecos/:id',
  'POST /clientes/:telefone/bloquear', 'POST /clientes/:telefone/desbloquear', 'POST /clientes/:telefone/excluir',
  'POST /clientes/sumidos/enviar', 'POST /pedidos', 'POST /pedidos/:num/avancar', 'POST /pedidos/:num/ajuste', 'POST /pedidos/:num/pagar',
  'POST /pedidos/:num/editar', 'POST /pedidos/:num/mesclar', 'POST /pedidos/:num/cancelar', 'POST /pedidos/sair', 'POST /pedidos/:num/entregar', 'POST /comandas/lancar',
  'PUT /convenios/:telefone', 'POST /convenios/:telefone/receber', 'POST /convenios/:telefone/estornar', 'POST /caixa/corrigir',
  'POST /frente/vender', 'POST /frente/desfazer', 'POST /frente/pedidos/:num/acrescentar', 'POST /frente/pedidos/:num/tirar',
  'POST /frente/receber-juntas',
];

test('mapa de rotas: toda escrita da tabela avisa as telas; /logout, /cliente/sair e as leituras não avisam (A2)', { skip: pular }, () => {
  const { finais, problemas } = lerMapa(require('../src/rotas'), roteadores());
  assert.deepEqual(problemas, []);
  for (const k of [...Object.keys(NAO_AVISAM), ...Object.keys(AVISAM_POR_DENTRO), ...MUDAM_CLIENTES]) assert.ok(finais.has(k), `${k}: não existe`);
  let escritas = 0;
  for (const [k] of TABELA) {
    const aviso = finais.get(k).aviso;
    const metodo = k.split(' ')[0];
    if (metodo === 'GET') { assert.ok(!aviso, `${k}: leitura não avisa`); continue; }
    if (k in NAO_AVISAM || k in AVISAM_POR_DENTRO) { assert.ok(!aviso, `${k}: ${NAO_AVISAM[k] || 'avisa por dentro'}`); continue; }
    escritas++;
    assert.equal(aviso, MUDAM_CLIENTES.includes(k) ? 'clientes' : 'telas', `${k}: escrita sem o aviso certo`);
  }
  assert.ok(escritas > 90, `escritas que avisam: ${escritas}`);
  assert.ok('POST /logout' in NAO_AVISAM && 'POST /cliente/sair' in NAO_AVISAM);
  /* O cadastro novo pelo /cliente/entrar marca o aviso por dentro da rota (conferido em test/seguranca-publicacao.test.js) */
  const fonte = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'rotas.js'), 'utf8');
  assert.match(fonte, /if \(novo\) avisos\.marcar\(res, 'clientes'\)/);
  for (const k of CLIENTES_POR_DENTRO) assert.equal(finais.get(k).aviso, 'telas', `${k}: avisa sempre; a lista de clientes, por dentro`);
  assert.match(fonte, /if \(Date\.now\(\) - require\('\.\/estado'\)\.recargaClientesEm\(\) > 1000\) avisos\.marcar\(res, 'clientes'\);/);
});

test('mapa de rotas: rota fictícia num sub-roteador novo, ou sem guarda, faz o teste falhar', { skip: pular }, () => {
  const express = require('express');
  const rotas = require('../src/rotas');
  const tamanho = rotas.stack.length;
  try {
    /* Sub-roteador novo (como o /financeiro), não listado: o mapa acusa */
    const sub = express.Router();
    sub.get('/segredo', (req, res) => res.json({ segredo: 'faturamento' }));
    rotas.use('/x', sub);
    assert.match(lerMapa(rotas, roteadores()).problemas.join(' '), /sub-roteador não listado/);
    /* Listado, a rota dele aparece no mapa, sem guarda e fora da tabela */
    const listado = lerMapa(rotas, new Map([...roteadores(), [sub, '/x']]));
    assert.ok(listado.rotas.has('GET /x/segredo'));
    assert.equal(listado.rotas.get('GET /x/segredo').guarda, undefined, 'sem guarda declarada');
    assert.ok(!TABELA.some(([k]) => k === 'GET /x/segredo'), 'fora da tabela');
    /* r.all também aparece (método _ALL) e não está na tabela */
    rotas.all('/y', (req, res) => res.json({}));
    assert.ok([...lerMapa(rotas, new Map([...roteadores(), [sub, '/x']])).rotas.keys()].some((k) => k.endsWith(' /y')));
  } finally {
    rotas.stack.splice(tamanho); // tira o que o teste pôs
  }
  assert.deepEqual(lerMapa(rotas, roteadores()).problemas, []);
});

test('mapa de rotas: as rotas do server.js (fora da API) são só as conhecidas', () => {
  const fs = require('fs');
  const path = require('path');
  const server = fs.readFileSync(path.join(__dirname, '..', 'src', 'server.js'), 'utf8');
  const achadas = [...server.matchAll(/^app\.(get|post|put|delete|all|use)\((\[[^\]]*\]|'[^']*')?/gm)].map((m) => `${m[1].toUpperCase()} ${m[2] || '(tudo)'}`);
  assert.deepEqual(achadas, [
    'USE (tudo)', // cabeçalhos de segurança
    "USE '/api'", // M5: escrita só com JSON e do próprio site (src/seguranca.js)
    'USE (tudo)', 'USE (tudo)', // M6: corpo (100 kb; 12 MB nas rotas de fotos e comprovantes) e cookieParser
    "GET '/saude'", // saúde do serviço (Render): só { ok: true }
    "GET '/api/eventos'", // tempo real: avisa que algo mudou, sem dados (as telas pedem o /estado, que tem as guardas)
    "USE '/api'", "USE '/api'", // origem pública (link de avaliação) e o aviso às telas só das rotas que gravam (A2)
    "USE '/api'", // lerSessao + src/rotas.js (as guardas da tabela)
    "GET '/img/:id'", // fotos do cardápio (públicas)
    "GET ['/', '/index.html']", "GET ['/portal', '/painel', '/garcom', '/motoboy', '/cliente']", // redirecionamentos
    "GET '/cliente/manifest.webmanifest'", // o cardápio na Tela de Início com o nome da loja (notificações push, 11/12)
    "GET ['/cliente/', '/cliente/index.html', '/painel/', '/painel/index.html', '/garcom/', '/garcom/index.html', '/motoboy/', '/motoboy/index.html', '/portal/', '/portal/index.html']", // as telas com a versão nos .js e .css (velocidade, 07/12)
    'USE (tudo)', 'USE (tudo)', // arquivos das telas e erros
  ]);
});

test('matriz de equivalência: em todas as rotas, cada tipo de acesso passa como antes', { skip: pular }, () => {
  const rotas = rotasDeVerdade();
  for (const ajusta of [false, true]) {
    const pessoas = {
      anonimo: null,
      admin: { id: 1, perfil: 'admin', perfilId: null, permissoes: [...catalogo.CHAVES] },
      atendente: { id: 2, perfil: 'atendente', perfilId: 7, permissoes: catalogo.padraoDoAtendente(ajusta) }, // migrado
      garcom: { id: 3, perfil: 'garcom', perfilId: null, permissoes: [] },
      motoboy: { id: 4, perfil: 'motoboy', perfilId: null, permissoes: [] },
    };
    for (const [k, antes] of TABELA) {
      const guarda = rotas.get(k);
      for (const [tipo, u] of Object.entries(pessoas)) {
        assert.equal(passa(guarda, u), PASSAVA[antes].includes(tipo), `${k} · ${tipo} (atendenteAjusta ${ajusta})`);
      }
      /* Atendente sem perfil (antes da ligação): o padrão de hoje, igual */
      assert.equal(passa(guarda, { id: 5, perfil: 'atendente' }), PASSAVA[antes].includes('atendente'), `${k} · atendente sem perfil`);
      /* Atendente com a lista vazia, ou com perfil e sem a lista (erro de montagem): só passa no que é público de verdade
         ou de qualquer pessoa da equipe. Nas rotas públicas que também atendem a equipe (guarda "equipe"), nega. */
      const soPublica = ['publica', 'logado'].includes(antes) && guarda.guarda.tipo !== 'equipe';
      assert.equal(passa(guarda, { id: 6, perfil: 'atendente', perfilId: 9 }), soPublica, `${k} · com perfil e sem lista nega`);
      assert.equal(passa(guarda, { id: 7, perfil: 'atendente', perfilId: 9, permissoes: [] }), soPublica, `${k} · lista vazia nega`);
    }
  }
});

test('permissões · lote 2 (banco e rotas de verdade)', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  const permissoes = require('../src/permissoes');
  const s = require('../src/servicos');
  await loja.carregar();

  const criados = [];
  /* Começa e termina sem perfis nem marcos (os outros arquivos usam o mesmo banco) */
  const limpar = async () => {
    await db.query("UPDATE usuarios SET perfil_id = NULL, permissoes_mais = '{}', permissoes_menos = '{}', teto_ajuste = NULL");
    await db.query('DELETE FROM perfis');
    await db.query('DELETE FROM caixa_marcos WHERE nome = ANY($1)', [[permissoes.MARCO, permissoes.MARCO_PRONTOS]]);
  };
  await limpar();
  t.after(async () => {
    if (criados.length) await db.query('DELETE FROM usuarios WHERE id = ANY($1)', [criados]);
    await limpar();
  });

  /* Servidor de teste com as rotas de verdade (lerSessao + rotas) */
  const express = require('express');
  const cookieParser = require('cookie-parser');
  const { lerSessao } = require('../src/auth');
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api', lerSessao(db), require('../src/rotas'));
  app.use((err, req, res, next) => res.status(err.status || 500).json({ error: err.message }));
  const servidor = await new Promise((ok) => { const sv = app.listen(0, () => ok(sv)); });
  servidor.keepAliveTimeout = 1;
  t.after(() => new Promise((ok) => servidor.close(ok)));
  const base = `http://127.0.0.1:${servidor.address().port}/api`;

  const perfil = async (nome, lista, teto = null) => {
    const { rows: [p] } = await db.query('INSERT INTO perfis (nome, permissoes, teto_ajuste) VALUES ($1, $2, $3) RETURNING id', [`${nome} ${SUFIXO}`, catalogo.limpar(lista), teto]);
    return p.id;
  };
  const pessoa = async (tipo, perfilId = null) => {
    const { rows: [u] } = await db.query("INSERT INTO usuarios (nome, usuario, senha_hash, perfil, perfil_id) VALUES ($1, $2, 'x', $3, $4) RETURNING id",
      [`Teste ${tipo} ${criados.length}`, `${tipo.slice(0, 4)}_l2_${SUFIXO}_${criados.length}`, tipo, perfilId]);
    criados.push(u.id);
    return `fomito_sessao=${jwt.sign({ id: u.id }, process.env.JWT_SECRET)}`;
  };
  const chamar = async (metodo, url, cookie, corpo) => {
    const r = await fetch(base + url, { method: metodo, headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
    return { status: r.status, corpo: await r.json().catch(() => ({})) };
  };
  const chaves = (v, achadas = new Set()) => {
    if (Array.isArray(v)) v.forEach((x) => chaves(x, achadas));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { achadas.add(k); chaves(x, achadas); }
    return achadas;
  };
  const deSaldo = (v) => [...chaves(v)].filter((k) => permissoes.CHAVES_DE_SALDO.has(k));
  const semAjuste = catalogo.padraoDoAtendente(false);

  await permissoes.preparar();
  /* A loja de teste é a mesma dos outros arquivos: começa com "o atendente também faz ajuste" desligado (e volta como estava) */
  const ajustes = require('../src/caixa/ajustes');
  const DONO = { nome: 'Dono', perfil: 'admin' };
  const ajustavaAntes = loja.obter().config.caixa?.atendenteAjusta === true;
  await ajustes.definirQuem({ atendente: false }, DONO);
  t.after(() => ajustes.definirQuem({ atendente: ajustavaAntes }, DONO));
  const { rows: [sistema] } = await db.query("SELECT id FROM perfis WHERE sistema = 'atendente'");
  const admin = await pessoa('admin');
  const atendente = await pessoa('atendente', sistema.id); // o atendente migrado
  /* Lote 10b: a Frente (horário vazio: o dia da loja não vira no meio) ANTES de abrir a gaveta. Depois, entre 00:00 e a
     virada do dia, a gaveta abria num dia e a mesa caía em outro (o teste falhava de madrugada) */
  const { prepararFrente } = require('./ajuda-frente');
  const frente = await prepararFrente(db, loja);
  t.after(frente.restaurar);
  await abrirGaveta(s, 0); // a gaveta (caixa do atendente) aberta
  const { rows: [gaveta] } = await db.query("SELECT id FROM caixa_contas WHERE papel = 'gaveta'");
  const { rows: [cofre] } = await db.query("SELECT id FROM caixa_contas WHERE papel = 'cofre'");

  await t.test('lerSessao: a sessão leva o perfil e as permissões efetivas (o estado também)', async () => {
    const r = await chamar('GET', '/estado', atendente);
    assert.equal(r.status, 200);
    assert.equal(r.corpo.sessao.perfil, 'atendente');
    assert.equal(r.corpo.sessao.perfilNome, 'Atendente');
    assert.deepEqual(r.corpo.sessao.permissoes, semAjuste);
    assert.equal(r.corpo.sessao.teto, null);
    const a = await chamar('GET', '/estado', admin);
    assert.deepEqual(a.corpo.sessao.permissoes, catalogo.CHAVES);
  });

  await t.test('atendente migrado: as respostas são as de hoje (amostra pelas rotas de verdade)', async () => {
    const e = await chamar('GET', '/estado', atendente);
    assert.equal(e.corpo.relatorio, undefined, 'o /estado não leva os números da Visão geral (07/12)');
    assert.equal((await chamar('GET', '/visao-geral', atendente)).status, 403, 'sem Visão geral');
    assert.ok(e.corpo.caixa.novo.caixas.every((k) => k.atendente), 'só os caixas do atendente');
    assert.ok(e.corpo.caixa.novo.caixas.some((k) => typeof k.saldo === 'number'), 'com saldo');
    const ea = await chamar('GET', '/estado', admin);
    assert.equal(ea.corpo.relatorio, undefined);
    const vg = await chamar('GET', '/visao-geral', admin);
    assert.equal(vg.status, 200);
    assert.equal(typeof vg.corpo.numeros.faturamento, 'number', 'o administrador vê a Visão geral');
    assert.ok(ea.corpo.caixa.novo.caixas.some((k) => !k.atendente), 'o administrador vê todos os caixas');
    const contas = await chamar('GET', '/financeiro/contas', atendente);
    assert.equal(contas.status, 200);
    assert.ok(contas.corpo.contas.every((k) => k.atendente) && typeof contas.corpo.total === 'number');
    for (const [url, esperado] of [['/financeiro/movimentos', 200], ['/financeiro/sessoes', 200], ['/avaliacoes', 200], ['/financeiro/travas', 200],
      ['/financeiro/relatorios/categorias', 403], ['/financeiro/travas/2025-01', 403], ['/clientes/sumidos', 403], ['/financeiro/conferir', 403]]) {
      assert.equal((await chamar('GET', url, atendente)).status, esperado, url);
    }
    assert.equal((await chamar('GET', '/financeiro/relatorios/categorias', admin)).status, 200);
    assert.equal((await chamar('POST', '/financeiro/travas', atendente, { mes: '2025-01' })).status, 403);
    assert.equal((await chamar('PUT', '/financeiro/ajustes/quem', atendente, { atendente: true })).status, 403);
  });

  await t.test('mudança de permissão vale na próxima requisição, sem novo login', async () => {
    const id = await perfil('Muda', semAjuste);
    const cookie = await pessoa('atendente', id);
    const { rows: [u] } = await db.query('SELECT id FROM usuarios WHERE id = $1', [criados.at(-1)]);
    assert.equal((await chamar('GET', '/avaliacoes', cookie)).status, 200);
    await db.query("UPDATE perfis SET permissoes = array_remove(permissoes, 'tela.avaliacoes') WHERE id = $1", [id]);
    assert.equal((await chamar('GET', '/avaliacoes', cookie)).status, 403, 'tirou do perfil: nega na hora');
    assert.ok(!(await chamar('GET', '/estado', cookie)).corpo.sessao.permissoes.includes('tela.avaliacoes'), 'o estado também já sabe');
    await db.query("UPDATE usuarios SET permissoes_mais = '{tela.avaliacoes}' WHERE id = $1", [u.id]);
    assert.equal((await chamar('GET', '/avaliacoes', cookie)).status, 200, 'liberada só para a pessoa');
    await db.query("UPDATE usuarios SET permissoes_menos = '{tela.avaliacoes}' WHERE id = $1", [u.id]);
    assert.equal((await chamar('GET', '/avaliacoes', cookie)).status, 403, 'bloqueada vence liberada');
    await db.query("UPDATE usuarios SET permissoes_mais = '{tela.relatorios,caixa.saldos}', permissoes_menos = '{}' WHERE id = $1", [u.id]);
    assert.equal((await chamar('GET', '/financeiro/relatorios/categorias', cookie)).status, 200, 'ganhou Relatórios sem novo login');
  });

  await t.test('sem "Ver saldos": nenhuma resposta leva saldo, esperado nem os totais do caixa aberto', async () => {
    const id = await perfil('Sem saldos', semAjuste.filter((k) => k !== 'caixa.saldos'));
    const cookie = await pessoa('atendente', id);
    const e = await chamar('GET', '/estado', cookie);
    assert.equal(e.status, 200);
    assert.deepEqual(deSaldo(e.corpo), [], 'estado');
    const g = e.corpo.caixa.novo.caixas.find((k) => k.id === gaveta.id);
    assert.ok(g && g.aberto, 'a gaveta aberta aparece');
    for (const k of ['entrou', 'saiu', 'abriuCom', 'credito', 'debito', 'pix', 'troco']) assert.ok(!(k in g.sessao), `sessão sem ${k}`);
    assert.equal(g.hoje, undefined);
    assert.equal(e.corpo.caixa.novo.hoje, undefined);
    for (const url of ['/financeiro/contas', `/financeiro/movimentos?caixas=${gaveta.id}`, '/financeiro/sessoes?abertas=1', `/financeiro/sessoes/${g.sessao.id}`]) {
      const r = await chamar('GET', url, cookie);
      assert.equal(r.status, 200, url);
      /* O saldo inicial do cadastro (Configurações › Caixa) fica: é configuração, não o saldo de agora (lote 2b, F1) */
      assert.deepEqual(deSaldo(r.corpo).filter((k) => !(url === '/financeiro/contas' && k === 'saldoInicial')), [], url);
    }
    assert.equal((await chamar('GET', '/financeiro/contas', cookie)).corpo.total, undefined, 'sem o total dos caixas');
    /* Com saldo (o atendente migrado e o administrador): as mesmas respostas trazem */
    assert.ok(deSaldo((await chamar('GET', `/financeiro/movimentos?caixas=${gaveta.id}`, atendente)).corpo).length);
    assert.ok(deSaldo((await chamar('GET', '/estado', atendente)).corpo).includes('saldo'));
    /* A mensagem de erro também não diz quanto há no caixa */
    const { rows: [cat] } = await db.query("SELECT id FROM caixa_categorias WHERE ativo AND NOT travada AND direcao IN ('saida', 'ambas') ORDER BY id LIMIT 1");
    const saida = { caixa: gaveta.id, direcao: 'saida', valor: 999900, forma: 'dinheiro', categoria: cat.id, descricao: 'Teste' };
    const cego = await chamar('POST', '/financeiro/movimentos', cookie, saida);
    assert.equal(cego.status, 409);
    assert.doesNotMatch(cego.corpo.error, /R\$/, cego.corpo.error);
    const comSaldo = await chamar('POST', '/financeiro/movimentos', atendente, saida);
    assert.match(comSaldo.corpo.error, /R\$/, 'quem vê saldos continua vendo o valor');
    /* Relatórios pedem também "Ver saldos" */
    await db.query("UPDATE usuarios SET permissoes_mais = '{tela.relatorios}' WHERE id = $1", [criados.at(-1)]);
    assert.equal((await chamar('GET', '/financeiro/relatorios/categorias', cookie)).status, 403);
  });

  await t.test('caixa.todos e financeiro.gerenciar: liberam os outros caixas e o que é de gestão', async () => {
    const id = await perfil('Gestao', [...semAjuste, 'caixa.todos', 'financeiro.gerenciar']);
    const cookie = await pessoa('atendente', id);
    const contas = await chamar('GET', '/financeiro/contas', cookie);
    assert.ok(contas.corpo.contas.some((k) => k.id === cofre.id), 'vê o Cofre (não é do atendente)');
    assert.ok(!(await chamar('GET', '/financeiro/contas', atendente)).corpo.contas.some((k) => k.id === cofre.id));
    const e = await chamar('GET', '/estado', cookie);
    assert.ok(e.corpo.caixa.novo.caixas.some((k) => k.id === cofre.id));
    const mov = await chamar('GET', `/financeiro/movimentos?caixas=${cofre.id}`, cookie);
    assert.equal(mov.status, 200);
    const ra = await chamar('GET', `/financeiro/movimentos?caixas=${cofre.id}`, atendente);
    assert.ok(ra.status !== 200 || (ra.corpo.itens || []).every((m) => m.caixa !== cofre.id), 'o atendente não vê o extrato do Cofre');
    /* Trava do mês: financeiro.gerenciar (serviço e rota) */
    assert.equal((await chamar('GET', '/financeiro/travas/2025-01', cookie)).status, 200);
    const trava = await chamar('POST', '/financeiro/travas', cookie, { mes: '2025-01' });
    assert.equal(trava.status, 200, JSON.stringify(trava.corpo));
    assert.equal((await chamar('POST', '/financeiro/travas/2025-01/destravar', cookie, { motivo: 'Teste' })).status, 200);
    const travas = require('../src/caixa/travas');
    await assert.rejects(travas.travar({ mes: '2025-02' }, { nome: 'Ana', perfil: 'atendente', perfilId: sistema.id, permissoes: semAjuste }), (e2) => e2.status === 403);
  });

  await t.test('assumir o recebimento de outra pessoa: financeiro.gerenciar', async () => {
    const { bebida } = frente;
    await s.lancarNaComanda(3, [{ id: bebida.id, qtd: 1 }], { por: 'garcom', nome: 'Cliente 3', quem: 'Leo', usuario: { usuario: 'leo', nome: 'Leo', perfil: 'garcom' } });
    const ANA = { usuario: 'ana', nome: 'Ana', perfil: 'atendente', perfilId: sistema.id, permissoes: semAjuste };
    const BIA = { usuario: 'bia', nome: 'Bia', perfil: 'atendente', perfilId: sistema.id, permissoes: semAjuste };
    const GIL = { usuario: 'gil', nome: 'Gil', perfil: 'atendente', perfilId: 99, permissoes: [...semAjuste, 'financeiro.gerenciar'] };
    await s.reservarRecebimento({ mesa: 3 }, ANA);
    await assert.rejects(s.reservarRecebimento({ mesa: 3, assumir: true }, BIA), (e) => e.status === 409);
    const r = await s.reservarRecebimento({ mesa: 3, assumir: true }, GIL);
    assert.equal(r.recebendo.assumiuDe, 'Ana');
    assert.deepEqual(await s.liberarRecebimento({ mesa: 3 }, GIL), { liberado: true });
    await s.cancelarComanda(3, { motivo: 'Teste' }, 'Dono').catch(() => {});
  });

  await t.test('estado filtrado: Visão geral, Configurações e Cardápio completos pela permissão', async () => {
    const id = await perfil('Gerencia tela', [...semAjuste, 'tela.visao_geral', 'tela.configuracoes', 'tela.cardapio']);
    const cookie = await pessoa('atendente', id);
    const e = await chamar('GET', '/estado', cookie);
    const ea = await chamar('GET', '/estado', admin);
    assert.equal((await chamar('GET', '/visao-geral', cookie)).status, 200, 'Visão geral (07/12: GET /visao-geral)');
    assert.deepEqual(Object.keys(e.corpo.config).sort(), Object.keys(ea.corpo.config).sort(), 'a configuração completa, como o administrador');
    assert.deepEqual(e.corpo.cardapio, ea.corpo.cardapio, 'o cardápio completo (com a ficha técnica)');
    const ec = await chamar('GET', '/estado', atendente);
    assert.notDeepEqual(Object.keys(ec.corpo.config).sort(), Object.keys(ea.corpo.config).sort(), 'o atendente migrado continua com a configuração pública');
  });

  await t.test('lançar pedido pelo painel pede Pedidos; lançar na mesa pede Comandas (o cliente e o garçom seguem iguais)', async () => {
    const id = await perfil('So frente', ['tela.frente']);
    const cookie = await pessoa('atendente', id);
    const p = await chamar('POST', '/pedidos', cookie, { painel: true, itens: [] });
    assert.equal(p.status, 403);
    assert.notEqual((await chamar('POST', '/pedidos', atendente, { painel: true, itens: [] })).status, 403, 'o atendente migrado passa (e cai na validação)');
    assert.equal((await chamar('POST', '/comandas/lancar', cookie, { mesa: 1, itens: [] })).status, 403);
    assert.notEqual((await chamar('POST', '/comandas/lancar', atendente, { mesa: 1, itens: [] })).status, 403);
    assert.equal((await chamar('POST', '/frente/liberar', cookie, { mesa: 1 })).status, 200, 'a Frente de caixa passa');
    assert.equal((await chamar('GET', '/avaliacoes', cookie)).status, 403);
  });

  await t.test('perfis prontos: Gerente e Caixa, uma vez, sem ninguém ligado; apagado ou renomeado não volta', async () => {
    const pronto = async (nome) => (await db.query('SELECT * FROM perfis WHERE nome = $1', [nome])).rows[0];
    const gerente = await pronto('Gerente');
    const caixa = await pronto('Caixa');
    assert.ok(gerente && caixa);
    assert.deepEqual(gerente.permissoes, catalogo.CHAVES.filter((k) => !['tela.equipe', 'tela.configuracoes'].includes(k)));
    assert.equal(gerente.teto_ajuste, 10);
    assert.equal(gerente.sistema, null);
    /* Decisão do dono de 07/12 (PLANO, seção 23) */
    assert.deepEqual(caixa.permissoes, catalogo.limpar(['tela.frente', 'tela.pedidos', 'tela.comandas', 'tela.caixas', 'caixa.abrir_fechar', 'caixa.movimentar', 'tela.movimentacoes', 'pedidos.cancelar', 'pedidos.valores'])); // 07/12: + Ver valores dos pedidos
    assert.ok(!caixa.permissoes.includes('caixa.saldos') && !caixa.permissoes.includes('pedidos.desconto'));
    assert.equal(caixa.teto_ajuste, null);
    const { rows: [n] } = await db.query('SELECT count(*)::int AS n FROM usuarios WHERE perfil_id = ANY($1)', [[gerente.id, caixa.id]]);
    assert.equal(n.n, 0, 'ninguém ligado');
    await db.query("UPDATE perfis SET nome = 'Gerência' WHERE id = $1", [gerente.id]);
    await db.query('DELETE FROM perfis WHERE id = $1', [caixa.id]);
    const r = await permissoes.preparar();
    assert.equal(r.prontos, null, 'roda uma vez só');
    assert.equal(await pronto('Gerente'), undefined, 'renomeado não volta');
    assert.equal(await pronto('Caixa'), undefined, 'apagado não volta');
    assert.ok(await pronto('Gerência'));
    /* Loja que já tinha um perfil "Caixa": fica o dela */
    await db.query("DELETE FROM caixa_marcos WHERE nome = $1", [permissoes.MARCO_PRONTOS]);
    await db.query("DELETE FROM perfis WHERE nome = 'Gerência'");
    const { rows: [dela] } = await db.query("INSERT INTO perfis (nome, permissoes) VALUES ('Caixa', '{tela.frente}') RETURNING id");
    const r2 = await permissoes.preparar();
    assert.deepEqual(r2.prontos, ['Gerente']);
    assert.deepEqual((await pronto('Caixa')).permissoes, ['tela.frente']);
    assert.equal((await pronto('Caixa')).id, dela.id);
  });
});

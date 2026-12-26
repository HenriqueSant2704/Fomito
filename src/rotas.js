// Rotas da API. Cada uma diz quem pode usar: cliente (sem login), garçom, motoboy ou administrador.
const express = require('express');
const bcrypt = require('bcryptjs');
const QRCode = require('qrcode');
const db = require('./db');
const loja = require('./loja');
const whatsapp = require('./whatsapp');
const avaliacoes = require('./avaliacoes');
const estoque = require('./estoque');
const permissoes = require('./permissoes');
const s = require('./servicos');
const { estado } = require('./estado');
const { turnoNovo, renomear: renomearVendasDoTurno } = require('./caixa/pagamentos');
const { abrirSessao, fecharSessao, aparelhoConhecido, lembrarAparelho, exigir, exigirPode, exigirSalao, exigirSeEquipe, publica, abrirSessaoCliente, fecharSessaoCliente } = require('./auth');
const { erro, falhar, texto, dispositivoDe, limitador, contador, soDigitos } = require('./util');
const VERSAO = require('../package.json').version;

const r = express.Router();
/* Segurança antes da publicação (A2): o passo final diz se a rota grava. ok → leitura (nenhum aviso);
   grava → avisa as telas que algo mudou; gravaClientes → avisa e refaz a lista de clientes do painel (o cadastro de
   cliente ou os pedidos mudaram). O aviso só sai se a resposta der certo. O teste do mapa de rotas confere rota por rota. */
const avisos = require('./avisos');
const ok = (fn) => avisos.responder(fn);
const grava = (fn) => avisos.responder(fn, 'telas');
const gravaClientes = (fn) => avisos.responder(fn, 'clientes');
const nome = (req) => req.usuario?.nome || 'Equipe';

/* Tipos de acesso (Etapa 4: cada rota declara a guarda; ver src/auth.js e o teste do mapa de rotas):
   admin     → tudo; só ele gere a Equipe e os Perfis
   atendente → o que o perfil dele permite (exigirPode / exigirSalao com as chaves de public/compartilhado/js/permissoes.js)
   garcom    → comandas das mesas (regra fixa, fora dos perfis)
   motoboy   → entregas (regra fixa, fora dos perfis) */
const admin = exigir('admin');
const motoboy = exigir('motoboy', 'admin');

/* Sem "Ver saldos dos caixas" (caixa.saldos): marca o pedido. Cada rota do caixa tira os saldos com o filtro dela
   (permissoes.tirarSaldos), e o /estado tira à parte (revisão de segurança do lote 2: o filtro em todas as respostas
   apagava o "saldo" do estoque e o saldo inicial do cadastro). Abre e fecha às cegas (decisão do dono de 05/12). */
r.use((req, res, next) => {
  if (req.usuario?.perfil === 'atendente' && !permissoes.pode(req.usuario, 'caixa.saldos')) req.semSaldos = true;
  next();
});
const { tirarSaldos, tirarValores } = permissoes;
/* Perfil Cozinha (07/12, PLANO seção 26): sem "Ver valores dos pedidos", a pessoa só vê os itens, as observações e o tempo.
   Receber, editar, dar desconto, lançar pedido ou itens na mesa, mexer na conta e o serviço da mesa mostram ou mudam valores:
   passo da rota (depois da guarda) que recusa com 403. Administrador, garçom e motoboy passam (fora dos perfis).
   comValoresSeEquipe: nas rotas que também atendem o cliente, só quando o pedido vem da equipe. */
const SEM_VALORES = 'Seu acesso não mostra os valores dos pedidos. Chame quem recebe no caixa.';
const comValores = (req, res, next) => (permissoes.veValores(req.usuario) ? next() : next(erro(403, SEM_VALORES)));
/* Pedido feito pelo CARDÁPIO (X-Tela: cliente) é sempre do cliente, mesmo com a equipe logada no mesmo
   navegador (ex.: o dono testando no celular dele, ou "Testar como cliente" do painel) */
const doCardapio = (req) => req.get('X-Tela') === 'cliente';
const ehEquipeLoja = (req) => !doCardapio(req) && ['admin', 'atendente'].includes(req.usuario?.perfil);
const ehSalao = (req) => !doCardapio(req) && ['garcom', 'atendente', 'admin'].includes(req.usuario?.perfil);
const comValoresSeEquipe = (eh) => (req, res, next) => (eh(req) && !permissoes.veValores(req.usuario) ? next(erro(403, SEM_VALORES)) : next());

const limiteLogin = limitador(10, 10 * 60 * 1000);
/* Correções da revisão: só pelo IP, 60 logins em 10 minutos (certos e errados, qualquer usuário). Sem ele, quem troca o
   usuário a cada tentativa passava ileso pelo limite de IP + usuário e gastava CPU com o bcrypt do hash falso */
const limiteLoginPorIp = limitador(60, 10 * 60 * 1000);
/* M2 (segurança antes da publicação): trava por usuário com espera crescente e teto (regra em src/seguranca.js), e o hash
   falso do usuário que não existe (bcrypt de custo 10, como as senhas de verdade: o tempo é o mesmo) */
const travaDoLogin = require('./seguranca').criarTravaPorUsuario();
const HASH_FALSO = '$2a$10$2hMc8yrvE9lr/7OpqTYWkuD8aNox/IzuQosSXY.psRPsLfmRd.fH.';
/* Limites contra trote: contam por APARELHO (cada celular tem o seu) e, com folga, pela rede.
   Todo mundo no Wi-Fi da loja sai pelo mesmo IP: contar só pelo IP travava as mesas do salão
   depois de 15 pedidos na hora (somando todas as mesas). */
const porAparelhoPedidos = limitador(15, 60 * 60 * 1000);
const porRedePedidos = limitador(300, 60 * 60 * 1000);
const porAparelhoClientes = limitador(40, 60 * 60 * 1000);
const porRedeClientes = limitador(600, 60 * 60 * 1000);
/* Reforço: a identificação do aparelho vem do próprio navegador e pode ser trocada. Por isso, com a conta
   aberta (entrega e retirada sempre pedem a conta), o limite também conta pela CONTA (celular), que não muda
   sem criar outra conta; e criar conta nova tem limite por rede (10 por hora no mesmo Wi-Fi/4G). Correções da revisão do
   cadastro com código (R4): conta só a conta criada de fato (código certo), não cada tentativa (src/servicos.js, entrarCliente). */
const porContaPedidos = limitador(15, 60 * 60 * 1000);
const novasContasPorRede = contador(10, 60 * 60 * 1000);
const NOVAS_CONTAS = 'Limite de cadastros novos nesta rede atingido. Aguarde alguns minutos e tente novamente.';
/** Reserva a vaga da conta nova desta rede (429 se não houver) e devolve a função que a devolve, se a conta não for criada */
const reservarContaNova = (ip) => () => {
  if (novasContasPorRede.cheio(ip)) falhar(429, NOVAS_CONTAS);
  novasContasPorRede.somar(ip);
  return () => novasContasPorRede.somar(ip, -1);
};
const limitePedidos = (req) => {
  if (req.cliente?.telefone) porContaPedidos(req.cliente.telefone);
  porAparelhoPedidos(dispositivoDe(req) || req.ip);
  porRedePedidos(req.ip);
};
/* Lote 3C (revisão): o limite conta primeiro; só quando ele recusa, um reenvio já gravado (a mesma chave) passa */
async function limiteOuReenvio(req, jaGravado) {
  try { limitePedidos(req); } catch (err) { if (!(await jaGravado())) throw err; }
}
const limiteClientes = (req) => { porAparelhoClientes(dispositivoDe(req) || req.ip); porRedeClientes(req.ip); };

r.get('/estado', publica, ok(estado));
/* Visão geral (redesenho de 07/12): os números do período com a comparação (src/visao-geral.js). Antes iam no /estado,
   refeitos a cada 3 segundos; agora a tela pede quando abre, quando muda o período e quando entra uma venda */
r.get('/visao-geral', exigirPode('tela.visao_geral'), ok((req) => require('./visao-geral').visaoGeralGuardada(req.query, req.usuario))); // guardada por 30 s (revisão de 07/12)

/* ---------- Login da equipe ---------- */
r.post('/login', publica, ok(async (req, res) => {
  const usuario = texto(req.body.usuario, 40).toLowerCase();
  /* Conta por rede + usuário: a equipe toda entra pelo mesmo Wi-Fi e, contando só pela rede,
     10 logins em 10 minutos (até os certos) travavam o Portal no começo do turno */
  limiteLoginPorIp(req.ip);
  limiteLogin(`${req.ip}|${usuario}`);
  /* M2: travado para quem já errou este usuário; o aparelho que já entrou nele passa (src/seguranca.js e src/auth.js) */
  travaDoLogin.conferir(usuario, { ip: req.ip, conhecido: aparelhoConhecido(req, usuario) });
  const { rows } = await db.query('SELECT * FROM usuarios WHERE usuario = $1', [usuario]);
  const u = rows[0];
  /* M2: usuário que não existe também passa pelo bcrypt (contra um hash falso fixo): o tempo da resposta não revela quem existe */
  const senhaConfere = await bcrypt.compare(String(req.body.senha || ''), u ? u.senha_hash : HASH_FALSO);
  if (!u || !senhaConfere) {
    travaDoLogin.errou(usuario, req.ip);
    falhar(401, 'Usuário ou senha incorretos. Confira e tente novamente.');
  }
  travaDoLogin.acertou(usuario);
  lembrarAparelho(req, res, usuario); // este aparelho passa a ser conhecido para este usuário
  abrirSessao(res, u);
  return { nome: u.nome, usuario: u.usuario, perfil: u.perfil };
}));
r.post('/logout', publica, ok((req, res) => { fecharSessao(res); }));

/* ---------- Minha conta (qualquer pessoa da equipe, sobre a própria conta) ----------
   Menu do usuário no painel, no garçom e no motoboy. Mexe SEMPRE na conta de quem está logado
   (req.usuario.id): nada que venha no corpo do pedido escolhe outra pessoa. */
const logado = exigir('admin', 'atendente', 'garcom', 'motoboy');
/* Como no login: conta as tentativas (certas e erradas) por pessoa; 10 em 15 minutos */
const limiteTrocaSenha = limitador(10, 15 * 60 * 1000);
/* Erros SEGUIDOS da senha atual, por pessoa. No 5º, todas as sessões dela saem (a versão sobe) e ela precisa
   passar pelo login, que tem limite próprio: quem roubou uma sessão não fica testando senhas por aqui.
   Acertou a senha atual: o contador zera. Fica na memória (reinício do servidor também zera). */
const errosSenhaAtual = new Map();
const MAX_ERROS_SENHA_ATUAL = 5;
r.post('/conta/senha', logado, grava(async (req, res) => {
  const id = req.usuario.id;
  limiteTrocaSenha(String(id));
  const { atual, nova } = req.body || {};
  if (typeof atual !== 'string' || !atual) falhar(400, 'Informe a senha atual.');
  if (typeof nova !== 'string' || nova.length < 4) falhar(400, 'A nova senha precisa ter pelo menos 4 caracteres.');
  /* O bcrypt só usa os primeiros 72 bytes: senha maior teria um pedaço ignorado sem a pessoa saber */
  if (Buffer.byteLength(nova) > 72) falhar(400, 'A senha pode ter no máximo 72 caracteres.');
  const r0 = await db.tx(async (c) => {
    const { rows: [u] } = await c.query('SELECT id, senha_hash FROM usuarios WHERE id = $1 FOR UPDATE', [id]);
    if (!u) falhar(401, 'Faça login para continuar.');
    if (!(await bcrypt.compare(atual, u.senha_hash))) return { errada: true };
    errosSenhaAtual.delete(id);
    if (await bcrypt.compare(nova, u.senha_hash)) falhar(400, 'A nova senha precisa ser diferente da atual.');
    /* Senha nova e versão nova: os outros aparelhos saem, inclusive um cookie sem marca (de antes da marca da senha) */
    const { rows: [n] } = await c.query('UPDATE usuarios SET senha_hash = $2, sessao_versao = sessao_versao + 1 WHERE id = $1 RETURNING id, senha_hash, sessao_versao',
      [u.id, await bcrypt.hash(nova, 10)]);
    return { novo: n };
  });
  if (r0.errada) {
    const erros = (errosSenhaAtual.get(id) || 0) + 1;
    if (erros >= MAX_ERROS_SENHA_ATUAL) {
      errosSenhaAtual.delete(id);
      await db.query('UPDATE usuarios SET sessao_versao = sessao_versao + 1 WHERE id = $1', [id]);
      fecharSessao(res);
      falhar(401, 'Por segurança, entre novamente.');
    }
    errosSenhaAtual.set(id, erros);
    /* 400 (e não 401): o 401 faz a tela voltar ao Portal, e aqui a pessoa só digitou a senha atual errada */
    falhar(400, 'A senha atual não confere. Confira e tente novamente.');
  }
  /* A marca das sessões mudou: este aparelho ganha a marca nova e continua entrado */
  abrirSessao(res, r0.novo);
}));
/* Sair de todos os aparelhos: a versão das sessões sobe e nenhuma sessão antiga vale mais, nem a deste aparelho */
r.post('/conta/sair-de-todos', logado, grava(async (req, res) => {
  await db.query('UPDATE usuarios SET sessao_versao = sessao_versao + 1 WHERE id = $1', [req.usuario.id]);
  fecharSessao(res);
}));
/* Ajuda e suporte: contato do suporte (configuração da loja "suporte") e versão do sistema (package.json) */
r.get('/conta/ajuda', logado, ok((req) => {
  const sup = loja.obter().config.suporte || {};
  const tel = soDigitos(sup.whatsapp);
  /* O commit da publicação (o Render informa) só aparece para o administrador; os demais veem só a versão */
  const commit = req.usuario.perfil === 'admin' ? String(process.env.RENDER_GIT_COMMIT || '').slice(0, 7) : '';
  return {
    versao: commit ? `${VERSAO} (${commit})` : VERSAO,
    suporte: { nome: sup.nome || '', whatsapp: sup.whatsapp || '', link: tel.length >= 10 ? `https://wa.me/55${tel}` : '' },
  };
}));

/* ---------- Equipe e Perfis (só o administrador; gerir a Equipe e os Perfis não é uma permissão delegável) ----------
   Lote 4: o acesso de quem é atendente vem no corpo: perfilId (o perfil), mais (liberadas só para a pessoa), menos
   (bloqueadas só para ela) e teto (limite de desconto só dela). Corpo antigo, só { perfil: 'atendente' }: o perfil que
   já tinha ou, sem nenhum, o "Atendente" do sistema. Garçom, motoboy e administrador não têm perfil. */
r.get('/usuarios', admin, ok(() => permissoes.listarEquipe()));
r.get('/perfis', admin, ok(() => permissoes.listarPerfis()));
r.post('/perfis', admin, grava((req) => permissoes.salvarPerfil(null, req.body || {})));
r.put('/perfis/:id', admin, grava((req) => permissoes.salvarPerfil(req.params.id, req.body || {})));
r.delete('/perfis/:id', admin, grava((req) => permissoes.excluirPerfil(req.params.id)));
r.post('/usuarios', admin, grava(async (req) => {
  const n = texto(req.body.nome, 60);
  const usuario = texto(req.body.usuario, 30).toLowerCase();
  const senha = String(req.body.senha || '');
  const perfil = req.body.perfil;
  if (!n || !usuario) falhar(400, 'Preencha o nome e o usuário.');
  if (!/^[a-z0-9._-]{3,30}$/.test(usuario)) falhar(400, 'O usuário precisa ter de 3 a 30 letras ou números, sem espaços nem acentos.');
  if (senha.length < 4) falhar(400, 'A senha precisa ter pelo menos 4 caracteres.');
  if (!['atendente', 'garcom', 'motoboy', 'admin'].includes(perfil)) falhar(400, 'Tipo de funcionário inválido.');
  const acesso = permissoes.lerAcesso(req.body || {}); // chave desconhecida, teto fora de 0–100 ou perfil vazio: 400
  const hash = await bcrypt.hash(senha, 10);
  try {
    await db.tx(async (c) => {
      const { rows: [novo] } = await c.query('INSERT INTO usuarios (nome, usuario, senha_hash, perfil) VALUES ($1, $2, $3, $4) RETURNING id', [n, usuario, hash, perfil]);
      await permissoes.acertarTipo(c, novo.id, perfil, acesso); // atendente: o perfil escolhido ou o "Atendente" do sistema
    });
  } catch (err) {
    if (err.code === '23505') falhar(409, 'Já existe alguém com esse usuário.');
    throw err;
  }
}));
/* Editar um funcionário: nome, usuário (login), tipo e, se mandar, senha nova */
r.put('/usuarios/:usuario', admin, grava(async (req, res) => {
  const atualUsuario = String(req.params.usuario);
  const n = texto(req.body.nome, 60);
  const usuario = texto(req.body.usuario, 30).toLowerCase();
  const senha = String(req.body.senha || '');
  const perfil = req.body.perfil;
  if (!n || !usuario) falhar(400, 'Preencha o nome e o usuário.');
  if (!/^[a-z0-9._-]{3,30}$/.test(usuario)) falhar(400, 'O usuário precisa ter de 3 a 30 letras ou números, sem espaços nem acentos.');
  if (senha && senha.length < 4) falhar(400, 'A senha nova precisa ter pelo menos 4 caracteres.');
  if (!['atendente', 'garcom', 'motoboy', 'admin'].includes(perfil)) falhar(400, 'Tipo de funcionário inválido.');
  const acesso = permissoes.lerAcesso(req.body || {});
  await semImpasse(db.tx(async (c) => {
    /* Lotes 6b e 6c: a pessoa e os administradores travados numa consulta só, em ordem de id, antes de ler a pessoa.
       Dois rebaixamentos ao mesmo tempo não deixam a loja sem nenhum e não travam um ao outro */
    const { rows: travados } = await c.query("SELECT id, perfil FROM usuarios WHERE perfil = 'admin' OR usuario = $1 ORDER BY id FOR UPDATE", [atualUsuario]);
    const { rows } = await c.query('SELECT * FROM usuarios WHERE usuario = $1', [atualUsuario]);
    const u = rows[0];
    if (!u) falhar(404, 'Funcionário não encontrado.');
    if (u.id === req.usuario.id && perfil !== 'admin') falhar(400, 'Você não pode tirar o seu próprio acesso de administrador.');
    if (u.perfil === 'admin' && perfil !== 'admin' && !travados.some((x) => x.perfil === 'admin' && x.id !== u.id)) {
      falhar(400, 'O sistema precisa de pelo menos um administrador.');
    }
    try {
      await c.query('UPDATE usuarios SET nome = $2, usuario = $3, perfil = $4' + (senha ? ', senha_hash = $5, sessao_versao = sessao_versao + 1' : '') + ' WHERE id = $1',
        [u.id, n, usuario, perfil, ...(senha ? [await bcrypt.hash(senha, 10)] : [])]);
    } catch (err) {
      if (err.code === '23505') falhar(409, 'Já existe alguém com esse usuário.');
      throw err;
    }
    /* Etapa 4: passou a ser atendente → o perfil escolhido ou o "Atendente" na hora (quem já era fica no perfil dele,
       se o corpo não trouxer outro); deixou de ser atendente → perfil, liberadas, bloqueadas e teto voltam a vazio */
    await permissoes.acertarTipo(c, u.id, perfil, acesso);
    /* Garçom com bolsa mudou de nome: a bolsa e as mesas dele no caixa aberto acompanham o nome novo.
       Turno marcado (fase C): não há JSON para trocar; a bolsa dele no caixa novo é renomeada logo abaixo. */
    if (u.perfil === 'garcom' && u.nome !== n) {
      const { rows: cx } = await c.query('SELECT id, dados FROM caixas WHERE aberto FOR UPDATE');
      const d = turnoNovo(cx[0]) ? null : cx[0]?.dados;
      if (d?.garcons?.[u.nome] && !d.garcons[n]) {
        d.garcons[n] = d.garcons[u.nome]; delete d.garcons[u.nome];
        (d.movimentos || []).forEach((m) => { if (m.tipo === 'comanda' && m.por === u.nome) m.por = n; });
        await c.query('UPDATE caixas SET dados = $2 WHERE id = $1', [cx[0].id, d]);
      }
    }
    /* Motoboy mudou de nome: as entregas em rota e a bolsa do caixa aberto acompanham o nome novo */
    if (u.perfil === 'motoboy' && u.nome !== n) {
      await c.query("UPDATE pedidos SET dados = jsonb_set(dados, '{motoboy}', to_jsonb($2::text)) WHERE status = 'rota' AND dados->>'motoboy' = $1", [u.nome, n]);
      const { rows: cx } = await c.query('SELECT id, dados FROM caixas WHERE aberto FOR UPDATE');
      if (cx[0] && !turnoNovo(cx[0])) { // turno marcado: sem JSON para trocar (fase C)
        const d = cx[0].dados;
        if (d.motoboys?.[u.nome] && !d.motoboys[n]) { d.motoboys[n] = d.motoboys[u.nome]; delete d.motoboys[u.nome]; }
        (d.movimentos || []).forEach((m) => { if (m.tipo === 'entrega' && m.por === u.nome) m.por = n; });
        await c.query('UPDATE caixas SET dados = $2 WHERE id = $1', [cx[0].id, d]);
      }
    }
    /* Turno marcado aberto (fase C, P6): os pagamentos do dia moram no caixa novo. As vendas dele neste turno
       (mesas do garçom, entregas do motoboy) passam para o nome novo, como acontecia no JSON: "Pagamentos do dia"
       mostra o nome novo e a correção sugere o caixa da pessoa pelo nome certo. Inclui a parte paga no convênio. */
    if (['garcom', 'motoboy'].includes(u.perfil) && u.nome !== n) {
      const { rows: cx } = await c.query('SELECT id, dados FROM caixas WHERE aberto');
      if (turnoNovo(cx[0])) await renomearVendasDoTurno(c, String(cx[0].id), u.perfil === 'motoboy' ? 'entrega' : 'comanda', u.nome, n);
    }
    /* Caixas do restaurante: "quem usa" acompanha o nome novo (qualquer perfil) */
    if (u.nome !== n) {
      await c.query(`UPDATE caixa_contas SET usuarios = array_replace(usuarios, x.velho, $2)
        FROM (SELECT k.id, u0 AS velho FROM caixa_contas k, unnest(k.usuarios) u0 WHERE lower(u0) = lower($1)) x WHERE caixa_contas.id = x.id`, [u.nome, n]);
    }
    /* Caixa novo: a bolsa (caixa) do motoboy ou garçom acompanha o nome novo */
    if (['garcom', 'motoboy'].includes(u.perfil) && u.nome !== n) {
      await c.query(`UPDATE caixa_contas SET pessoa = $3, nome = CASE WHEN lower(nome) = lower('Bolsa · ' || $2) THEN 'Bolsa · ' || $3 ELSE nome END
        WHERE papel = 'bolsa' AND pessoa_tipo = $1 AND lower(pessoa) = lower($2)
          AND NOT EXISTS (SELECT 1 FROM caixa_contas x WHERE x.papel = 'bolsa' AND x.pessoa_tipo = $1 AND lower(x.pessoa) = lower($3))
          AND NOT EXISTS (SELECT 1 FROM caixa_contas y WHERE lower(y.nome) = lower('Bolsa · ' || $3))`, [u.perfil, u.nome, n]);
    }
    /* Senha nova: todos os aparelhos dessa pessoa saem (a sessão leva a marca da senha e da versão, que também
       sobe acima: assim um cookie sem marca, de antes da marca da senha, também deixa de valer).
       Se foi o próprio administrador, este aparelho continua entrado com a senha nova. */
    if (senha && u.id === req.usuario.id) {
      const { rows: [novo] } = await c.query('SELECT id, senha_hash, sessao_versao FROM usuarios WHERE id = $1', [u.id]);
      abrirSessao(res, novo);
    }
  }));
}));
/* Lote 6c: impasse entre duas transações (40P01) que ainda escape da trava ordenada vira 409, não 500 */
const semImpasse = (p) => p.catch((err) => { if (err.code === '40P01') falhar(409, 'Tente de novo.'); throw err; });
r.delete('/usuarios/:usuario', admin, grava(async (req) => {
  if (req.params.usuario === req.usuario.usuario) falhar(400, 'Você não pode remover o seu próprio acesso.');
  /* Revisão final (lote 6b): numa transação, com os administradores travados antes de contar (sem corrida) */
  await semImpasse(db.tx(async (c) => {
    const { rows: travados } = await c.query("SELECT usuario, perfil FROM usuarios WHERE perfil = 'admin' OR usuario = $1 ORDER BY id FOR UPDATE", [req.params.usuario]);
    const adms = travados.filter((x) => x.perfil === 'admin');
    if (adms.some((x) => x.usuario === req.params.usuario) && adms.length < 2) falhar(400, 'O sistema precisa de pelo menos um administrador.');
    await c.query('DELETE FROM usuarios WHERE usuario = $1', [req.params.usuario]);
  }));
}));

/* ---------- Configurações, cardápio e mesas (administrador) ---------- */
/* Segurança final (07/12): o modo do estoque e a mensagem a clientes sumidos têm permissão própria. Sem ela, ficam os gravados */
r.put('/config', exigirPode('tela.configuracoes'), grava(async (req) => {
  await loja.salvarConfig(req.body, { pode: { estoque: permissoes.pode(req.usuario, 'estoque.gerenciar'), reativacao: permissoes.pode(req.usuario, 'clientes.reativacao') } });
}));
/* Etapa 5 · lote 6: serviço da mesa { ativo, bp, modo }. Junção com a Etapa 4: quem tem "Configurações" */
r.put('/config/servico', exigirPode('tela.configuracoes'), grava(async (req) => {
  require('./servico').validar(req.body || {}); // lote 9b: 400 fora da faixa, em vez de voltar a 10% em silêncio
  const { config } = loja.obter();
  await loja.salvarConfig(config, { servico: { ...(config.mesa?.servico || {}), ...(req.body || {}) } }); // lote 10b: só esta rota muda o serviço
  return loja.obter().config.mesa.servico;
}));
r.put('/cardapio', exigirPode('tela.cardapio'), grava(async (req) => { await loja.salvarCardapio(req.body); }));
/* Etapa 5 · lote 5: aba Entrega de Configurações (taxa única e tempo estimado). Junção com a Etapa 4: quem tem "Configurações" */
r.put('/loja/entrega', exigirPode('tela.configuracoes'), grava((req) => loja.salvarEntrega(req.body || {})));
/* Configurações › Loja (decisão do dono, 07/12): contato, endereço e horário com "Configurações" (o PUT /cardapio pede "Cardápio") */
r.put('/loja/funcionamento', exigirPode('tela.configuracoes'), grava((req) => loja.salvarFuncionamento(req.body || {})));

/** Pausar ou voltar a receber pedidos (o atendente também pode) */
/** Número de mesas do salão (tela de Comandas) */
/* Revisão do perfil Cozinha (07/12, decisão do dono): mesas no salão, QR das mesas e "Recebendo pedidos" pedem os valores */
r.post('/loja/mesas', exigirPode('tela.comandas'), comValores, grava(async (req) => { await loja.definirMesas(req.body.mesas); }));
r.post('/loja/aberta', exigirPode('tela.pedidos'), comValores, grava(async (req) => { await loja.definirAberta(req.body.aberta !== false); }));

r.get('/mesas/:numero/qr.svg', exigirPode('tela.comandas'), comValores, ok(async (req, res) => {
  const mesa = (await loja.mesas()).find((m) => m.numero === Number(req.params.numero));
  if (!mesa) falhar(404, 'Mesa não encontrada.');
  const url = `${req.protocol}://${req.get('host')}/?m=${mesa.codigo}`;
  res.type('image/svg+xml').send(await QRCode.toString(url, { type: 'svg', margin: 1, color: { dark: '#1B1530', light: '#FFFFFF' } }));
}));

/** Folha para imprimir os QR Codes de todas as mesas. */
r.get('/mesas/imprimir', exigirPode('tela.comandas'), comValores, ok(async (req, res) => {
  const { config } = loja.obter();
  const cartoes = await Promise.all((await loja.mesas()).map(async (m) => {
    const svg = await QRCode.toString(`${req.protocol}://${req.get('host')}/?m=${m.codigo}`, { type: 'svg', margin: 1 });
    return `<div class="c">${svg}<b>Mesa ${String(m.numero).padStart(2, '0')}</b><span>Aponte a câmera e peça por aqui</span></div>`;
  }));
  const nomeLoja = config.marca.nome.replace(/</g, '&lt;');
  res.type('html').send(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>QR Codes das mesas · ${nomeLoja}</title>
<style>body{font-family:system-ui,sans-serif;margin:16px;color:#1B1530}h1{font-size:18px}.g{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}
.c{border:1.5px dashed #bbb;border-radius:12px;padding:14px;text-align:center;display:flex;flex-direction:column;gap:6px;break-inside:avoid}
.c svg{width:100%;max-width:180px;margin:0 auto}.c b{font-size:22px}.c span{font-size:12px;color:#555}@media print{h1,p{display:none}}</style>
<h1>${nomeLoja} · QR Codes das mesas</h1><p>Recorte e cole em cada mesa. Cada código só abre a própria mesa.</p>
<div class="g">${cartoes.join('')}</div><script>window.print()</script></html>`);
}));

/* ---------- WhatsApp da loja (QR Code, igual ao BarberFlow) ---------- */
r.post('/whatsapp/conectar', exigirPode('tela.configuracoes'), grava(() => whatsapp.conectar()));
r.get('/whatsapp/status', exigirPode('tela.configuracoes'), ok(() => whatsapp.status()));
r.get('/whatsapp/envios', exigirPode('tela.configuracoes'), ok(() => whatsapp.envios())); // se cada mensagem chegou ao cliente (10/12)
r.post('/whatsapp/desconectar', exigirPode('tela.configuracoes'), grava(() => whatsapp.desconectar()));
r.post('/whatsapp/teste', exigirPode('tela.configuracoes'), ok((req) => whatsapp.testar(req.body.numero)));

/* ---------- Cliente do cardápio: entrar com o celular (sessão de 30 minutos, ajuste 66) ---------- */
const limiteEntrar = limitador(20, 15 * 60 * 1000);
r.post('/cliente/entrar', publica, ok(async (req, res) => { // avisa por dentro, só no cadastro novo
  limiteClientes(req);
  limiteEntrar(dispositivoDe(req) || req.ip);
  /* B6: a trava das senhas erradas conta por IP. Celular novo: o corpo traz o código do /cliente/cadastro/codigo (07/12), e a
     vaga da rede (10 contas novas por hora) só fica gasta se a conta for criada (R4) */
  const { cliente, novo } = await s.entrarCliente(req.body || {}, { ip: req.ip, reservarConta: reservarContaNova(req.ip) });
  /* A2: só o cadastro novo muda o que o painel mostra (Clientes); entrar numa conta que já existe não avisa ninguém */
  if (novo) avisos.marcar(res, 'clientes');
  const expiraEm = abrirSessaoCliente(res, cliente);
  return { cliente: s.clienteParaTela(cliente, expiraEm), novo };
}));
/* Digitou o celular: tem cadastro? (mostra o nome e pede a senha) */
r.post('/cliente/conferir', publica, ok(async (req) => {
  limiteClientes(req);
  return s.conferirCelular(req.body?.telefone);
}));
/* Código no WhatsApp do próprio número para criar/trocar a senha (1º acesso, esqueci a senha, perfil) */
const limiteCodigoSenha = limitador(6, 60 * 60 * 1000);
const limiteCodigoSenhaDia = limitador(10, 24 * 60 * 60 * 1000);
r.post('/cliente/senha/codigo', publica, ok(async (req) => {
  limiteClientes(req);
  const tel = req.cliente?.telefone || req.body?.telefone;
  /* Conta pelo celular já normalizado: "5511...", "11..." e "(11) ..." são a mesma conta e somam no mesmo limite */
  const conta = soDigitos(tel) || req.ip;
  limiteCodigoSenha(conta);
  limiteCodigoSenhaDia(conta);
  return s.pedirCodigoSenha(tel, { ip: req.ip, aparelho: dispositivoDe(req) }); // M4: por aparelho, por IP e na loja toda, contado no envio
}));
/* Cadastro com código (07/12, decisão do dono; item 24): o celular SEM cadastro recebe o código no próprio WhatsApp e só
   então o /cliente/entrar cria a conta. Os mesmos limites do código de senha: por celular (somando com ele) e o M4. */
r.post('/cliente/cadastro/codigo', publica, ok(async (req) => {
  limiteClientes(req);
  const conta = soDigitos(req.body?.telefone) || req.ip;
  limiteCodigoSenha(conta);
  limiteCodigoSenhaDia(conta);
  return s.pedirCodigoCadastro(req.body?.telefone, { ip: req.ip, aparelho: dispositivoDe(req) });
}));
r.post('/cliente/senha', publica, ok(async (req, res) => {
  limiteClientes(req);
  const cli = await s.definirSenhaComCodigo({ ...req.body, telefone: req.cliente?.telefone || req.body?.telefone });
  const expiraEm = abrirSessaoCliente(res, cli); // criou a senha: já entra
  return { cliente: s.clienteParaTela(cli, expiraEm) };
}));
r.post('/cliente/sair', publica, ok((req, res) => { fecharSessaoCliente(res); }));

/* ---------- Notificações push (11/12): o aparelho liga, desliga e testa (src/push.js) ----------
   Qualquer tela: o cliente liga os avisos do pedido (ficam na conta aberta) e a equipe os avisos do trabalho (da pessoa
   logada; quem: 'equipe'). Não mudam nada que as telas mostram: não avisam as telas. */
const push = require('./push');
const limitePush = limitador(30, 10 * 60 * 1000);
r.get('/push/chave', publica, ok(async () => ({ chave: await push.chavePublica() })));
r.post('/push/inscrever', publica, ok(async (req) => {
  limitePush(dispositivoDe(req) || req.ip);
  const equipe = req.body?.quem === 'equipe' && req.get('X-Tela') !== 'cliente';
  return push.inscrever({ inscricao: req.body?.inscricao, quem: equipe ? 'equipe' : 'cliente' }, { cliente: req.cliente, usuario: equipe ? req.usuario : null, dispositivo: dispositivoDe(req) });
}));
r.post('/push/soltar-conta', publica, ok(async (req) => { await push.soltarConta(req.body?.endpoint); return { ok: true }; }));
r.post('/push/sair', publica, ok(async (req) => { await push.sair(req.body?.endpoint); return { ok: true }; }));
r.post('/push/teste', publica, ok(async (req) => {
  limitePush(dispositivoDe(req) || req.ip);
  return push.teste(req.body?.endpoint, req.body?.tela);
}));
const exigirCliente = (req) => req.cliente || falhar(401, 'Sua identificação expirou. Entre novamente com o celular.');
/* Perfil (ícone de usuário): trocar o nome e trocar o celular com código no WhatsApp do número novo */
/* Correções da revisão: o mesmo limite das outras rotas do cliente, e a lista de clientes do painel só é refeita se a última
   recarga tiver mais de 1 segundo (trocar o nome sem parar não faz o painel recontar todos os pedidos a cada vez) */
r.put('/cliente/nome', publica, grava(async (req, res) => {
  limiteClientes(req);
  const cli = await s.trocarNomeCliente(exigirCliente(req).telefone, req.body?.nome);
  if (Date.now() - require('./estado').recargaClientesEm() > 1000) avisos.marcar(res, 'clientes');
  return s.clienteParaTela(cli);
}));
const limiteCodigo = limitador(6, 60 * 60 * 1000);
r.post('/cliente/telefone/codigo', publica, ok(async (req) => {
  const cli = exigirCliente(req);
  limiteCodigo(cli.telefone);
  return s.pedirCodigoTroca(cli.telefone, req.body?.telefone, { ip: req.ip, aparelho: dispositivoDe(req) });
}));
r.post('/cliente/telefone/confirmar', publica, gravaClientes(async (req, res) => {
  const cli = await s.confirmarTrocaTelefone(exigirCliente(req).telefone, req.body?.codigo);
  const expiraEm = abrirSessaoCliente(res, cli); // a sessão segue com o número novo
  return { cliente: s.clienteParaTela(cli, expiraEm) };
}));

/* Meu convênio (11/12): o conveniado vê no perfil quanto deve, as compras e os pagamentos. Só leitura, só da própria conta. */
r.get('/cliente/convenio', publica, ok(async (req) => {
  limiteClientes(req);
  return s.convenioDoCliente(exigirCliente(req));
}));

/* ---------- Clientes: cadastro pelo telefone ----------
   A equipe (Lançar pedido) procura qualquer celular. O cliente do cardápio só vê e mexe no PRÓPRIO
   cadastro, o da sessão: digitar o número de outra pessoa não mostra mais os endereços dela. */
const quemPede = (req) => (ehEquipeLoja(req) ? '*' : dispositivoDe(req) || falhar(400, 'Atualize a página e tente novamente.'));
/* Revisão de segurança do lote 2: a equipe só busca e edita cliente com uma tela que usa o cadastro */
/* Perfil Cozinha (07/12): Pedidos sem os valores não busca nem edita cliente (é do Lançar pedido) */
const clientesSemValores = comValoresSeEquipe((req) => ehEquipeLoja(req) && !permissoes.pode(req.usuario, 'tela.clientes'));
r.post('/clientes/buscar', exigirSeEquipe('loja', 'tela.clientes', 'tela.frente', 'tela.pedidos'), clientesSemValores, ok(async (req) => {
  limiteClientes(req);
  if (!ehEquipeLoja(req)) return { cliente: s.clienteParaTela(req.cliente) };
  return { cliente: await s.buscarCliente(req.body.telefone, quemPede(req)) };
}));
r.post('/clientes', exigirSeEquipe('loja', 'tela.clientes', 'tela.frente', 'tela.pedidos'), clientesSemValores, gravaClientes(async (req) => {
  limiteClientes(req);
  /* Do cardápio vem sem telefone (é o da sessão); o painel manda o telefone do cliente */
  if (!ehEquipeLoja(req) || !req.body?.telefone) {
    const cli = exigirCliente(req);
    return s.salvarCliente({ ...req.body, telefone: cli.telefone, nome: '' }, quemPede(req));
  }
  return s.salvarCliente(req.body, quemPede(req));
}));

/* ---------- Gestão de clientes (painel) ---------- */
/* Novo cliente (menu Clientes): cria a conta com senha e manda a senha no WhatsApp do cliente */
r.post('/clientes/novo', exigirPode('tela.clientes', 'tela.frente'), gravaClientes(async (req) => {
  const feito = await s.criarClientePelaLoja(req.body || {}, { link: `${require('./seguranca').origemPublica(req)}/` }); // B1: URL_PUBLICA, se definida
  require('./estado').limparCacheClientes(); // já aparece na lista
  return feito;
}));
/* Remover um endereço salvo do cliente (ficha do cliente). Editar e somar endereço usam o POST /clientes. */
r.delete('/clientes/:telefone/enderecos/:id', exigirPode('tela.clientes'), gravaClientes((req) => s.removerEnderecoCliente(req.params.telefone, req.params.id)));
/* Bloquear e excluir cliente (11/12): só com "Bloquear e excluir cliente" (o administrador tem; o atendente, se liberado).
   Bloqueado não entra no app nem pede por ele. Excluir apaga o cadastro; pedidos, caixa e faturamento ficam como estão. */
r.post('/clientes/:telefone/bloquear', exigirPode('clientes.gerenciar'), gravaClientes(async (req) => {
  const feito = await s.bloquearCliente(req.params.telefone, req.body || {}, nome(req));
  require('./estado').limparCacheClientes();
  return feito;
}));
r.post('/clientes/:telefone/desbloquear', exigirPode('clientes.gerenciar'), gravaClientes(async (req) => {
  const feito = await s.desbloquearCliente(req.params.telefone);
  require('./estado').limparCacheClientes();
  return feito;
}));
r.post('/clientes/:telefone/excluir', exigirPode('clientes.gerenciar'), gravaClientes(async (req) => {
  const feito = await s.excluirCliente(req.params.telefone, req.body || {}, nome(req));
  require('./estado').limparCacheClientes();
  return feito;
}));
/* Histórico de pedidos de um cliente (os 40 últimos) */
r.get('/clientes/:telefone/historico', exigirPode('tela.clientes'), ok(async (req) => {
  const { rows } = await db.query(
    'SELECT num, status, total, criado_em, dados FROM pedidos WHERE telefone = $1 ORDER BY criado_em DESC LIMIT 40',
    [String(req.params.telefone).replace(/\D/g, '')]);
  return rows.map((p) => ({ num: p.num, status: p.status, total: Number(p.total), em: new Date(p.criado_em).getTime(),
    modo: p.dados.modo, retirada: !!p.dados.retirada, pag: p.dados.pag || p.dados.pagoCom || null,
    /* Etapa 3 (tela): venda da Frente de caixa e as formas de um pagamento em várias formas ("misto") */
    origem: p.dados.origem || null, formas: (p.dados.pagamentos || []).map((x) => x.forma), itens: (p.dados.itens || []).map((i) => `${i[1]}× ${i[5]}`), motivo: p.dados.motivoCancelamento || null }));
}));
/* Quem vai receber a mensagem de "sentimos sua falta" e o envio manual */
r.get('/clientes/sumidos', exigirPode('clientes.reativacao'), ok(async () => {
  const lista = await require('./reativacao').candidatos();
  return { total: lista.length, lista: lista.slice(0, 60) };
}));
r.post('/clientes/sumidos/enviar', exigirPode('clientes.reativacao'), gravaClientes(async (req) => {
  const feito = await require('./reativacao').rodar({ manual: true, telefones: req.body?.telefones || null });
  require('./estado').limparCacheClientes(); // a tela já mostra quem recebeu
  return feito;
}));

/* ---------- Pedidos de entrega e balcão ---------- */
/* Etapa 4: o "Lançar pedido" do painel (corpo.painel) pede a permissão de Pedidos; o cliente segue sem login */
r.post('/pedidos', exigirSeEquipe('painel', 'tela.pedidos'), comValoresSeEquipe((req) => ehEquipeLoja(req) && req.body?.painel === true), gravaClientes(async (req) => {
  /* Só o "Lançar pedido" do painel conta como equipe; no cardápio, mesmo com a equipe logada no
     mesmo navegador, o pedido segue o caminho do cliente (com a conta dele) */
  const equipe = ehEquipeLoja(req) && req.body?.painel === true;
  if (!equipe) await limiteOuReenvio(req, () => s.envioJaGravado(req.body?.chave));
  /* "Já foi pago" no Lançar pedido (corpo.pagoAntes): quem recebeu e o perfil ("cobrar outro valor" só o administrador) */
  return s.criarPedido(req.body, { equipe, dispositivo: equipe ? null : dispositivoDe(req), cliente: equipe ? null : req.cliente, por: equipe ? nome(req) : '', perfil: equipe ? req.usuario?.perfil : '', usuario: equipe ? req.usuario : null });
}));
/* Perfil Cozinha: Iniciar e Marcar pronto; "Confirmar retirada" (recebe) pede os valores (conferido no serviço) e a resposta vai sem valores */
/* Notinha impressa (revisão do perfil Cozinha, decisão do dono de 07/12): sai completa (endereço, celular, total, forma e troco),
   porque vai com a sacola para o motoboy. A cozinha não vê valores na tela: a tela pede o pedido completo só para montar a
   notinha (não guarda no estado). Com Pedidos, como o quadro. */
/* Conferência de 07/12: quem não vê valores só imprime os pedidos do quadro de agora (Novos, Em preparo, Pronto); o resto é 404.
   Limite por pessoa (60 notinhas em 10 minutos), para ninguém percorrer os números */
const limiteImpressao = limitador(60, 10 * 60 * 1000, 'Limite de impressões atingido. Aguarde alguns minutos e tente novamente.');
r.get('/pedidos/:num/impressao', exigirPode('tela.pedidos'), ok((req) => {
  limiteImpressao(`u${req.usuario.id ?? req.usuario.usuario}`);
  return s.pedidoParaImpressao(req.params.num, { soDoQuadro: !permissoes.veValores(req.usuario) });
}));
r.post('/pedidos/:num/avancar', exigirPode('tela.pedidos'), tirarValores('pedido'), gravaClientes((req) => s.avancarPedido(req.params.num, req.body || {}, nome(req), req.usuario.perfil, req.usuario)));
/* Botão "Pagamento" do cartão (entrega e retirada), enquanto o pedido não foi pago:
   desconto ou acréscimo (R$ ou %, com motivo) só o administrador; registrar o pagamento, administrador ou atendente.
   O cliente pagou antes de receber ou retirar (ex.: Pix por telefone): entra no caixa e ninguém cobra de novo. */
r.post('/pedidos/:num/ajuste', exigirPode('pedidos.desconto'), comValores, gravaClientes((req) => s.ajustarPedido(req.params.num, req.body || {}, nome(req), req.usuario.perfil, req.usuario)));
r.post('/pedidos/:num/pagar', exigirPode('tela.pedidos'), comValores, gravaClientes((req) => s.pagarPedido(req.params.num, req.body || {}, nome(req), req.usuario.perfil, req.usuario)));
/* Editar pedido em Novos (Miguel, 02/12) */
r.post('/pedidos/:num/editar', exigirPode('tela.pedidos'), comValores, gravaClientes((req) => s.editarPedido(req.params.num, req.body || {}, nome(req), req.usuario)));
/* Mesclar pedidos do mesmo cliente (Miguel, 11/12): o segundo pedido (ex.: a Coca esquecida) entra no primeiro */
r.post('/pedidos/:num/mesclar', exigirPode('tela.pedidos'), comValores, gravaClientes((req) => s.mesclarPedidos(req.params.num, req.body || {}, nome(req), req.usuario)));
/* Pedido pago num caixa que já fechou ("Cancelar e devolver hoje"): a janela pergunta de qual caixa sai a devolução
   (os que a pessoa pode usar, com o saldo na forma do pagamento); o cancelamento leva o caixa escolhido */
r.get('/pedidos/:num/devolucao', exigirPode('pedidos.cancelar'), comValores, tirarSaldos('caixa'), ok((req) => s.opcoesDevolucao(req.params.num, req.usuario)));
r.post('/pedidos/:num/cancelar', exigirPode('pedidos.cancelar'), tirarValores('pedido'), gravaClientes((req) => s.cancelarPedido(req.params.num, nome(req), req.body?.motivo, { caixa: req.body?.caixa || null, caixas: req.body?.caixas || null, usuario: req.usuario })));
r.post('/pedidos/sair', motoboy, gravaClientes((req) => s.sairParaEntrega(req.body.nums, nome(req))));
r.post('/pedidos/:num/entregar', motoboy, gravaClientes((req) => s.concluirEntrega(req.params.num, req.body, nome(req), req.usuario.perfil, req.usuario)));

/* ---------- Avaliações dos pedidos (ajuste 74) ----------
   O cliente avalia depois de entregue/retirado/mesa paga, em Meus pedidos, com a conta aberta.
   O cardápio vê as médias e os comentários; o painel vê tudo e pode esconder um comentário. */
const limiteAvaliar = limitador(30, 60 * 60 * 1000);
r.get('/avaliacoes/resumo', publica, ok(() => avaliacoes.publicas().then(({ loja: l, produtos }) => ({ loja: l, produtos }))));
r.get('/avaliacoes/comentarios', publica, ok((req) => avaliacoes.comentarios(req.query.produto)));
/* Avaliar pede a conta (ajuste 81): o link do WhatsApp só leva a "Meus pedidos", onde a pessoa entra com o celular e a senha */
/* Cadastro com código (07/12): só avalia o que a conta vê em "Meus pedidos" (feito a partir de clientes.conta_desde) */
r.post('/avaliacoes/comanda/:numero', publica, grava((req) => {
  limiteAvaliar(dispositivoDe(req) || req.ip);
  return avaliacoes.avaliarComanda(req.params.numero, req.body || {}, req.cliente?.telefone || null, req.cliente?.conta_desde || null);
}));
r.post('/avaliacoes/:num', publica, grava((req) => {
  limiteAvaliar(dispositivoDe(req) || req.ip);
  return avaliacoes.avaliar(req.params.num, req.body || {}, req.cliente?.telefone || null, req.cliente?.conta_desde || null);
}));
r.get('/avaliacoes', exigirPode('tela.avaliacoes'), ok(() => avaliacoes.doPainel()));
r.post('/avaliacoes/:id/ocultar', exigirPode('avaliacoes.ocultar'), grava((req) => avaliacoes.ocultar(req.params.id, req.body?.oculta !== false)));

/* ---------- Comandas das mesas ---------- */
/** Cliente pelo QR Code: a mesa sai do código (ninguém pede em nome de outra mesa digitando o número). */
async function mesaDoCliente(req) {
  const pelaMesa = await loja.mesaDoCodigo(String(req.body.codigo || ''));
  if (pelaMesa) return pelaMesa;
  // Já tem comanda aberta com este aparelho (pedir mais / pedir a conta)
  const disp = dispositivoDe(req);
  const n = Number(req.body.mesa);
  if (disp && n) {
    const { rows } = await db.query(`SELECT mesa FROM comandas WHERE aberta AND mesa = $1 AND (dados->'dispositivos') ? $2`, [n, disp]);
    if (rows[0]) return n;
  }
  falhar(403, 'Leia o QR Code da mesa para pedir por aqui.');
}

/* Etapa 4: no painel, lançar na mesa pede a permissão de Comandas (o garçom segue com a regra fixa) */
r.post('/comandas/lancar', exigirSeEquipe('salao', 'tela.comandas'), comValoresSeEquipe(ehSalao), gravaClientes(async (req) => {
  const equipe = ehSalao(req);
  if (equipe) return s.lancarNaComanda(req.body.mesa, req.body.itens, { nome: req.body.nome, telefone: req.body.telefone, por: 'garcom', quem: nome(req), usuario: req.usuario, palavra: req.body.palavra, chave: req.body.chave });
  const mesa = await mesaDoCliente(req);
  await limiteOuReenvio(req, () => s.rodadaJaGravada(mesa, req.body.chave));
  /* Pelo QR o celular é opcional: só vale o da sessão (quem entrou com o celular), nunca um número digitado */
  return s.lancarNaComanda(mesa, req.body.itens, { nome: req.body.nome || req.cliente?.nome, por: 'qr', telefone: req.cliente?.telefone || '', dispositivo: dispositivoDe(req), palavra: req.body.palavra, chave: req.body.chave, subtotalVisto: req.body.subtotalVisto });
}));
/* Cliente pelo QR: digita a palavra-chave e a comanda da mesa fica liberada neste celular */
r.post('/comandas/entrar', publica, grava(async (req) => {
  limiteClientes(req);
  return s.entrarNaComanda(await mesaDoCliente(req), String(req.body?.palavra || ''), dispositivoDe(req));
}));
/* Palavra-chave da comanda: garçom, atendente e administrador trocam (vazio = sorteia outra) */
r.post('/comandas/:mesa/palavra', exigirSalao('tela.comandas'), comValores, grava((req) => s.trocarPalavra(req.params.mesa, String(req.body?.palavra || ''), nome(req), req.usuario)));
/* Garçom ou atendente digita a palavra que o cliente falou (comanda aberta pelo cliente): fica liberado para lançar */
r.post('/comandas/:mesa/liberar', exigirSalao('tela.comandas'), comValores, grava((req) => s.liberarParaEquipe(req.params.mesa, String(req.body?.palavra || ''), req.usuario)));
/* Perfil Cozinha: em preparo e pronta (a resposta vai sem valores) */
r.post('/comandas/:mesa/rodadas/:i', exigirSalao('tela.comandas'), tirarValores('comanda'), grava((req) => {
  /* Revisão: a cozinha (sem valores) só faz em preparo e pronto; servir fica com quem tem os valores (atendente e garçom) */
  if (req.body?.status === 'servido' && !permissoes.veValores(req.usuario)) falhar(403, SEM_VALORES);
  return s.statusRodada(req.params.mesa, req.params.i, req.body.status, req.usuario.perfil, nome(req));
}));
/* Mandar a mesa para o caixa: pela equipe, com Comandas ou a Frente de caixa (revisão de segurança do lote 2) */
r.post('/comandas/conta', exigirSeEquipe('salao', 'tela.comandas', 'tela.frente'), comValoresSeEquipe(ehSalao), grava(async (req) => {
  const equipe = ehSalao(req);
  /* Lote 10: "Mandar para o caixa" do garçom (e do painel): guarda quem mandou */
  if (equipe) return s.pedirConta(req.body.mesa, req.body.sim !== false, { tipo: req.usuario.perfil === 'garcom' ? 'garcom' : 'equipe', quem: nome(req), id: req.usuario.id });
  /* Pelo celular, só quem faz parte da comanda (abriu ou entrou com a palavra-chave) pede a conta */
  const mesa = await mesaDoCliente(req);
  const { rows } = await db.query(`SELECT 1 FROM comandas WHERE aberta AND mesa = $1 AND (dados->'dispositivos') ? $2`, [mesa, dispositivoDe(req) || '-']);
  if (!rows[0]) falhar(403, 'Para pedir a conta por aqui, faça antes um pedido nesta comanda (com a palavra-chave da mesa).');
  return s.pedirConta(mesa, req.body.sim !== false, { tipo: 'cliente' });
}));
/* Tirar item: com Comandas; item já servido pede também "Cancelar pedidos e mesas" (decisão do dono de 07/12, conferido no serviço) */
r.post('/comandas/:mesa/rodadas/:i/itens/:j/tirar', exigirPode('tela.comandas'), comValores, grava((req) => s.tirarItemComanda(req.params.mesa, req.params.i, req.params.j, req.body || {}, nome(req), req.usuario)));
/* Cancelar um pedido inteiro da mesa ou a comanda toda (aberta por engano): atendente e administrador, com motivo */
r.post('/comandas/:mesa/rodadas/:i/cancelar', exigirPode('pedidos.cancelar'), tirarValores('comanda'), grava((req) => s.cancelarRodada(req.params.mesa, req.params.i, req.body || {}, nome(req))));
r.post('/comandas/:mesa/cancelar', exigirPode('pedidos.cancelar'), tirarValores('comanda'), grava((req) => s.cancelarComanda(req.params.mesa, req.body || {}, nome(req))));
/* Etapa 5 · lote 6: incluir ou retirar o serviço da mesa ({ aplicar: true | false }), sem motivo; registra quem fez.
   Junção com a Etapa 4: garçom, ou quem tem Comandas ou Frente de caixa (como fechar a conta) */
r.post('/comandas/:mesa/servico', exigirSalao('tela.comandas', 'tela.frente'), comValores, grava((req) => s.servicoNaComanda(req.params.mesa, req.body || {}, nome(req), req.usuario)));
r.post('/comandas/:mesa/fechar', exigirSalao('tela.comandas', 'tela.frente'), comValores, grava((req) => s.fecharComanda(req.params.mesa, req.body || {}, nome(req), req.usuario.perfil, req.usuario)));
/* Conta separada por pessoa (11/12): recebe só os itens marcados; a mesa continua aberta com o resto */
r.post('/comandas/:mesa/receber-parte', exigirSalao('tela.comandas', 'tela.frente'), comValores, grava((req) => s.receberParte(req.params.mesa, req.body || {}, nome(req), req.usuario.perfil, req.usuario)));
/* Mesa: uma parte paga agora e o resto depois (18/12); a mesa continua aberta */
r.post('/comandas/:mesa/pagar-parte', exigirSalao('tela.comandas', 'tela.frente'), comValores, grava((req) => s.pagarParteMesa(req.params.mesa, req.body || {}, nome(req), req.usuario.perfil, req.usuario)));
/* Dividir um item entre pessoas (a porção de duas ou três pessoas): vira partes "1/2 de ..." */
r.post('/comandas/:mesa/rodadas/:r/itens/:i/dividir', exigirSalao('tela.comandas', 'tela.frente'), comValores, grava((req) => s.dividirItemComanda(req.params.mesa, req.params.r, req.params.i, req.body || {}, nome(req), req.usuario)));

/* ---------- Caixa (administrador e atendente) ---------- */
/* ---------- Convênios ---------- */
r.get('/convenios', exigirPode('tela.convenios'), ok(() => s.listarConvenios()));
/* Para o garçom e o caixa escolherem o cliente no fechar conta (sem valores, sem CPF) */
r.get('/convenios/nomes', exigirSalao('tela.convenios', 'tela.pedidos', 'tela.comandas', 'tela.frente'), comValores, ok(async () => (await db.query("SELECT telefone, nome, convenio->>'empresa' AS empresa FROM clientes WHERE (convenio->>'ativo')::boolean ORDER BY nome")).rows));
r.get('/convenios/:telefone', exigirPode('tela.convenios'), ok((req) => s.extratoConvenio(req.params.telefone)));
r.put('/convenios/:telefone', exigirPode('convenios.gerenciar'), gravaClientes((req) => s.definirConvenio(req.params.telefone, req.body, nome(req))));
r.post('/convenios/:telefone/receber', exigirPode('tela.convenios'), gravaClientes((req) => s.receberConvenio(req.params.telefone, req.body, nome(req), req.usuario.perfil, req.usuario)));
r.post('/convenios/:telefone/estornar', exigirPode('convenios.gerenciar'), gravaClientes((req) => s.estornarConvenio(req.params.telefone, req.body, nome(req))));
r.post('/convenios/:telefone/enviar', exigirPode('tela.convenios'), grava((req) => s.enviarExtratoConvenio(req.params.telefone, req.body.texto)));
r.post('/convenios/:telefone/comprovante/:id', exigirPode('tela.convenios'), grava((req) => s.enviarComprovanteConvenio(req.params.telefone, req.params.id, { forcar: true })));

/* Caixas do restaurante (01/12): abrir um ou vários caixas (cada um com a sua contagem) e fechar um de cada vez.
   O dia da loja abre com o primeiro caixa e termina com o último. */
r.post('/caixa/abrir', exigirPode('caixa.abrir_fechar'), tirarSaldos('caixa'), grava((req) => s.abrirCaixas(req.body || {}, nome(req), req.usuario)));
r.post('/caixa/fechar', exigirPode('caixa.abrir_fechar'), tirarSaldos('caixa'), grava((req) => s.fecharUmCaixa(req.body || {}, nome(req), req.usuario)));
/* Caixa de um dia anterior que não foi fechado: juntar com o de hoje e fechar os dois juntos */
r.post('/caixa/juntar', exigirPode('caixa.abrir_fechar'), tirarSaldos('caixa'), grava((req) => s.juntarCaixa(nome(req))));
/* Venda rápida: bala, chiclete, refri... (fora dos lanches, ajuste 75) */
r.post('/caixa/venda-rapida', exigirPode('tela.frente', 'caixa.movimentar'), grava((req) => s.vendaRapida(req.body, nome(req))));
r.post('/caixa/venda-rapida/desfazer', exigirPode('pagamentos.corrigir'), grava((req) => s.desfazerVendaRapida(String(req.body.id), req.body, nome(req))));
r.post('/caixa/corrigir', exigirPode('pagamentos.corrigir'), gravaClientes((req) => s.corrigirMovimento(String(req.body.id), req.body.novo || {}, req.body, nome(req), req.usuario.perfil, req.usuario)));
r.post('/caixa/redividir', exigirPode('pagamentos.corrigir'), grava((req) => s.redividirComanda(req.body.comanda, req.body, nome(req))));
/* Frente de caixa (Etapa 3): venda direta de itens que não vão para a cozinha, em uma ou mais formas */
r.post('/frente/vender', exigirPode('tela.frente'), gravaClientes((req) => s.venderNaFrente(req.body || {}, nome(req), req.usuario.perfil, req.usuario)));
/* Desfazer uma venda da frente lançada errado (Movimentações › lançamento e detalhe do pedido), com motivo.
   Dia da venda aberto: desfaz os lançamentos. Dia já fechado (decisão do dono, 06/12): devolve hoje, de "Devolver de"
   (caixas: { forma: id }); o atendente só usa os caixas liberados para ele. GET: a janela (formas e caixas possíveis). */
r.get('/frente/:num/desfazer', exigirPode('pagamentos.corrigir'), tirarSaldos('caixa'), ok((req) => s.opcoesDesfazerFrente(req.params.num, req.usuario)));
r.post('/frente/desfazer', exigirPode('pagamentos.corrigir'), gravaClientes((req) => s.desfazerVendaFrente(req.body?.num, req.body || {}, nome(req), req.usuario)));
/* Contas para receber: aviso "em recebimento" (2 minutos, renovado pela tela; o administrador pode assumir) */
r.post('/frente/reservar', exigirPode('tela.frente'), grava((req) => s.reservarRecebimento(req.body || {}, req.usuario)));
r.post('/frente/liberar', exigirPode('tela.frente'), grava((req) => s.liberarRecebimento(req.body || {}, req.usuario)));
/* Acrescentar itens (sem cozinha) na conta da mesa, como rodada já servida */
r.post('/frente/acrescentar', exigirPode('tela.frente'), grava((req) => s.acrescentarNaConta(req.body?.mesa, req.body?.itens, nome(req))));
/* Acrescentar itens (sem cozinha) num pedido de retirada não pago, e tirar um acréscimo (pedidos.cancelar, conferido no serviço) */
r.post('/frente/pedidos/:num/acrescentar', exigirPode('tela.frente'), gravaClientes((req) => s.acrescentarNaRetirada(req.params.num, req.body || {}, nome(req), req.usuario)));
r.post('/frente/pedidos/:num/tirar', exigirPode('tela.frente'), gravaClientes((req) => s.tirarAcrescimoRetirada(req.params.num, req.body || {}, nome(req), req.usuario)));
/* Receber duas ou mais contas (retiradas e mesas) num pagamento só, numa transação (com retirada: "Pedidos", no serviço) */
r.post('/frente/receber-juntas', exigirPode('tela.frente'), gravaClientes((req) => s.receberJuntas(req.body || {}, nome(req), req.usuario.perfil, req.usuario)));
/* "Pagamentos do dia" do turno aberto, pedidos só quando a tela precisa (fase C, P6): mesmos perfis que viam a lista no tempo real */
/* Sem "Ver saldos": os pagamentos do dia (que somados dão o que entrou) só com "Corrigir ou estornar pagamento" (PLANO, seção 23) */
r.get('/caixa/pagamentos', exigirPode('tela.caixas', 'tela.fechamentos'), ok((req) => {
  if (req.semSaldos && !permissoes.pode(req.usuario, 'pagamentos.corrigir')) falhar(403, 'Seu acesso não permite ver os pagamentos do dia.');
  return s.pagamentosDoDia(req.query.turno);
}));
/* Fechamentos anteriores: a página completa de um dia (pedidos e mesas) */
r.get('/caixa/fechamentos', exigirPode('tela.fechamentos'), tirarSaldos('caixa'), ok((req) => s.listarFechamentos(req.query)));
r.get('/caixa/fechamentos/:id', exigirPode('tela.fechamentos'), tirarSaldos('caixa'), ok((req) => s.fechamentoCompleto(Number(req.params.id))));

/* ---------- Estoque (ajuste 80): administrador e atendente. Excluir e cancelar compra, só o administrador. ---------- */
/* Sem o módulo de estoque (Produção do cliente): as rotas do estoque não existem */
r.use('/estoque', (req, res, next) => (loja.estoqueLigado() ? next() : ok(() => falhar(404, 'O controle de estoque não está ativado neste sistema.'))(req, res, next)));
r.get('/estoque/itens', exigirPode('tela.estoque'), ok(() => estoque.listarItens()));
r.post('/estoque/itens', exigirPode('tela.estoque'), grava((req) => estoque.criarItem(req.body || {}, nome(req))));
r.put('/estoque/itens/:id', exigirPode('tela.estoque'), grava((req) => estoque.editarItem(req.params.id, req.body || {})));
r.delete('/estoque/itens/:id', exigirPode('estoque.gerenciar'), grava((req) => estoque.excluirItem(req.params.id, loja.obter().cardapio)));
r.post('/estoque/itens/:id/ajuste', exigirPode('tela.estoque'), grava((req) => estoque.ajustar(req.params.id, req.body || {}, nome(req))));
r.post('/estoque/contagem', exigirPode('tela.estoque'), grava((req) => estoque.contar(req.body || {}, nome(req))));
/* Ajuste 84: retirada do dia e sobra (modo manual) e o modo do estoque (só o administrador muda) */
r.post('/estoque/lote', exigirPode('tela.estoque'), grava((req) => estoque.lote(req.body?.modo, req.body?.itens, req.body?.obs, nome(req))));
r.put('/estoque/modo', exigirPode('estoque.gerenciar'), grava(async (req) => { await loja.salvarConfig({ ...loja.obter().config, estoque: { automatico: req.body?.automatico === true } }); return { automatico: loja.obter().config.estoque.automatico }; }));
r.get('/estoque/movimentos', exigirPode('tela.estoque'), ok((req) => estoque.movimentos(req.query)));
r.get('/estoque/relatorio', exigirPode('tela.estoque'), ok((req) => estoque.relatorio(req.query)));
r.get('/estoque/fornecedores', exigirPode('tela.estoque'), ok(() => estoque.listarFornecedores()));
r.post('/estoque/fornecedores', exigirPode('tela.estoque'), grava((req) => estoque.salvarFornecedor(null, req.body || {})));
r.put('/estoque/fornecedores/:id', exigirPode('tela.estoque'), grava((req) => estoque.salvarFornecedor(req.params.id, req.body || {})));
r.delete('/estoque/fornecedores/:id', exigirPode('estoque.gerenciar'), grava((req) => estoque.excluirFornecedor(req.params.id)));
r.get('/estoque/compras', exigirPode('tela.estoque'), ok((req) => estoque.listarCompras(req.query)));
r.post('/estoque/compras', exigirPode('tela.estoque'), grava((req) => estoque.registrarCompra(req.body || {}, nome(req))));
r.post('/estoque/compras/nota', exigirPode('tela.estoque'), ok((req) => estoque.lerNota(req.body?.xml)));
r.post('/estoque/compras/:id/cancelar', exigirPode('estoque.gerenciar'), grava((req) => estoque.cancelarCompra(req.params.id, req.body || {}, nome(req))));

/* Mensalidade do Fomito (15/12): o administrador e quem tem "Ver a mensalidade do Fomito" no perfil (17/12) vê e paga. As faturas ficam no controle
   central da equipe Fomito; src/mensalidade.js é a ponte. A chave entra em Configurações › Financeiro (só o administrador) ou por CONTROLE_CHAVE. */
const mensalidade = require('./mensalidade');
r.get('/mensalidade', exigirPode('mensalidade.ver'), ok((req) => mensalidade.obter({ forcar: req.query.atualizar === '1' })));
r.get('/mensalidade/conexao', admin, ok(() => mensalidade.situacao()));
r.post('/mensalidade/conexao', admin, ok((req) => mensalidade.conectar(req.body, nome(req))));
r.post('/mensalidade/faturas/:id/comprovante', exigirPode('mensalidade.ver'), ok((req) => mensalidade.enviarComprovante(req.params.id, req.body || {})));
r.get('/mensalidade/faturas/:id/comprovante', exigirPode('mensalidade.ver'), ok(async (req, res) => {
  const a = await mensalidade.comprovante(req.params.id);
  res.set({ 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'", 'Content-Disposition': 'inline' });
  res.type(a.tipo).send(a.dados);
}));

/* Caixa novo (plano do Lucas): caixas, movimentos, categorias → src/caixa/ */
r.use('/financeiro', require('./caixa').rotas);

/* Sem "Ver saldos": a mensagem de erro também não diz quanto o caixa tem ou deveria ter */
r.use((err, req, res, next) => {
  if (req.semSaldos && err?.message && err.status && err.status < 500) err.message = permissoes.mensagemSemSaldo(err.message);
  next(err);
});

r.use((req, res) => res.status(404).json({ error: 'Rota não encontrada.' }));

module.exports = r;

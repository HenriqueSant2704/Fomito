// Etapa 4 · lote 5: as telas obedecem às permissões (teste estático e das funções de tela, sem navegador).
//   • Nenhum ehAdmin (o atalho antigo "é administrador") nas telas; as comparações com o tipo "admin" que sobram são as
//     de uma lista fixa (Equipe, o próprio Fomito.pode e os apps do garçom e do motoboy).
//   • Toda chave literal de pode(...) / Fomito.pode(...) nas telas existe no catálogo.
//   • Fomito.pode e Fomito.teto (compartilhado/js/permissoes.js) leem a sessão mais nova; a página inicial é a primeira
//     permitida; o painel não tem mais a lista fixa SECOES_ATENDENTE.
//   • O bloco de desconto mostra e confere o limite (ajuste-valor.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');

const PUBLIC = path.join(__dirname, '..', 'public');
const ler = (rel) => fs.readFileSync(path.join(PUBLIC, rel), 'utf8');
const arquivos = [];
(function andar(dir) {
  for (const n of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, n.name);
    if (n.isDirectory()) andar(p); else if (n.name.endsWith('.js')) arquivos.push(p);
  }
})(PUBLIC);
const relativo = (p) => path.relative(PUBLIC, p).replace(/\\/g, '/');
const semComentarios = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

test('nenhum ehAdmin nas telas', () => {
  for (const arq of arquivos) assert.doesNotMatch(fs.readFileSync(arq, 'utf8'), /\behAdmin\b/, relativo(arq));
});

test('comparações com o tipo "admin" só nos lugares da lista fixa', () => {
  /* Cada uma tem motivo: gerir a Equipe e o interruptor "o atendente também faz ajuste" são só do administrador (não são
     permissões); o próprio Fomito.pode; os apps do garçom e do motoboy (fora dos perfis). Lugar novo: decida a chave. */
  const PERMITIDAS = {
    'compartilhado/js/permissoes.js': 2, // podeNaSessao e tetoNaSessao
    'compartilhado/js/ajuste-valor.js': 2, // permitido() e limite(): o administrador não tem teto
    'compartilhado/js/turno.js': 1, // "da loja" (painel) × garçom e motoboy
    'garcom/garcom.js': 3, // app do garçom: quem vem do painel
    'motoboy/motoboy.js': 2, // app do motoboy: o administrador entregando
    'painel/painel.js': 1, // souAdmin(): gerir a Equipe e os Perfis
    'painel/equipe.js': 1, // o administrador: sem o botão remover (lote 6; o resumo "Tudo" virou o title da etiqueta em 07/12)
    'painel/financeiro.js': 1, // "quem usa" o caixa: a equipe sem o administrador (não é acesso)
  };
  const REGRA = /perfil\s*(===|!==)\s*"admin"|\["admin",\s*"atendente"\]\.includes/g;
  const achadas = {};
  for (const arq of arquivos) {
    const n = (semComentarios(fs.readFileSync(arq, 'utf8')).match(REGRA) || []).length;
    if (n) achadas[relativo(arq)] = n;
  }
  assert.deepEqual(achadas, PERMITIDAS);
});

test('souAdmin() só nos lugares da lista fixa (o que não é permissão: Equipe, Perfis e as formas de pagamento)', () => {
  /* Lote 10c: cada lugar tem motivo. Equipe e Perfis (Etapa 4); as formas de pagamento, o modo da taxa e as formas que entram
     em cada caixa (Etapa 5, lotes 10b e 10c, a confirmar com o dono). Lugar novo: decida se é mesmo só do administrador. */
  const PERMITIDAS = {
    'painel/equipe.js': 2, // a página Equipe (só leitura para os outros) e o clique nela
    /* 07/12 (Configurações reorganizadas): a aba Pagamentos (formas e modo da taxa) é decidida em configuracoes.js */
    'painel/configuracoes.js': 1, // a aba Pagamentos
    'painel/financeiro.js': 4, // carregar as formas, o atalho Permissões (Equipe › Perfis), "Formas que entram aqui" e o recebe
    'painel/mensalidade.js': 2, // a mensalidade do Fomito (15/12): é o dono do restaurante quem paga o sistema (visível e iniciar)
  };
  const achadas = {};
  for (const arq of arquivos) {
    const n = (semComentarios(fs.readFileSync(arq, 'utf8')).match(/\bsouAdmin\(\)/g) || []).length;
    if (n) achadas[relativo(arq)] = n;
  }
  assert.deepEqual(achadas, PERMITIDAS);
});

test('toda chave literal de pode(...) nas telas existe no catálogo', () => {
  const catalogo = require('../public/compartilhado/js/permissoes.js');
  let vistas = 0;
  for (const arq of arquivos) {
    const texto = semComentarios(fs.readFileSync(arq, 'utf8'));
    for (const m of texto.matchAll(/\bpode\(\s*"([^"]+)"\s*\)/g)) {
      vistas++;
      assert.ok(catalogo.existe(m[1]), `${relativo(arq)}: chave fora do catálogo: ${m[1]}`);
    }
  }
  assert.ok(vistas >= 40, `achou ${vistas}`);
});

test('o painel não tem mais a lista fixa de seções do atendente; podeVer vem de TELA_DA_SECAO', () => {
  const painel = ler('painel/painel.js');
  assert.doesNotMatch(painel, /SECOES_ATENDENTE/);
  assert.match(painel, /const podeVer = \(secao\) => .*TELA_DA_SECAO\[secao\]/);
  assert.match(painel, /Seu acesso foi alterado pelo administrador\./);
  assert.match(painel, /Seu perfil não tem telas liberadas\. Fale com o administrador\./);
  /* O catálogo vem antes da sessão no painel e no garçom */
  for (const html of ['painel/index.html', 'garcom/index.html']) {
    const t = ler(html);
    assert.ok(t.indexOf('permissoes.js') > 0 && t.indexOf('permissoes.js') < t.indexOf('sessao.js'), html);
  }
});

test('todos os arquivos das telas são JavaScript válido', () => {
  for (const arq of arquivos) execFileSync(process.execPath, ['--check', arq]);
});

test('Fomito.pode, Fomito.teto e a página inicial (a primeira permitida)', () => {
  const ctx = { window: {}, Fomito: undefined };
  ctx.window = ctx;
  vm.runInNewContext(ler('compartilhado/js/permissoes.js'), ctx);
  const F = ctx.Fomito;
  const com = (sessao) => { F.estado = { sessao }; };
  com({ perfil: 'admin', permissoes: [] });
  assert.equal(F.pode('caixa.todos'), true, 'administrador: tudo');
  assert.equal(F.teto(), null);
  com({ perfil: 'garcom', permissoes: F.permissoes.CHAVES });
  assert.equal(F.pode('tela.pedidos'), false, 'garçom: nada do catálogo');
  com({ perfil: 'atendente', permissoes: ['tela.frente', 'tela.caixas'], teto: 10 });
  assert.equal(F.pode('tela.frente'), true);
  assert.equal(F.pode('tela.pedidos'), false);
  assert.equal(F.teto(), 10);
  com({ perfil: 'atendente', permissoes: ['tela.pedidos'] });
  assert.equal(F.pode('tela.frente'), false, 'a sessão nova vale na hora');
  com(null);
  assert.equal(F.pode('tela.pedidos'), false);
  /* A página inicial: a primeira da ordem que a pessoa pode ver */
  const primeira = (lista) => F.permissoes.ORDEM_DAS_SECOES.find((s) => lista.includes(F.permissoes.TELA_DA_SECAO[s])) || null;
  assert.equal(primeira(F.permissoes.CHAVES), 'dashboard');
  assert.equal(primeira(F.permissoes.ATENDENTE_PADRAO), 'pedidos', 'o atendente de hoje continua começando em Pedidos');
  assert.equal(primeira(['tela.frente', 'tela.caixas']), 'frente');
  assert.equal(primeira([]), null, 'sem telas: o aviso');
  assert.deepEqual([...F.permissoes.ORDEM_DAS_SECOES].sort(), Object.keys(F.permissoes.TELA_DA_SECAO).sort(), 'toda página tem lugar na ordem');
});

test('desconto: o limite aparece e é conferido antes de enviar (ajuste-valor.js)', () => {
  const ctx = { Fomito: { estado: { sessao: { perfil: 'atendente', permissoes: ['pedidos.desconto'], teto: 10 } }, valor: (t) => Number(String(t).replace(',', '.')) }, icone: () => '' };
  vm.runInNewContext(ler('compartilhado/js/ajuste-valor.js'), ctx);
  const a = ctx.Fomito.ajusteValor;
  assert.match(a.textoLimite(45), /^Seu limite: até 10% \(R\$\s4,50\)$/);
  assert.equal(a.passaDoLimite(45, 4.5), null);
  assert.match(a.passaDoLimite(45, 4.51), /passa do seu limite de 10% \(até R\$\s4,50 neste pedido\)\. Chame quem tem permissão\./);
  ctx.Fomito.estado.sessao = { perfil: 'admin' };
  assert.equal(a.passaDoLimite(45, 40), null, 'administrador: sem limite');
  /* As janelas usam a conferência: o botão "Pagamento" (painel.js) e a Frente de caixa (frente.js) */
  assert.match(ler('painel/painel.js'), /Fomito\.ajusteValor\.passaDoLimite\(total, v\)/);
  assert.match(ler('painel/painel.js'), /Fomito\.ajusteValor\.textoLimite\(total\)/);
  assert.match(ler('painel/frente.js'), /Fomito\.ajusteValor\.passaDoLimite\(total, v\)/);
  assert.match(ler('painel/frente.js'), /Fomito\.ajusteValor\.textoLimite\(base\)/);
});

test('às cegas e partes vazias: as telas tratam o que o servidor não manda', () => {
  const caixa = ler('painel/caixa.js');
  assert.match(caixa, /const cego = \(\) => !pode\("caixa\.saldos"\)/);
  assert.match(caixa, /err\.codigo === "recontar_ou_motivo" \|\| err\.codigo === "motivo"/);
  const fin = ler('painel/financeiro.js');
  assert.match(fin, /Lançamentos de hoje/);
  assert.match(fin, /if \(!t\) return "";/, 'Movimentações sem totais');
  /* O garçom embutido no painel pede Comandas */
  /* 07/12 (revisão do perfil Cozinha): sem "Ver valores dos pedidos" também volta ao painel */
  assert.match(ler('garcom/garcom.js'), /usuarioLogado\.perfil === "atendente" && \(!Fomito\.pode\("tela\.comandas"\) \|\| !Fomito\.veValores\(\)\)/);
  /* Segurança antes da publicação: no garçom, "Cancelar este pedido" e "Cancelar a comanda" só com "Cancelar pedidos" (o servidor
     recusava ao tocar). "Tirar da conta": pelo tipo, e o item já servido pede também "Cancelar pedidos" (decisão do dono de 07/12). */
  const garcom = ler('garcom/garcom.js');
  assert.match(garcom, /const podeCancelar = \(\) => Fomito\.pode\("pedidos\.cancelar"\);/);
  assert.match(garcom, /\$\{podeCancelar\(\) \? `<button class="link pequeno cancelar-rodada"/);
  assert.match(garcom, /\$\{podeCancelar\(\) && c \? `<button class="link pequeno cancelar-comanda"/);
  assert.match(garcom, /const podeTirarDa = \(rodada\) => podeTirar && \(rodada\.status !== "servido" \|\| Fomito\.pode\("pedidos\.cancelar"\)\);/);
  assert.match(garcom, /\$\{podeTirarDa\(r\) \? `<button class="btn-icone btn-icone--sm tirar-item"/);
  /* O interruptor "Recebendo pedidos" e os atalhos do menu da conta */
  const painel = ler('painel/painel.js');
  assert.match(painel, /\$\("#lojaAberta"\)\.closest\("\.status-loja"\)\.hidden = !pode\("tela\.pedidos"\)/);
  /* Equipe, Configurações e Sair ficam só no menu das iniciais (pedido do dono, 07/12), cada atalho pela permissão da página */
  assert.match(painel, /id: "equipe".*visivel: \(\) => podeVer\("equipe"\)/);
  assert.match(painel, /id: "configuracoes".*visivel: \(\) => podeVer\("configuracoes"\)/);
  const menuLateral = ler('painel/index.html').match(/<aside[\s\S]*?<\/aside>/)[0];
  for (const fora of ['data-secao="equipe"', 'data-secao="configuracoes"', 'id="btnSair"']) assert.ok(!menuLateral.includes(fora), fora);
});

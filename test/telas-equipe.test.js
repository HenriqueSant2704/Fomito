// Etapa 4 · lote 6: tela Equipe com Pessoas e Perfis (teste estático e das funções da tela, sem navegador).
//   • equipe.js é carregado antes do painel.js e é o único renderEquipe; só o administrador gere (quem tem "Ver a
//     equipe" vê a lista); usa a API do lote 4 (GET/POST/PUT/DELETE /usuarios e /perfis).
//   • Pessoas: tipo de acesso (Administrador, cada perfil, Garçom, Motoboy), "Ajustes só desta pessoa" recolhido com
//     Como no perfil / Liberar / Bloquear e o limite só dela, e o resumo do que ela pode.
//   • Perfis: número de pessoas, criar, editar, duplicar, excluir só sem ninguém, o do sistema sem excluir,
//     caixas de seleção por grupo e "Desconto e acréscimo: até __ %".
//   • A conta das permissões efetivas da tela é a mesma do servidor.
//   • Configurações › Caixa leva para Equipe › Perfis (o interruptor saiu da tela).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ler = (rel) => fs.readFileSync(path.join(__dirname, '..', 'public', rel), 'utf8');
const catalogo = require('../public/compartilhado/js/permissoes.js');

test('equipe.js: carregado antes do painel.js, único renderEquipe, só o administrador gere', () => {
  const html = ler('painel/index.html');
  assert.ok(html.indexOf('"equipe.js"') > 0 && html.indexOf('"equipe.js"') < html.indexOf('"painel.js"'));
  const painel = ler('painel/painel.js');
  assert.doesNotMatch(painel, /function renderEquipe|function editarMembro|TIPOS_FUNCIONARIO/, 'a Equipe antiga saiu do painel.js');
  assert.match(painel, /equipe: renderEquipe,/);
  const eq = ler('painel/equipe.js');
  assert.match(eq, /function renderEquipe\(\) \{\s*const secao = [^;]+;\s*if \(!souAdmin\(\)\) return equipeSoLeitura\(secao\);/);
  assert.match(eq, /if \(!e\.target\.closest\?\.\('\[data-secao="equipe"\]\.secao'\) \|\| !souAdmin\(\)\) return;/, 'os cliques de gestão só para o administrador');
  for (const rota of ['"GET", "/usuarios"', '"GET", "/perfis"', '"POST", "/usuarios"', '"PUT", `/usuarios/', '"POST", "/perfis"', '"PUT", `/perfis/', '"DELETE", `/perfis/']) {
    assert.ok(eq.includes(rota), rota);
  }
});

test('Pessoas: tipo de acesso, ajustes só desta pessoa e o resumo', () => {
  const eq = ler('painel/equipe.js');
  assert.match(eq, /opcaoTipo\("admin", "Administrador"\)/);
  assert.match(eq, /<optgroup label="Painel, pelo perfil">/);
  assert.match(eq, /opcaoTipo\("garcom", "Garçom"\)\}\$\{opcaoTipo\("motoboy", "Motoboy"\)/);
  assert.match(eq, /<details class="eq-ajustes" \$\{tem \? "open" : ""\}>/, 'recolhido (aberto só se a pessoa já tem ajustes)');
  assert.match(eq, /Ajustes só desta pessoa/);
  assert.match(eq, /bt\("perfil", "Como no perfil"\)\}\$\{bt\("mais", "Liberar"\)\}\$\{bt\("menos", "Bloquear"\)/);
  assert.match(eq, /O que a pessoa pode/);
  assert.match(eq, /perfil: "atendente", perfilId: Number\(st\.tipo\.slice\(2\)\), mais, menos, teto:/, 'o corpo do lote 4');
  assert.match(eq, /\$\{euMesmo \? "disabled" : ""\}/, 'o próprio tipo não muda');
});

test('Perfis: lista com pessoas, criar, editar, duplicar, excluir só sem ninguém, caixas por grupo e o limite', () => {
  const eq = ler('painel/equipe.js');
  assert.match(eq, /<th>Pessoas<\/th>/);
  assert.match(eq, /data-eq-duplicar-perfil/);
  assert.match(eq, /Cópia de \$\{p\.nome\}/);
  assert.match(eq, /p\.sistema \? "O perfil do sistema não se exclui \(pode ser editado\)" : p\.pessoas \? "Troque o perfil das pessoas antes de excluir" : ""/);
  assert.match(eq, /data-eq-excluir-perfil="\$\{p\.id\}" \$\{motivo \? `disabled/);
  assert.match(eq, /<fieldset class="eq-grupo eq-grupo--caixas">/);
  assert.match(eq, /Desconto e acréscimo: até/);
  assert.match(eq, /teto: comDesconto\(\) && t !== "" \? t : null/, 'o limite só com "Dar desconto ou acréscimo"');
});

test('a conta das permissões efetivas da tela é a mesma do servidor', () => {
  const ctx = { document: { addEventListener() {} }, Fomito: { valor: (t) => Number(String(t).replace(',', '.')) }, icone: () => '', $: () => null };
  vm.runInNewContext(`${ler('painel/equipe.js')}\n;this.eq = eq; this.eqEfetivas = eqEfetivas; this.eqResumoCurto = eqResumoCurto;`, ctx);
  ctx.eq.catalogo = catalogo.CATALOGO;
  ctx.eq.grupos = catalogo.GRUPOS;
  const { efetivas } = require('../src/permissoes');
  const perfil = { permissoes: ['tela.pedidos', 'tela.frente', 'exportar'] };
  for (const [mais, menos] of [[[], []], [['pedidos.desconto', 'tela.pedidos'], ['exportar']], [['caixa.todos'], ['caixa.todos']], [[], catalogo.CHAVES]]) {
    assert.deepEqual([...ctx.eqEfetivas(perfil, mais, menos)], efetivas(perfil.permissoes, mais, menos), JSON.stringify([mais, menos]));
  }
  assert.equal(ctx.eqResumoCurto(['tela.pedidos', 'tela.frente', 'pedidos.desconto'], 10), '2 telas · 1 ação · desconto até 10%');
  assert.equal(ctx.eqResumoCurto(['tela.pedidos'], null), '1 tela');
});

test('Configurações › Caixa leva para Equipe › Perfis (o interruptor saiu da tela)', () => {
  const fin = ler('painel/financeiro.js');
  assert.doesNotMatch(fin, /data-ajuste-atendente|mudarQuemAjusta/);
  assert.match(fin, /data-ir-equipe-perfis/);
  assert.match(ler('painel/equipe.js'), /\[data-ir-equipe-perfis\]"\)\) \{ eq\.aba = "perfis"; return abrirSecao\("equipe"\); \}/);
  /* A rota continua no servidor (compatibilidade), só para o administrador */
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'src', 'caixa', 'rotas.js'), 'utf8'), /r\.put\('\/ajustes\/quem', admin,/);
});

-- Fomito · tabelas do banco (Neon / PostgreSQL)
-- Pode rodar quantas vezes quiser: só cria o que ainda não existe.
-- As datas dentro dos campos "dados" (JSON) ficam em milissegundos, como as telas usam.

-- Equipe: administrador, garçom e motoboy. A senha fica criptografada (bcrypt).
CREATE TABLE IF NOT EXISTS usuarios (
  id          serial PRIMARY KEY,
  nome        text NOT NULL,
  usuario     text NOT NULL UNIQUE,
  senha_hash  text NOT NULL,
  perfil      text NOT NULL,
  criado_em   timestamptz NOT NULL DEFAULT now()
);
-- Perfis: admin (dono), atendente (balcão/expedição), garcom e motoboy
ALTER TABLE usuarios DROP CONSTRAINT IF EXISTS usuarios_perfil_check;
ALTER TABLE usuarios ADD CONSTRAINT usuarios_perfil_check CHECK (perfil IN ('admin', 'atendente', 'garcom', 'motoboy'));
-- Versão das sessões da pessoa: sobe quando ela usa "Sair de todos os aparelhos" (todo aparelho logado sai).
-- Começa em 0 e, com 0, a marca da sessão é a mesma de antes desta coluna: ninguém sai na publicação (src/auth.js).
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS sessao_versao int NOT NULL DEFAULT 0;

-- Uma linha só: configurações (marca, WhatsApp, impressão, som) e o cardápio.
-- "versao" sobe a cada mudança, para as telas baixarem de novo só quando muda.
CREATE TABLE IF NOT EXISTS loja (
  id             int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  config         jsonb NOT NULL DEFAULT '{}',
  cardapio       jsonb NOT NULL DEFAULT '{}',
  versao         int NOT NULL DEFAULT 1,
  atualizado_em  timestamptz NOT NULL DEFAULT now()
);

-- Fotos dos produtos, da vitrine e a logo (enviadas pelo painel).
CREATE TABLE IF NOT EXISTS imagens (
  id         serial PRIMARY KEY,
  tipo       text NOT NULL,
  dados      bytea NOT NULL,
  criado_em  timestamptz NOT NULL DEFAULT now()
);

-- Cada mesa tem um código difícil de adivinhar, usado no QR Code.
CREATE TABLE IF NOT EXISTS mesas (
  numero  int PRIMARY KEY,
  codigo  text NOT NULL UNIQUE
);

-- Clientes cadastrados pelo telefone no finalizar pedido.
-- Cada endereço guarda de quais aparelhos foi cadastrado: um aparelho novo
-- não vê os endereços de outro só sabendo o número.
CREATE TABLE IF NOT EXISTS clientes (
  telefone   text PRIMARY KEY,
  nome       text NOT NULL,
  enderecos  jsonb NOT NULL DEFAULT '[]',
  criado_em  timestamptz NOT NULL DEFAULT now()
);

-- Pedidos de entrega e de balcão.
CREATE SEQUENCE IF NOT EXISTS pedidos_num START 1001;
CREATE TABLE IF NOT EXISTS pedidos (
  num            int PRIMARY KEY DEFAULT nextval('pedidos_num'),
  modo           text NOT NULL,
  status         text NOT NULL,
  telefone       text,
  dispositivo    text,
  dados          jsonb NOT NULL,
  total          numeric(10,2) NOT NULL DEFAULT 0,
  criado_em      timestamptz NOT NULL DEFAULT now(),
  atualizado_em  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pedidos_criado ON pedidos (criado_em DESC);
CREATE INDEX IF NOT EXISTS pedidos_status ON pedidos (status);
CREATE INDEX IF NOT EXISTS pedidos_dispositivo ON pedidos (dispositivo);
-- Frente de caixa (Etapa 3): a chave de cada venda direta (gerada pela tela) não se repete. Reenviar a mesma venda
-- (rede lenta, duplo clique) devolve o pedido que já existe, em vez de cobrar duas vezes. Só as vendas da frente entram.
CREATE UNIQUE INDEX IF NOT EXISTS pedidos_frente_chave ON pedidos ((dados->>'frenteChave')) WHERE dados ? 'frenteChave';

-- Comandas das mesas. Só pode haver UMA comanda aberta por mesa.
CREATE SEQUENCE IF NOT EXISTS comandas_num START 2001;
CREATE TABLE IF NOT EXISTS comandas (
  id          serial PRIMARY KEY,
  mesa        int NOT NULL,
  aberta      boolean NOT NULL DEFAULT true,
  numero      int UNIQUE,
  dados       jsonb NOT NULL,
  total       numeric(10,2) NOT NULL DEFAULT 0,
  aberta_em   timestamptz NOT NULL DEFAULT now(),
  fechada_em  timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS comandas_uma_aberta_por_mesa ON comandas (mesa) WHERE aberta;
CREATE INDEX IF NOT EXISTS comandas_fechada ON comandas (fechada_em DESC);

-- Caixa do dia. Só pode haver UM caixa aberto.
-- Os movimentos (pagamentos, tirar/colocar dinheiro e correções) ficam em dados.movimentos.
CREATE TABLE IF NOT EXISTS caixas (
  id          serial PRIMARY KEY,
  aberto      boolean NOT NULL DEFAULT true,
  dados       jsonb NOT NULL,
  aberto_em   timestamptz NOT NULL DEFAULT now(),
  fechado_em  timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS caixas_um_aberto ON caixas ((true)) WHERE aberto;

-- Sessão do WhatsApp da loja (igual ao BarberFlow): fica no banco para voltar sozinha quando o Render reinicia
CREATE TABLE IF NOT EXISTS wa_auth (
  key   text PRIMARY KEY,
  value text NOT NULL
);

-- Mensagens que o WhatsApp da loja enviou (10/12): mostra no painel se cada uma chegou ao cliente ou se o WhatsApp
-- recusou (e por quê), e guarda o conteúdo por 3 dias para reenviar quando o celular do cliente pede de novo
-- (celular desligado ou sem internet na hora). Mensagens com senha ou código não guardam o conteúdo.
CREATE TABLE IF NOT EXISTS wa_envios (
  id         text PRIMARY KEY,
  pedido     integer,
  tipo       text,
  titulo     text,
  nome       text,
  final_tel  text,
  mensagem   text,
  situacao   text NOT NULL DEFAULT 'enviando',
  erro       text,
  criado     timestamptz NOT NULL DEFAULT now(),
  atualizado timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wa_envios_criado ON wa_envios (criado DESC);

-- Convênio (compra para pagar depois): o cliente conveniado compra e a loja cobra no fechamento.
-- O que ele deve sai dos pedidos e comandas pagos com "convenio"; os pagamentos recebidos ficam aqui.
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS convenio jsonb;
CREATE TABLE IF NOT EXISTS convenio_pagamentos (
  id        serial PRIMARY KEY,
  telefone  text NOT NULL,
  valor     numeric(10,2) NOT NULL,
  forma     text NOT NULL,
  por       text,
  obs       text,
  em        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS convenio_pag_tel ON convenio_pagamentos (telefone);
-- Ajuste 68: dinheiro entregue e troco (vão no comprovante do WhatsApp) e quando o comprovante foi enviado
ALTER TABLE convenio_pagamentos ADD COLUMN IF NOT EXISTS recebido numeric(10,2);
ALTER TABLE convenio_pagamentos ADD COLUMN IF NOT EXISTS troco numeric(10,2);
ALTER TABLE convenio_pagamentos ADD COLUMN IF NOT EXISTS comprovante_em timestamptz;
-- Item 20 (desconto no recebimento): ao acertar o convênio, a loja pode dar o que faltou de desconto
-- (quita a conta) em vez de deixar em aberto. O desconto baixa o que o cliente deve, mas não é dinheiro no caixa.
ALTER TABLE convenio_pagamentos ADD COLUMN IF NOT EXISTS desconto numeric(10,2);
ALTER TABLE convenio_pagamentos ADD COLUMN IF NOT EXISTS motivo_desconto text;

-- Gestão de clientes: quando a loja mandou a mensagem de "sentimos sua falta" (para não repetir)
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS contato jsonb;
CREATE INDEX IF NOT EXISTS pedidos_telefone ON pedidos (telefone);

-- Senha do cliente do cardápio (ajuste 72): entra com celular + senha (criptografada, bcrypt)
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS senha_hash text;
-- Senhas erradas seguidas do cliente (5 travam 15 min): no banco, para reiniciar o servidor não zerar a contagem
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS erros_senha jsonb;
-- CPF do cliente (opcional): preenchido quando a loja cadastra o cliente (menu Clientes ou Lançar pedido)
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS cpf text;

-- Palavra-chave da comanda (ajuste 65): as comandas que já estavam abertas ganham uma palavra
UPDATE comandas SET dados = dados || jsonb_build_object('palavra', (ARRAY['fome','lanche','comida','sabor','queijo','batata','molho','chapa','brasa','doce','suco','milho','pipoca','festa','amigo','feliz'])[1 + floor(random() * 16)::int])
 WHERE aberta AND NOT (dados ? 'palavra');
-- Quem abriu cada comanda aberta (cliente pelo QR ou equipe): garçom e atendente precisam da palavra nas do cliente
UPDATE comandas SET dados = dados || jsonb_build_object('abertaPor', CASE WHEN dados->'rodadas'->0->>'por' = 'qr' THEN 'qr' ELSE 'equipe' END)
 WHERE aberta AND NOT (dados ? 'abertaPor');

-- Avaliações dos pedidos (ajuste 74): uma por pedido, depois de entregue ou retirado.
-- itens: [{ id, nome, nota }] (nota do produto é opcional; sem ela vale a nota do pedido).
-- oculta: o administrador tirou o comentário do cardápio (continua no painel).
CREATE TABLE IF NOT EXISTS avaliacoes (
  pedido      int PRIMARY KEY,
  telefone    text,
  nome        text,
  nota        smallint NOT NULL CHECK (nota BETWEEN 1 AND 5),
  comentario  text NOT NULL DEFAULT '',
  itens       jsonb NOT NULL DEFAULT '[]',
  oculta      boolean NOT NULL DEFAULT false,
  criado_em   timestamptz NOT NULL DEFAULT now(),
  editada_em  timestamptz
);
CREATE INDEX IF NOT EXISTS avaliacoes_criado ON avaliacoes (criado_em DESC);
-- Ajuste 81: a comanda da mesa também é avaliada (uma avaliação por pessoa da mesa, pelo celular).
-- A chave vira um id próprio: pedido (entrega/balcão) OU comanda (número da comanda paga).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'avaliacoes' AND column_name = 'id') THEN
    ALTER TABLE avaliacoes DROP CONSTRAINT IF EXISTS avaliacoes_pkey;
    ALTER TABLE avaliacoes ADD COLUMN id serial PRIMARY KEY;
    ALTER TABLE avaliacoes ALTER COLUMN pedido DROP NOT NULL;
    ALTER TABLE avaliacoes ADD COLUMN IF NOT EXISTS comanda int;
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS avaliacoes_do_pedido ON avaliacoes (pedido) WHERE pedido IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS avaliacoes_da_comanda ON avaliacoes (comanda, telefone) WHERE comanda IS NOT NULL;

-- ==========================================================================
-- ESTOQUE (ajuste 80): itens, movimentações, fornecedores e compras.
-- Quantidades sempre na unidade do item: gramas (g), mililitros (ml) ou unidades (un).
-- A compra pode vir em kg, litro, caixa ou pacote: o servidor converte antes de gravar.
-- ==========================================================================
CREATE TABLE IF NOT EXISTS estoque_itens (
  id           serial PRIMARY KEY,
  nome         text NOT NULL,
  unidade      text NOT NULL CHECK (unidade IN ('g', 'ml', 'un')),
  tipo         text NOT NULL DEFAULT 'ingrediente' CHECK (tipo IN ('ingrediente', 'revenda', 'uso')),
  atual        numeric(14,3) NOT NULL DEFAULT 0,
  minimo       numeric(14,3) NOT NULL DEFAULT 0,
  custo        numeric(14,6) NOT NULL DEFAULT 0, -- custo médio por g, ml ou un
  preco_venda  numeric(10,2),                     -- revenda (refri, bala): preço na venda rápida
  ativo        boolean NOT NULL DEFAULT true,
  codigos      jsonb NOT NULL DEFAULT '[]',       -- produto do fornecedor na nota: [{ cnpj, cprod, unidade, fator }]
  criado_em    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS estoque_itens_nome ON estoque_itens (lower(nome)) WHERE ativo;
-- Ajuste 82: tipo "uso" = embalagem, óleo, ketchup... sai à mão (botão Dar saída), nunca pela ficha
ALTER TABLE estoque_itens DROP CONSTRAINT IF EXISTS estoque_itens_tipo_check;
ALTER TABLE estoque_itens ADD CONSTRAINT estoque_itens_tipo_check CHECK (tipo IN ('ingrediente', 'revenda', 'uso'));

-- Cada entrada ou saída. qtd: positivo entra, negativo sai. saldo: como ficou depois.
-- tipo: compra · baixa (pedido no preparo) · devolucao (pedido cancelado) · venda (venda rápida)
--       · contagem (diferença da contagem) · perda · entrada · saida (ajuste manual)
CREATE TABLE IF NOT EXISTS estoque_movimentos (
  id      serial PRIMARY KEY,
  item    int NOT NULL REFERENCES estoque_itens(id),
  tipo    text NOT NULL,
  qtd     numeric(14,3) NOT NULL,
  saldo   numeric(14,3) NOT NULL,
  custo   numeric(14,6),
  ref     text NOT NULL DEFAULT '',
  origem  jsonb NOT NULL DEFAULT '{}',
  por     text,
  em      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS estoque_mov_em ON estoque_movimentos (em DESC);
CREATE INDEX IF NOT EXISTS estoque_mov_item ON estoque_movimentos (item, em DESC);

CREATE TABLE IF NOT EXISTS fornecedores (
  id         serial PRIMARY KEY,
  nome       text NOT NULL,
  fantasia   text NOT NULL DEFAULT '',
  cnpj       text,
  telefone   text NOT NULL DEFAULT '',
  email      text NOT NULL DEFAULT '',
  endereco   text NOT NULL DEFAULT '',
  obs        text NOT NULL DEFAULT '',
  ativo      boolean NOT NULL DEFAULT true,
  criado_em  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS fornecedores_cnpj ON fornecedores (cnpj) WHERE cnpj IS NOT NULL AND cnpj <> '';

-- Compras (entrada de mercadoria): manual ou pela nota fiscal (XML da NF-e).
-- itens: [{ item, nome, qtd, unidade, fator, base, valorUnit, total }] (base = quanto entrou em g, ml ou un)
CREATE TABLE IF NOT EXISTS compras (
  id          serial PRIMARY KEY,
  fornecedor  int REFERENCES fornecedores(id),
  numero      text NOT NULL DEFAULT '',
  chave       text,
  data        date NOT NULL DEFAULT CURRENT_DATE,
  total       numeric(12,2) NOT NULL DEFAULT 0,
  itens       jsonb NOT NULL DEFAULT '[]',
  origem      text NOT NULL DEFAULT 'manual',
  obs         text NOT NULL DEFAULT '',
  por         text,
  cancelada   jsonb,
  em          timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS compras_chave ON compras (chave) WHERE chave IS NOT NULL AND cancelada IS NULL;
CREATE INDEX IF NOT EXISTS compras_em ON compras (em DESC);

-- ==========================================================================
-- CAIXA NOVO (plano do Lucas, fase 1, 01/12/2026)
-- Cada lugar que guarda dinheiro é um CAIXA com saldo próprio (gaveta, cofre, conta Pix/banco,
-- maquininha, bolsa de cada motoboy). Toda entrada e saída é um MOVIMENTO: ele é a única fonte do saldo.
-- Dinheiro em CENTAVOS (bigint), nunca com vírgula. Nada é apagado: o errado é cancelado, com motivo.
-- A tabela antiga "caixas" (o caixa do dia num JSON) continua até a fase 2 (a troca).
-- ==========================================================================
CREATE TABLE IF NOT EXISTS caixa_contas (
  id               serial PRIMARY KEY,
  nome             text NOT NULL,
  tipo             text NOT NULL CHECK (tipo IN ('dinheiro_fisico','conta_bancaria','carteira_digital','app_delivery','entregador','outro')),
  controla_sessao  boolean NOT NULL DEFAULT false,   -- abre e fecha (gaveta, bolsa)
  permite_negativo boolean NOT NULL DEFAULT false,
  atendente        boolean NOT NULL DEFAULT false,   -- o atendente vê e lança neste caixa
  saldo            bigint  NOT NULL DEFAULT 0,       -- guardado para ler rápido; sempre = soma dos movimentos ativos
  papel            text,                              -- gaveta | cofre | banco | maquininha | bolsa: o sistema manda as vendas por ele
  pessoa           text,                              -- dono da bolsa (motoboy ou garçom)
  responsavel      text NOT NULL DEFAULT '',
  obs              text NOT NULL DEFAULT '',
  ativo            boolean NOT NULL DEFAULT true,
  ordem            int NOT NULL DEFAULT 100,
  criado_em        timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS caixa_contas_nome ON caixa_contas (lower(nome));
CREATE UNIQUE INDEX IF NOT EXISTS caixa_contas_papel ON caixa_contas (papel) WHERE papel IN ('gaveta','cofre','banco','maquininha');

-- Sessão (abertura e fechamento) dos caixas que controlam sessão. Só UMA aberta por caixa.
CREATE TABLE IF NOT EXISTS caixa_sessoes (
  id          serial PRIMARY KEY,
  caixa       int NOT NULL REFERENCES caixa_contas(id),
  aberta      boolean NOT NULL DEFAULT true,
  aberta_em   timestamptz NOT NULL DEFAULT now(),
  aberta_por  text,
  fechada_em  timestamptz,
  fechada_por text,
  esperado    bigint,
  contado     bigint,
  diferenca   bigint,
  dados       jsonb NOT NULL DEFAULT '{}'   -- abertura (esperado/contado/motivo), cédulas, maquininha, dias juntados, versões das revisões
);
CREATE UNIQUE INDEX IF NOT EXISTS caixa_sessoes_uma_aberta ON caixa_sessoes (caixa) WHERE aberta;

-- Categorias (plano de contas). As de "codigo" o sistema usa sozinho; as "travadas" nem se editam.
CREATE TABLE IF NOT EXISTS caixa_categorias (
  id        serial PRIMARY KEY,
  grupo     text NOT NULL,
  nome      text NOT NULL,
  direcao   text NOT NULL CHECK (direcao IN ('entrada','saida','ambas')),
  codigo    text UNIQUE,
  travada   boolean NOT NULL DEFAULT false,
  ativo     boolean NOT NULL DEFAULT true,
  ordem     int NOT NULL DEFAULT 100
);
CREATE UNIQUE INDEX IF NOT EXISTS caixa_categorias_nome ON caixa_categorias (lower(nome), direcao);

-- Repasse entre caixas (sangria, suprimento, depósito): uma operação, dois movimentos ligados.
CREATE TABLE IF NOT EXISTS caixa_repasses (
  id         serial PRIMARY KEY,
  origem     int NOT NULL REFERENCES caixa_contas(id),
  destino    int NOT NULL REFERENCES caixa_contas(id),
  valor      bigint NOT NULL CHECK (valor > 0),
  data       date NOT NULL,
  descricao  text NOT NULL DEFAULT '',
  usuario    text,
  status     text NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo','cancelado')),
  criado_em  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS caixa_movimentos (
  id         bigserial PRIMARY KEY,
  caixa      int NOT NULL REFERENCES caixa_contas(id),
  sessao     int REFERENCES caixa_sessoes(id),
  direcao    text NOT NULL CHECK (direcao IN ('entrada','saida')),
  origem     text NOT NULL CHECK (origem IN ('manual','venda','repasse','ajuste_abertura','ajuste_fechamento','saldo_inicial','estorno')),
  valor      bigint NOT NULL CHECK (valor > 0),
  data       date NOT NULL,                      -- a data do caixa: é a dos filtros e relatórios
  criado_em  timestamptz NOT NULL DEFAULT now(),
  categoria  int REFERENCES caixa_categorias(id),
  forma      text,
  descricao  text NOT NULL DEFAULT '',
  pedido     int,
  comanda    int,
  repasse    int REFERENCES caixa_repasses(id),
  substitui  bigint REFERENCES caixa_movimentos(id), -- correção: este movimento entrou no lugar daquele (cancelado)
  detalhes   jsonb,                              -- desconto e motivo, itens da venda rápida...
  status     text NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo','cancelado')),
  cancelado  jsonb,                              -- { em, por, motivo }
  usuario    text,
  chave      text UNIQUE                         -- uma por envio da tela: clique duplo não lança duas vezes
);
CREATE INDEX IF NOT EXISTS caixa_mov_caixa_data ON caixa_movimentos (caixa, data, id);
CREATE INDEX IF NOT EXISTS caixa_mov_data ON caixa_movimentos (data, id);
CREATE INDEX IF NOT EXISTS caixa_mov_pedido ON caixa_movimentos (pedido) WHERE pedido IS NOT NULL;
CREATE INDEX IF NOT EXISTS caixa_mov_repasse ON caixa_movimentos (repasse) WHERE repasse IS NOT NULL;

-- Auditoria: quem fez o quê, quando, o antes e o depois. Só recebe linhas, nunca apaga.
CREATE TABLE IF NOT EXISTS caixa_auditoria (
  id       bigserial PRIMARY KEY,
  em       timestamptz NOT NULL DEFAULT now(),
  por      text,
  acao     text NOT NULL,
  alvo     text NOT NULL,          -- conta | categoria | movimento | sessao | repasse
  alvo_id  text,
  antes    jsonb,
  depois   jsonb,
  motivo   text
);
CREATE INDEX IF NOT EXISTS caixa_auditoria_alvo ON caixa_auditoria (alvo, alvo_id);

-- CAIXA NOVO, fase 2 (a troca): bolsas dos motoboys e garçons viram caixas (papel 'bolsa').
-- pessoa_tipo: motoboy | garcom. Uma bolsa por pessoa.
ALTER TABLE caixa_contas ADD COLUMN IF NOT EXISTS pessoa_tipo text;
CREATE UNIQUE INDEX IF NOT EXISTS caixa_contas_bolsa ON caixa_contas (pessoa_tipo, lower(pessoa)) WHERE papel = 'bolsa';
CREATE UNIQUE INDEX IF NOT EXISTS caixa_contas_historico ON caixa_contas (papel) WHERE papel = 'historico';
CREATE INDEX IF NOT EXISTS caixa_mov_sessao ON caixa_movimentos (sessao) WHERE sessao IS NOT NULL;
CREATE INDEX IF NOT EXISTS caixa_mov_ref ON caixa_movimentos ((detalhes->>'turno'), (detalhes->>'ref')) WHERE detalhes ? 'ref';
-- Fase C: os pagamentos de uma comanda saem do caixa novo (pagamentos.daComanda), sem ler o JSON do turno
CREATE INDEX IF NOT EXISTS caixa_mov_comanda ON caixa_movimentos (comanda) WHERE comanda IS NOT NULL;
-- Fase C (P4): a venda paga com convênio não entra em caixa nenhum; no turno marcado ela fica no pedido
-- (dados.pagamentoConvenio) ou na comanda (dados.pagamentosConvenio), ligada ao turno. Só as que têm a ligação entram no índice.
CREATE INDEX IF NOT EXISTS pedidos_convenio_turno ON pedidos ((dados->'pagamentoConvenio'->>'turno')) WHERE dados ? 'pagamentoConvenio';
CREATE INDEX IF NOT EXISTS comandas_convenio_turno ON comandas ((dados->>'turnoConvenio')) WHERE dados ? 'turnoConvenio';
-- Marcos que rodam uma vez só (ex.: a migração dos fechamentos antigos)
CREATE TABLE IF NOT EXISTS caixa_marcos (
  nome   text PRIMARY KEY,
  em     timestamptz NOT NULL DEFAULT now(),
  dados  jsonb NOT NULL DEFAULT '{}'
);

-- CAIXA NOVO, fase 3: trava do mês. Mês travado não recebe lançamento, cancelamento, edição nem revisão
-- com data dentro dele. Só o administrador trava e destrava (destravar pede motivo). Tudo fica na auditoria.
CREATE TABLE IF NOT EXISTS caixa_meses (
  mes      text PRIMARY KEY CHECK (mes ~ '^\d{4}-\d{2}$'),   -- AAAA-MM
  travado  boolean NOT NULL DEFAULT true,
  em       timestamptz NOT NULL DEFAULT now(),
  por      text,
  motivo   text
);

-- CAIXA NOVO, fase 4: comprovantes (foto ou PDF) dos lançamentos e repasses.
-- Ligado ao movimento ou ao repasse (os dois lados do repasse mostram o mesmo comprovante).
-- Nada é apagado: tirar um comprovante só marca 'removido', com quem, quando e o motivo.
CREATE TABLE IF NOT EXISTS caixa_anexos (
  id         bigserial PRIMARY KEY,
  movimento  bigint REFERENCES caixa_movimentos(id),
  repasse    int REFERENCES caixa_repasses(id),
  tipo       text NOT NULL,                     -- image/jpeg | image/png | image/webp | application/pdf
  nome       text NOT NULL DEFAULT '',
  tamanho    int NOT NULL,
  dados      bytea NOT NULL,
  por        text,
  em         timestamptz NOT NULL DEFAULT now(),
  status     text NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo','removido')),
  removido   jsonb,                             -- { em, por, motivo }
  CHECK (movimento IS NOT NULL OR repasse IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS caixa_anexos_mov ON caixa_anexos (movimento) WHERE movimento IS NOT NULL;
CREATE INDEX IF NOT EXISTS caixa_anexos_rep ON caixa_anexos (repasse) WHERE repasse IS NOT NULL;
-- Caixa que pede a foto do comprovante nas saídas lançadas à mão (e nos repasses que saem dele)
ALTER TABLE caixa_contas ADD COLUMN IF NOT EXISTS exige_comprovante boolean NOT NULL DEFAULT false;

-- CAIXAS DO RESTAURANTE (01/12): cada restaurante cria os caixas dele e quem recebe escolhe o caixa.
--   recebe   = o que o caixa aceita num recebimento: dinheiro, cartao (crédito e débito), pix. Vazio = só repasses e lançamentos.
--   usuarios = quem da equipe usa o caixa (nome da pessoa): é o caixa que já vem marcado quando ela recebe.
--   destino_outros = no fechamento, o cartão e o Pix que entraram vão para este caixa (ex.: a conta do banco). Vazio = ficam.
ALTER TABLE caixa_contas ADD COLUMN IF NOT EXISTS recebe text[] NOT NULL DEFAULT '{}';
ALTER TABLE caixa_contas ADD COLUMN IF NOT EXISTS usuarios text[] NOT NULL DEFAULT '{}';
ALTER TABLE caixa_contas ADD COLUMN IF NOT EXISTS destino_outros int REFERENCES caixa_contas(id) ON DELETE SET NULL;

-- AJUSTE DA DIFERENÇA (01/12): faltou ou sobrou no fechamento → o ajuste (entrada ou saída) faz o caixa voltar a bater,
-- sem apagar a diferença registrada. Origem nova 'ajuste_diferenca' (src/caixa/ajustes.js).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'caixa_movimentos_origem_check' AND pg_get_constraintdef(oid) LIKE '%ajuste_diferenca%') THEN
    ALTER TABLE caixa_movimentos DROP CONSTRAINT IF EXISTS caixa_movimentos_origem_check;
    ALTER TABLE caixa_movimentos ADD CONSTRAINT caixa_movimentos_origem_check
      CHECK (origem IN ('manual','venda','repasse','ajuste_abertura','ajuste_fechamento','saldo_inicial','estorno','ajuste_diferenca'));
  END IF;
END $$;

-- ETAPA 5 · B1 · FORMAS DE PAGAMENTO (06/12): o cadastro das formas, que antes eram 4 fixas no JSON do cardápio.
--   codigo   = o que fica gravado nos pagamentos (dinheiro, pix, credito, debito, vale, app, convenio; as novas: f<id>).
--              O histórico guarda o código como texto: o nome mostrado é sempre o atual.
--   tipo     = o que a forma é; grupo sai do tipo (dinheiro, cartao, pix, outros, convenio) e é o que o caixa "recebe".
--   canais   = onde ela aparece: online (cardápio), balcao (retirada, balcão, Frente de caixa), entrega, mesa.
--   caixas   = em quais caixas ela pode entrar; caixa_padrao nulo = "Caixa de quem recebe".
--   taxa_bp  = taxa em pontos-base (319 = 3,19%); taxa_fixa em centavos; prazo em dias corridos ou úteis.
-- Um dinheiro só (código "dinheiro") e um convênio só (do sistema). Forma não se apaga: só se desativa.
-- Carga única com o marco "formas_b1" (src/formas.js). Espelhos para as telas antigas e a versão anterior:
-- loja.cardapio.formasPagamento e caixa_contas.recebe.
CREATE TABLE IF NOT EXISTS formas_pagamento (
  id            serial PRIMARY KEY,
  codigo        text NOT NULL UNIQUE CHECK (codigo ~ '^[a-z][a-z0-9_]{0,29}$'),
  nome          text NOT NULL,
  descricao     text NOT NULL DEFAULT '',
  icone         text NOT NULL DEFAULT '',
  ordem         int NOT NULL DEFAULT 100,
  tipo          text NOT NULL CHECK (tipo IN ('dinheiro','credito','debito','pix','vale_refeicao','vale_alimentacao','app','convenio','outro')),
  grupo         text GENERATED ALWAYS AS (CASE tipo WHEN 'dinheiro' THEN 'dinheiro' WHEN 'pix' THEN 'pix' WHEN 'credito' THEN 'cartao'
                  WHEN 'debito' THEN 'cartao' WHEN 'convenio' THEN 'convenio' ELSE 'outros' END) STORED,
  ativa         boolean NOT NULL DEFAULT true,
  canais        text[] NOT NULL DEFAULT '{online,balcao,entrega,mesa}' CHECK (canais <@ ARRAY['online','balcao','entrega','mesa']::text[]),
  caixas        int[] NOT NULL DEFAULT '{}',
  caixa_padrao  int REFERENCES caixa_contas(id) ON DELETE SET NULL,
  taxa_bp       int NOT NULL DEFAULT 0 CHECK (taxa_bp BETWEEN 0 AND 10000),
  taxa_fixa     bigint NOT NULL DEFAULT 0 CHECK (taxa_fixa >= 0),
  prazo_dias    int NOT NULL DEFAULT 0 CHECK (prazo_dias BETWEEN 0 AND 365),
  prazo_tipo    text NOT NULL DEFAULT 'corridos' CHECK (prazo_tipo IN ('corridos','uteis')),
  criado_em     timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT formas_pagamento_um_dinheiro CHECK ((tipo = 'dinheiro') = (codigo = 'dinheiro')),
  CONSTRAINT formas_pagamento_um_convenio CHECK ((tipo = 'convenio') = (codigo = 'convenio')),
  CONSTRAINT formas_pagamento_padrao_na_lista CHECK (caixa_padrao IS NULL OR caixa_padrao = ANY(caixas))
);

-- ETAPA 5 · LOTE 3 (06/12): origem nova 'taxa' = a saída "Taxa da maquininha" (ou a comissão do app) que acompanha
-- uma venda no modo "lançar" (config.caixa.taxaModo). Mesma chave da venda com o sufixo :maq; cancelada junto com ela.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'caixa_movimentos_origem_check' AND pg_get_constraintdef(oid) LIKE '%''taxa''%') THEN
    ALTER TABLE caixa_movimentos DROP CONSTRAINT IF EXISTS caixa_movimentos_origem_check;
    ALTER TABLE caixa_movimentos ADD CONSTRAINT caixa_movimentos_origem_check
      CHECK (origem IN ('manual','venda','repasse','ajuste_abertura','ajuste_fechamento','saldo_inicial','estorno','ajuste_diferenca','taxa'));
  END IF;
END $$;

-- ETAPA 5 · LOTE 9b (06/12): "A receber" (src/caixa/receber.js), pedido a cada 3 s pela página Caixas: índice parcial só das vendas com previsão
CREATE INDEX IF NOT EXISTS caixa_movimentos_a_receber ON caixa_movimentos (((detalhes->'recebimento'->>'previsto')))
  WHERE status = 'ativo' AND origem = 'venda' AND direcao = 'entrada' AND detalhes ? 'recebimento';
-- ETAPA 4 · PERMISSÕES CONFIGURÁVEIS (docs/qualidade/ETAPA4-PLANO-TECNICO.md). Não destrutivo: usuarios.perfil continua
-- igual (admin, atendente, garcom, motoboy). Quem é "atendente" passa a ter um PERFIL com a lista de chaves do catálogo
-- (public/compartilhado/js/permissoes.js), mais os ajustes só dela: efetivas = (perfil ∪ mais) − menos.
--   sistema = 'atendente' marca o perfil "Atendente" que a migração cria (src/permissoes.js, marco permissoes_v1).
--   teto_ajuste = limite do desconto em % (o da pessoa vale; vazio = o do perfil).
CREATE TABLE IF NOT EXISTS perfis (
  id           serial PRIMARY KEY,
  nome         text NOT NULL UNIQUE,
  permissoes   text[] NOT NULL DEFAULT '{}',
  teto_ajuste  numeric(5,2) CHECK (teto_ajuste >= 0 AND teto_ajuste <= 100),
  sistema      text UNIQUE,
  criado_em    timestamptz NOT NULL DEFAULT now()
);
-- Sem ON DELETE: perfil com gente ligada não pode ser excluído (o banco recusa)
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS perfil_id int REFERENCES perfis(id);
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS permissoes_mais text[] NOT NULL DEFAULT '{}';
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS permissoes_menos text[] NOT NULL DEFAULT '{}';
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS teto_ajuste numeric(5,2) CHECK (teto_ajuste >= 0 AND teto_ajuste <= 100);

-- LOTE 3C (07/12): chave de envio contra pedido, rodada e recebimento em dobro. A tela manda uma chave por envio e
-- repete a mesma quando a resposta se perde; o servidor devolve o que já foi gravado (modelo: pedidos_frente_chave).
-- Pedido (cardápio e Lançar pedido): dados.envio = { chave, hash, equipe }.
CREATE UNIQUE INDEX IF NOT EXISTS pedidos_envio ON pedidos ((dados->'envio'->>'chave')) WHERE dados ? 'envio';
-- Recebimento do convênio.
ALTER TABLE convenio_pagamentos ADD COLUMN IF NOT EXISTS chave text;
CREATE UNIQUE INDEX IF NOT EXISTS convenio_pagamentos_chave ON convenio_pagamentos (chave) WHERE chave IS NOT NULL;
-- A rodada da mesa guarda a chave dentro da comanda (dados.rodadas[].chave), conferida com a comanda travada.

-- CADASTRO COM CÓDIGO (07/12, decisão do dono; PENDENCIAS-DO-DONO item 24). A sessão do cliente do cardápio vê
-- ("Meus pedidos", mesas pagas e avaliar) só o que foi feito a partir de clientes.conta_desde. Vazio = o histórico todo:
-- é o 1º acesso por código de um cadastro que a loja (ou a mesa) criou sem senha (src/servicos.js, definirSenhaComCodigo).
-- Conta nova: a hora em que foi criada (DEFAULT). Os cadastros que já existiam valem desde a data em que foram criados.
-- Roda uma vez só: a coluna é criada e preenchida juntas; nas outras subidas o bloco não faz nada.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = current_schema() AND table_name = 'clientes' AND column_name = 'conta_desde') THEN
    ALTER TABLE clientes ADD COLUMN conta_desde timestamptz DEFAULT now();
    UPDATE clientes SET conta_desde = criado_em;
  END IF;
END $$;

-- RECEBER VÁRIAS CONTAS JUNTAS (07/12): cada conta do conjunto guarda dados.recebidoJunto = { chave, hash, ... }. O reenvio
-- com a mesma chave procura o que já foi gravado (juntasPelaChave). Não é único: as contas do mesmo conjunto têm a mesma chave.
CREATE INDEX IF NOT EXISTS pedidos_recebido_junto ON pedidos ((dados->'recebidoJunto'->>'chave')) WHERE dados ? 'recebidoJunto';
CREATE INDEX IF NOT EXISTS comandas_recebido_junto ON comandas ((dados->'recebidoJunto'->>'chave')) WHERE dados ? 'recebidoJunto';

-- VISÃO GERAL E RELATÓRIOS (revisão de 07/12): o tempo de preparo das mesas lê só as comandas abertas perto do período
-- (src/caixa/vendas.js, preparos), sem varrer a tabela inteira.
CREATE INDEX IF NOT EXISTS comandas_aberta_em ON comandas (aberta_em DESC);

-- BLOQUEAR E EXCLUIR CLIENTE (11/12, pedido do 3 Irmãos). Menu Clientes › ficha do cliente.
-- bloqueio = { motivo, por, em }: o cliente bloqueado não entra no app nem faz pedido de entrega ou retirada por ele.
-- Vazio = cliente ativo. O motivo fica só no painel; o cliente vê que o cadastro está bloqueado e o contato da loja.
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS bloqueio jsonb;
-- Excluir apaga o cadastro (nome, senha, endereços, CPF), mas os pedidos, as mesas, o caixa e o faturamento continuam
-- com o nome e o celular da hora do pedido. Uma cópia do cadastro excluído fica aqui (sem a senha), com o motivo e quem excluiu.
CREATE TABLE IF NOT EXISTS clientes_excluidos (
  id           serial PRIMARY KEY,
  telefone     text NOT NULL,
  nome         text NOT NULL,
  cadastro     jsonb NOT NULL,
  motivo       text NOT NULL,
  por          text,
  excluido_em  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS clientes_excluidos_tel ON clientes_excluidos (telefone);

-- NOTIFICAÇÕES PUSH (11/12, decisão do Miguel): o andamento do pedido chega no celular do cliente e os avisos da equipe
-- (pedido novo, mesa, conta, entrega pronta) chegam mesmo com o Fomito fechado. Regras em src/push.js.
-- push_config: o par de chaves do servidor (VAPID), criado sozinho na primeira vez e nunca trocado.
CREATE TABLE IF NOT EXISTS push_config (
  id         int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  publica    text NOT NULL,
  privada    text NOT NULL,
  criado_em  timestamptz NOT NULL DEFAULT now()
);
-- Um aparelho (navegador) que ligou as notificações. quem: cliente (avisos do pedido da conta) ou equipe (da pessoa logada).
-- sessao_versao: "Sair de todos os aparelhos" ou troca de senha desliga os avisos da equipe nos aparelhos antigos.
CREATE TABLE IF NOT EXISTS push_inscricoes (
  endpoint       text PRIMARY KEY,
  chaves         jsonb NOT NULL,
  quem           text NOT NULL CHECK (quem IN ('cliente', 'equipe')),
  telefone       text,
  dispositivo    text,
  usuario_id     int REFERENCES usuarios(id) ON DELETE CASCADE,
  sessao_versao  int,
  criado_em      timestamptz NOT NULL DEFAULT now(),
  atualizado_em  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_inscricoes_tel ON push_inscricoes (telefone) WHERE telefone IS NOT NULL;
CREATE INDEX IF NOT EXISTS push_inscricoes_usuario ON push_inscricoes (usuario_id) WHERE usuario_id IS NOT NULL;

-- Mensalidade do Fomito (26/12): a chave deste restaurante no neorq Controle, colada pelo administrador em Configurações ›
-- Financeiro. Uma linha só; nunca volta para a tela. Com CONTROLE_CHAVE no servidor, esta tabela não é usada.
CREATE TABLE IF NOT EXISTS mensalidade_conexao (
  id             int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  chave          text NOT NULL,
  nome           text NOT NULL DEFAULT '',
  conectado_em   timestamptz NOT NULL DEFAULT now(),
  conectado_por  text NOT NULL DEFAULT ''
);

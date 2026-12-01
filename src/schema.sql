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

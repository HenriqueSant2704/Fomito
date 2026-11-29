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

-- Gestão de clientes: quando a loja mandou a mensagem de "sentimos sua falta" (para não repetir)
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS contato jsonb;
CREATE INDEX IF NOT EXISTS pedidos_telefone ON pedidos (telefone);

-- Senha do cliente do cardápio (ajuste 72): entra com celular + senha (criptografada, bcrypt)
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS senha_hash text;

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

-- TEMPORÁRIO (só para o Teste, 29/11): apaga os pedidos de teste sem conta de cliente e as avaliações deles. Sai no próximo commit.
WITH apagados AS (
  DELETE FROM pedidos WHERE telefone IS NULL OR telefone NOT IN (SELECT telefone FROM clientes) RETURNING num
)
DELETE FROM avaliacoes WHERE pedido IN (SELECT num FROM apagados) OR telefone IS NULL OR telefone NOT IN (SELECT telefone FROM clientes);

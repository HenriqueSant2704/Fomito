/* Banco do neorq Controle: conexão e criação das tabelas (roda sozinho ao ligar, sem apagar nada) */
const { Pool, types } = require('pg');

types.setTypeParser(1700, (v) => parseFloat(v)); // valores em reais voltam como número
types.setTypeParser(1082, (v) => v);             // datas (sem hora) voltam como "AAAA-MM-DD"

if (!process.env.DATABASE_URL) {
  console.error('\n  Falta a variável DATABASE_URL (banco do controle). Veja o .env.example.\n');
  process.exit(1);
}
const connectionString = process.env.DATABASE_URL.trim().replace(/sslmode=(prefer|require|verify-ca)\b/, 'sslmode=verify-full');
const pool = new Pool({ connectionString, max: 5, idleTimeoutMillis: 30000 });
pool.on('error', (err) => console.error('Erro na conexão com o banco:', err.message));

const TABELAS = `
CREATE TABLE IF NOT EXISTS usuarios (
  id SERIAL PRIMARY KEY,
  nome TEXT NOT NULL UNIQUE,
  senha_hash TEXT NOT NULL,
  erros INT NOT NULL DEFAULT 0,
  travado_ate TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS regras (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  dia_vencimento INT NOT NULL DEFAULT 5,
  valor_padrao NUMERIC(10,2) NOT NULL DEFAULT 149.90,
  dias_fatura INT NOT NULL DEFAULT 20,
  dias_aviso INT NOT NULL DEFAULT 10,
  lembrete_depois INT NOT NULL DEFAULT 1,
  lembrete_cada INT NOT NULL DEFAULT 3,
  lembrete_max INT NOT NULL DEFAULT 4,
  pix_tipo TEXT NOT NULL DEFAULT 'Telefone',
  pix_chave TEXT NOT NULL DEFAULT '',
  pix_nome TEXT NOT NULL DEFAULT 'Equipe Santana',
  texto_lembrete TEXT NOT NULL DEFAULT ''
);
INSERT INTO regras (id) VALUES (1) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS restaurantes (
  id SERIAL PRIMARY KEY,
  nome TEXT NOT NULL,
  cidade TEXT NOT NULL DEFAULT '',
  responsavel TEXT NOT NULL DEFAULT '',
  whatsapp TEXT NOT NULL DEFAULT '',
  valor NUMERIC(10,2) NOT NULL,
  inicio TEXT NOT NULL,                -- primeira mensalidade, "AAAA-MM"
  ativo BOOLEAN NOT NULL DEFAULT TRUE, -- desligado = não gera faturas novas
  chave_hash TEXT UNIQUE,              -- a chave em si não fica guardada, só a "impressão digital" dela
  chave_fim TEXT,                      -- 4 últimos caracteres, para reconhecer qual chave está em uso
  criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Promoção (16/12): nos primeiros "promo_meses" meses (contando da primeira mensalidade) a fatura sai com "promo_valor"
ALTER TABLE restaurantes ADD COLUMN IF NOT EXISTS promo_valor NUMERIC(10,2);
ALTER TABLE restaurantes ADD COLUMN IF NOT EXISTS promo_meses INT NOT NULL DEFAULT 0;
-- Cancelar restaurante (17/12): para de gerar faturas; o que já foi pago fica. cobrar_desde = de onde a cobrança volta ao reativar
ALTER TABLE restaurantes ADD COLUMN IF NOT EXISTS cancelado_em TIMESTAMPTZ;
ALTER TABLE restaurantes ADD COLUMN IF NOT EXISTS cancelado_por TEXT;
ALTER TABLE restaurantes ADD COLUMN IF NOT EXISTS cancelado_motivo TEXT;
ALTER TABLE restaurantes ADD COLUMN IF NOT EXISTS cobrar_desde TEXT;
-- Dia do vencimento próprio do restaurante (17/12). Vazio = o dia das Regras da cobrança. Vale só para as faturas novas.
ALTER TABLE restaurantes ADD COLUMN IF NOT EXISTS dia_vencimento INT;
CREATE TABLE IF NOT EXISTS faturas (
  id SERIAL PRIMARY KEY,
  restaurante_id INT NOT NULL REFERENCES restaurantes(id) ON DELETE CASCADE,
  referencia TEXT NOT NULL,            -- "AAAA-MM"
  vencimento DATE NOT NULL,
  valor NUMERIC(10,2) NOT NULL,
  estado TEXT NOT NULL DEFAULT 'aberta' CHECK (estado IN ('aberta','analise','paga')),
  data_pagamento DATE,
  observacao TEXT,
  enviado_em TIMESTAMPTZ,
  confirmado_em TIMESTAMPTZ,
  confirmado_por TEXT,
  recusa_motivo TEXT,
  comprovante BYTEA,
  comprovante_nome TEXT,
  comprovante_tipo TEXT,
  UNIQUE (restaurante_id, referencia)
);
-- Fatura lançada à mão (17/12): origem, quem lançou, nota; e fatura cancelada (fica guardada e a automática não volta a criar)
ALTER TABLE faturas ADD COLUMN IF NOT EXISTS origem TEXT NOT NULL DEFAULT 'automatica';
ALTER TABLE faturas ADD COLUMN IF NOT EXISTS criado_em TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE faturas ADD COLUMN IF NOT EXISTS criado_por TEXT;
ALTER TABLE faturas ADD COLUMN IF NOT EXISTS nota TEXT;
ALTER TABLE faturas ADD COLUMN IF NOT EXISTS cancelada_em TIMESTAMPTZ;
ALTER TABLE faturas ADD COLUMN IF NOT EXISTS cancelada_por TEXT;
ALTER TABLE faturas ADD COLUMN IF NOT EXISTS cancelada_motivo TEXT;
ALTER TABLE faturas ADD COLUMN IF NOT EXISTS cancelada_junto BOOLEAN NOT NULL DEFAULT false;
-- Pagamento lançado por nós (17/12): o restaurante pagou e não mandou o comprovante; quem lançou fica anotado
ALTER TABLE faturas ADD COLUMN IF NOT EXISTS pago_por_nos BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE faturas DROP CONSTRAINT IF EXISTS faturas_estado_check;
ALTER TABLE faturas ADD CONSTRAINT faturas_estado_check CHECK (estado IN ('aberta','analise','paga','cancelada'));
CREATE TABLE IF NOT EXISTS recusas (
  id SERIAL PRIMARY KEY,
  fatura_id INT NOT NULL REFERENCES faturas(id) ON DELETE CASCADE,
  motivo TEXT NOT NULL,
  por TEXT NOT NULL,
  em TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS lembretes (
  id SERIAL PRIMARY KEY,
  fatura_id INT NOT NULL REFERENCES faturas(id) ON DELETE CASCADE,
  por TEXT NOT NULL,
  em TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Gastos (23/12): o que custa manter o Fomito. "certo" = valor sabido, que se repete e se lança sozinho; "varia" = só se sabe quando cobram, anotado à mão
CREATE TABLE IF NOT EXISTS gastos (
  id SERIAL PRIMARY KEY,
  nome TEXT NOT NULL,
  categoria TEXT NOT NULL DEFAULT 'Outros',
  tipo TEXT NOT NULL CHECK (tipo IN ('certo','varia')),
  repete TEXT CHECK (repete IN ('uma_vez','mes','trimestre','semestre','ano')), -- só no "certo"
  valor NUMERIC(10,2),                 -- só no "certo": quanto custa cada pagamento
  estimativa NUMERIC(10,2),            -- só no "varia": mais ou menos quanto dá (para a previsão do mês)
  estimativa_por TEXT NOT NULL DEFAULT 'mes' CHECK (estimativa_por IN ('mes','dia')),
  pago_por TEXT NOT NULL,              -- quem costuma pagar: 'equipe' (conta da equipe) ou o nome do sócio
  inicio DATE NOT NULL,                -- "certo": 1º pagamento; "varia": quando começou
  gerar_desde DATE,                    -- depois de reabrir: não lança os pagamentos do tempo em que ficou encerrado
  nota TEXT,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  criado_por TEXT,
  encerrado_em DATE,
  encerrado_por TEXT,
  excluido_em TIMESTAMPTZ,
  excluido_por TEXT
);
CREATE TABLE IF NOT EXISTS gasto_pagamentos (
  id SERIAL PRIMARY KEY,
  gasto_id INT NOT NULL REFERENCES gastos(id) ON DELETE CASCADE,
  data DATE NOT NULL,
  valor NUMERIC(10,2) NOT NULL,
  meses INT NOT NULL DEFAULT 1,        -- quantos meses este pagamento cobre (anual = 12)
  pago_por TEXT NOT NULL,
  nota TEXT,
  parcela DATE,                        -- lançado sozinho: a data prevista (não lança duas vezes a mesma)
  criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  criado_por TEXT,
  removido_em TIMESTAMPTZ,
  removido_por TEXT,
  UNIQUE (gasto_id, parcela)
);
-- Anexo do pagamento (24/12), opcional: a nota ou o print da cobrança
ALTER TABLE gasto_pagamentos ADD COLUMN IF NOT EXISTS anexo BYTEA;
ALTER TABLE gasto_pagamentos ADD COLUMN IF NOT EXISTS anexo_nome TEXT;
ALTER TABLE gasto_pagamentos ADD COLUMN IF NOT EXISTS anexo_tipo TEXT;
-- A cobrança entra "a pagar" (pago_em vazio: no cartão, só se paga no mês seguinte) até marcarem como paga, com comprovante opcional
ALTER TABLE gasto_pagamentos ADD COLUMN IF NOT EXISTS pago_em DATE;
ALTER TABLE gasto_pagamentos ADD COLUMN IF NOT EXISTS pago_marcado_por TEXT;
ALTER TABLE gasto_pagamentos ADD COLUMN IF NOT EXISTS comprovante BYTEA;
ALTER TABLE gasto_pagamentos ADD COLUMN IF NOT EXISTS comprovante_nome TEXT;
ALTER TABLE gasto_pagamentos ADD COLUMN IF NOT EXISTS comprovante_tipo TEXT;
-- Divisão da sobra: a parte do Miguel (%), valendo do mês "desde" em diante; o resto é do Lucas. Sem nenhuma linha = metade para cada
CREATE TABLE IF NOT EXISTS divisoes (
  desde TEXT PRIMARY KEY,
  miguel NUMERIC(5,2) NOT NULL CHECK (miguel BETWEEN 0 AND 100),
  por TEXT,
  em TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- true = gasto anual entra um pedaço em cada mês; false = entra inteiro no mês em que foi pago
ALTER TABLE regras ADD COLUMN IF NOT EXISTS gasto_repartir BOOLEAN NOT NULL DEFAULT true;

-- neorq Controle (24/12): um controle só para todos os sistemas da empresa. Só acrescenta: a versão anterior continua funcionando neste banco.
-- codigo = nome curto, usado na ligação (SOCIETYCLUB_URL e SOCIETYCLUB_CHAVE) e na logo. prefixo = começo do número da fatura
CREATE TABLE IF NOT EXISTS sistemas (
  id SERIAL PRIMARY KEY,
  codigo TEXT NOT NULL UNIQUE,
  nome TEXT NOT NULL,
  cliente_um TEXT NOT NULL DEFAULT 'cliente',         -- como chama quem usa: restaurante, clube...
  cliente_varios TEXT NOT NULL DEFAULT 'clientes',
  prefixo TEXT NOT NULL,
  valor_padrao NUMERIC(10,2),                         -- mensalidade sugerida no cadastro
  texto_lembrete TEXT NOT NULL DEFAULT '',            -- vazio = o texto padrão
  criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  criado_por TEXT
);
-- O Fomito herda a mensalidade padrão e o texto do lembrete que já valiam para os restaurantes
INSERT INTO sistemas (id, codigo, nome, cliente_um, cliente_varios, prefixo, valor_padrao, texto_lembrete)
  SELECT 1, 'fomito', 'Fomito', 'restaurante', 'restaurantes', 'FOM', valor_padrao, texto_lembrete FROM regras WHERE id = 1 ON CONFLICT DO NOTHING;
INSERT INTO sistemas (id, codigo, nome, cliente_um, cliente_varios, prefixo) VALUES (2, 'societyclub', 'SocietyClub', 'clube', 'clubes', 'SOC') ON CONFLICT DO NOTHING;
SELECT setval(pg_get_serial_sequence('sistemas', 'id'), (SELECT max(id) FROM sistemas));
-- De qual sistema é o cliente (os que já existiam são do Fomito) e o número dele lá dentro, quando os dois sistemas são ligados
ALTER TABLE restaurantes ADD COLUMN IF NOT EXISTS sistema_id INT NOT NULL DEFAULT 1 REFERENCES sistemas(id);
ALTER TABLE restaurantes ADD COLUMN IF NOT EXISTS externo_id TEXT;
ALTER TABLE restaurantes ADD COLUMN IF NOT EXISTS suspenso_em TIMESTAMPTZ;
ALTER TABLE restaurantes ADD COLUMN IF NOT EXISTS suspenso_por TEXT;
ALTER TABLE restaurantes ADD COLUMN IF NOT EXISTS suspenso_motivo TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS restaurantes_externo ON restaurantes (sistema_id, externo_id);
-- Gasto de um sistema (vazio = da neorq, geral) e se é investimento (para crescer) em vez de gasto para manter
ALTER TABLE gastos ADD COLUMN IF NOT EXISTS sistema_id INT REFERENCES sistemas(id);
ALTER TABLE gastos ADD COLUMN IF NOT EXISTS investimento BOOLEAN NOT NULL DEFAULT false;
-- Ganhos avulsos: o que entra fora da mensalidade (implantação, treinamento, venda)
CREATE TABLE IF NOT EXISTS ganhos (
  id SERIAL PRIMARY KEY,
  data DATE NOT NULL,
  descricao TEXT NOT NULL,
  valor NUMERIC(10,2) NOT NULL,
  sistema_id INT REFERENCES sistemas(id),
  restaurante_id INT REFERENCES restaurantes(id) ON DELETE SET NULL,
  nota TEXT,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  criado_por TEXT,
  removido_em TIMESTAMPTZ,
  removido_por TEXT
);
`;

/* Proteção: o controle precisa de um banco SÓ dele. Se achar as tabelas do sistema de um cliente
   (pedidos, loja, clubes), para na hora e não cria nada, para não misturar com os dados do restaurante. */
async function prepararBanco() {
  const { rows } = await pool.query(
    `SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('pedidos', 'loja', 'comandas', 'clubes')`);
  if (rows[0].n > 0) {
    throw new Error('Este DATABASE_URL é o banco de um restaurante ou de um clube. ' +
      'O controle precisa de um banco novo, só dele: crie outro banco e troque o DATABASE_URL.');
  }
  await pool.query(TABELAS);
}

module.exports = { pool, query: (t, p) => pool.query(t, p), prepararBanco };

-- Integer keys on purpose: each row written costs one row of the daily quota, with no index.

-- One row per minute that brought new positions. `dados` is deflate-raw JSON (coletor/minuto.ts).
CREATE TABLE minutos (
  minuto INTEGER PRIMARY KEY, -- epoch minutes, UTC
  dia TEXT NOT NULL,          -- service day AAAA-MM-DD: turns at 03:00 in Cuiabá
  frota INTEGER NOT NULL,     -- buses in the answer
  novas INTEGER NOT NULL,     -- positions kept (changed since the last minute)
  dados BLOB NOT NULL
);

-- Minutes without new data, from `inicio` to `fim` inclusive.
CREATE TABLE lacunas (
  inicio INTEGER PRIMARY KEY, -- epoch minutes, UTC
  fim INTEGER NOT NULL,
  -- coletor: our cron did not run or died; sem-resposta: no usable answer; fonte: it answered, with nothing new
  causa TEXT NOT NULL CHECK (causa IN ('coletor', 'sem-resposta', 'fonte')),
  detalhe TEXT NOT NULL
);

-- Control row of the collector (always id 1).
CREATE TABLE estado (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  pedido INTEGER NOT NULL DEFAULT 0,        -- last minute that claimed a request
  concluido INTEGER NOT NULL DEFAULT 0,     -- last minute that finished
  atualizado INTEGER NOT NULL DEFAULT 0,    -- `updatedAt` of the last answer, epoch ms
  falhas INTEGER NOT NULL DEFAULT 0,        -- failures in a row
  espera_ate INTEGER NOT NULL DEFAULT 0,    -- no request before this minute
  lacuna INTEGER,                           -- `inicio` of the open gap
  lacuna_causa TEXT,
  dia TEXT NOT NULL DEFAULT '',
  linhas_hoje INTEGER NOT NULL DEFAULT 0,
  lacuna_hoje INTEGER NOT NULL DEFAULT 0    -- minutes
);
INSERT INTO estado (id) VALUES (1);

-- Working state and published pace, rewritten in place (keys in coletor/banco.ts).
CREATE TABLE textos (
  chave INTEGER PRIMARY KEY,
  texto TEXT NOT NULL
);

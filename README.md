# Parada

Ônibus ao vivo em Cuiabá e Várzea Grande: posição no mapa, previsão de chegada em cada ponto, horários programados e como chegar a um destino.

**https://parada.faustoyuuki.workers.dev/**

## Desenvolver

```sh
pnpm install
node abrir.mjs    # http://localhost:5180 (acrescente ?fake=1 para frota simulada)
pnpm check        # typecheck, lint, formatação e testes
pnpm e2e          # testes de ponta a ponta
pnpm build        # build de produção em dist/
```

Cada push na `main` publica no Cloudflare.

## Documentação

- [Fontes de dados](docs/fontes.md)
- [Limitações conhecidas](docs/limitacoes.md)
- [Detalhes do produto](docs/produto.md)
- [Publicação](docs/publicacao.md)
- [Gravar a frota](docs/gravacao.md)
- [Design](docs/DESIGN.md)
- [Regras para quem contribui](AGENTS.md)

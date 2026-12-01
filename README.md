# O Resolvedor 🥋🏢

Jogo de plataforma e luta 2.5D estilo *Double Dragon* / *Karateka*, rodando direto no navegador.

Você é **O Resolvedor**, um herói que precisa invadir o escritório e coletar todos os **projetos em blueprint** espalhados pelo ambiente, enfrentando hordas de **executivos engravatados** — até chegar ao chefe final, um executivo maior e mais difícil de eliminar.

## Como jogar

Abra o jogo no GitHub Pages: **https://SrSniff.github.io/JogoResolvedor/**

### Controles

| Tecla | Ação |
|-------|------|
| ⬅️ ➡️ | andar |
| ⬆️ ⬇️ | mover para cima/baixo (profundidade) |
| Q | soco |
| Z | chute |
| A | defesa |

## Fases

1. **Open Space** — aprenda os golpes e colete os blueprints
2. **Sala de Reuniões** — mais executivos, mais projetos
3. **Andar da Diretoria** — enfrente o chefe final **Dr. Planigrama**

## Rodando localmente

```bash
git clone https://github.com/SrSniff/JogoResolvedor.git
cd JogoResolvedor
python3 -m http.server 8000
# abra http://localhost:8000
```

## Tecnologias

- JavaScript puro (canvas 2D), sem dependências externas
- Sprites gerados a partir das artes originais (`Heroi.jpg`, `Inimigo1.jpg`, `Inimigo2.jpg`)

---

Feito por [SrSniff](https://github.com/SrSniff).

# FotoPrint A4 — Impressão de Fotos 10×15 e 15×21 em Folha A4

Aplicação web local para diagramar **1 ou 2 fotos por folha A4** nos tamanhos **10×15 cm** e **15×21 cm** preservando a **resolução original** do arquivo (sem recompressão no PDF).

## Como executar

```bash
npm install
npm run dev
```

Depois, abra o endereço exibido no terminal (por padrão `http://localhost:5173`).

## Recursos principais

- **Layouts prontos em A4 (21 × 29,7 cm)**:
  - `2× 10×15 cm` com espaçamento ajustável entre as fotos
  - `1× 10×15 cm` (paisagem ou retrato)
  - `1× 15×21 cm` centralizada
  - `2× ~15×21 cm (A5)` com opção de margem segura de 5 mm para impressoras domésticas
  - `Misto: 15×21 + 10×15 cm` na mesma folha
- **Qualidade original preservada**:
  - Arquivos **JPEG** e **PNG** são incorporados diretamente ao PDF em resolução nativa, sem perda de qualidade e respeitando a orientação EXIF da câmera/celular.
  - Fotos **HEIC/HEIF do iPhone** são decodificadas localmente no navegador na resolução nativa para **PNG sem perdas**, sem precisar converter antes.
  - Outros formatos (como WebP/AVIF) também são convertidos na resolução nativa para PNG sem perdas.
  - Indicador de **DPI real** calculado exatamente sobre o tamanho físico impresso.
- **Enquadramento flexível**:
  - **Preencher (sem bordas)**: arraste a foto com o mouse e use o zoom para escolher o corte exato.
  - **Inteira (sem cortes)**: mantém 100% da foto visível sem recortar nada.
  - Rotação automática para aproveitar o sentido do papel + ajuste manual de 90°.
- **Marcas de corte** opcionais para facilitar o recorte com tesoura ou guilhotina.

## Dica para imprimir nas medidas exatas

1. Clique em **Baixar PDF 1:1 (Sem Perda)** (recomendado) ou **Imprimir Direto**.
2. Na janela de impressão, selecione papel **A4** e configure a escala como **Tamanho Real / 100%** (desative *"Ajustar à página"* ou *"Reduzir para caber"*).
3. Use papel fotográfico (ex.: Glossy/Matte 180g–260g) na configuração de qualidade **Alta / Foto** da sua impressora.

## Scripts disponíveis

- `npm run dev` — inicia o servidor de desenvolvimento
- `npm run test` — executa os testes automatizados (Vitest)
- `npm run build` — valida TypeScript e gera o build de produção

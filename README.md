# FotoPrint A4 Studio — Impressão Multi-Tamanhos, Melhoria de Fotos e Super-Resolução 300/600 DPI

Aplicação web local de nível estúdio para diagramar **1 a 12 fotos por folha A4** em diversos tamanhos padronizados ou personalizados, com **melhoria fotográfica não-destrutiva** e **aumento de DPI (300 / 600 DPI) sem perda de qualidade**.

## Como executar

```bash
npm install
npm run dev
```

Depois, abra o endereço exibido no terminal (por padrão `http://localhost:5173`).

## Recursos principais

- **Formatos prontos e redimensionamento para diversos tamanhos na A4 (21 × 29,7 cm)**:
  - **Clássicos**: `2× 10×15 cm`, `1× 10×15 cm`, `1× 15×21 cm`, `2× ~15×21 cm (A5)`, `Misto 15×21 + 10×15 cm`
  - **Grade & Mini**: `2× 13×18 cm (5R)`, `4× 9×13 cm (3R)`, `4× 7×10 cm`, `4× 9×9 cm (Quadrada)`, `8× 3×4 cm (Documento)`
  - **Grandes & Livre**: `1× 18×24 cm`, `1× 20×25 cm (8×10")`, `1× Folha A4 Inteira`, `Livre / Multi-Tamanhos` (até 12 fotos)
  - **Redimensionamento individual em qualquer formato**: escolha qualquer medida rápida (`3×4`, `5×7`, `7×10`, `9×9`, `9×13`, `10×15`, `13×18`, `15×21`, `18×24`, `20×25`, `A4`), digite medidas exatas em **cm** (com trava de proporção), ou puxe diretamente as **alças nos cantos** sobre a folha A4 com réguas em centímetros.
- **Super-Resolução e Aumento de DPI sem perda de qualidade**:
  - Eleve fotos de baixa resolução para **300 DPI (Qualidade Gráfica)** ou **600 DPI (Ultra HD)** usando interpolação **Lanczos-3 separável em precisão de ponto flutuante** rodando em **Web Worker** (não trava a tela).
  - Redução de ruído que preserva bordas aplicada antes da ampliação + **Unsharp Mask somente em luminância** com proteção contra halos.
  - Nunca reduz fotos que já superam o DPI alvo.
  - Exporta em **PNG sem perdas** com metadado físico `pHYs` gravado no arquivo (300/600 DPI reconhecidos por sistemas e gráficas) e permite baixar cada foto melhorada separadamente.
- **Melhoria fotográfica de estúdio**:
  - **✨ Auto Estúdio (1 clique)**: analisa histograma de luminância, saturação e balanço de branco da foto e aplica correções naturais + sugestão automática de 300 DPI.
  - **Estilos rápidos**: `Retrato`, `Cores Vivas`, `Preto & Branco Fino`.
  - **Ajustes finos**: Brilho/Exposição, Contraste, Vividez/Saturação, Temperatura, Nitidez de Impressão e Redução de Ruído.
  - **Botão Antes / Depois** na folha A4 para comparar instantaneamente com a foto original.
- **Qualidade nativa preservada**:
  - Quando nenhuma melhoria/upscale é ativada, arquivos **JPEG** e **PNG** continuam sendo incorporados diretamente no PDF sem recompressão, respeitando a orientação EXIF.
  - Suporte nativo a **HEIC/HEIF do iPhone** decodificado localmente em PNG sem perdas.

## Dica para imprimir nas medidas exatas

1. Clique em **Baixar PDF 1:1 (Sem Perda)** (recomendado) ou **Imprimir Direto**.
2. Na janela de impressão, selecione papel **A4** e configure a escala como **Tamanho Real / 100%** (desative *"Ajustar à página"* ou *"Reduzir para caber"*).
3. Use papel fotográfico (ex.: Glossy/Matte 180g–260g) na configuração de qualidade **Alta / Foto** da sua impressora.

## Scripts disponíveis

- `npm run dev` — inicia o servidor de desenvolvimento
- `npm run test` — executa os testes automatizados (Vitest)
- `npm run build` — valida TypeScript e gera o build de produção

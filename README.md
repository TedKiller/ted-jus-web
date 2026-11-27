# Ted JUS — AI Legal IDE (Web HTML5 + Desktop Electron)

**Ted JUS** é uma plataforma jurídica multiagentes que une a interface IDE de 3 colunas com o painel operacional **Romer Command Telemetry**, disponível tanto em versão **HTML5 Web Standalone** ([index.html](./index.html)) quanto em aplicação desktop (**Electron + React + TypeScript + Tailwind CSS + Vite + SQLite**).

---

## Acesso Web (HTML5 Standalone & GitHub Pages)

- **Aplicação online (GitHub Pages):** `https://tedkiller.github.io/ted-jus-web/`
- **Uso local direto:** abra o arquivo `index.html` (ou `ted-jus-standalone.html`) em qualquer navegador moderno, ou sirva localmente com:

```bash
# Opção 1: servidor estático simples
python -m http.server 8080

# Opção 2 (Windows): abrir index.html + iniciar ponte local CORS (OmniRoute / Ollama / extração)
Iniciar-TedJUS-Web.bat
```

> **Privacidade e Segurança de Credenciais:** nenhuma chave de API é embutida no código-fonte. As chaves informadas nas configurações da versão Web permanecem exclusivamente no `localStorage` e `IndexedDB` do próprio navegador.

---

## Principais Funcionalidades

- **Pasta Virtual Inteligente de Documentos Jurídicos (`Pasta Virtual IA`):**
  - Drag-and-drop, seleção múltipla de arquivos e importação de pastas completas (`webkitdirectory`).
  - Organização em subpastas jurídicas (*Processos / Autos*, *Petições*, *Provas Documentais*, *Planilhas e Cálculos*, *Imagens e Prints*), busca, filtros por formato, pré-visualização, renomeação e controle de status.
  - Extração multi-formato para `.pdf`, `.doc`/`.docx`, `.xls`/`.xlsx`/`.csv`, imagens (`.jpg`, `.jpeg`, `.png`, `.webp` com suporte multimodal e OCR `por+eng`) e `.txt`/`.rtf`/`.md`.
  - **Análise Cruzada com IA:** botões dedicados para *Análise de Provas*, *Análise de Processos* e *Cruzamento Petição × Provas* (com Matriz de Corroboração Probatória e citações explícitas de arquivo/página/aba).
- **158 Skills Jurídicas (`resources/legal-catalog/catalog.json`):**
  - 150 skills do `claude-for-legal` distribuídas nas **12 áreas jurídicas** (`commercial-legal`, `litigation-legal`, `employment-legal`, `corporate-legal`, `ip-legal`, `privacy-legal`, `ai-governance-legal`, `regulatory-legal`, `product-legal`, `legal-clinic`, `law-student`, `legal-builder-hub`).
  - 8 skills complementares (`hipaa-compliance`, `healthcare-phi-compliance`, `customs-trade-compliance`, `scientific-db-uspto-database`, `document-to-action-items`, `pdf`, `microsoft-office`, `grounded-citations`).
- **10 Subagentes Autônomos:** `@deal-debrief`, `@playbook-monitor`, `@renewal-watcher`, `@dataroom-watcher`, `@docket-watcher`, `@ip-renewal-watcher`, `@launch-watcher`, `@leave-tracker`, `@reg-change-monitor`, `@registry-sync`.
- **Editor Jurídico Completo (estilo Word) & Paginação SAJ:** barra de formatação tipográfica, alinhamento, recuos, realce, limpeza de formatação e exportação para `.docx`, `.pdf`, `.xlsx` e `.pptx`.
- **Assistente Interativo com Orbe 3D & Voz:** esfera de partículas reativa ao áudio (`ParticleOrb.tsx`) com comandos de voz (`Falar e Executar` / TTS).

---

## Configuração de Motores de IA e Endpoints

A camada de IA permite alternar em tempo real (via **Configurações**) entre:

- **OmniRoute Local Gateway:** `http://localhost:20128/home` (com detecção de saúde, seleção de combo/modelo, latência e suporte a streaming).
- **Ponte Web CORS/Extração (para uso da versão HTML via `file://` ou GitHub Pages com motores locais):** execute `node scripts/web-bridge.mjs` (porta `20129`) ou `Iniciar-TedJUS-Web.bat` para habilitar proxy CORS/SSE rumo ao OmniRoute (`:20128`) e Ollama (`:11434`), além da rota `/extract` para `.docx`/`.xlsx`.
- **Ollama Local:** `http://127.0.0.1:11434`
- **APIs em Nuvem (opcionais, chave fornecida pelo usuário):** OpenAI (`gpt-4o`, `o3`), Google Gemini (`gemini-2.5-pro`, `gemini-2.5-flash`) / Vertex AI e Anthropic (`claude-3-7-sonnet-latest`, `claude-sonnet-4-20250514`).
- **Motor Local Determinístico (`ted-jus-local-engine`):** modo offline para cronologia, playbook e análise básica sem APIs externas.

---

## Desenvolvimento Desktop (Electron + React)

```bash
# Instalar dependências
npm install

# Reempacotar o catálogo de 158 skills, 10 agentes e 12 perfis
npm run bundle:catalog

# Modo desenvolvimento (Vite + Electron)
npm run dev

# Verificação de tipos e testes automatizados
npm run typecheck
npm test

# Build do instalador Windows (.exe NSIS + portátil)
npm run dist:win

# Build macOS (.dmg) / Linux (.AppImage)
npm run dist:mac
npm run dist:linux
```

---

## Autoria e Créditos

- **Nome / Autor:** Jheison Douglas Souto (`@TedKiller`)
- **Cargo:** Analista de TI
- **Ano de Criação:** 2026
- **Licença:** MIT (`package.json`)

# JeraSoft Developer CLI

Inicializador de ambiente em TypeScript, desenvolvido com Bun. O pacote contém o cliente público e o protocolo do Brand CLI 1.3.0. Skills, ativos, credenciais e contratos privados ficam fora da distribuição.

## Uso local

```sh
bun install --frozen-lockfile --ignore-scripts
bun run check
bun run dev --help
bun src/cli.ts --catalog ../jerasoft-skills/release
```

Sem argumentos em um terminal, use as setas, Espaço para seleção múltipla, / para pesquisar e Enter para revisar. Esc cancela. Fora de um terminal use comandos explícitos. A tela **Agentes e harnesses** mostra primeiro os detectados, já marcados. Espaço alterna o agente, a marca todos ou limpa a seleção e Enter confirma. Desmarque os destinos que não deseja usar. A seleção vale para a sessão.

## Destinos de instalação

O CLI usa diretamente detectAgents e getSupportedAgents de skills 1.11.0, a biblioteca do npx skills. A detecção considera sinais de configuração e diretórios, inclusive de ferramentas que podem já ter sido desinstaladas. O catálogo tem 78 agentes e o destino Universal. Eve e PromptScript só aceitam o escopo de projeto. Sem detecções compatíveis, o padrão é Universal.

O escopo padrão é global. Use --project para instalar nas pastas do projeto atual, --agent ou -a para escolher explicitamente e --root para forçar uma única pasta. --yes e --dry-run usam a seleção automática quando não há escolha explícita. Em automações, prefira declarar os agentes. --demo-dir redireciona as pastas para um diretório de teste. Não use --demo-dir para ações de conta ou de marca.

Cada destino distinto recebe uma cópia. Agentes com a mesma pasta enxergam as mesmas skills mesmo que apenas um esteja marcado. Um link de diretório para a pasta compartilhada .agents/skills também é agrupado. O cliente não cria links nem escreve por links de skills individuais. Os backups das pastas alteradas compartilham um ID. Em caso de erro o instalador tenta desfazer as escritas anteriores. Para desfazer manualmente o último lote, repita a seleção e o escopo em skills restore.

## Exemplos após publicação

```sh
bunx --bun @jerasoft/cli@0.2.0
npx @jerasoft/cli@0.2.0
jera agents
jera auth login
jera setup --profile frontend -a codex -a claude-code --dry-run
jera skills install code-review --project --agent codex,cursor --dry-run
jera setup --profile essencial,frontend --dry-run
jera setup --profile completo --yes
jera skills catalog
jera skills install code-review
jera skills audit
jera skills update
jera skills backups
jera skills restore
jera brand init --dry-run
jera brand context --profile=apply --format=markdown
jera brand audit --frozen
jera doctor
```

O binário jera fica disponível após instalação global. Para uso avulso substitua jera pelo comando bunx ou npx acima. Node 22.20+ ou Bun 1.4.2. A interface usa ANSI e teclado, sem FFI experimental.

## Modelo de confiança

O cliente usa a GitHub App do Brand, autenticação por dispositivo, armazenamento seguro do sistema e GH_TOKEN efêmero em CI. Autorize a App com leitura de conteúdo apenas nos repositórios necessários. O usuário precisa de acesso. O logout é compartilhado com o Brand. Acesso remoto exige a última release estável imutável de jerasoft-co/jerasoft-skills com tag skills-vX.Y.Z, manifest.json e arquivos NOME.json.gz. O cliente verifica os digests do GitHub, o manifesto e os pacotes. --catalog aceita uma pasta local explicitamente confiável e dispensa o login. Um manifesto local editado não tem assinatura. Não use conteúdo sem revisão.

O contrato de marca continua vindo do repositório canônico. O módulo src/brand é uma cópia adaptada de jerasoft-brand-cli 1.3.0 (64f69d7), com o mesmo protocolo e cofre. Mantenha os dois alinhados. Os comandos de marca atuam no diretório atual. O instalador de perfis não modifica o contrato.

O estado e os backups ficam ao lado do destino, em .<nome>-jera. Arquivos externos iguais podem ser adotados após revisão. Arquivos diferentes bloqueiam o lote. A auditoria mede integridade dos arquivos gerenciados e não analisa vulnerabilidades. A restauração desfaz a última operação e gera um novo backup. Se houver interrupção abrupta, inspecione a pasta active e os backups antes de intervir. Mantenha esses dados fora do versionamento do projeto.

A publicação está bloqueada por private: true. O pacote deve passar por revisão, testes e inspeção do tarball antes de qualquer release.


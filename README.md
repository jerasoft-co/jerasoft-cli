# JeraSoft Developer CLI

Inicializador de ambiente em TypeScript, desenvolvido com Bun. O pacote contém o cliente público e o protocolo do Brand CLI 1.3.0. Skills, ativos, credenciais e contratos privados ficam fora da distribuição.

## Início rápido

Abra o terminal no projeto e escolha um dos comandos abaixo.

```sh
npx @jerasoft/cli
bunx --bun @jerasoft/cli
```

Selecione **Configurar ambiente**. Para usar a distribuição privada, autorize a GitHub App **JeraSoft Developer CLI** com a conta que tem acesso aos repositórios da equipe.

## Desenvolvimento local

```sh
bun install --frozen-lockfile --ignore-scripts
bun run check
bun run dev --help
bun src/cli.ts --catalog ../jerasoft-skills/release
```

Sem argumentos em um terminal, use as setas, Espaço para seleção múltipla, / para pesquisar e Enter para revisar. Esc cancela. Fora de um terminal use comandos explícitos. A tela **Agentes e harnesses** mostra primeiro os detectados, já marcados. Espaço alterna o agente, a marca todos ou limpa a seleção e Enter confirma. Desmarque os destinos que não deseja usar. A seleção vale para a sessão.

## Setup unificado

Abra o terminal no projeto e rode `jera setup`. A tela mostra as tecnologias encontradas e sugere os perfis na mesma lista das integrações. Use Espaço para alternar cada componente e Enter para avançar. Confira os destinos e escolha Aplicar seleção. Se quiser apenas Brand ou MCP, desmarque os perfis. Também é possível selecionar diretamente por comando.

```sh
jera setup --profile auto --dry-run
jera setup --profile essencial --brand --mcp --dry-run
jera setup --profile essencial --brand --mcp
jera setup --brand
jera setup --mcp
jera setup --profile completo --project -a codex,cursor
```

| Seleção | Onde atua | Acesso |
| --- | --- | --- |
| --profile | Skills globais ou do projeto, conforme os agentes | Leitura de jerasoft-co/jerasoft-skills ou catálogo local |
| --brand | Executa brand init no diretório atual com os padrões do projeto | Leitura de jerasoft-co/portfolio-jerasoft |
| --mcp | Jera Control e quatro skills do Codex no perfil do usuário | Bun instalado, rede do serviço, conta ativa e chave pessoal do Jera Control |

A tela interativa marca Essencial e Animação mesmo sem GSAP. Sugere Frontend para projetos web e React para React, Next.js ou React Native. Planejamento e Design são opcionais. Brand inicia marcada fora da demonstração. MCP inicia desmarcado. Espaço alterna um item, a marca ou desmarca todos e a revisão começa em Cancelar. Na demonstração a lista oferece apenas perfis.

A detecção lê os manifestos na raiz atual, client, frontend, web e até 64 subpastas imediatas em cada uma de apps e packages. Também reconhece index.html, .dproj e .dpr. Não executa scripts. Para bases maiores ou com stacks diferentes, rode na pasta do aplicativo desejado.

Em scripts, --profile auto usa apenas os perfis sugeridos. Acrescente --brand ou --mcp se quiser incluir as integrações. Uma lista explícita substitui as sugestões, por exemplo --profile essencial,react. Os IDs do catálogo 0.2.0 são essencial, frontend, react, animacao, planejamento, design e completo. O perfil terminal foi retirado. skills update preserva instalações que saíram do catálogo e continua atualizando os itens disponíveis.

O perfil completo inclui todos os perfis de skills. Brand e MCP são escolhas separadas. As opções --project, --agent e --root só direcionam os perfis. As opções explícitas dispensam a tela de componentes. A simulação mostra o plano local de Brand e MCP sem validar credenciais desses serviços. O catálogo remoto ainda requer autenticação para listar os perfis. Use --catalog para testar localmente. Em --demo-dir, Brand e MCP só são permitidos com --dry-run no setup.

A execução valida o plano, aplica Brand, conecta o MCP e instala os perfis selecionados, nessa ordem. Em caso de erro, para na etapa que falhou. Etapas anteriores podem permanecer aplicadas. O comando skills restore cobre apenas os perfis. Confira as alterações de Brand no controle de versão do projeto.

### Autenticação

O login por dispositivo usa a mesma GitHub App e o mesmo cofre do Brand. O token de usuário só acessa repositórios permitidos ao usuário e à instalação da App. Um colaborador externo com leitura pode usar a integração correspondente. O CLI não consulta a lista de membros da organização. Em CI, GH_TOKEN tem precedência e segue as permissões da credencial fornecida. auth status indica presença de credencial e não comprova leitura das releases.

Para conectar o Jera Control pela primeira vez, informe a URL de Integrações → MCP quando solicitada ou passe --mcp-url com --mcp. Use a URL terminada em /api/v2/mcp, sem credenciais. O CLI verifica o SHA-256 do conector Bun antes de executá-lo. Se a versão divergir, confira o painel e atualize o CLI. Digite a chave pessoal somente no prompt oculto do conector. Ele usa o cofre do sistema, verifica a conexão e sincroniza as quatro skills em ~/.codex/skills. Uma instalação já configurada reutiliza endereço e chave. Sem chave, o cadastro exige terminal mesmo com --yes.

O registro stdio jera_control é acrescentado ao config.toml em CODEX_HOME ou ~/.codex após a verificação. Uma entrada incompatível é preservada e interrompe a operação. Abra uma nova sessão do Codex e consulte jera_status. O conector confere as atualizações das skills nessa chamada. O logout do GitHub não revoga a chave do Jera Control.

## Destinos de instalação

O CLI usa diretamente detectAgents e getSupportedAgents de skills 1.11.0, a biblioteca do npx skills. A detecção considera sinais de configuração e diretórios, inclusive de ferramentas que podem já ter sido desinstaladas. O catálogo tem 78 agentes e o destino Universal. Eve e PromptScript só aceitam o escopo de projeto. Sem detecções compatíveis, o padrão é Universal.

O escopo padrão é global. Use --project para instalar nas pastas do projeto atual, --agent ou -a para escolher explicitamente e --root para forçar uma única pasta. --yes e --dry-run usam a seleção automática quando não há escolha explícita. Em automações, prefira declarar os agentes. --demo-dir redireciona as pastas para um diretório de teste. Não use --demo-dir para ações de conta ou de marca.

Cada destino distinto recebe uma cópia. Agentes com a mesma pasta enxergam as mesmas skills mesmo que apenas um esteja marcado. Um link de diretório para a pasta compartilhada .agents/skills também é agrupado. O cliente não cria links nem escreve por links de skills individuais. Os backups das pastas alteradas compartilham um ID. Em caso de erro o instalador tenta desfazer as escritas anteriores. Para desfazer manualmente o último lote, repita a seleção e o escopo em skills restore.

## Exemplos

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

O pacote público inclui apenas o executável, o README e os metadados npm.


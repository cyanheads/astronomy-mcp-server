# astronomy-mcp-server - Directory Structure

Generated on: 2026-12-27 16:14:31

```text
astronomy-mcp-server/
├── .claude-plugin/
│   └── plugin.json
├── .codex-plugin/
│   ├── mcp.json
│   └── plugin.json
├── .github/
│   ├── ISSUE_TEMPLATE/
│   │   ├── bug_report.yml
│   │   ├── config.yml
│   │   └── feature_request.yml
│   ├── workflows/
│   │   └── codeql.yml
│   ├── CODE_OF_CONDUCT.md
│   ├── CONTRIBUTING.md
│   ├── FUNDING.yml
│   └── SECURITY.md
├── .vscode/
│   ├── extensions.json
│   └── settings.json
├── changelog/
│   ├── 0.1.x/
│   ├── 0.2.x/
│   ├── 0.3.x/
│   ├── 0.4.x/
│   ├── 0.5.x/
│   ├── 0.6.x/
│   └── template.md
├── docs/
│   ├── design.md
│   └── idea.md
├── framework-skills/
│   ├── add-app-tool/
│   │   └── SKILL.md
│   ├── add-prompt/
│   │   └── SKILL.md
│   ├── add-resource/
│   │   └── SKILL.md
│   ├── add-service/
│   │   └── SKILL.md
│   ├── add-skill/
│   │   └── SKILL.md
│   ├── add-test/
│   │   └── SKILL.md
│   ├── add-tool/
│   │   └── SKILL.md
│   ├── api-auth/
│   │   └── SKILL.md
│   ├── api-canvas/
│   │   └── SKILL.md
│   ├── api-config/
│   │   └── SKILL.md
│   ├── api-context/
│   │   └── SKILL.md
│   ├── api-errors/
│   │   └── SKILL.md
│   ├── api-linter/
│   │   └── SKILL.md
│   ├── api-mirror/
│   │   └── SKILL.md
│   ├── api-services/
│   │   ├── references/
│   │   │   ├── graph.md
│   │   │   ├── llm.md
│   │   │   └── speech.md
│   │   └── SKILL.md
│   ├── api-telemetry/
│   │   └── SKILL.md
│   ├── api-testing/
│   │   └── SKILL.md
│   ├── api-utils/
│   │   ├── references/
│   │   │   ├── formatting.md
│   │   │   ├── parsing.md
│   │   │   └── security.md
│   │   └── SKILL.md
│   ├── api-workers/
│   │   └── SKILL.md
│   ├── code-simplifier/
│   │   └── SKILL.md
│   ├── design-mcp-server/
│   │   └── SKILL.md
│   ├── field-test/
│   │   └── SKILL.md
│   ├── git-wrapup/
│   │   └── SKILL.md
│   ├── maintenance/
│   │   └── SKILL.md
│   ├── orchestrations/
│   │   ├── workflows/
│   │   │   ├── field-test-fix.md
│   │   │   ├── fix-wrapup-release.md
│   │   │   ├── greenfield-build.md
│   │   │   └── maintenance-release.md
│   │   └── SKILL.md
│   ├── polish-docs-meta/
│   │   ├── references/
│   │   │   ├── agent-protocol.md
│   │   │   ├── package-meta.md
│   │   │   ├── readme.md
│   │   │   └── server-json.md
│   │   └── SKILL.md
│   ├── release-and-publish/
│   │   └── SKILL.md
│   ├── release-pr-review/
│   │   └── SKILL.md
│   ├── report-issue-framework/
│   │   └── SKILL.md
│   ├── report-issue-local/
│   │   └── SKILL.md
│   ├── security-pass/
│   │   └── SKILL.md
│   ├── setup/
│   │   └── SKILL.md
│   ├── techniques/
│   │   ├── references/
│   │   │   └── outline-on-overflow.md
│   │   └── SKILL.md
│   └── tool-defs-analysis/
│       └── SKILL.md
├── scripts/
│   ├── build-changelog.ts
│   ├── build.ts
│   ├── check-dependency-specifiers.ts
│   ├── check-docs-sync.ts
│   ├── check-framework-antipatterns.ts
│   ├── check-skill-versions.ts
│   ├── check-skills-sync.ts
│   ├── clean-mcpb.ts
│   ├── clean.ts
│   ├── devcheck.ts
│   ├── install-otel.ts
│   ├── lint-mcp.ts
│   ├── lint-packaging.ts
│   ├── list-skills.ts
│   ├── release-github.ts
│   └── tree.ts
├── skills/
│   └── astronomy-guide/
│       └── SKILL.md
├── src/
│   ├── config/
│   │   └── server-config.ts
│   ├── mcp-server/
│   │   ├── prompts/
│   │   │   └── definitions/
│   │   │       └── stargazing-plan.prompt.ts
│   │   ├── resources/
│   │   │   └── definitions/
│   │   │       └── body.resource.ts
│   │   └── tools/
│   │       ├── definitions/
│   │       │   ├── find-close-approaches.tool.ts
│   │       │   ├── find-events.tool.ts
│   │       │   ├── get-ephemeris.tool.ts
│   │       │   ├── get-moon-phase.tool.ts
│   │       │   ├── get-rise-set.tool.ts
│   │       │   ├── get-satellite-passes.tool.ts
│   │       │   ├── get-sky-position.tool.ts
│   │       │   └── list-visible.tool.ts
│   │       ├── format-numbers.ts
│   │       ├── observer-inputs.ts
│   │       └── position-target.ts
│   ├── services/
│   │   ├── ephemeris/
│   │   │   ├── body-data.ts
│   │   │   ├── ephemeris-service.ts
│   │   │   ├── iso-time.ts
│   │   │   ├── meteor-showers.ts
│   │   │   ├── moon-phase-name.ts
│   │   │   ├── observer-elevation.ts
│   │   │   ├── rise-set-horizon.ts
│   │   │   ├── star-catalog.ts
│   │   │   ├── target-observation.ts
│   │   │   └── types.ts
│   │   ├── horizons/
│   │   │   ├── designation-errors.ts
│   │   │   ├── horizons-service.ts
│   │   │   └── types.ts
│   │   ├── jpl/
│   │   │   ├── approach-time.ts
│   │   │   ├── close-approaches.ts
│   │   │   ├── designation.ts
│   │   │   └── jpl-client.ts
│   │   └── satellite/
│   │       ├── satellite-service.ts
│   │       └── types.ts
│   └── index.ts
├── tests/
│   ├── helpers/
│   │   ├── capture-thrown.ts
│   │   └── content-parity.ts
│   ├── prompts/
│   │   └── stargazing-plan.prompt.test.ts
│   ├── resources/
│   │   └── body.resource.test.ts
│   ├── scripts/
│   │   └── packaging-regexes.test.ts
│   ├── services/
│   │   ├── designation.test.ts
│   │   ├── ephemeris-service.test.ts
│   │   ├── jpl-client.test.ts
│   │   └── meteor-showers.test.ts
│   └── tools/
│       ├── close-approaches.test.ts
│       ├── core-tools-errors.test.ts
│       ├── core-tools.test.ts
│       ├── error-contract-coverage.test.ts
│       ├── extension-formatting.test.ts
│       ├── extension-tools.test.ts
│       ├── horizons-designations.test.ts
│       ├── horizons-rows.test.ts
│       ├── observer-inputs.test.ts
│       ├── position-geometry.test.ts
│       ├── quarter-and-event-data.test.ts
│       └── satellite-epoch.test.ts
├── .dockerignore
├── .env.example
├── .gitattributes
├── .gitignore
├── .mcpbignore
├── AGENTS.md
├── biome.json
├── bun.lock
├── bunfig.toml
├── CHANGELOG.md
├── CITATION.cff
├── CLAUDE.md
├── devcheck.config.json
├── Dockerfile
├── LICENSE
├── manifest.json
├── mcp.json
├── package.json
├── plugin.json
├── README.md
├── server.json
├── tsconfig.build.json
├── tsconfig.json
├── tsconfig.scripts.json
└── vitest.config.ts
```

_Note: This tree excludes files and directories matched by .gitignore and default patterns._

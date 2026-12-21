/**
 * @fileoverview Pins the entry-matching regexes that `scripts/clean-mcpb.ts` and
 *   `scripts/lint-packaging.ts` each declare their own copy of. The strip step and
 *   the check that verifies it must agree exactly: if the strip's pattern is
 *   narrowed, the check silently stops catching what the strip stopped removing,
 *   and a platform-locked or agent-doc-bloated bundle ships green. Both scripts are
 *   framework-synced copies, so this suite is the only check of the pair in this repo.
 * @module tests/scripts/packaging-regexes.test
 */

import { describe, expect, it } from 'vitest';
import {
  AGENT_DOC_ENTRY as CLEAN_AGENT_DOC_ENTRY,
  BUILD_ONLY_ENTRY as CLEAN_BUILD_ONLY_ENTRY,
  NATIVE_BINDING_ENTRY as CLEAN_NATIVE_BINDING_ENTRY,
  NODE_GYP_OUTPUT as CLEAN_NODE_GYP_OUTPUT,
  TEST_SUITE_ENTRY as CLEAN_TEST_SUITE_ENTRY,
  filterAgentDocEntries,
  filterNativeBindingEntries,
  filterTestSuiteEntries,
} from '../../scripts/clean-mcpb.js';

import * as lint from '../../scripts/lint-packaging.js';

describe('lint-packaging exports the members this suite reads', () => {
  it('has the regexes and the bundle check', () => {
    for (const regex of [
      lint.AGENT_DOC_ENTRY,
      lint.BUILD_ONLY_ENTRY,
      lint.NATIVE_BINDING_ENTRY,
      lint.NODE_GYP_OUTPUT,
      lint.TEST_SUITE_ENTRY,
    ]) {
      expect(regex).toBeInstanceOf(RegExp);
    }
    expect(lint.checkBundleEntries).toBeTypeOf('function');
  });
});

describe('bundle entry regexes stay in sync across the two scripts', () => {
  it.each([
    ['AGENT_DOC_ENTRY', lint.AGENT_DOC_ENTRY, CLEAN_AGENT_DOC_ENTRY],
    ['NATIVE_BINDING_ENTRY', lint.NATIVE_BINDING_ENTRY, CLEAN_NATIVE_BINDING_ENTRY],
    ['NODE_GYP_OUTPUT', lint.NODE_GYP_OUTPUT, CLEAN_NODE_GYP_OUTPUT],
    ['BUILD_ONLY_ENTRY', lint.BUILD_ONLY_ENTRY, CLEAN_BUILD_ONLY_ENTRY],
    ['TEST_SUITE_ENTRY', lint.TEST_SUITE_ENTRY, CLEAN_TEST_SUITE_ENTRY],
  ])('%s is identical in clean-mcpb and lint-packaging', (_name, linted, cleaned) => {
    expect(linted.source).toBe(cleaned.source);
    expect(linted.flags).toBe(cleaned.flags);
  });
});

describe('bundle entry classification', () => {
  const entries = [
    'dist/index.js',
    'node_modules/@cyanheads/mcp-ts-core/skills/add-tool/SKILL.md',
    'node_modules/some-pkg/.claude/settings.json',
    'node_modules/some-pkg/.agents/skills/x.md',
    'node_modules/some-pkg/SKILL.md',
    'node_modules/@duckdb/node-bindings-darwin-arm64/duckdb.node',
    'node_modules/@duckdb/node-api/lib/index.js',
    'src/skills-are-not-node-modules/SKILL.md',
  ];

  it('matches dependency-shipped agent docs and nothing else', () => {
    expect(filterAgentDocEntries(entries)).toEqual([
      'node_modules/@cyanheads/mcp-ts-core/skills/add-tool/SKILL.md',
      'node_modules/some-pkg/.claude/settings.json',
      'node_modules/some-pkg/.agents/skills/x.md',
      'node_modules/some-pkg/SKILL.md',
    ]);
  });

  it('matches platform-specific native bindings but not the pure-JS wrapper', () => {
    expect(filterNativeBindingEntries(entries)).toEqual([
      'node_modules/@duckdb/node-bindings-darwin-arm64/duckdb.node',
    ]);
  });

  it('strips dependency test suites while preserving nested runtime directories', () => {
    const suites = [
      'node_modules/foo/test/index.js',
      'node_modules/@scope/pkg/tests/example.json',
      'node_modules/foo/node_modules/bar/__tests__/case.js',
      'node_modules/foo/dist/index.test.mjs',
      'node_modules/foo/dist/index.spec.ts',
    ];
    const runtime = ['node_modules/foo/lib/tests/index.js', 'dist/foo.test.js'];
    expect(filterTestSuiteEntries([...suites, ...runtime])).toEqual(suites);
    expect(lint.checkBundleEntries(suites, 'test.mcpb')[0]).toContain('5 dependency test-suite');
    expect(lint.checkBundleEntries(runtime, 'test.mcpb')).toEqual([]);
  });

  it('reports both classes separately and passes a clean listing', () => {
    const errors = lint.checkBundleEntries(entries, 'test.mcpb');
    expect(errors).toHaveLength(2);
    expect(errors[0]).toContain('agent-doc entries');
    expect(errors[1]).toContain('native binding entries');
    expect(lint.checkBundleEntries(['dist/index.js'], 'test.mcpb')).toEqual([]);
  });
});

describe('agent-doc trees match at a package root only (cyanheads/mcp-ts-core#794)', () => {
  /** SDK runtime modules the server imports at startup; stripping them fails the bundle. */
  const runtime = [
    'node_modules/@modelcontextprotocol/server/dist/ext/skills/index.mjs',
    'node_modules/@modelcontextprotocol/core/dist/ext/skills/index.mjs',
    'node_modules/@cyanheads/mcp-ts-core/node_modules/@modelcontextprotocol/server/dist/ext/skills/index.mjs',
    'node_modules/some-pkg/lib/skills/loader.js',
    'node_modules/some-pkg/dist/.claude/hooks.js',
  ];

  /** Agent docs at a dependency's package root, scoped or not, at any nesting depth. */
  const agentDocs = [
    'node_modules/some-pkg/skills/guide/reference.md',
    'node_modules/some-pkg/framework-skills/add-tool/references/x.md',
    'node_modules/@scope/pkg/skills/guide/notes.txt',
    'node_modules/@cyanheads/mcp-ts-core/framework-skills/add-tool/SKILL.md',
    'node_modules/a/node_modules/@scope/b/.claude/settings.json',
    'node_modules/a/node_modules/b/.agents/x.md',
    'node_modules/a/node_modules/b/skills/y.md',
  ];

  it('keeps nested runtime skills/ modules in both scripts', () => {
    expect(filterAgentDocEntries(runtime)).toEqual([]);
    expect(runtime.filter((entry) => lint.AGENT_DOC_ENTRY.test(entry))).toEqual([]);
    expect(lint.checkBundleEntries(runtime, 'test.mcpb')).toEqual([]);
  });

  it('still strips package-root skills/, framework-skills/, .claude/, and .agents/', () => {
    expect(filterAgentDocEntries(agentDocs)).toEqual(agentDocs);
    expect(agentDocs.filter((entry) => lint.AGENT_DOC_ENTRY.test(entry))).toEqual(agentDocs);
  });
});

describe('agent-doc files match at a package root only (cyanheads/mcp-ts-core#820)', () => {
  /** A dependency's root `AGENTS.md` / `CLAUDE.md`, scoped or not, at any nesting depth. */
  const rootDocs = [
    'node_modules/some-pkg/AGENTS.md',
    'node_modules/@cyanheads/mcp-ts-core/CLAUDE.md',
    'node_modules/a/node_modules/@scope/b/AGENTS.md',
  ];

  /** The same names deeper in a package are package content, not agent docs. */
  const nested = ['node_modules/some-pkg/docs/CLAUDE.md', 'node_modules/@scope/pkg/lib/AGENTS.md'];

  it('strips a package-root AGENTS.md or CLAUDE.md in both scripts', () => {
    expect(filterAgentDocEntries(rootDocs)).toEqual(rootDocs);
    expect(rootDocs.filter((entry) => lint.AGENT_DOC_ENTRY.test(entry))).toEqual(rootDocs);
    expect(lint.checkBundleEntries(rootDocs, 'test.mcpb')[0]).toContain('agent-doc entries');
  });

  it('keeps an AGENTS.md or CLAUDE.md below a package root', () => {
    expect(filterAgentDocEntries(nested)).toEqual([]);
    expect(nested.filter((entry) => lint.AGENT_DOC_ENTRY.test(entry))).toEqual([]);
  });

  it('classes the framework CLAUDE.md as an agent doc, not a build-only file', () => {
    const entry = 'node_modules/@cyanheads/mcp-ts-core/CLAUDE.md';
    expect(CLEAN_BUILD_ONLY_ENTRY.test(entry)).toBe(false);
    expect(lint.BUILD_ONLY_ENTRY.test(entry)).toBe(false);
  });
});

/**
 * The campaign bot lives in tests/fixtures/ because the engine test runner
 * (scripts/test-wave0.mjs) only transpiles src/ and tests/fixtures/ alongside the
 * suites. This path re-exports it for scripts and tools.
 */
export * from '../fixtures/campaign-bot';

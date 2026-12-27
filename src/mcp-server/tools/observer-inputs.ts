/**
 * @fileoverview Shared observer input descriptions and errors for the local sky model.
 * @module mcp-server/tools/observer-inputs
 */
import { z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';

/** The default is deployment-specific and applies equally to empty form values. */
export const timezoneInput = z
  .string()
  .optional()
  .describe(
    'IANA timezone for local timestamps, e.g. "America/Los_Angeles". Empty or omitted uses ASTRONOMY_DEFAULT_TIMEZONE, or UTC-only output if unset.',
  );

/** Horizons has its own altitude bounds and rise/set checks the reference terrain. */
export const invalidElevation = {
  reason: 'invalid_elevation',
  code: JsonRpcErrorCode.InvalidParams,
  when: 'The calculation uses an observer whose elevation is outside −500 to 100,000 meters.',
  recovery: 'Pass elevation in meters from -500 through 100000, or omit it for sea level.',
} as const;

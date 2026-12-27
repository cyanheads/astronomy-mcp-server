/**
 * @fileoverview tests/tools/satellite-epoch.test.ts — epoch identity across GP lookups and pass windows.
 */
import { runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getSatellitePassesTool } from '@/mcp-server/tools/definitions/get-satellite-passes.tool.js';
import { initEphemerisService } from '@/services/ephemeris/ephemeris-service.js';
import { initSatelliteService } from '@/services/satellite/satellite-service.js';

// CelesTrak GP, ISS, 2026-12-26. The final three digits are lost in a Date round trip.
const iss = {
  OBJECT_NAME: 'ISS (ZARYA)',
  OBJECT_ID: '1998-067A',
  EPOCH: '2026-12-26T16:04:20.616384',
  MEAN_MOTION: 15.50007816,
  ECCENTRICITY: 0.0006566,
  INCLINATION: 51.6322,
  RA_OF_ASC_NODE: 67.3895,
  ARG_OF_PERICENTER: 170.3643,
  MEAN_ANOMALY: 189.7473,
  NORAD_CAT_ID: 25544,
  ELEMENT_SET_NO: 999,
  BSTAR: 0.00010664,
  MEAN_MOTION_DOT: 5.637e-5,
  MEAN_MOTION_DDOT: 0,
};

const window = { start: '2026-12-27', days: 1, latitude: 47.6, longitude: -122.3 };
const epoch = '2026-12-26T16:04:20.616384Z';

describe('satellite element epoch', () => {
  beforeEach(() => {
    initEphemerisService();
    initSatelliteService('https://example.test/gp', 5000, 7200000);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps the visible pass and the empty polar search on the same cached elements', async () => {
    const fetchGp = vi.fn(async () => Response.json([iss]));
    vi.stubGlobal('fetch', fetchGp);
    const seattle = await runToolContract(getSatellitePassesTool, {
      ...window,
      norad_id: 25544,
      timezone: 'America/Los_Angeles',
    });
    const polar = await runToolContract(getSatellitePassesTool, {
      ...window,
      name: 'ISS',
      latitude: 90,
    });
    expect(seattle.structuredContent).toMatchObject({
      passes: expect.arrayContaining([
        expect.objectContaining({ rise_utc: '2026-12-27T12:30:46.000Z' }),
      ]),
    });
    expect(polar.structuredContent).toMatchObject({ passes: [], resolved_from_name: 'ISS' });
    expect(fetchGp).toHaveBeenCalledTimes(1);
    for (const result of [seattle, polar]) {
      expect(result.structuredContent).toHaveProperty('element_set_epoch_utc', epoch);
      expect(result.content[0]).toMatchObject({
        text: expect.stringMatching(/^## [^\n]*epoch 2026-12-26T16:04:20\.616384Z\n/),
      });
    }
  });

  it('uses the exact name match and keeps a single UTC suffix on capped pages', async () => {
    vi.stubGlobal('fetch', async () =>
      Response.json([
        {
          ...iss,
          OBJECT_NAME: 'ISS (ZARYA) DEB',
          NORAD_CAT_ID: 99999,
          EPOCH: '2026-12-26T12:00:00',
        },
        { ...iss, EPOCH: epoch },
      ]),
    );
    const result = await runToolContract(getSatellitePassesTool, {
      ...window,
      name: 'ISS (ZARYA)',
      days: 11,
      latitude: 90,
    });
    expect(result.structuredContent).toMatchObject({
      norad_id: 25544,
      element_set_epoch_utc: epoch,
      notice: expect.stringContaining('2027-01-06T00:00:30.000Z'),
    });
    expect(result.content[0]).toMatchObject({ text: expect.stringContaining(epoch) });
  });

  it('rejects an invalid GP epoch before it can become a pass result', async () => {
    vi.stubGlobal('fetch', async () => Response.json([{ ...iss, EPOCH: '2026-02-30T10:00:00' }]));
    const result = await runToolContract(getSatellitePassesTool, { ...window, norad_id: 25544 });
    expect(result.structuredContent).toMatchObject({
      error: { data: { reason: 'malformed_element_set' } },
    });
    expect(result.content[0]).toMatchObject({ text: expect.stringContaining('EPOCH') });
  });
});

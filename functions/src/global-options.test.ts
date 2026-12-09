import './global-options.ts';
import { onRequest } from 'firebase-functions/v2/https';
import { describe, expect, it } from 'vitest';
import { DEFAULT_MAX_INSTANCES, FUNCTIONS_REGION } from './config.ts';
import * as entry from './index.ts';

type Endpoint = { region?: string[]; maxInstances?: number } & Record<string, unknown>;
const endpointOf = (fn: unknown): Endpoint | undefined =>
  (fn as { __endpoint?: Endpoint } | undefined)?.__endpoint;

describe('global options', () => {
  it('gives a function defined after global-options.ts the configured region and maxInstances', () => {
    const probe = onRequest((_req, res) => {
      res.end();
    });
    expect(endpointOf(probe)).toMatchObject({
      region: [FUNCTIONS_REGION],
      maxInstances: DEFAULT_MAX_INSTANCES,
    });
  });

  it('has every exported function in the configured region with maxInstances', () => {
    const misplaced = Object.entries(entry)
      .filter(([, fn]) => {
        const endpoint = endpointOf(fn);
        return (
          endpoint !== undefined &&
          (endpoint.region?.join() !== FUNCTIONS_REGION || endpoint.maxInstances === undefined)
        );
      })
      .map(([name]) => name);
    expect(misplaced).toEqual([]);
  });

  it('gives pickShift its own instance size and concurrency', () => {
    expect(endpointOf(entry.pickShift)).toMatchObject({
      region: [FUNCTIONS_REGION],
      maxInstances: DEFAULT_MAX_INSTANCES,
      concurrency: 40,
      availableMemoryMb: 512,
      cpu: 1,
    });
  });

  it('gives runAutoAssign one solve per 2 GiB instance and a timeout past the default 60 s', () => {
    expect(endpointOf(entry.runAutoAssign)).toMatchObject({
      region: [FUNCTIONS_REGION],
      maxInstances: 2,
      concurrency: 1,
      availableMemoryMb: 2048,
      timeoutSeconds: 150,
    });
    expect(endpointOf(entry.publishAutoDraft)).toMatchObject({ timeoutSeconds: 150 });
  });
});

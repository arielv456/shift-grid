import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EXAMPLE, deployProblem } from './deployment-config.mjs';

const example = JSON.parse(readFileSync(EXAMPLE, 'utf8'));

describe('deployment config', () => {
  it('refuses to deploy the committed emulator example', () => {
    expect(deployProblem(example, example)).toMatch(/emulator example/);
  });

  it('refuses any demo- project', () => {
    expect(deployProblem({ ...example, projectId: 'demo-other' }, example)).not.toBeNull();
  });

  it('accepts a real project', () => {
    expect(deployProblem({ ...example, projectId: 'some-project-1234' }, example)).toBeNull();
  });
});

import { describe, expect, it, vi } from 'vitest';
import { keepAppUpdated, type UpdateEnvironment } from './sw-update.ts';

function fakeEnvironment(hasController: boolean) {
  const controllerListeners: (() => void)[] = [];
  const foregroundListeners: (() => void)[] = [];
  const update = vi.fn(() => Promise.resolve());
  const reload = vi.fn();
  const env: UpdateEnvironment = {
    hasController,
    onControllerChange: (listener) => controllerListeners.push(listener),
    onForeground: (listener) => foregroundListeners.push(listener),
    register: () => Promise.resolve({ update }),
    reload,
  };
  const changeController = () => {
    controllerListeners.forEach((listener) => {
      listener();
    });
  };
  const comeToForeground = () => {
    foregroundListeners.forEach((listener) => {
      listener();
    });
  };
  return { env, update, reload, changeController, comeToForeground };
}

describe('keepAppUpdated', () => {
  it('reloads once when a new worker takes over a page that already had one', async () => {
    const fake = fakeEnvironment(true);
    await keepAppUpdated(fake.env);
    fake.changeController();
    fake.changeController();
    expect(fake.reload).toHaveBeenCalledTimes(1);
  });

  it('does not reload when the first worker claims a first visit', async () => {
    const fake = fakeEnvironment(false);
    await keepAppUpdated(fake.env);
    fake.changeController();
    expect(fake.reload).not.toHaveBeenCalled();
  });

  it('reloads for a later version on a page that started without a worker', async () => {
    const fake = fakeEnvironment(false);
    await keepAppUpdated(fake.env);
    fake.changeController();
    fake.changeController();
    expect(fake.reload).toHaveBeenCalledTimes(1);
  });

  it('looks for a new version each time the app comes back to the foreground', async () => {
    const fake = fakeEnvironment(true);
    await keepAppUpdated(fake.env);
    fake.comeToForeground();
    fake.comeToForeground();
    expect(fake.update).toHaveBeenCalledTimes(2);
  });

  it('keeps working when the update check fails offline', async () => {
    const fake = fakeEnvironment(true);
    fake.update.mockImplementation(() => Promise.reject(new Error('offline')));
    await keepAppUpdated(fake.env);
    fake.comeToForeground();
    await Promise.resolve();
    expect(fake.update).toHaveBeenCalledTimes(1);
  });
});

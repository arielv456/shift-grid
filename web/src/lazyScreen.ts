// First load: screens most people never open (admin, super-admin, spike pages) are split into their own
// chunks and loaded when their route is first visited, so a member's first load carries less script.
import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

/** A named export of a module as a lazily loaded component (`React.lazy` wants a default export). */
export function lazyScreen<Props extends object, Name extends string>(
  load: () => Promise<Record<Name, ComponentType<Props>>>,
  name: Name,
): LazyExoticComponent<ComponentType<Props>> {
  return lazy(() => load().then((module) => ({ default: module[name] })));
}

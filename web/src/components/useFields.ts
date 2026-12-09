// A form's fields kept in one state: `field(key)` gives a control its value and its change handler.
import { useState } from 'react';

export type Bind<T> = <K extends keyof T>(
  key: K,
) => { value: T[K]; onChange: (value: T[K]) => void };

export function useFields<T extends object>(initial: () => T): { fields: T; field: Bind<T> } {
  const [fields, setFields] = useState(initial);
  const field: Bind<T> = (key) => ({
    value: fields[key],
    onChange: (value): void => {
      setFields((previous) => ({ ...previous, [key]: value }));
    },
  });
  return { fields, field };
}

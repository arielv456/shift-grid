// An open/closed state with its two handlers, for the sheets and confirmations most screens have.
import { useState } from 'react';

export type Opening = { isOpen: boolean; open: () => void; close: () => void };

export function useOpen(isOpenAtFirst = false): Opening {
  const [isOpen, setIsOpen] = useState(isOpenAtFirst);
  return {
    isOpen,
    open: () => {
      setIsOpen(true);
    },
    close: () => {
      setIsOpen(false);
    },
  };
}

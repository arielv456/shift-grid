// A full-width option in a sheet (design: the M07 "what is left" list): an icon and what it does.
import type { LucideIcon } from 'lucide-react';
import { SIZE } from '../theme/tokens.ts';
import { Button } from './Button.tsx';

type OptionButtonProps = { icon: LucideIcon; label: string; onClick: () => void };

export function OptionButton({ icon: Icon, label, onClick }: OptionButtonProps): React.JSX.Element {
  return (
    <Button variant="option" fullWidth onClick={onClick}>
      <Icon size={SIZE.icon} aria-hidden="true" />
      {label}
    </Button>
  );
}

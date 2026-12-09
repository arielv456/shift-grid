// Nothing fails silently: a screen whose code could not be downloaded (a lazy chunk) shows the
// shared error state with a retry that reloads the page, instead of React removing the whole tree.
import { Component, type ReactNode } from 'react';
import { LoadError } from './States.tsx';

type Props = { children: ReactNode };
type State = { hasFailed: boolean };

export class ChunkBoundary extends Component<Props, State> {
  override state: State = { hasFailed: false };

  static getDerivedStateFromError(): State {
    return { hasFailed: true };
  }

  override render(): ReactNode {
    if (!this.state.hasFailed) return this.props.children;
    return (
      <LoadError
        onRetry={() => {
          window.location.reload();
        }}
      />
    );
  }
}

import type { ReactNode } from 'react';
import { usePresence } from './motion';

/** Content that opens inside the element it belongs to, and closes back into it. */
export function Expand({
  open,
  id,
  children,
}: {
  open: boolean;
  id?: string;
  children: ReactNode;
}) {
  const { present, closing } = usePresence(open);
  if (!present) return null;
  return (
    <div id={id} className="pp-expand" data-closing={closing} inert={closing}>
      <div>{children}</div>
    </div>
  );
}

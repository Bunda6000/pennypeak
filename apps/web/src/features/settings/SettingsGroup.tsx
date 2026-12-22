import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { Expand } from '../../motion/Expand';
import { Swap } from '../../motion/Swap';

const line = (path: string) => (
  <svg
    width="22"
    height="22"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
  >
    <path d={path} />
  </svg>
);

interface SettingsGroupProps {
  id: string;
  title: string;
  /** What is inside, or how it is set now. */
  hint: string;
  children: ReactNode;
}

/** One subject of the settings, closed until it is wanted. A link to `#id` opens it. */
export function SettingsGroup({ id, title, hint, children }: SettingsGroupProps) {
  const { hash } = useLocation();
  const asked = hash === `#${id}`;
  const [open, setOpen] = useState(asked);
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    if (asked) box.current?.scrollIntoView?.();
  }, [asked]);
  return (
    <section
      ref={box}
      id={id}
      className="mt-3 scroll-mt-16 rounded-2xl border border-gray-200 bg-white shadow-sm"
    >
      <h2>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="flex min-h-16 w-full items-center gap-3 px-4 text-left"
        >
          <span className="mr-auto min-w-0">
            <span className="block text-base font-semibold text-gray-900">{title}</span>
            <span className="block font-sans text-sm font-normal text-gray-600">{hint}</span>
          </span>
          <Swap on={open} from={line('M6 9l6 6 6-6')} to={line('M6 15l6-6 6 6')} />
        </button>
      </h2>
      <Expand open={open}>
        <div className="px-4 pb-5">{children}</div>
      </Expand>
    </section>
  );
}

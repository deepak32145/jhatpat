import { useEffect, useRef, type ReactNode } from 'react';

interface Props {
  title: string;
  onClose(): void;
  children: ReactNode;
  side?: boolean;
}

/** The native element supplies the focus trap, the Escape key and the inert background. Mount it to open it. */
export function Dialog({ title, onClose, children, side = false }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === ref.current && onClose()}
      className={
        side
          ? 'mr-0 h-dvh max-h-none w-full max-w-md bg-ground'
          : 'max-h-[92dvh] w-[calc(100%-2rem)] max-w-lg rounded-2xl bg-white'
      }
    >
      <div className="flex h-full flex-col">
        <header className="flex items-center justify-between gap-4 border-b border-line bg-white px-5 py-3">
          <h2 className="text-lg font-bold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 size-11 text-2xl text-muted">
            ×
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

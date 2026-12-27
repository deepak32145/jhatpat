import { messageOf } from '../lib/api.ts';

export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="rounded-xl bg-alert-tint px-3 py-2 text-sm text-alert">
      {messageOf(error)}
    </p>
  );
}

export function LoadFailed({ error, retry }: { error: unknown; retry(): void }) {
  return (
    <div className="panel mx-auto my-10 max-w-md space-y-4 text-center">
      <p role="alert">{messageOf(error)}</p>
      <button type="button" className="btn" onClick={retry}>
        Try again
      </button>
    </div>
  );
}

export function Loading() {
  return (
    <p role="status" className="py-16 text-center text-muted">
      Loading…
    </p>
  );
}

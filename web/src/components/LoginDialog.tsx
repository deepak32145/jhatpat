import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from '../lib/api.ts';
import { useAuth } from '../lib/auth.ts';
import type { User } from '../lib/types.ts';
import { Dialog } from './Dialog.tsx';
import { ErrorText } from './Feedback.tsx';

export function LoginDialog() {
  const { signedIn, askToSignIn } = useAuth.getState();
  const [digits, setDigits] = useState('');
  const [code, setCode] = useState('');
  const [wait, setWait] = useState(0);
  const phone = `+91${digits}`;

  const request = useMutation({
    mutationFn: () => api<{ resendInSeconds: number }>('/identity/auth/otp', { method: 'POST', body: { phone } }),
    onSuccess: (r) => {
      setCode('');
      setWait(r.resendInSeconds);
    },
  });
  const verify = useMutation({
    mutationFn: () =>
      api<{ accessToken: string; user: User }>('/identity/auth/verify', { method: 'POST', body: { phone, code } }),
    onSuccess: (r) => signedIn(r.accessToken, r.user),
  });
  const sent = request.data !== undefined;

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  return (
    <Dialog title={sent ? 'Enter the code' : 'Sign in'} onClose={() => askToSignIn(false)}>
      {!sent ? (
        <form
          className="space-y-4 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            request.mutate();
          }}
        >
          <label className="block space-y-1">
            <span className="font-medium">Mobile number</span>
            <span className="flex items-center gap-2">
              <span className="text-muted">+91</span>
              <input
                autoFocus
                className="field text-lg tracking-wide"
                inputMode="numeric"
                autoComplete="tel-national"
                pattern="[6-9][0-9]{9}"
                title="A 10-digit Indian mobile number"
                required
                value={digits}
                onChange={(e) => setDigits(e.target.value.replace(/\D/g, '').slice(0, 10))}
              />
            </span>
          </label>
          <ErrorText error={request.error} />
          <button className="btn w-full" disabled={request.isPending}>
            {request.isPending ? 'Sending…' : 'Send code'}
          </button>
        </form>
      ) : (
        <form
          className="space-y-4 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            verify.mutate();
          }}
        >
          <label className="block space-y-1">
            <span className="font-medium">6-digit code sent to {phone}</span>
            <input
              autoFocus
              className="field text-center text-2xl tracking-[0.4em]"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              title="The 6 digits from the message"
              required
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            />
          </label>
          <ErrorText error={verify.error ?? request.error} />
          <button className="btn w-full" disabled={verify.isPending}>
            {verify.isPending ? 'Checking…' : 'Sign in'}
          </button>
          <div className="flex justify-between text-sm font-semibold text-beet">
            <button type="button" className="min-h-11" onClick={() => request.reset()}>
              Change number
            </button>
            <button
              type="button"
              className="min-h-11 disabled:text-muted"
              disabled={wait > 0 || request.isPending}
              onClick={() => request.mutate()}
            >
              {wait > 0 ? `Resend in ${wait}s` : 'Resend code'}
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

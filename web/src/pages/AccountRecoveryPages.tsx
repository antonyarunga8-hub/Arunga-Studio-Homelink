import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link } from 'react-router-dom';
import { z } from 'zod';
import { passwordResetRequestSchema, passwordSchema } from '@homelink/contracts';
import { api, ApiRequestError } from '../lib/api';
import { Button, Input } from '../components/ui';
import { Shell } from './AuthPage';

/** Reads `#token=…` from the URL fragment (never sent to servers or logs) and clears it. */
export function useFragmentToken(): string | null {
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('token'));
  useEffect(() => {
    if (window.location.hash) history.replaceState(null, '', window.location.pathname + window.location.search);
  }, []);
  return token;
}

const back = (
  <Link className="text-sm font-medium text-accent underline-offset-4 hover:underline" to="/login">
    Back to sign in
  </Link>
);

export function ForgotPasswordPage() {
  const [result, setResult] = useState<'sent' | 'unavailable' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<{ email: string }>({ resolver: zodResolver(passwordResetRequestSchema) });
  return (
    <Shell title="Reset your password" subtitle="We'll email you a link to choose a new password.">
      {result === 'sent' ? (
        <div className="grid gap-4" role="status">
          <p>If an account exists for that address, a reset link is on its way. It expires in 30 minutes.</p>
          {back}
        </div>
      ) : result === 'unavailable' ? (
        <div className="grid gap-4" role="status">
          <p>
            Email delivery is not set up on this Home Link server yet, so no reset link could be sent. Contact ArungaStudio support to
            recover your account.
          </p>
          {back}
        </div>
      ) : (
        <form
          noValidate
          className="grid gap-4"
          onSubmit={handleSubmit(async (v) => {
            setError(null);
            try {
              const r = await api<{ emailDelivery: string }>('/api/v1/auth/password/reset/request', { method: 'POST', json: v });
              setResult(r.emailDelivery === 'unavailable' ? 'unavailable' : 'sent');
            } catch (e) {
              setError(e instanceof ApiRequestError ? e.message : 'Something went wrong. Please try again.');
            }
          })}
        >
          <Input label="Email" type="email" autoComplete="email" {...register('email')} error={formState.errors.email?.message} />
          {error && <p role="alert" className="text-sm text-bad">{error}</p>}
          <Button type="submit" busy={formState.isSubmitting}>
            Send reset link
          </Button>
          {back}
        </form>
      )}
    </Shell>
  );
}

const resetForm = z
  .object({ newPassword: passwordSchema, confirm: z.string() })
  .refine((v) => v.newPassword === v.confirm, { path: ['confirm'], message: 'Passwords do not match' });

export function ResetPasswordPage() {
  const token = useFragmentToken();
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<z.infer<typeof resetForm>>({ resolver: zodResolver(resetForm) });
  if (!token) {
    return (
      <Shell title="Link not valid" subtitle="This password reset link is incomplete.">
        <p className="mb-4">Open the link from your email again, or request a new one.</p>
        <Link className="font-medium text-accent underline-offset-4 hover:underline" to="/forgot-password">
          Request a new link
        </Link>
      </Shell>
    );
  }
  return (
    <Shell title="Choose a new password" subtitle="This signs you out on every device.">
      {done ? (
        <div className="grid gap-4" role="status">
          <p>Your password has been changed. Sign in with your new password.</p>
          {back}
        </div>
      ) : (
        <form
          noValidate
          className="grid gap-4"
          onSubmit={handleSubmit(async (v) => {
            setError(null);
            try {
              await api('/api/v1/auth/password/reset/confirm', { method: 'POST', json: { token, newPassword: v.newPassword } });
              setDone(true);
            } catch (e) {
              setError(e instanceof ApiRequestError ? e.message : 'Something went wrong. Please try again.');
            }
          })}
        >
          <Input label="New password" type="password" autoComplete="new-password" hint="At least 12 characters." {...register('newPassword')} error={formState.errors.newPassword?.message} />
          <Input label="Confirm new password" type="password" autoComplete="new-password" {...register('confirm')} error={formState.errors.confirm?.message} />
          {error && <p role="alert" className="text-sm text-bad">{error}</p>}
          <Button type="submit" busy={formState.isSubmitting}>
            Set new password
          </Button>
        </form>
      )}
    </Shell>
  );
}

export function VerifyEmailPage() {
  const token = useFragmentToken();
  const [state, setState] = useState<'working' | 'done' | 'failed'>(token ? 'working' : 'failed');
  const [message, setMessage] = useState('This verification link is incomplete.');
  useEffect(() => {
    if (!token) return;
    api('/api/v1/auth/email/verify/confirm', { method: 'POST', json: { token } })
      .then(() => setState('done'))
      .catch((e: unknown) => {
        setMessage(e instanceof ApiRequestError ? e.message : 'Verification failed.');
        setState('failed');
      });
  }, [token]);
  return (
    <Shell title="Email verification" subtitle="Confirming your email address.">
      <div role="status" aria-live="polite" className="grid gap-4">
        {state === 'working' && <p>Verifying…</p>}
        {state === 'done' && <p>Your email address is verified.</p>}
        {state === 'failed' && <p className="text-bad">{message} You can request a new link from your account settings.</p>}
        <Link className="text-sm font-medium text-accent underline-offset-4 hover:underline" to="/">
          Continue to Home Link
        </Link>
      </div>
    </Shell>
  );
}

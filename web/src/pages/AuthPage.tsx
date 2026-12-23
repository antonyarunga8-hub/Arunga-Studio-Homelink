import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate } from 'react-router-dom';
import { loginSchema, registerSchema, type LoginInput, type RegisterInput } from '@homelink/contracts';
import { useAuth } from '../lib/auth';
import { ApiRequestError } from '../lib/api';
import { Wordmark } from '../components/Logo';
import { Button, Glass, Input } from '../components/ui';

function Shell({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto grid min-h-dvh max-w-6xl items-center gap-10 px-4 py-10 md:grid-cols-[1.1fr_1fr] md:px-8">
      <section className="hidden md:block">
        <Wordmark />
        <h1 className="mt-10 max-w-md text-4xl font-semibold leading-[1.1] tracking-tight">
          Your home network.
          <span className="block text-accent">Connected, understood and under your control.</span>
        </h1>
        <ul className="mt-8 grid max-w-md gap-3 text-muted">
          <li>• Live gateway health and internet quality, measured — never guessed.</li>
          <li>• Every device on your network, with privacy-aware identifiers.</li>
          <li>• Household roles, so everyone sees only what they should.</li>
        </ul>
      </section>
      <Glass className="mx-auto w-full max-w-md p-6 md:p-8">
        <div className="mb-6 md:hidden">
          <Wordmark />
        </div>
        <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
        <p className="mt-1 text-muted">{subtitle}</p>
        <div className="mt-6">{children}</div>
      </Glass>
    </div>
  );
}

function errorText(err: unknown) {
  if (err instanceof ApiRequestError) return err.message;
  return 'Something went wrong. Please try again.';
}

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [formError, setFormError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<LoginInput>({ resolver: zodResolver(loginSchema) });
  return (
    <Shell title="Sign in" subtitle="Welcome back to Home Link.">
      <form
        noValidate
        className="grid gap-4"
        onSubmit={handleSubmit(async (v) => {
          setFormError(null);
          try {
            await login(v);
            navigate('/');
          } catch (e) {
            setFormError(errorText(e));
          }
        })}
      >
        <Input label="Email" type="email" autoComplete="email" {...register('email')} error={formState.errors.email?.message} />
        <Input label="Password" type="password" autoComplete="current-password" {...register('password')} error={formState.errors.password?.message} />
        {formError && (
          <p role="alert" className="text-sm text-bad">
            {formError}
          </p>
        )}
        <Button type="submit" busy={formState.isSubmitting}>
          Sign in
        </Button>
        <p className="text-sm text-muted">
          New to Home Link?{' '}
          <Link className="font-medium text-accent underline-offset-4 hover:underline" to="/register">
            Create an account
          </Link>
        </p>
      </form>
    </Shell>
  );
}

export function RegisterPage() {
  const { register: signUp } = useAuth();
  const navigate = useNavigate();
  const [formError, setFormError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<RegisterInput>({ resolver: zodResolver(registerSchema) });
  return (
    <Shell title="Create your account" subtitle="Set up Home Link for your household.">
      <form
        noValidate
        className="grid gap-4"
        onSubmit={handleSubmit(async (v) => {
          setFormError(null);
          try {
            await signUp(v);
            navigate('/');
          } catch (e) {
            setFormError(errorText(e));
          }
        })}
      >
        <Input label="Your name" autoComplete="name" {...register('displayName')} error={formState.errors.displayName?.message} />
        <Input label="Email" type="email" autoComplete="email" {...register('email')} error={formState.errors.email?.message} />
        <Input
          label="Password"
          type="password"
          autoComplete="new-password"
          hint="At least 12 characters. A short phrase is easiest to remember."
          {...register('password')}
          error={formState.errors.password?.message}
        />
        {formError && (
          <p role="alert" className="text-sm text-bad">
            {formError}
          </p>
        )}
        <Button type="submit" busy={formState.isSubmitting}>
          Create account
        </Button>
        <p className="text-sm text-muted">
          Already have an account?{' '}
          <Link className="font-medium text-accent underline-offset-4 hover:underline" to="/login">
            Sign in
          </Link>
        </p>
      </form>
    </Shell>
  );
}

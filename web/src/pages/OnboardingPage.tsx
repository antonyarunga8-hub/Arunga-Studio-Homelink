import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Wordmark } from '../components/Logo';
import { Button, ErrorState, Glass, Input, LoadingState } from '../components/ui';
import { useAuth } from '../lib/auth';
import { useCreateHousehold, useHouseholds } from '../lib/queries';

const schema = z.object({ name: z.string().trim().min(1, 'Give your household a name').max(80) });

/** Sends the user to their first household, or asks them to create one. */
export function HomeRedirect() {
  const households = useHouseholds();
  if (households.isPending) return <div className="mx-auto max-w-3xl p-6"><LoadingState /></div>;
  if (households.isError) return <div className="mx-auto max-w-3xl p-6"><ErrorState error={households.error} onRetry={() => void households.refetch()} /></div>;
  const first = households.data[0];
  return first ? <Navigate to={`/h/${first.id}`} replace /> : <Navigate to="/onboarding" replace />;
}

export function OnboardingPage() {
  const create = useCreateHousehold();
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { register, handleSubmit, formState } = useForm<{ name: string }>({ resolver: zodResolver(schema) });
  return (
    <div className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-6 px-4 py-10">
      <Wordmark />
      <Glass className="p-6 md:p-8">
        <p className="eyebrow">Step 1 of 2</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">Name your household</h1>
        <p className="mt-2 text-muted">
          A household holds your gateways, devices and the people who can see them. You will be its owner.
        </p>
        <form
          className="mt-6 grid gap-4"
          noValidate
          onSubmit={handleSubmit(async (v) => {
            const h = await create.mutateAsync({ name: v.name, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Nairobi' });
            navigate(`/h/${h.id}/gateways?pair=1`);
          })}
        >
          <Input label="Household name" placeholder="e.g. Kilimani home" {...register('name')} error={formState.errors.name?.message} />
          {create.isError && (
            <p role="alert" className="text-sm text-bad">
              {create.error.message}
            </p>
          )}
          <Button type="submit" busy={create.isPending}>
            Continue to gateway pairing
          </Button>
        </form>
        <p className="mt-5 border-t border-line/10 pt-4 text-sm text-muted">
          Joining someone else's household? Open the invitation link they sent you instead.
        </p>
      </Glass>
      <nav aria-label="Account" className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted">
        <Link to="/account" className="hover:text-ink">
          Account & security
        </Link>
        {user && user.platformRole !== 'none' && (
          <Link to="/admin" className="hover:text-ink">
            Platform admin
          </Link>
        )}
        <button className="hover:text-ink" onClick={() => void logout()}>
          Sign out
        </button>
      </nav>
    </div>
  );
}

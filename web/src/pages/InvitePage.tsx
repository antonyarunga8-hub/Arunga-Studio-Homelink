import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { ROLE_LABELS, type InvitationPreviewDto } from '@homelink/contracts';
import { ApiRequestError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { relativeTime } from '../lib/format';
import { acceptInvitation, previewInvitation } from '../lib/queries';
import { Button, ButtonLink } from '../components/ui';
import { Shell } from './AuthPage';

const KEY = 'hl_invite_token';

/**
 * Invitation links look like /invite#token=…  The token stays in the URL
 * fragment (never sent in requests or logs) and in sessionStorage only while
 * the person signs in or creates an account.
 */
function useInviteToken(): string | null {
  const [token] = useState(() => {
    const fromHash = new URLSearchParams(window.location.hash.slice(1)).get('token');
    if (fromHash && /^[A-Za-z0-9_-]{32,64}$/.test(fromHash)) {
      sessionStorage.setItem(KEY, fromHash);
      return fromHash;
    }
    return sessionStorage.getItem(KEY);
  });
  useEffect(() => {
    if (window.location.hash) history.replaceState(null, '', window.location.pathname);
  }, []);
  return token;
}

export function InvitePage() {
  const token = useInviteToken();
  const { status } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [preview, setPreview] = useState<InvitationPreviewDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token || status !== 'signed-in') return;
    previewInvitation(token)
      .then(setPreview)
      .catch((e: unknown) => setError(e instanceof ApiRequestError ? e.message : 'This invitation could not be loaded.'));
  }, [token, status]);

  if (!token) {
    return (
      <Shell title="Invitation not found" subtitle="The link is incomplete.">
        <p>Ask the person who invited you to send the link again.</p>
      </Shell>
    );
  }

  if (status === 'signed-out') {
    return (
      <Shell title="You've been invited" subtitle="Sign in or create an account to join the household.">
        <div className="grid gap-3">
          <ButtonLink to="/login" state={{ from: '/invite' }}>
            Sign in to continue
          </ButtonLink>
          <ButtonLink to="/register" state={{ from: '/invite' }} variant="ghost">
            Create an account
          </ButtonLink>
        </div>
      </Shell>
    );
  }

  return (
    <Shell title="Join a household" subtitle="Review the invitation before you accept.">
      <div className="grid gap-4" aria-live="polite">
        {error ? (
          <>
            <p role="alert" className="text-bad">
              {error}
            </p>
            <Link className="text-sm font-medium text-accent underline-offset-4 hover:underline" to="/">
              Go to Home Link
            </Link>
          </>
        ) : !preview ? (
          <p role="status">Checking the invitation…</p>
        ) : (
          <>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted">Household</dt>
              <dd className="font-medium">{preview.householdName}</dd>
              <dt className="text-muted">Your role</dt>
              <dd>{ROLE_LABELS[preview.role]}</dd>
              <dt className="text-muted">Invited by</dt>
              <dd>{preview.invitedBy}</dd>
              <dt className="text-muted">Expires</dt>
              <dd>{relativeTime(preview.expiresAt)}</dd>
            </dl>
            {preview.emailRestricted && <p className="text-xs text-muted">This invitation is for a specific, verified email address.</p>}
            <div className="flex flex-wrap gap-3">
              <Button
                busy={busy}
                onClick={async () => {
                  setBusy(true);
                  setError(null);
                  try {
                    const r = await acceptInvitation(token);
                    sessionStorage.removeItem(KEY);
                    await qc.invalidateQueries({ queryKey: ['households'] });
                    navigate(`/h/${r.householdId}`, { replace: true });
                  } catch (e) {
                    setError(e instanceof ApiRequestError ? e.message : 'Could not accept the invitation.');
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Accept and join
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  sessionStorage.removeItem(KEY);
                  navigate('/', { replace: true });
                }}
              >
                Decline
              </Button>
            </div>
          </>
        )}
      </div>
    </Shell>
  );
}

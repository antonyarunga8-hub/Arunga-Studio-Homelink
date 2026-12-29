import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { HouseholdDto } from '@homelink/contracts';
import { useAuth } from '../lib/auth';
import { useRemoveMember } from '../lib/queries';
import { Button, Dialog, InlineError } from './ui';

/** Every member except the owner may leave, whatever else their role allows. */
export function LeaveHousehold({ household }: { household: HouseholdDto }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const remove = useRemoveMember(household.id);
  const [open, setOpen] = useState(false);
  if (household.role === 'owner' || !user) return null;
  return (
    <>
      <Button variant="ghost" onClick={() => setOpen(true)}>
        Leave this household
      </Button>
      {open && (
        <Dialog
          title={`Leave ${household.name}?`}
          onClose={() => setOpen(false)}
          actions={
            <>
              <Button variant="ghost" onClick={() => setOpen(false)} autoFocus>
                Stay
              </Button>
              <Button variant="danger" busy={remove.isPending} onClick={() => void remove.mutateAsync(user.id).then(() => navigate('/', { replace: true }), () => undefined)}>
                Leave household
              </Button>
            </>
          }
        >
          You will need a new invitation to rejoin.
          <InlineError error={remove.error} />
        </Dialog>
      )}
    </>
  );
}

import { useParams } from 'react-router-dom';
import type { HouseholdDto, Permission } from '@homelink/contracts';
import { useHouseholds } from './queries';

/** The household in the URL plus a permission check mirroring the server's RBAC. */
export function useCurrentHousehold(): { householdId: string; household: HouseholdDto | undefined; can: (p: Permission) => boolean; loading: boolean } {
  const { householdId = '' } = useParams();
  const households = useHouseholds();
  const household = households.data?.find((h) => h.id === householdId);
  return {
    householdId,
    household,
    loading: households.isPending,
    // UI hint only: the server enforces every permission again.
    can: (p) => household?.permissions.includes(p) ?? false,
  };
}

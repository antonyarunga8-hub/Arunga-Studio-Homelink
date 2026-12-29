/**
 * Grants or removes a PLATFORM role (support | admin | none) for Home Link
 * operators. Platform roles are deliberately not grantable through the API:
 * only someone with database access to the environment can run this.
 *
 *   npm run admin:grant -w server -- user@example.com support
 *   npm run admin:grant -w server -- user@example.com none
 *
 * Platform roles never grant access to household network data; see
 * docs/ADMIN_GUIDE.md.
 */
import { loadEnv } from '../config/env';
import { connectDatabase, disconnectDatabase } from '../infrastructure/database';
import { User } from '../modules/auth/auth.models';
import { audit } from '../modules/audit/audit';

const ROLES = ['none', 'support', 'admin'] as const;

async function main() {
  const [email, role] = process.argv.slice(2);
  if (!email || !role || !(ROLES as readonly string[]).includes(role)) {
    console.error('Usage: npm run admin:grant -w server -- <email> <none|support|admin>');
    process.exit(2);
  }
  const env = loadEnv();
  await connectDatabase(env.MONGODB_URI);
  try {
    const user = await User.findOneAndUpdate(
      { email: email.trim().toLowerCase() },
      { $set: { platformRole: role }, $inc: { tokenVersion: 1 } },
      { returnDocument: 'after' },
    );
    if (!user) {
      console.error('No account with that email.');
      process.exitCode = 1;
      return;
    }
    await audit(null, {
      actorType: 'system',
      actorLabel: 'cli:admin:grant',
      action: 'admin.platform_role.set',
      targetType: 'user',
      targetId: String(user._id),
      outcome: 'success',
      metadata: { platformRole: role },
    });
    console.log(`Platform role for ${user.email} is now "${role}". Their existing sessions must sign in again.`);
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

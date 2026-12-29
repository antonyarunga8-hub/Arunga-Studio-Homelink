import { logger } from './logger';

/**
 * Outbound email abstraction.
 *
 * No email provider is configured for Home Link yet, so there are two modes:
 *  - `none`: messages are NOT delivered. Flows that need email (password
 *    reset, email verification, invitation by email) report that delivery is
 *    unavailable. Default, and the only mode allowed in production until a
 *    provider is approved.
 *  - `dev-outbox`: messages are kept in memory for local development and
 *    automated tests. Never enabled in production (enforced in env.ts).
 *
 * A real provider plugs in by implementing `Mailer`.
 */
export interface OutboundEmail {
  to: string;
  subject: string;
  text: string;
  /** Machine-readable purpose, used by tests and the dev outbox. */
  kind: 'password_reset' | 'email_verify';
  /** Single-use token included in the link (dev/test only visibility). */
  token: string;
}

export interface Mailer {
  readonly deliveryAvailable: boolean;
  send(email: OutboundEmail): Promise<void>;
}

class DisabledMailer implements Mailer {
  readonly deliveryAvailable = false;
  async send(email: OutboundEmail) {
    logger.warn({ kind: email.kind }, 'email delivery is not configured; message not sent');
  }
}

export class DevOutboxMailer implements Mailer {
  readonly deliveryAvailable = true;
  readonly outbox: OutboundEmail[] = [];
  async send(email: OutboundEmail) {
    this.outbox.push(email);
    if (this.outbox.length > 100) this.outbox.shift();
    // The token is logged only by this development-only mailer so a developer
    // can complete the flow locally. Production cannot select this mailer.
    logger.info({ kind: email.kind, to: email.to, link: email.text.match(/https?:\/\/\S+/)?.[0] }, 'dev outbox email');
  }
}

let current: Mailer = new DisabledMailer();

export function configureMailer(provider: 'none' | 'dev-outbox'): Mailer {
  current = provider === 'dev-outbox' ? new DevOutboxMailer() : new DisabledMailer();
  return current;
}

export function mailer(): Mailer {
  return current;
}

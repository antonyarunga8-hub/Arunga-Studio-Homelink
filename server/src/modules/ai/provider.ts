import type { TroubleshootReport } from '@homelink/contracts';

/**
 * Optional language-model layer for troubleshooting explanations.
 *
 * Contract for any future provider:
 *  - Input is ONLY the structured `TroubleshootReport` produced by the
 *    rule engine (findings, numbers, timestamps). No MAC addresses, IPs,
 *    hostnames, emails, household names, tokens or keys are ever passed.
 *  - Output is plain-language text shown next to (never instead of) the rule
 *    findings, labelled as AI-generated.
 *  - A provider cannot issue gateway commands; it has no access to the command API.
 *
 * No provider is configured or approved yet (AI_PROVIDER=none), so the rule
 * engine is the troubleshooting feature and the UI labels AI as unavailable.
 */
export interface AiProvider {
  readonly name: string;
  readonly available: boolean;
  readonly unavailableReason: string | null;
  explain(report: TroubleshootReport): Promise<string>;
}

class NoAiProvider implements AiProvider {
  readonly name = 'none';
  readonly available = false;
  readonly unavailableReason = 'No AI provider is configured. Explanations come from the built-in rule engine.';
  async explain(): Promise<string> {
    throw new Error('AI provider not configured');
  }
}

let current: AiProvider = new NoAiProvider();

export function configureAiProvider(name: 'none'): AiProvider {
  void name;
  current = new NoAiProvider();
  return current;
}

export function aiProvider(): AiProvider {
  return current;
}

/** Strips anything identifying before evidence could be sent to a provider. Exported for tests. */
export function redactForAi(report: TroubleshootReport): TroubleshootReport {
  const scrub = (s: string) =>
    s
      .replace(/\b([0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b/gi, '[mac]')
      .replace(/\b\d{1,3}(\.\d{1,3}){3}\b/g, '[ip]')
      .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]');
  return {
    ...report,
    summary: scrub(report.summary),
    findings: report.findings.map((f) => ({
      ...f,
      title: scrub(f.title),
      observation: scrub(f.observation),
      hypothesis: f.hypothesis ? scrub(f.hypothesis) : null,
      steps: f.steps.map(scrub),
    })),
  };
}

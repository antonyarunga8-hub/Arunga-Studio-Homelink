import { render, screen } from '@testing-library/react';
import { HealthRing } from './HealthRing';
import { LatencyChart } from './LatencyChart';
import { DevDataBanner } from './ui';

describe('HealthRing', () => {
  it('announces score and status as text, not colour alone', () => {
    render(<HealthRing health={{ score: 72, status: 'degraded', reasons: [] }} />);
    expect(screen.getByLabelText(/Network health 72 out of 100, Degraded/)).toBeInTheDocument();
    expect(screen.getByText('Degraded')).toBeInTheDocument();
  });

  it('shows a dash rather than a number when health is unknown', () => {
    render(<HealthRing health={{ score: null, status: 'unknown', reasons: [] }} />);
    expect(screen.getByText('—')).toBeInTheDocument();
  });
});

describe('DevDataBanner', () => {
  it('states clearly that device data is simulated', () => {
    render(<DevDataBanner />);
    expect(screen.getByRole('note')).toHaveTextContent(/simulated/i);
  });
});

describe('LatencyChart', () => {
  it('renders an accessible data table and a gap for unreachable points', () => {
    const base = { gatewayId: 'g', receivedAt: '', dnsOk: true, dnsLatencyMs: 10, deviceCount: 1, onlineDeviceCount: 1, devicesAvailable: true, devicesSource: 'measured' as const };
    render(
      <LatencyChart
        points={[
          { ...base, observedAt: '2026-12-23T08:00:00Z', internetReachable: true, medianLatencyMs: 20, packetLossPct: 0 },
          { ...base, observedAt: '2026-12-23T08:01:00Z', internetReachable: false, medianLatencyMs: null, packetLossPct: 100 },
          { ...base, observedAt: '2026-12-23T08:02:00Z', internetReachable: true, medianLatencyMs: 30, packetLossPct: 0 },
        ]}
      />,
    );
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByText('unreachable')).toBeInTheDocument();
  });

  it('shows an empty message without data', () => {
    render(<LatencyChart points={[]} />);
    expect(screen.getByText(/No measurements/)).toBeInTheDocument();
  });
});

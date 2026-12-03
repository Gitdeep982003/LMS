import { Lead, SalesAgent } from '@/types';

/**
 * Generates a lightweight luxury SVG initials avatar data URI when no photo URL is set.
 */
export function buildAgentInitialsAvatar(name: string): string {
  const parts = String(name || 'Executive')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const initials =
    parts.length >= 2
      ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
      : (parts[0] || 'EX').slice(0, 2).toUpperCase();

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><rect width="96" height="96" rx="48" fill="#0C141F"/><rect x="3" y="3" width="90" height="90" rx="45" fill="none" stroke="#C59B63" stroke-width="2.5"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#C59B63" font-family="Arial, sans-serif" font-size="34" font-weight="700">${initials}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/**
 * Computes active capacity, converted deals, and won sales volume strictly from live Firestore leads.
 */
export function reconcileAgentMetrics(agents: SalesAgent[], leads: Lead[]): SalesAgent[] {
  const counts = new Map<
    string,
    { active: number; wonCount: number; wonValue: number }
  >();

  for (const lead of leads) {
    const agentId = lead.assignedAgentId;
    if (!agentId) continue;

    let entry = counts.get(agentId);
    if (!entry) {
      entry = { active: 0, wonCount: 0, wonValue: 0 };
      counts.set(agentId, entry);
    }

    if (lead.status === 'Won') {
      entry.wonCount += 1;
      entry.wonValue += Number(lead.budget) || 0;
    } else if (lead.status !== 'Lost') {
      entry.active += 1;
    }
  }

  return agents.map((ag) => {
    const stats = counts.get(ag.id);
    return {
      ...ag,
      activeLeadsCount: stats ? stats.active : 0,
      convertedLeadsCount: stats ? stats.wonCount : 0,
      totalSalesValue: stats ? stats.wonValue : 0,
    };
  });
}

export function getAgentUsagePct(agent: SalesAgent): number {
  const cap = Math.max(1, Number(agent.maxLeadCapacity) || 25);
  return Math.min(100, Math.round((agent.activeLeadsCount / cap) * 100));
}

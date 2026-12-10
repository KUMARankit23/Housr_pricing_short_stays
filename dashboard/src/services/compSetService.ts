import { apiFetch } from './api';

export interface CompetitorInput {
  comp_set_id?: string;
  competitor?: string;
  city?: string;
  locality?: string;
  product?: string;
  role?: string;
  makemytrip_url?: string;
  goibibo_url?: string;
  is_active?: boolean;
  notes?: string;
}

export interface RateRuleInput {
  room_type?: string;
  current_bar?: number | '';
  floor?: number | '';
  ceiling?: number | '';
  target_index?: number | '';
  max_change_slot?: number | '';
  max_change_day?: number | '';
  notes?: string;
}

type Result = { ok: boolean; message: string };

async function send(path: string, method: string, body: unknown, success: string): Promise<Result> {
  try {
    const response = await apiFetch(path, { method, body: JSON.stringify(body) });
    const json = await response.json().catch(() => ({})) as { ok?: boolean; error?: string };
    if (response.ok && json.ok) return { ok: true, message: success };
    return { ok: false, message: json.error || `Request failed (${response.status})` };
  } catch {
    return { ok: false, message: 'Could not reach the server' };
  }
}

export const compSetService = {
  addCompetitor: (data: CompetitorInput) => send('/comp-sets/competitors', 'POST', data, `Added ${data.competitor}`),
  updateCompetitor: (compId: string, updates: CompetitorInput) =>
    send(`/comp-sets/competitors/${encodeURIComponent(compId)}`, 'PUT', updates, 'Saved'),
  removeCompetitor: (compId: string, competitor: string) =>
    send(`/comp-sets/competitors/${encodeURIComponent(compId)}`, 'DELETE', { competitor }, `Removed ${competitor}`),
  updateRateRule: (housrProperty: string, updates: RateRuleInput) =>
    send('/comp-sets/rules', 'PUT', { housr_property: housrProperty, ...updates }, 'Rate rules saved')
};

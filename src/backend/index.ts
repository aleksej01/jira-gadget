import Resolver from '@forge/resolver';
import api, { route, storage } from '@forge/api';

type AggregateOp = 'sum' | 'avg' | 'count';

type AggregateRequest = {
  jql: string;
  xAxis: { operation: AggregateOp; fieldId?: string };
  yAxis: { fieldId: string };
  maxResults?: number;
};

const resolver = new Resolver();

resolver.define('getFilters', async () => {
  const res = await api.asApp().requestJira(route`/rest/api/3/filter/search?expand=favorite`, {
    method: 'GET',
  });
  const data = await res.json();
  return (data.values || []).map((f: any) => ({ id: f.id, name: f.name, jql: f.jql }));
});

resolver.define('getFields', async () => {
  const res = await api.asApp().requestJira(route`/rest/api/3/field`, { method: 'GET' });
  const fields = await res.json();
  return fields
    .filter((f: any) => !f.schema || f.schema.system !== 'issuekey')
    .map((f: any) => ({ id: f.id, name: f.name, schema: f.schema }));
});

resolver.define('aggregate', async (req) => {
  const { jql, xAxis, yAxis, maxResults = 1000 } = req.payload as AggregateRequest;

  // Fetch issues
  const searchRes = await api.asApp().requestJira(route`/rest/api/3/search`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jql, maxResults, fields: ['summary', xAxis.fieldId, yAxis.fieldId] }),
  });
  const { issues } = await searchRes.json();

  // Group by yAxis field; compute xAxis op across group
  const groupToValues: Record<string, number[]> = {};
  for (const issue of issues || []) {
    const fields = issue.fields || {};
    const groupValRaw = fields[yAxis.fieldId];
    const groupKey = normaliseGroupKey(groupValRaw);
    const numberVal = getNumericFieldValue(fields[xAxis.fieldId || '']);

    if (!groupToValues[groupKey]) groupToValues[groupKey] = [];
    if (xAxis.operation === 'count') {
      groupToValues[groupKey].push(1);
    } else if (typeof numberVal === 'number') {
      groupToValues[groupKey].push(numberVal);
    }
  }

  const result = Object.entries(groupToValues).map(([key, values]) => {
    if (xAxis.operation === 'count') return { name: key, value: values.length };
    if (values.length === 0) return { name: key, value: 0 };
    if (xAxis.operation === 'sum') return { name: key, value: sum(values) };
    if (xAxis.operation === 'avg') return { name: key, value: sum(values) / values.length };
    return { name: key, value: values.length };
  });

  return result.sort((a, b) => b.value - a.value);
});

resolver.define('getTitle', async (req) => {
  const { contextKey } = req.payload as { contextKey: string };
  const key = `title:${contextKey}`;
  const title = await storage.get(key);
  return title || 'Graph-1';
});

resolver.define('setTitle', async (req) => {
  const { contextKey, title } = req.payload as { contextKey: string; title: string };
  const key = `title:${contextKey}`;
  await storage.set(key, title);
  return { ok: true };
});

function normaliseGroupKey(value: any): string {
  if (value == null) return 'Unspecified';
  if (typeof value === 'string') return value || 'Unspecified';
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) return value.map(normaliseGroupKey).join(', ');
  if (typeof value === 'object') {
    return value.name || value.value || value.key || value.displayName || String(value.id || 'Unspecified');
  }
  return 'Unspecified';
}

function getNumericFieldValue(value: any): number | undefined {
  if (value == null) return undefined;
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    const parsed = Number(value);
    return isNaN(parsed) ? undefined : parsed;
  }
  if (typeof value === 'object') {
    // handle time tracking "currentEstimateSeconds" etc if exposed
    for (const key of ['value', 'amount', 'seconds', 'currentEstimateSeconds', 'originalEstimateSeconds']) {
      if (typeof value[key] === 'number') return value[key];
    }
  }
  return undefined;
}

function sum(values: number[]): number {
  return values.reduce((acc, v) => acc + v, 0);
}

export const run = resolver.getDefinitions();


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
  try {
    let collected: any[] = [];

    // 1) Try user favourites first (most reliable for user-visible filters)
    try {
      console.log('Fetching user favourite filters...');
      const favRes = await api.asUser().requestJira(route`/rest/api/3/filter/favourite`, { method: 'GET' });
      const favData = await favRes.json();
      const favs = Array.isArray(favData) ? favData : (favData.values || []);
      collected.push(...favs);
      console.log(`Favourites fetched: ${favs.length}`);
    } catch (e) {
      console.log('Favourite filters fetch failed:', e);
    }

    // Helper to run paginated search
    const paginatedSearch = async (asUser: boolean) => {
      const all: any[] = [];
      let startAt = 0;
      const pageSize = 100;
      /* Paginate */
      while (true) {
        const ctx = asUser ? api.asUser() : api.asApp();
        const res = await ctx.requestJira(
          route`/rest/api/3/filter/search?startAt=${startAt}&maxResults=${pageSize}`,
          { method: 'GET' }
        );
        const data = await res.json();
        const values: any[] = data.values || [];
        all.push(...values);
        if (values.length < pageSize) break;
        startAt += values.length;
      }
      return all;
    };

    // 2) User context search (all user-visible filters)
    try {
      const userFilters = await paginatedSearch(true);
      console.log(`User search filters fetched: ${userFilters.length}`);
      collected.push(...userFilters);
    } catch (e) {
      console.log('User search filters fetch failed:', e);
    }

    // 3) App context search (shared/system filters)
    try {
      const appFilters = await paginatedSearch(false);
      console.log(`App search filters fetched: ${appFilters.length}`);
      collected.push(...appFilters);
    } catch (e) {
      console.log('App search filters fetch failed:', e);
    }

    // De-duplicate by id
    const byId: Record<string, any> = {};
    for (const f of collected) {
      if (f && f.id) byId[f.id] = f;
    }
    const unique = Object.values(byId);
    console.log(`Total unique filters: ${unique.length}`);
    console.log('Sample filter before mapping:', JSON.stringify(unique[0], null, 2));

    const mapped = unique.map((f: any) => {
      // Try multiple possible field names for JQL
      const jql = f.jql || f.query || f.searchString || f.filterQuery || f.search || f.filter || f.jqlQuery || '';
      console.log(`Filter "${f.name}" JQL field:`, { 
        jql: f.jql, 
        query: f.query, 
        searchString: f.searchString, 
        filterQuery: f.filterQuery,
        search: f.search,
        filter: f.filter,
        jqlQuery: f.jqlQuery,
        final: jql
      });
      return { 
        id: f.id, 
        name: f.name, 
        jql: jql
      };
    });
    
    // Filter to only show filters with "PIT" or "QA" in the name
    const filtered = mapped.filter((f: any) => {
      const name = f.name?.toLowerCase() || '';
      return name.includes('pit') || name.includes('qa');
    });
    
    // If no JQL found, add a test filter with hardcoded JQL
    if (filtered.length === 0 || filtered.every(f => !f.jql)) {
      console.log('No filters with JQL found, adding test filter');
      filtered.push({
        id: 'test-filter',
        name: 'Test Filter (All Issues)',
        jql: 'ORDER BY created DESC'
      });
    }
    
    console.log('Sample filter after mapping:', mapped[0]);
    console.log(`Filtered to ${filtered.length} PIT/QA filters`);
    return filtered;
  } catch (error) {
    console.error('Error fetching filters:', error);
    return [];
  }
});

resolver.define('getFields', async () => {
  try {
    // Try user context first
    let res = await api.asUser().requestJira(route`/rest/api/3/field`, { method: 'GET' });
    let fields = await res.json();
    
    // If no fields or error, try app context
    if (!fields || fields.length === 0) {
      console.log('No user fields found, trying app context...');
      res = await api.asApp().requestJira(route`/rest/api/3/field`, { method: 'GET' });
      fields = await res.json();
    }
    
    const filteredFields = fields
      .filter((f: any) => {
        // Exclude only issuekey and other system fields that aren't useful for grouping
        if (!f.schema) return true;
        const system = f.schema.system;
        return system !== 'issuekey' && system !== 'attachment' && system !== 'comment';
      })
      .map((f: any) => ({ id: f.id, name: f.name, schema: f.schema }));
    console.log(`Found ${filteredFields.length} fields`);
    console.log('Sample fields:', filteredFields.slice(0, 5).map((f: any) => ({ id: f.id, name: f.name, schema: f.schema })));
    return filteredFields;
  } catch (error) {
    console.error('Error fetching fields:', error);
    return [];
  }
});

resolver.define('aggregate', async (req) => {
  try {
    const { jql, xAxis, yAxis, maxResults = 1000 } = req.payload as AggregateRequest;
    console.log('Aggregate called with:', { jql, xAxis, yAxis, maxResults });

    // Fetch issues using user context to match filter access
    const searchRes = await api.asUser().requestJira(route`/rest/api/3/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jql, maxResults, fields: ['summary', xAxis.fieldId, yAxis.fieldId] }),
    });
    const searchData = await searchRes.json();
    const { issues } = searchData;
    console.log(`Found ${issues?.length || 0} issues`);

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

    console.log('Aggregate result:', result);
    return result.sort((a, b) => b.value - a.value);
  } catch (error) {
    console.error('Error in aggregate:', error);
    return [];
  }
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


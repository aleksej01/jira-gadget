import React, { useEffect, useMemo, useState } from 'react';
import { invoke } from '@forge/bridge';

type Filter = { id: string; name: string; jql: string };
type Field = { id: string; name: string; schema?: any };
type Datum = { name: string; value: number };

const numberOps = [
  { id: 'count', name: 'Count' },
  { id: 'sum', name: 'Sum' },
  { id: 'avg', name: 'Average' },
] as const;

export default function App() {
  const [filters, setFilters] = useState<Filter[]>([]);
  const [fields, setFields] = useState<Field[]>([]);
  const [selectedFilterId, setSelectedFilterId] = useState<string>('');
  // X axis: group by (categorical) — default Business Units
  const [xGroupFieldId, setXGroupFieldId] = useState<string>('');
  // Y axis: numeric aggregation
  const [yOp, setYOp] = useState<'sum' | 'avg'>('sum');
  const [yNumericFieldId, setYNumericFieldId] = useState<string | undefined>('customfield_10016');
  const [data, setData] = useState<Datum[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    (async () => {
      const [f, fld] = await Promise.all([
        invoke<Filter[]>('getFilters', {}),
        invoke<Field[]>('getFields', {}),
      ]);
      setFilters(f);
      setFields(fld);
      if (f[0]) setSelectedFilterId(f[0].id);
      const bu = fld.find((x) => x.name.toLowerCase() === 'business unit' || x.name.toLowerCase() === 'business units');
      if (bu) setXGroupFieldId(bu.id);
      else setXGroupFieldId('project');
    })();
  }, []);

  const selectedFilter = useMemo(
    () => filters.find((f) => f.id === selectedFilterId),
    [filters, selectedFilterId]
  );

  useEffect(() => {
    if (!selectedFilter || !xGroupFieldId) return;
    setLoading(true);
    invoke<Datum[]>('aggregate', {
      jql: selectedFilter.jql,
      // Backend expects xAxis as numeric op, yAxis as group field
      xAxis: { operation: yOp as any, fieldId: yNumericFieldId },
      yAxis: { fieldId: xGroupFieldId },
      maxResults: 1000,
    })
      .then(setData)
      .finally(() => setLoading(false));
  }, [selectedFilter?.id, selectedFilter?.jql, xGroupFieldId, yOp, yNumericFieldId]);

  const numericFields = fields.filter((f) => {
    const t = f.schema?.type || f.schema?.items;
    return ['number', 'integer'].includes(t);
  });

  const storyPoints = fields.find((f) => f.name.toLowerCase() === 'story points')?.id || 'customfield_10016';
  const originalEstimate = 'timetracking';
  const businessUnitId = fields.find((f) => f.name.toLowerCase() === 'business unit' || f.name.toLowerCase() === 'business units')?.id;

  const [title, setTitle] = useState<string>('Graph-1');
  const [titleEditing, setTitleEditing] = useState<boolean>(false);

  // Load per-gadget title using the container context
  useEffect(() => {
    (async () => {
      try {
        const key = 'default';
        const t = await invoke<string>('getTitle', { contextKey: key });
        if (t) setTitle(t);
      } catch (e) {}
    })();
  }, []);

  const saveTitle = async () => {
    const key = 'default';
    setTitleEditing(false);
    await invoke('setTitle', { contextKey: key, title });
  };

  return (
    <div style={{ fontFamily: 'Inter, system-ui, -apple-system, Segoe UI, Roboto', padding: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        {titleEditing ? (
          <>
            <input value={title} onChange={(e) => setTitle(e.target.value)} style={{ padding: '4px 6px' }} />
            <button onClick={saveTitle} style={{ padding: '4px 8px' }}>Save</button>
            <button onClick={() => setTitleEditing(false)} style={{ padding: '4px 8px' }}>Cancel</button>
          </>
        ) : (
          <>
            <div style={{ fontSize: 16, fontWeight: 600, color: '#172B4D' }}>{title}</div>
            <button onClick={() => setTitleEditing(true)} style={{ padding: '2px 6px', fontSize: 12 }}>Edit</button>
          </>
        )}
      </div>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'end' }}>
        <FieldSelect
          label="Filter"
          value={selectedFilterId}
          onChange={setSelectedFilterId}
          options={filters.map((f) => ({ id: f.id, name: f.name }))}
        />

        <FieldSelect
          label="X axis (group by)"
          value={xGroupFieldId}
          onChange={setXGroupFieldId}
          options={fields.map((f) => ({ id: f.id, name: f.name }))}
        />

        <FieldSelect
          label="Y op"
          value={yOp}
          onChange={(v) => setYOp(v as any)}
          options={[{ id: 'sum', name: 'Sum' }, { id: 'avg', name: 'Average' }]}
        />

        <FieldSelect
          label="Y numeric field"
          value={yNumericFieldId || ''}
          onChange={(v) => setYNumericFieldId(v || undefined)}
          options={numericFields.map((f) => ({ id: f.id, name: f.name }))}
        />

        <div style={{ display: 'grid', gap: 4 }}>
          <span style={{ fontSize: 12, color: '#6B778C' }}>Y quick picks</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={() => setYNumericFieldId(storyPoints)} style={{ padding: '6px 8px' }}>
              Story Points
            </button>
            <button onClick={() => setYNumericFieldId(originalEstimate)} style={{ padding: '6px 8px' }}>
              Original estimate
            </button>
          </div>
        </div>

        <div style={{ display: 'grid', gap: 4 }}>
          <span style={{ fontSize: 12, color: '#6B778C' }}>Group by quick pick</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={() => setXGroupFieldId(businessUnitId || xGroupFieldId)} style={{ padding: '6px 8px' }}>
              Business Unit
            </button>
            <button onClick={() => setXGroupFieldId('project')} style={{ padding: '6px 8px' }}>
              Project
            </button>
          </div>
        </div>
      </div>

      <div style={{ height: 16 }} />

      {loading ? (
        <div>Loading…</div>
      ) : (
        <DonutChart data={data} />
      )}
    </div>
  );
}

function FieldSelect(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { id: string; name: string }[];
}) {
  return (
    <label style={{ display: 'grid', gap: 4 }}>
      <span style={{ fontSize: 12, color: '#6B778C' }}>{props.label}</span>
      <select
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        style={{ padding: '6px 8px', borderRadius: 4 }}
      >
        {props.options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function DonutChart({ data }: { data: Datum[] }) {
  const total = data.reduce((acc, d) => acc + (d.value || 0), 0) || 1;
  const radius = 110;
  const inner = 60;
  const circumference = 2 * Math.PI * radius;

  let startAngle = -Math.PI / 2;

  const colors = ['#00B8D9', '#6554C0', '#FF7452', '#36B37E', '#FFAB00', '#00C7E6', '#8777D9'];

  return (
    <svg width={360} height={240} viewBox="0 0 360 240">
      <g transform={`translate(180,120)`}>
        {data.map((d, i) => {
          const angle = (d.value / total) * 2 * Math.PI;
          const endAngle = startAngle + angle;
          const path = arcPath(radius, inner, startAngle, endAngle);
          const color = colors[i % colors.length];
          startAngle = endAngle;
          return <path key={d.name} d={path} fill={color} />;
        })}
        <circle r={inner} fill="#fff" />
      </g>
      <Legend data={data} colors={colors} />
    </svg>
  );
}

function Legend({ data, colors }: { data: Datum[]; colors: string[] }) {
  const rows = data.slice(0, 10);
  return (
    <g transform="translate(8,8)">
      {rows.map((d, i) => (
        <g key={d.name} transform={`translate(0, ${i * 18})`}>
          <rect width="12" height="12" fill={colors[i % colors.length]} />
          <text x="18" y="10" fontSize="12" fill="#091E42">
            {d.name} — {d.value}
          </text>
        </g>
      ))}
    </g>
  );
}

function arcPath(R: number, r: number, start: number, end: number) {
  const sx = R * Math.cos(start);
  const sy = R * Math.sin(start);
  const ex = R * Math.cos(end);
  const ey = R * Math.sin(end);
  const large = end - start > Math.PI ? 1 : 0;
  const outer = `M ${sx} ${sy} A ${R} ${R} 0 ${large} 1 ${ex} ${ey}`;
  const isx = r * Math.cos(end);
  const isy = r * Math.sin(end);
  const iex = r * Math.cos(start);
  const iey = r * Math.sin(start);
  const inner = `L ${isx} ${isy} A ${r} ${r} 0 ${large} 0 ${iex} ${iey} Z`;
  return outer + ' ' + inner;
}



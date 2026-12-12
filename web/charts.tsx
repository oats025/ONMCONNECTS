import { useState } from "react";

type Point = { label: string; value: number };
/** One series over time. Hover or focus a column for its value; the table holds every number. */
export function Columns({ title, data, format = (n: number) => n.toLocaleString(), name }: { title: string; data: Point[]; format?: (n: number) => string; name: (label: string) => string }) {
  const [at, setAt] = useState<number | null>(null);
  const max = Math.max(...data.map((d) => d.value), 0), total = data.reduce((a, d) => a + d.value, 0);
  const shown = at === null ? null : data[at]!;
  return <figure className="chart">
    <figcaption><h3>{title}</h3><span>{shown ? <><b>{format(shown.value)}</b> {name(shown.label)}</> : <><b>{format(total)}</b> total</>}</span></figcaption>
    {max === 0 ? <p className="muted">Nothing to show yet.</p> : <>
      <small>Peak {format(max)}</small>
      <div className="columns" onMouseLeave={() => setAt(null)}>{data.map((d, i) => <button key={d.label} aria-label={`${name(d.label)}: ${format(d.value)}`} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} onClick={() => setAt(i)}>
        <i style={{ height: d.value ? `max(3px, ${(d.value / max) * 100}%)` : 0 }} /></button>)}</div>
      <div className="axis"><span>{name(data[0]!.label)}</span><span>{name(data[data.length - 1]!.label)}</span></div>
      <details><summary>Show table</summary><div className="table"><table><tbody>{data.map((d) => <tr key={d.label}><td>{name(d.label)}</td><td>{format(d.value)}</td></tr>)}</tbody></table></div></details>
    </>}
  </figure>;
}

/** Categories ranked by size, each with its number written beside it. */
export function Bars({ title, data, format = (n: number) => n.toLocaleString() }: { title: string; data: Point[]; format?: (n: number) => string }) {
  const max = Math.max(...data.map((d) => d.value), 1);
  return <figure className="chart"><figcaption><h3>{title}</h3></figcaption>
    {!data.length ? <p className="muted">Nothing to show yet.</p> : data.map((d) => <div className="bar" key={d.label}>
      <span>{d.label}</span><b>{format(d.value)}</b><div><i style={{ width: `${(d.value / max) * 100}%` }} /></div></div>)}
  </figure>;
}

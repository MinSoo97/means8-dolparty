import type { ReactNode } from 'react';

export function Group({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  return <section className="group" id={id}><h2>{title}</h2><div>{children}</div></section>;
}

export function Choice<T extends string | number>({ label, value, options, onChange }: {
  label: string; value: T; options: [T, string][]; onChange: (v: T) => void;
}) {
  return (
    <div className="field">{label}
      <div className="choice" role="radiogroup" aria-label={label}>
        {options.map(([v, text]) => <button type="button" key={v} role="radio" aria-checked={v === value} onClick={() => onChange(v)}>{text}</button>)}
      </div>
    </div>
  );
}

import React from 'react';

interface TextFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  placeholder?: string;
  maxLength?: number;
  /** Set for a multi-line box of this many rows. */
  rows?: number;
}

export function TextField({ label, value, onChange, hint, rows, ...rest }: TextFieldProps) {
  return (
    <label className="adm-field">
      <span className="adm-field-label">{label}</span>
      {rows ? (
        <textarea
          className="adm-textarea"
          rows={rows}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          {...rest}
        />
      ) : (
        <input
          className="adm-input"
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          {...rest}
        />
      )}
      {hint && <span className="adm-field-hint">{hint}</span>}
    </label>
  );
}

interface NumberFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}

/** Keeps half-typed numbers on screen and only reports values inside the allowed range. */
export function NumberField({ label, value, min, max, onChange }: NumberFieldProps) {
  const [text, setText] = React.useState<string | null>(null);
  return (
    <label className="adm-field">
      <span className="adm-field-label">{label}</span>
      <input
        className="adm-input"
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={text ?? value}
        onChange={(e) => {
          setText(e.target.value);
          const next = Number(e.target.value);
          if (e.target.value !== '' && next >= min && next <= max) onChange(next);
        }}
        onBlur={() => setText(null)}
      />
    </label>
  );
}

interface SwitchProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  children?: React.ReactNode;
}

/** On/off setting; its details only show while it is on. */
export function SwitchBlock({ label, checked, onChange, children }: SwitchProps) {
  return (
    <div className="adm-switch-block">
      <label className="adm-switch">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span>
          <strong>{label}</strong>
        </span>
      </label>
      {checked && children && <div className="adm-switch-body">{children}</div>}
    </div>
  );
}

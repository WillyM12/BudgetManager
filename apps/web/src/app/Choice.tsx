import { useId, type KeyboardEvent } from 'react';
import ui from './ui.module.css';

export interface ChoiceOption<T extends string> {
  value: T;
  label: string;
}

/**
 * Choix exclusif présenté en segments (maquette) : groupe de boutons radio
 * accessible, flèches gauche/droite pour changer d'option.
 */
export function Choice<T extends string>({
  legend,
  options,
  value,
  onChange,
  hint,
}: {
  legend: string;
  options: readonly ChoiceOption<T>[];
  value: T;
  onChange: (value: T) => void;
  hint?: string;
}) {
  const id = useId();
  const index = options.findIndex((o) => o.value === value);

  function handleKey(event: KeyboardEvent) {
    const delta = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (delta === undefined) return;
    event.preventDefault();
    const next = options[(index + delta + options.length) % options.length];
    if (next) onChange(next.value);
  }

  return (
    <div className={ui.fieldset}>
      <span
        id={id}
        className={ui.label}
        style={{ textTransform: 'none', letterSpacing: 0, fontSize: 13 }}
      >
        {legend}
      </span>
      <div className={ui.segmented} role="radiogroup" aria-labelledby={id} onKeyDown={handleKey}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={option.value === value}
            tabIndex={option.value === value ? 0 : -1}
            className={ui.segment}
            onClick={() => {
              onChange(option.value);
            }}
          >
            {option.label}
          </button>
        ))}
      </div>
      {hint && <p className={ui.sub}>{hint}</p>}
    </div>
  );
}

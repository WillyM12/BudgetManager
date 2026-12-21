import { useId, type InputHTMLAttributes } from 'react';
import ui from './ui.module.css';

/**
 * Champ de saisie avec étiquette et message d'erreur. L'erreur est hors de
 * l'étiquette (le nom du champ reste stable) et reliée par aria-describedby.
 */
export function TextField({
  label,
  value,
  onChange,
  error,
  ...input
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | undefined;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const errorId = useId();
  return (
    <div className={ui.fieldGroup}>
      <label className={ui.field}>
        {label}
        <input
          {...input}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
        />
      </label>
      {error && (
        <span id={errorId} className={ui.error}>
          {error}
        </span>
      )}
    </div>
  );
}

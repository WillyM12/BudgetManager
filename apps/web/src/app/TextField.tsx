import { useId, type InputHTMLAttributes } from 'react';
import ui from './ui.module.css';

/**
 * Champ de saisie avec étiquette et message d'erreur. L'erreur est hors de
 * l'étiquette (le nom du champ reste court) et reliée par aria-describedby,
 * comme l'aide éventuelle, affichée ailleurs (`describedBy` : son id).
 */
export function TextField({
  label,
  value,
  onChange,
  error,
  describedBy,
  ...input
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | undefined;
  describedBy?: string | undefined;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const errorId = useId();
  const descriptions = [describedBy, error && errorId].filter(Boolean).join(' ');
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
          aria-describedby={descriptions || undefined}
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

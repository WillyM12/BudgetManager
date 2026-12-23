import { useEffect, useState } from 'react';
import { onWriteError } from '../data/writeErrors';
import ui from './ui.module.css';

/** Avertit quand le serveur refuse une modification (voir data/writeErrors.ts). */
export function WriteErrorNotice() {
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => onWriteError(setMessage), []);
  if (!message) return null;
  return (
    <div role="alert" className={`${ui.card} ${ui.alert}`}>
      <p className={ui.warning} style={{ margin: 0 }}>
        {message}
      </p>
      <button
        type="button"
        className={ui.dismiss}
        aria-label="Fermer le message"
        onClick={() => {
          setMessage(null);
        }}
      >
        ×
      </button>
    </div>
  );
}

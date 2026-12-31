import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

/**
 * Reports what just happened without stopping the user. Errors stay until
 * dismissed; everything else clears itself after `duration`. onDismiss receives
 * the message it is for, so a late timer cannot clear a newer one.
 */
export default function Toast({ message, onDismiss, duration = 7000 }) {
  // Held in a ref so a new callback on each render cannot restart the timer
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;

  useEffect(() => {
    if (!message || message.type === 'error') return undefined;
    const timer = setTimeout(() => dismiss.current(message), duration);
    return () => clearTimeout(timer);
  }, [message, duration]);

  if (!message) return null;
  return (
    <div className="toast" role={message.type === 'error' ? 'alert' : 'status'}>
      <span>{message.text}</span>
      {message.action && <button type="button" onClick={message.action[1]}>{message.action[0]}</button>}
      {message.onUndo && <button type="button" onClick={message.onUndo}>Undo</button>}
      <button type="button" onClick={() => onDismiss(message)} aria-label="Dismiss"><X size={18} /></button>
    </div>
  );
}

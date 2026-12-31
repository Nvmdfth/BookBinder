import React, { useRef, useState } from 'react';
import { Check, Copy, Share2 } from 'lucide-react';

/** A link to hand to someone, ready to copy or send. */
export default function LinkBox({ link, label, hint, shareText }) {
  const input = useRef(null);
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      // Not offered on a plain http address: leave the link selected to copy by hand
      input.current.focus();
      input.current.select();
    }
  };

  return (
    <div>
      <div className="form-group">
        <label className="form-label" htmlFor="link-box">{label}</label>
        <input id="link-box" ref={input} className="form-input" value={link} readOnly onFocus={(e) => e.target.select()} />
        {hint && <p className="form-hint">{hint}</p>}
      </div>
      <div className="form-actions">
        <button type="button" className="btn btn-primary" onClick={copy}>
          {copied ? <Check size={20} aria-hidden="true" /> : <Copy size={20} aria-hidden="true" />}
          <span aria-live="polite">{copied ? 'Copied' : 'Copy link'}</span>
        </button>
        {typeof navigator.share === 'function' && (
          <button type="button" className="btn btn-secondary" onClick={() => navigator.share({ text: shareText, url: link }).catch(() => {})}>
            <Share2 size={20} aria-hidden="true" />
            <span>Send</span>
          </button>
        )}
      </div>
    </div>
  );
}

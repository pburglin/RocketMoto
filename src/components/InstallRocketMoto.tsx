import { useEffect, useRef } from 'react';
import { Download, X } from 'lucide-react';
import { usePwa } from '../context/PwaContext';

interface InstallRocketMotoButtonProps {
  variant?: 'footer' | 'profile';
}

export function InstallRocketMotoButton({ variant = 'footer' }: InstallRocketMotoButtonProps) {
  const { isInstalled, lastOutcome, canPrompt, triggerInstall } = usePwa();

  if (isInstalled) {
    return variant === 'profile' ? (
      <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--ok)' }}>
        RocketMoto is installed on this device.
      </p>
    ) : null;
  }

  if (variant === 'profile') {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
        <div style={{ display: 'grid', gap: '0.15rem', minWidth: 0 }}>
          <span style={{ fontSize: '0.88rem', fontWeight: 600 }}>App installation</span>
          <span style={{ fontSize: '0.78rem', color: 'var(--ink-dim)' }}>
            {lastOutcome === 'dismissed' && !canPrompt
              ? 'Install was dismissed. Open instructions to add RocketMoto to your home screen anytime.'
              : 'Add RocketMoto to your home screen for quick launch.'}
          </span>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={(e) => void triggerInstall(e.currentTarget)}
        >
          <Download size={14} aria-hidden="true" />
          Install RocketMoto
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      className="footer-install-btn"
      onClick={(e) => void triggerInstall(e.currentTarget)}
    >
      <Download size={13} aria-hidden="true" />
      <span>Install RocketMoto</span>
    </button>
  );
}

export function InstallInstructionsDialog() {
  const { instructionsOpen, platform, lastOutcome, closeInstructions } = usePwa();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (!instructionsOpen) {
      if (dialog.open) dialog.close();
      return;
    }

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    if (!dialog.open && typeof dialog.showModal === 'function') {
      dialog.showModal();
    }
    closeBtnRef.current?.focus({ preventScroll: true });

    return () => {
      document.body.style.overflow = prevOverflow;
      if (dialog.open) dialog.close();
    };
  }, [instructionsOpen]);

  const iosCard = (
    <div key="ios" className={`install-step-card${platform === 'ios' ? ' active' : ''}`}>
      <h3 className="install-step-title">iOS Safari</h3>
      <ol className="install-step-list">
        <li>Tap <strong>Share</strong> in Safari.</li>
        <li>Tap <strong>Add to Home Screen</strong>.</li>
        <li>Turn on <strong>Open as Web App</strong> (if shown).</li>
        <li>Tap <strong>Add</strong>.</li>
      </ol>
    </div>
  );

  const androidCard = (
    <div key="android" className={`install-step-card${platform === 'android' ? ' active' : ''}`}>
      <h3 className="install-step-title">Android Chrome</h3>
      <ol className="install-step-list">
        <li>Open the browser menu (three dots).</li>
        <li>Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
        <li>Confirm to add RocketMoto.</li>
      </ol>
    </div>
  );

  const otherCard = (
    <div key="other" className={`install-step-card${platform === 'other' ? ' active' : ''}`}>
      <h3 className="install-step-title">Other browsers</h3>
      <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--ink-muted)' }}>
        If your browser does not show an install option, use its menu to add or pin RocketMoto, or open this site in Safari on iOS or Chrome on Android.
      </p>
    </div>
  );

  const orderedCards =
    platform === 'android'
      ? [androidCard, iosCard]
      : platform === 'ios'
        ? [iosCard, androidCard]
        : [otherCard, iosCard, androidCard];

  return (
    <dialog
      ref={dialogRef}
      className="install-dialog"
      aria-labelledby="install-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        closeInstructions();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) closeInstructions();
      }}
    >
      <div className="install-dialog-inner">
        <div className="install-dialog-header">
          <h2 id="install-dialog-title" className="panel-title" style={{ margin: 0 }}>
            Install RocketMoto
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="icon-btn"
            aria-label="Close install instructions"
            onClick={closeInstructions}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="install-dialog-body">
          <p style={{ margin: '0 0 0.85rem', color: 'var(--ink-muted)', fontSize: '0.9rem' }}>
            {lastOutcome === 'dismissed'
              ? 'Install prompt was dismissed. You can still add RocketMoto from your browser menu:'
              : 'Add RocketMoto to your home screen so it opens like an app.'}{' '}
            An internet connection is required to load routes and rider updates.
          </p>

          <div className="install-steps-grid">{orderedCards}</div>
        </div>

        <div className="install-dialog-footer">
          <button type="button" className="btn btn-primary btn-sm" onClick={closeInstructions}>
            Done
          </button>
        </div>
      </div>
    </dialog>
  );
}

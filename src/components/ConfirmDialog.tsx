interface Props {
  message: string
  confirmLabel?: string
  cancelLabel?: string
  onConfirm: () => void
  onCancel: () => void
}

export default function ConfirmDialog({ message, confirmLabel = 'Yes', cancelLabel = 'Cancel', onConfirm, onCancel }: Props) {
  return (
    <div className="dialog-overlay" onClick={onCancel}>
      <div className="dialog-box" onClick={e => e.stopPropagation()}>
        <p className="dialog-message">{message}</p>
        <div className="dialog-actions">
          <button className="dialog-cancel" onClick={onCancel}>{cancelLabel}</button>
          <button className="dialog-confirm" onClick={onConfirm}>{confirmLabel}</button>
        </div>
      </div>
      <style>{css}</style>
    </div>
  )
}

const css = `
  .dialog-overlay {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.6);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 1000;
    backdrop-filter: blur(2px);
  }

  .dialog-box {
    background: #161C26;
    border: 1px solid #1E2733;
    border-radius: 14px;
    padding: 28px 32px;
    width: 100%;
    max-width: 360px;
    margin: 20px;
  }

  .dialog-message {
    font-size: 15px;
    color: #F4F4F0;
    margin-bottom: 24px;
    line-height: 1.5;
  }

  .dialog-actions {
    display: flex;
    gap: 10px;
    justify-content: flex-end;
  }

  .dialog-cancel {
    padding: 9px 20px;
    background: none;
    border: 1px solid #1E2733;
    border-radius: 8px;
    color: #8A8F9E;
    font-size: 14px;
    font-family: inherit;
    cursor: pointer;
    transition: background 0.15s, color 0.15s;
  }

  .dialog-cancel:hover {
    background: #1E2733;
    color: #F4F4F0;
  }

  .dialog-confirm {
    padding: 9px 20px;
    background: rgba(224, 85, 85, 0.12);
    border: 1px solid rgba(224, 85, 85, 0.35);
    border-radius: 8px;
    color: #E05555;
    font-size: 14px;
    font-weight: 500;
    font-family: inherit;
    cursor: pointer;
    transition: background 0.15s;
  }

  .dialog-confirm:hover {
    background: rgba(224, 85, 85, 0.22);
  }
`

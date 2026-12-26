import type { T } from '../i18n';

export function ConfirmDelete({ t, ask, confirm, close }: { t: T; ask: string; confirm: () => void; close: () => void }) {
  return (
    <div className="confirm nodrag" role="alertdialog" aria-label={ask}>
      <span>{ask}</span>
      <button type="button" className="btn small danger" autoFocus onClick={confirm}>{t('delete')}</button>
      <button type="button" className="btn small" onClick={close}>{t('cancel')}</button>
    </div>
  );
}

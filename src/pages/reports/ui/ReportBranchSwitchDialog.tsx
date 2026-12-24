import { useTranslation } from 'react-i18next';

import { Typography } from '@mui/material';

import { Button } from '@shared/ui/button';
import { Popup } from '@shared/ui/popup';

import composeStyles from './ReportComposeModal.module.scss';

type ReportBranchSwitchDialogProps = {
  open: boolean;
  busy?: boolean;
  onReform: () => void;
  onClear: () => void;
};

export function ReportBranchSwitchDialog({
  open,
  busy = false,
  onReform,
  onClear,
}: ReportBranchSwitchDialogProps) {
  const { t } = useTranslation();

  return (
    <Popup
      isOpen={open}
      headerTitle={t('reports.branchSwitchTitle')}
      toggleModal={() => undefined}
      onCloseModal={() => undefined}
      closeonClickSpace={false}
      closeOnEscapeKey={false}
      body={
        <Typography variant="body1">{t('reports.branchSwitchMessage')}</Typography>
      }
      buttons={[
        <div key="actions" className={composeStyles.composeFooterButtons}>
          <Button onClick={onReform} disabled={busy} isLoading={busy}>
            {t('reports.formReport')}
          </Button>
          <Button onClick={onClear} disabled={busy}>
            {t('reports.branchSwitchClearTable')}
          </Button>
        </div>,
      ]}
    />
  );
}

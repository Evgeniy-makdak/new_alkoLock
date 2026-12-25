import { useTranslation } from 'react-i18next';

import { Stack, Typography } from '@mui/material';

import { ButtonFormWrapper } from '@shared/components/button_form_wrapper/ButtonFormWrapper';
import { Button } from '@shared/ui/button';
import { Popup } from '@shared/ui/popup';

type ReportBranchSwitchDialogProps = {
  open: boolean;
  branchName: string;
  onConfirm: () => void;
  onCancel: () => void;
};

export function ReportBranchSwitchDialog({
  open,
  branchName,
  onConfirm,
  onCancel,
}: ReportBranchSwitchDialogProps) {
  const { t } = useTranslation();

  return (
    <Popup
      isOpen={open}
      headerTitle={t('reports.branchSwitchTitle')}
      toggleModal={onCancel}
      onCloseModal={onCancel}
      body={
        <Stack gap={2}>
          <Typography variant="body1">
            {t('reports.branchSwitchMessage', { branchName })}
          </Typography>
          <ButtonFormWrapper>
            <Button onClick={onConfirm}>{t('reports.branchSwitchConfirm')}</Button>
            <Button onClick={onCancel}>{t('common.cancel')}</Button>
          </ButtonFormWrapper>
        </Stack>
      }
    />
  );
}

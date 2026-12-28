import { useTranslation } from 'react-i18next';

import { Backdrop, CircularProgress, Stack, Typography } from '@mui/material';

import { ButtonFormWrapper } from '@shared/components/button_form_wrapper/ButtonFormWrapper';
import { testids } from '@shared/const/testid';
import { Button } from '@shared/ui/button';
import { Popup } from '@shared/ui/popup';

type Props = {
  open: boolean;
  reportName: string;
  deleting?: boolean;
  onConfirm: () => void;
  onClose: () => void;
};

/** Подтверждение удаления сохранённого отчёта — тот же каркас, что у удаления сущности. */
export function ReportsSavedReportDeleteDialog({
  open,
  reportName,
  deleting = false,
  onConfirm,
  onClose,
}: Props) {
  const { t } = useTranslation();

  return (
    <Popup
      isOpen={open}
      toggleModal={onClose}
      onCloseModal={onClose}
      body={
        <>
          <Backdrop
            sx={{ color: '#fff', zIndex: (theme) => theme.zIndex.modal + 1 }}
            open={deleting}>
            <CircularProgress color="inherit" />
          </Backdrop>
          <Stack maxWidth="600px" gap={1}>
            <Typography variant="h6" fontWeight={700}>
              {t('reports.savedReports.deletion', { defaultValue: 'Удаление отчёта' })}
            </Typography>
            <Typography>
              {t('reports.savedReports.confirmDelete', {
                defaultValue: 'Вы действительно хотите удалить отчёт {{name}}?',
                name: reportName,
              })}
            </Typography>
            <ButtonFormWrapper>
              <Button
                testid={`${testids.POPUP_ACTION_BUTTON}`}
                onClick={onConfirm}
                disabled={deleting}>
                {t('modals.yes')}
              </Button>
              <Button
                testid={`${testids.POPUP_CANCEL_BUTTON}`}
                onClick={onClose}
                disabled={deleting}>
                {t('modals.no')}
              </Button>
            </ButtonFormWrapper>
          </Stack>
        </>
      }
    />
  );
}

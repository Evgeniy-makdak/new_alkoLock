/* eslint-disable react-hooks/exhaustive-deps */

/* eslint-disable @typescript-eslint/no-unused-vars */
import { useEffect, useState } from 'react';

import { appStore } from '@shared/model/app_store/AppStore';
import type { Value } from '@shared/ui/search_multiple_select';
import ArrayUtils from '@shared/utils/ArrayUtils';

import {
  setNavbarBranchChangeApplier,
  setNavbarBranchSelectRestore,
  shouldHoldNavbarBranchChange,
} from '../model/navbarBranchChangeGuard';

import { useSelectedBranchOfficeSync } from './useSelectedBranchOfficeSync';

export const useNavbarBranchSelect = () => {
  const { selectedBranchState, setState, isAdmin } = appStore((state) => state);
  const [selectRestoreKey, setSelectRestoreKey] = useState(0);

  const { setOffice } = useSelectedBranchOfficeSync();

  useEffect(() => {
    setNavbarBranchChangeApplier((next) => {
      setState({
        selectedBranchState: next,
      });
      setOffice(next);
    });
    return () => setNavbarBranchChangeApplier(null);
  }, [setOffice, setState]);

  useEffect(() => {
    setNavbarBranchSelectRestore(() => setSelectRestoreKey((key) => key + 1));
    return () => setNavbarBranchSelectRestore(null);
  }, []);

  const onChangeBranch = (_type: string, value: string | Value | (string | Value)[]) => {
    if (!isAdmin) return;
    const arrVal = ArrayUtils.getArrayValues(value);

    if (arrVal.length === 0) return;

    const selectedBranchState = {
      id: arrVal[0].value,
      name: arrVal[0].label,
    };
    if (shouldHoldNavbarBranchChange(selectedBranchState)) {
      // Селект уже очистил подпись выбранного пункта; store не менялся — пересоздаём контрол со старым филиалом.
      setSelectRestoreKey((key) => key + 1);
      return;
    }
    setState({
      selectedBranchState,
    });
    setOffice(selectedBranchState);
  };

  return {
    value: [
      {
        value: selectedBranchState?.id,
        label: selectedBranchState?.name,
      },
    ],
    isGlobalAdmin: isAdmin,
    onChangeBranch,
    selectRestoreKey,
  };
};

import type { SelectedBranchState } from '@shared/model/app_store/AppStore';

type NavbarBranchChangeGuard = (next: SelectedBranchState) => boolean;
type NavbarBranchChangeApplier = (next: SelectedBranchState) => void;
type NavbarBranchSelectRestore = () => void;

let guard: NavbarBranchChangeGuard | null = null;
let applier: NavbarBranchChangeApplier | null = null;
let restoreSelect: NavbarBranchSelectRestore | null = null;

export function setNavbarBranchChangeGuard(next: NavbarBranchChangeGuard | null) {
  guard = next;
}

/** true — смену филиала нужно отложить (например, до подтверждения). */
export function shouldHoldNavbarBranchChange(next: SelectedBranchState): boolean {
  return guard?.(next) === true;
}

export function setNavbarBranchChangeApplier(next: NavbarBranchChangeApplier | null) {
  applier = next;
}

export function applyNavbarBranchChange(next: SelectedBranchState) {
  applier?.(next);
}

export function setNavbarBranchSelectRestore(next: NavbarBranchSelectRestore | null) {
  restoreSelect = next;
}

/** Вернуть в контрол филиал из store, если выбор был отложен и не применён. */
export function restoreNavbarBranchSelect() {
  restoreSelect?.();
}

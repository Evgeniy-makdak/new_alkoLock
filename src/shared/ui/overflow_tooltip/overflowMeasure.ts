export function findOverflowTarget(root: HTMLElement): HTMLElement {
  if (root.dataset.reportCellEllipsis === 'true') {
    return root;
  }

  const candidates: HTMLElement[] = [];
  const push = (el: HTMLElement | null) => {
    if (el && !candidates.includes(el)) candidates.push(el);
  };

  // Сначала лейблы (часто обрезаются в фильтрах отчётов), затем значение/чипы.
  push(root.querySelector<HTMLElement>('.MuiInputLabel-root:not(.MuiInputLabel-shrink)'));
  push(root.querySelector<HTMLElement>('.MuiInputLabel-root.MuiInputLabel-shrink'));
  push(root.querySelector<HTMLElement>('.MuiChip-label'));
  push(root.querySelector<HTMLElement>('.MuiInputBase-input'));
  push(root.querySelector<HTMLElement>('.MuiAutocomplete-input'));
  push(root.querySelector<HTMLElement>('.MuiDataGrid-cellContent'));
  push(root.querySelector<HTMLElement>('.MuiListItemText-primary'));

  for (const el of candidates) {
    if (el.textContent?.trim() && isElementOverflowing(el)) {
      return el;
    }
  }

  const inlineLabel = root.querySelector<HTMLElement>(
    '.MuiInputLabel-root:not(.MuiInputLabel-shrink)',
  );
  if (inlineLabel?.textContent?.trim()) {
    return inlineLabel;
  }

  return (
    root.querySelector<HTMLElement>('.MuiDataGrid-cellContent') ??
    root.querySelector<HTMLElement>('.MuiChip-label') ??
    root.querySelector<HTMLElement>('.MuiInputBase-input') ??
    root.querySelector<HTMLElement>('.MuiListItemText-primary') ??
    root.querySelector<HTMLElement>('.MuiAutocomplete-input') ??
    root.querySelector<HTMLElement>('.MuiInputLabel-root') ??
    root
  );
}

export function isElementOverflowing(el: HTMLElement): boolean {
  return el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;
}

let measureCanvas: HTMLCanvasElement | null = null;

function getMeasureCanvas(): HTMLCanvasElement {
  if (!measureCanvas) measureCanvas = document.createElement('canvas');
  return measureCanvas;
}

/** Ширина текста при nowrap (для MUI InputLabel, где scrollWidth часто врёт). */
function measureNowrapTextWidth(text: string, style: CSSStyleDeclaration): number {
  const ctx = getMeasureCanvas().getContext('2d');
  if (!ctx) return 0;
  ctx.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`.trim();
  return ctx.measureText(text).width;
}

function readScaleX(transform: string): number {
  if (!transform || transform === 'none') return 1;
  const matrix = transform.match(/matrix\(([^)]+)\)/);
  if (matrix) {
    const a = Number(matrix[1].split(',')[0]);
    return Number.isFinite(a) && a !== 0 ? Math.abs(a) : 1;
  }
  const matrix3d = transform.match(/matrix3d\(([^)]+)\)/);
  if (matrix3d) {
    const a = Number(matrix3d[1].split(',')[0]);
    return Number.isFinite(a) && a !== 0 ? Math.abs(a) : 1;
  }
  return 1;
}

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
  if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) {
    return true;
  }

  const inputValue =
    el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
      ? el.value.trim()
      : '';
  const text = inputValue || (el.textContent ?? '').trim();
  if (!text) return false;

  const style = window.getComputedStyle(el);
  const boxWidth = el.getBoundingClientRect().width;
  if (boxWidth <= 0) return false;

  // MUI InputLabel + text-overflow:ellipsis: scrollWidth часто == clientWidth,
  // хотя визуально текст обрезан. Сравниваем ширину строки с боксом (учёт scale shrink).
  const fullWidth = measureNowrapTextWidth(text, style);
  if (fullWidth <= 0) return false;

  const scaleX = readScaleX(style.transform);
  return fullWidth * scaleX > boxWidth + 1;
}

/** Есть ли в корне обрезанный лейбл/инпут/чип (для OverflowTooltip). */
export function rootHasOverflowingContent(root: HTMLElement): boolean {
  if (root.dataset.reportCellEllipsis === 'true') {
    return isElementOverflowing(root);
  }

  const selectors = [
    '.MuiInputLabel-root',
    '.MuiChip-label',
    '.MuiInputBase-input',
    '.MuiAutocomplete-input',
    '.MuiDataGrid-cellContent',
    '.MuiListItemText-primary',
  ];

  for (let s = 0; s < selectors.length; s += 1) {
    const nodes = root.querySelectorAll<HTMLElement>(selectors[s]);
    for (let i = 0; i < nodes.length; i += 1) {
      const el = nodes[i];
      const inputValue =
        el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
          ? el.value.trim()
          : '';
      if ((inputValue || el.textContent?.trim()) && isElementOverflowing(el)) {
        return true;
      }
    }
  }

  return isElementOverflowing(findOverflowTarget(root));
}

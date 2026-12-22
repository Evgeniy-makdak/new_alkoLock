import type {
  ReportEntityMetadata,
  ReportFieldDefinition,
  ReportQueryFilter,
  ReportQueryRequest,
} from '../types/reportApiTypes';

/** Поле metadata скрыто флагом visible:false (филиал и т.п.). Нет флага — видимо. */
export function isReportMetadataFieldVisible(field: ReportFieldDefinition | undefined): boolean {
  return field?.visible !== false;
}

function fieldPathHasBranch(fieldName: string): boolean {
  return fieldName
    .split('.')
    .some((part) => part.trim().toLowerCase() === 'branch' || part.trim().toLowerCase().includes('branch'));
}

function leafName(fieldName: string): string {
  const name = fieldName.trim();
  if (!name) return '';
  const i = name.lastIndexOf('.');
  return (i >= 0 ? name.slice(i + 1) : name).toLowerCase();
}

/**
 * Скрытое поле филиала, в которое кладём BranchId.
 * name/прочие скаляры с visible:false не подменяем идентификатором.
 */
export function isReportImplicitBranchIdField(field: ReportFieldDefinition): boolean {
  if (field.visible !== false) return false;
  const path = (field.fieldName ?? '').trim();
  if (!path || !fieldPathHasBranch(path)) return false;

  const leaf = leafName(path);
  if (leaf === 'name' || leaf === 'label') return false;

  const type = (field.type ?? '').toUpperCase();
  const ref = (field.referenceEntity ?? '').trim();
  if (leaf === 'id') return true;
  if (type === 'ENTITY' || ref === 'BranchOffice' || ref === 'Branch') return true;
  if (type === 'ID' || type === 'INTEGER' || type === 'INT' || type === 'LONG' || type === 'NUMBER') {
    return true;
  }
  return false;
}

/** fieldName фильтра: ENTITY branch → branch.id, иначе имя из metadata. */
export function resolveReportImplicitBranchFilterFieldName(field: ReportFieldDefinition): string {
  const path = (field.fieldName ?? '').trim();
  if (!path) return path;
  if (path.toLowerCase().endsWith('.id') || leafName(path) === 'id') return path;
  const type = (field.type ?? '').toUpperCase();
  const ref = (field.referenceEntity ?? '').trim();
  if (type === 'ENTITY' || ref === 'BranchOffice' || ref === 'Branch') {
    return `${path}.id`;
  }
  return path;
}

function pickBranchFilterOperator(field: ReportFieldDefinition): string {
  const ops = field.availableOperations ?? [];
  const inOp = ops.find((o) => (o.code ?? '').toLowerCase() === 'in');
  if (inOp?.code) return inOp.code;
  const eqOp = ops.find((o) => (o.code ?? '').toLowerCase() === 'eq');
  if (eqOp?.code) return eqOp.code;
  return ops[0]?.code?.trim() || 'in';
}

/** Неявные filters[] по полям visible:false + BranchId текущего филиала. */
export function buildReportImplicitBranchFilters(
  metadata: ReportEntityMetadata | null | undefined,
  branchId: number | null,
): ReportQueryFilter[] {
  if (!metadata?.fields?.length || branchId == null) return [];

  const seen = new Set<string>();
  const filters: ReportQueryFilter[] = [];

  for (const field of metadata.fields) {
    if (!isReportImplicitBranchIdField(field)) continue;
    const fieldName = resolveReportImplicitBranchFilterFieldName(field);
    if (!fieldName || seen.has(fieldName)) continue;
    seen.add(fieldName);
    const operator = pickBranchFilterOperator(field);
    const values = operator.toLowerCase() === 'in' ? [branchId] : [branchId];
    filters.push({ fieldName, operator, values });
  }

  return filters;
}

export function isReportImplicitBranchQueryFilter(
  filter: ReportQueryFilter,
  metadata: ReportEntityMetadata | null | undefined,
): boolean {
  const name = (filter.fieldName ?? '').trim();
  if (!name || !metadata?.fields?.length) return false;

  for (const field of metadata.fields) {
    if (!isReportImplicitBranchIdField(field)) continue;
    const apiName = resolveReportImplicitBranchFilterFieldName(field);
    if (name === apiName || name === field.fieldName) return true;
  }
  return false;
}

/** Добавляет неявные фильтры филиала, не дублируя уже существующие. */
export function appendReportImplicitBranchFilters(
  request: ReportQueryRequest,
  metadata: ReportEntityMetadata | null | undefined,
  branchId: number | null,
): ReportQueryRequest {
  const extra = buildReportImplicitBranchFilters(metadata, branchId);
  if (!extra.length) return request;

  const filters = [...(request.filters ?? [])];
  for (const next of extra) {
    const exists = filters.some(
      (item) =>
        item.fieldName === next.fieldName &&
        String(item.operator).toLowerCase() === String(next.operator).toLowerCase(),
    );
    if (!exists) filters.push(next);
  }
  return { ...request, filters };
}

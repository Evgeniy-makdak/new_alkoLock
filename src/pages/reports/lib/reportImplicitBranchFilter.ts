import type {
  ReportEntityMetadata,
  ReportFieldDefinition,
  ReportLogicConnect,
  ReportLogicOperator,
  ReportQueryFilter,
  ReportQueryRequest,
} from '../types/reportApiTypes';

type NestedMetadataByName = Record<string, ReportEntityMetadata | null | undefined>;

/** Поле metadata скрыто флагом visible:false (филиал и т.п.). Нет флага — видимо. */
export function isReportMetadataFieldVisible(field: ReportFieldDefinition | undefined): boolean {
  return field?.visible !== false;
}

function fieldPathHasBranch(fieldName: string): boolean {
  return fieldName
    .split('.')
    .some((part) => {
      const p = part.trim().toLowerCase();
      return p === 'branch' || p.includes('branch');
    });
}

function leafName(fieldName: string): string {
  const name = fieldName.trim();
  if (!name) return '';
  const i = name.lastIndexOf('.');
  return (i >= 0 ? name.slice(i + 1) : name).toLowerCase();
}

function isBranchOfficeEntity(name: string | null | undefined): boolean {
  const n = (name ?? '').trim();
  return n === 'BranchOffice' || n === 'Branch';
}

/**
 * Скрытое поле филиала, в которое кладём BranchId.
 * name/прочие скаляры с visible:false не подменяем идентификатором.
 * У BranchOffice поля называются `id` / `name` — без слова branch в fieldName.
 */
export function isReportImplicitBranchIdField(
  field: ReportFieldDefinition,
  options?: { forceBranchContext?: boolean },
): boolean {
  if (field.visible !== false) return false;
  const path = (field.fieldName ?? '').trim();
  if (!path) return false;

  const leaf = leafName(path);
  if (leaf === 'name' || leaf === 'label') return false;

  const inBranchContext = options?.forceBranchContext === true || fieldPathHasBranch(path);
  if (!inBranchContext) return false;

  const type = (field.type ?? '').toUpperCase();
  const ref = (field.referenceEntity ?? '').trim();
  if (leaf === 'id') return true;
  if (type === 'ENTITY' || isBranchOfficeEntity(ref) || ref === 'BranchAssignment') return true;
  if (type === 'ID' || type === 'INTEGER' || type === 'INT' || type === 'LONG' || type === 'NUMBER') {
    return true;
  }
  return false;
}

/** fieldName фильтра: ENTITY branch → ….branch.id, иначе имя из metadata. */
export function resolveReportImplicitBranchFilterFieldName(
  field: ReportFieldDefinition,
  pathPrefix = '',
): string {
  const local = (field.fieldName ?? '').trim();
  if (!local) return local;
  const path = pathPrefix ? `${pathPrefix}.${local}` : local;
  if (path.toLowerCase().endsWith('.id') || leafName(path) === 'id') return path;
  const type = (field.type ?? '').toUpperCase();
  const ref = (field.referenceEntity ?? '').trim();
  if (type === 'ENTITY' || isBranchOfficeEntity(ref)) {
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

function pushUniqueFilter(
  filters: ReportQueryFilter[],
  seen: Set<string>,
  field: ReportFieldDefinition,
  fieldName: string,
  branchId: number,
): void {
  if (!fieldName || seen.has(fieldName)) return;
  seen.add(fieldName);
  const operator = pickBranchFilterOperator(field);
  filters.push({ fieldName, operator, values: [branchId] });
}

function collectFromMetadataFields(
  fields: ReportFieldDefinition[] | undefined,
  pathPrefix: string,
  forceBranchContext: boolean,
  branchId: number,
  filters: ReportQueryFilter[],
  seen: Set<string>,
): void {
  if (!fields?.length) return;
  for (const field of fields) {
    if (!isReportImplicitBranchIdField(field, { forceBranchContext })) continue;
    const fieldName = resolveReportImplicitBranchFilterFieldName(field, pathPrefix);
    pushUniqueFilter(filters, seen, field, fieldName, branchId);
  }
}

function walkNestedBranchFields(
  rootFields: ReportFieldDefinition[] | undefined,
  nestedByName: NestedMetadataByName,
  branchId: number,
  filters: ReportQueryFilter[],
  seen: Set<string>,
): void {
  if (!rootFields?.length) return;

  const visit = (
    fields: ReportFieldDefinition[],
    pathPrefix: string,
    forceBranchContext: boolean,
    stack: Set<string>,
  ) => {
    collectFromMetadataFields(fields, pathPrefix, forceBranchContext, branchId, filters, seen);

    for (const field of fields) {
      const ref = (field.referenceEntity ?? '').trim();
      if (!ref || stack.has(`${pathPrefix}|${ref}`)) continue;
      const nested = nestedByName[ref];
      if (!nested?.fields?.length) continue;

      const nextPrefix = pathPrefix
        ? `${pathPrefix}.${field.fieldName}`
        : field.fieldName;
      const nextForce =
        forceBranchContext ||
        fieldPathHasBranch(field.fieldName) ||
        isBranchOfficeEntity(ref) ||
        ref === 'BranchAssignment';

      const nextStack = new Set(stack);
      nextStack.add(`${pathPrefix}|${ref}`);
      visit(nested.fields, nextPrefix, nextForce, nextStack);
    }
  };

  visit(rootFields, '', false, new Set());
}

/**
 * Один канонический путь филиала на тип отчёта (без вложенных vehicleBind/initiator/…).
 * DeviceEvent → branch.id; AutoServiceHistory → device.assignment.branch.id;
 * User / MonitoringDevice / Vehicle → assignment.branch.id.
 */
export function resolveReportCanonicalBranchFilterFieldName(
  entityName: string | null | undefined,
): string {
  const entity = (entityName ?? '').trim();
  if (entity === 'DeviceEvent') return 'branch.id';
  if (entity === 'AutoServiceHistory') return 'device.assignment.branch.id';
  return 'assignment.branch.id';
}

/** Неявные filters[] по полям visible:false + BranchId текущего филиала. */
export function buildReportImplicitBranchFilters(
  metadata: ReportEntityMetadata | null | undefined,
  branchId: number | null,
  nestedByName: NestedMetadataByName = {},
): ReportQueryFilter[] {
  if (!metadata?.fields?.length || branchId == null) return [];

  const seen = new Set<string>();
  const candidates: ReportQueryFilter[] = [];

  // Корень + вложенные visible:false — только чтобы понять, что филиал скрыт.
  collectFromMetadataFields(metadata.fields, '', false, branchId, candidates, seen);
  walkNestedBranchFields(metadata.fields, nestedByName, branchId, candidates, seen);
  if (!candidates.length) return [];

  const canonical = resolveReportCanonicalBranchFilterFieldName(metadata.entityName);
  const matched = candidates.find((item) => item.fieldName === canonical);
  if (matched) return [matched];

  return [
    {
      fieldName: canonical,
      operator: candidates[0].operator,
      values: [branchId],
    },
  ];
}

export function isReportImplicitBranchQueryFilter(
  filter: ReportQueryFilter,
  metadata: ReportEntityMetadata | null | undefined,
  nestedByName: NestedMetadataByName = {},
): boolean {
  const name = (filter.fieldName ?? '').trim();
  if (!name) return false;

  // Канонические и устаревшие «лишние» пути филиала — не показывать в UI restore.
  if (name === 'branch.id' || name === 'assignment.branch.id' || name.endsWith('.branch.id')) {
    return true;
  }

  if (!metadata?.fields?.length) return false;

  const built = buildReportImplicitBranchFilters(metadata, 0, nestedByName);
  return built.some((item) => item.fieldName === name);
}

/** Добавляет неявные фильтры филиала, не дублируя уже существующие. */
export function appendReportImplicitBranchFilters(
  request: ReportQueryRequest,
  metadata: ReportEntityMetadata | null | undefined,
  branchId: number | null,
  nestedByName: NestedMetadataByName = {},
): ReportQueryRequest {
  const extra = buildReportImplicitBranchFilters(metadata, branchId, nestedByName);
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

function reportFilterGroupOrDefault(filter: ReportQueryFilter): number {
  const group = Number(filter.group);
  return Number.isFinite(group) && group > 0 ? group : 1;
}

/**
 * Неявный филиал всегда через И с пользовательскими фильтрами.
 * Один пользовательский блок (без своего logicConnects) — тот же group + and,
 * как у двух обычных фильтров. Несколько пользовательских групп не смешиваем
 * с филиалом: иначе ИЛИ между ними обошло бы ограничение филиала.
 */
export function combineReportImplicitBranchFiltersWithAnd(
  request: ReportQueryRequest,
  metadata: ReportEntityMetadata | null | undefined,
  nestedByName: NestedMetadataByName = {},
): ReportQueryRequest {
  const filters = request.filters ?? [];
  const branchFilters = filters.filter((filter) =>
    isReportImplicitBranchQueryFilter(filter, metadata, nestedByName),
  );
  const userFilters = filters.filter(
    (filter) => !isReportImplicitBranchQueryFilter(filter, metadata, nestedByName),
  );
  if (!branchFilters.length || !userFilters.length) return request;

  const userConnects = request.logicConnects ?? [];
  const userGroups = new Set(userFilters.map((filter) => reportFilterGroupOrDefault(filter)));

  if (userConnects.length === 0 && userGroups.size <= 1) {
    const group = userFilters.length ? reportFilterGroupOrDefault(userFilters[0]) : 1;
    return {
      ...request,
      filters: [
        ...branchFilters.map((filter) => ({ ...filter, group })),
        ...userFilters.map((filter) => ({
          ...filter,
          group: filter.group ?? group,
        })),
      ],
      logicConnects: [{ groupNumber: group, logicOperator: 'and' }],
    };
  }

  const bumpedUsers = userFilters.map((filter) => ({
    ...filter,
    group: reportFilterGroupOrDefault(filter) + 1,
  }));
  const bumpedConnects: ReportLogicConnect[] = userConnects.map((connect) => ({
    ...connect,
    groupNumber: connect.groupNumber + 1,
  }));

  return {
    ...request,
    filters: [...branchFilters.map((filter) => ({ ...filter, group: 1 })), ...bumpedUsers],
    logicConnects: [{ groupNumber: 1, logicOperator: 'and' }, ...bumpedConnects],
  };
}

/** Добавляет неявный филиал и связывает его с пользовательскими фильтрами через И. */
export function applyReportImplicitBranchFilters(
  request: ReportQueryRequest,
  metadata: ReportEntityMetadata | null | undefined,
  branchId: number | null,
  nestedByName: NestedMetadataByName = {},
): ReportQueryRequest {
  return combineReportImplicitBranchFiltersWithAnd(
    appendReportImplicitBranchFilters(request, metadata, branchId, nestedByName),
    metadata,
    nestedByName,
  );
}

/**
 * Оператор И/ИЛИ между пользовательскими фильтрами при restore.
 * Ведущий and у сгруппированного неявного филиала не считаем выбором пользователя.
 */
export function restoreReportComposeFilterLogicOperator(
  body: ReportQueryRequest | null | undefined,
  metadata: ReportEntityMetadata | null | undefined = null,
  nestedByName: NestedMetadataByName = {},
): ReportLogicOperator {
  const connects = body?.logicConnects ?? [];
  const branchGrouped = (body?.filters ?? []).some(
    (filter) =>
      isReportImplicitBranchQueryFilter(filter, metadata, nestedByName) && filter.group != null,
  );
  const userConnects =
    branchGrouped && connects[0]?.logicOperator === 'and' ? connects.slice(1) : connects;
  return userConnects[0]?.logicOperator === 'and' ? 'and' : 'or';
}

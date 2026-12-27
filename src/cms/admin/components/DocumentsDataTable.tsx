"use client";

import * as React from "react";
import {
  type Column,
  type ColumnDef,
  type ColumnFiltersState,
  type SortingState,
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Check,
  Loader2,
  MoreHorizontal,
  Search,
} from "lucide-react";

import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./ui/alert-dialog";
import { Badge, StatusBadge } from "./ui/badge";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { Input } from "./ui/input";
import { DEFAULT_DATE_SETTINGS, TIMESTAMP_COLUMNS, formatDateWith, type DateSettings } from "../../core/date-format";
import { cn } from "../lib/utils";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
import { navigateTo } from "../lib/navigate";

type DataTableColumn = {
  key: string;
  label: string;
  // Non-field columns (e.g. collaboration review state) opt out of sorting so
  // they never send a sort-by request for a column the DB doesn't have.
  sortable?: boolean;
};

type LocaleState = { status: string; outdated?: boolean };

const LOCALE_DOT: Record<string, string> = {
  published: "bg-emerald-500",
  changed: "bg-amber-500",
  scheduled: "bg-violet-500",
  draft: "bg-blue-500",
};

const languageNames = new Intl.DisplayNames(["en"], { type: "language", fallback: "code" });
const languageLabel = (locale: string) => {
  try {
    return languageNames.of(locale) ?? locale.toUpperCase();
  } catch {
    return locale.toUpperCase();
  }
};

const describeLocale = (locale: string, state: LocaleState | undefined) =>
  [languageLabel(locale), state ? state.status : "not translated yet", state?.outdated ? "original changed since" : ""]
    .filter(Boolean)
    .join(" · ");

export type DataTableRow = {
  id: string;
  editHref: string;
  status?: string;
  singleton?: boolean;
  locales: string[];
  /** Per-language status; with `supportedLocales` the column shows every language, translated or not. */
  localeStates?: Record<string, LocaleState>;
  searchText: string;
  values: Record<string, string>;
  /** Live URL for the "__page" column (e.g. Singles), rendered as an external link. */
  pageHref?: string;
};

type ServerPaginationConfig = {
  totalDocs: number;
  totalPages: number;
  currentPage: number;
  currentSort: { field: string; direction: "asc" | "desc" };
  currentSearch: string;
};

export const PAGE_SIZE = 10;

type DocumentsDataTableProps = {
  collectionSlug: string;
  draftsEnabled?: boolean;
  duplicateEnabled?: boolean;
  /** Offer Delete on rows and selections; false when the collection's delete rule denies it. */
  deleteEnabled?: boolean;
  /** Show the Locales column. Defaults to true for callers (e.g. Recent) that mix collections. */
  showLocalesColumn?: boolean;
  defaultLocale?: string;
  labelField?: string;
  newHref?: string;
  title: string;
  searchPlaceholder?: string;
  columns: DataTableColumn[];
  data: DataTableRow[];
  serverPagination?: ServerPaginationConfig;
  /** Bulk status change: if provided, renders "Mark as <status>" entries in the selection menu. */
  statusOptions?: string[];
  /** Language filter in the toolbar (multilingual collections only); each option is a server-side link. */
  languageFilter?: { active: string; options: Array<{ value: string; label: string; href: string }> };
  dateSettings?: DateSettings;
  /** Every content language, so rows show which ones are still missing. */
  supportedLocales?: string[];
  /** Locale and availability the server-side list was read with; re-fetches keep them. */
  localeQuery?: { locale: string; availability?: "exact" | "missing" };
  /** Extra entries for the selection menu. */
  bulkActions?: Array<{ label: string; onSelect: (rows: DataTableRow[]) => void }>;
  /** Makes rows draggable. A selected row brings the whole selection along. */
  onRowsDragStart?: (rows: DataTableRow[], event: React.DragEvent) => void;
  onRowsDragEnd?: () => void;
};

const getVisualStatus = (d: Record<string, unknown>): string => {
  const status = String(d._status ?? "draft");
  if (status === "scheduled") return "scheduled";
  if (status === "published" && d._published) return "changed";
  return status;
};

// Rebuilds row values after a client-side re-fetch (sort/search/page change). The
// "__page"/"__usage" values are pre-computed server-side (see the collection GET route)
// since they aren't stored fields — this just reads them back.
const formatRowValue = (columnKey: string, entry: Record<string, unknown>, dateSettings: DateSettings): string => {
  if (columnKey === "_status") return getVisualStatus(entry);
  if (columnKey === "__usage") return `${Number(entry.__usage ?? 0)} places`;
  if (TIMESTAMP_COLUMNS.has(columnKey)) return formatDateWith(entry[columnKey], dateSettings);
  return String(entry[columnKey] ?? "—");
};

function DataTableColumnHeader({ column, title }: { column: Column<DataTableRow, unknown>; title: string }) {
  if (!column.getCanSort()) {
    return <span>{title}</span>;
  }

  const sorted = column.getIsSorted();
  const SortIcon = sorted === "asc" ? ArrowUp : sorted === "desc" ? ArrowDown : ArrowUpDown;

  return (
    <Button
      variant="ghost"
      size="sm"
      className="-ml-2 h-8 px-2 text-sm font-medium"
      onClick={() => column.toggleSorting(sorted === "asc")}
    >
      <span>{title}</span>
      <SortIcon className="text-muted-foreground size-4" />
    </Button>
  );
}

export default function DocumentsDataTable({
  collectionSlug,
  draftsEnabled = false,
  duplicateEnabled = true,
  deleteEnabled = true,
  showLocalesColumn = true,
  defaultLocale,
  labelField = "title",
  newHref,
  title,
  searchPlaceholder = "Filter documents...",
  columns,
  data,
  serverPagination,
  statusOptions,
  languageFilter,
  dateSettings = DEFAULT_DATE_SETTINGS,
  supportedLocales,
  localeQuery,
  bulkActions = [],
  onRowsDragStart,
  onRowsDragEnd,
}: DocumentsDataTableProps) {
  const isServerMode = !!serverPagination;

  const [actionError, setActionError] = React.useState<string | null>(null);
  const [sorting, setSorting] = React.useState<SortingState>([]);
  const [columnFilters, setColumnFilters] = React.useState<ColumnFiltersState>([]);
  const [columnVisibility, setColumnVisibility] = React.useState<Record<string, boolean>>({
    search: false,
  });
  const [rowSelection, setRowSelection] = React.useState({});
  const [isPending, startTransition] = React.useTransition();
  const [deleteConfirm, setDeleteConfirm] = React.useState<DataTableRow[] | null>(null);
  const [deleteRefWarning, setDeleteRefWarning] = React.useState<string | null>(null);

  // Check for references when delete is triggered
  React.useEffect(() => {
    if (!deleteConfirm || deleteConfirm.length === 0) {
      setDeleteRefWarning(null);
      return;
    }
    (async () => {
      let totalRefs = 0;
      const parts: string[] = [];
      for (const row of deleteConfirm) {
        try {
          const res = await fetch(`/api/cms/references/${collectionSlug}/${row.id}`);
          if (res.ok) {
            const { refs, total } = await res.json();
            totalRefs += total;
            for (const r of refs) {
              const existing = parts.find((p) => p.includes(r.collection.toLowerCase()));
              if (!existing) parts.push(`${r.count} ${r.collection.toLowerCase()}`);
            }
          }
        } catch {}
      }
      if (totalRefs > 0) {
        setDeleteRefWarning(`Referenced by ${parts.join(", ")}. Deleting will leave broken references.`);
      } else {
        setDeleteRefWarning(null);
      }
    })();
  }, [deleteConfirm, collectionSlug]);

  // Server-side pagination state
  const [serverData, setServerData] = React.useState<DataTableRow[]>(data);
  const [serverTotalDocs, setServerTotalDocs] = React.useState(serverPagination?.totalDocs ?? 0);
  const [serverTotalPages, setServerTotalPages] = React.useState(serverPagination?.totalPages ?? 1);
  const [serverPage, setServerPage] = React.useState(serverPagination?.currentPage ?? 1);
  const [serverSort, setServerSort] = React.useState(serverPagination?.currentSort ?? null);
  const [serverSearch, setServerSearch] = React.useState(serverPagination?.currentSearch ?? "");
  const [searchInput, setSearchInput] = React.useState(serverPagination?.currentSearch ?? "");
  const [isLoading, setIsLoading] = React.useState(false);
  const searchTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchPage = React.useCallback(
    async (page: number, sort: { field: string; direction: string } | null, search: string) => {
      if (!isServerMode) return;
      setIsLoading(true);
      setRowSelection({});
      try {
        const params = new URLSearchParams();
        params.set("status", "any");
        params.set("limit", String(PAGE_SIZE));
        params.set("offset", String((page - 1) * PAGE_SIZE));
        if (sort) {
          params.set("sort", JSON.stringify(sort));
        }
        if (search) {
          params.set("search", search);
        }
        if (localeQuery) {
          params.set("locale", localeQuery.locale);
          if (localeQuery.availability) params.set("availability", localeQuery.availability);
        }

        const response = await fetch(`/api/cms/${collectionSlug}?${params}`);
        if (!response.ok) throw new Error("Failed to fetch");
        const result = await response.json();

        setServerData(
          result.docs.map((entry: Record<string, unknown>) => ({
            id: String(entry._id),
            editHref: `/admin/${collectionSlug}/${entry._id}${localeQuery?.availability ? `?locale=${localeQuery.locale}` : ""}`,
            status: getVisualStatus(entry),
            locales: Array.isArray(entry._availableLocales)
              ? (entry._availableLocales as string[])
              : defaultLocale
                ? [defaultLocale]
                : [],
            localeStates: entry._localeStates as Record<string, LocaleState> | undefined,
            searchText: String(entry[labelField] ?? entry.slug ?? entry._id ?? ""),
            pageHref: entry._pageHref as string | undefined,
            values: Object.fromEntries(
              columns.map((column) => [column.key, formatRowValue(column.key, entry, dateSettings)]),
            ),
          })),
        );
        setServerTotalDocs(result.totalDocs);
        setServerTotalPages(result.totalPages);
        setServerPage(page);

        // Update URL for bookmarkability
        const url = new URL(window.location.href);
        url.searchParams.set("page", String(page));
        if (sort) {
          url.searchParams.set("sort", sort.field);
          url.searchParams.set("dir", sort.direction);
        }
        if (search) {
          url.searchParams.set("q", search);
        } else {
          url.searchParams.delete("q");
        }
        url.searchParams.delete("_toast");
        url.searchParams.delete("_msg");
        window.history.replaceState({}, "", url.pathname + url.search);
      } catch (error) {
        console.error("Failed to fetch page:", error);
      } finally {
        setIsLoading(false);
      }
    },
    [isServerMode, collectionSlug, columns, defaultLocale, labelField, dateSettings, localeQuery],
  );

  // Cleanup debounce timer
  React.useEffect(() => {
    return () => {
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    };
  }, []);

  // "C" hotkey to create new document
  React.useEffect(() => {
    if (!newHref) return;
    const handleKeydown = (e: KeyboardEvent) => {
      if (e.key === "c" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const tag = (e.target as HTMLElement).tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
        if ((e.target as HTMLElement).isContentEditable) return;
        navigateTo(newHref);
      }
    };
    document.addEventListener("keydown", handleKeydown);
    return () => document.removeEventListener("keydown", handleKeydown);
  }, [newHref]);

  const primaryColumnKey = columns.find((column) => !column.key.startsWith("_"))?.key ?? columns[0]?.key;

  const handleSearchChange = React.useCallback(
    (value: string) => {
      setSearchInput(value);
      if (!isServerMode) return;
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
      searchTimerRef.current = setTimeout(() => {
        setServerSearch(value);
        void fetchPage(1, serverSort, value);
      }, 300);
    },
    [isServerMode, serverSort, fetchPage],
  );

  const handleSortingChange = React.useCallback(
    (updater: React.SetStateAction<SortingState>) => {
      const newSorting = typeof updater === "function" ? updater(sorting) : updater;
      setSorting(newSorting);

      if (isServerMode && newSorting.length > 0) {
        const sort = {
          field: newSorting[0].id,
          direction: (newSorting[0].desc ? "desc" : "asc") as "asc" | "desc",
        };
        setServerSort(sort);
        void fetchPage(1, sort, serverSearch);
      }
    },
    [isServerMode, sorting, serverSearch, fetchPage],
  );

  const runStatusChange = React.useCallback(
    async (newStatus: string, rows: DataTableRow[]) => {
      if (!rows.length) return;
      setActionError(null);
      try {
        await Promise.all(
          rows.map(async (row) => {
            const rowCollection = row.editHref.split("/")[2] ?? collectionSlug;
            const body = new URLSearchParams({ _action: "update", status: newStatus });
            const response = await fetch(`/api/cms/${rowCollection}/${row.id}`, {
              method: "POST",
              headers: { "Content-Type": "application/x-www-form-urlencoded" },
              body: body.toString(),
            });
            if (!response.ok) throw new Error(`Failed to update status for ${row.id}.`);
          }),
        );

        if (isServerMode) {
          await fetchPage(serverPage, serverSort, serverSearch);
          return;
        }
        const count = rows.length;
        const label = count === 1 ? "document" : "documents";
        const url = new URL(window.location.href);
        url.searchParams.set("_toast", "success");
        url.searchParams.set("_msg", `${count} ${label} marked as ${newStatus}`);
        navigateTo(url.pathname + url.search);
      } catch (error) {
        const msg = error instanceof Error ? error.message : "Status change failed";
        if (isServerMode) {
          setActionError(msg);
          return;
        }
        const url = new URL(window.location.href);
        url.searchParams.set("_toast", "error");
        url.searchParams.set("_msg", msg);
        navigateTo(url.pathname + url.search);
      }
    },
    [collectionSlug, isServerMode, serverPage, serverSort, serverSearch, fetchPage],
  );

  const runAction = React.useCallback(
    async (action: "publish" | "unpublish" | "delete" | "duplicate", rows: DataTableRow[]) => {
      if (!rows.length) {
        return;
      }

      setActionError(null);

      try {
        // Duplicate action: create a copy and redirect to its edit page
        if (action === "duplicate") {
          const row = rows[0];
          const rowCollection = row.editHref.split("/")[2] ?? collectionSlug;
          const response = await fetch(`/api/cms/${rowCollection}/${row.id}/duplicate`, {
            method: "POST",
            headers: { Accept: "application/json" },
          });
          if (!response.ok) throw new Error("Failed to duplicate document.");
          const created = await response.json();
          navigateTo(`/admin/${rowCollection}/${created._id}?_toast=success&_msg=Document+duplicated`);
          return;
        }

        await Promise.all(
          rows.map(async (row) => {
            // Extract collection slug from editHref (/admin/{slug}/{id})
            const rowCollection = row.editHref.split("/")[2] ?? collectionSlug;
            const endpoint =
              action === "delete"
                ? `/api/cms/${rowCollection}/${row.id}`
                : `/api/cms/${rowCollection}/${row.id}/${action}`;

            const response = await fetch(endpoint, {
              method: action === "delete" ? "DELETE" : "POST",
              headers: {
                Accept: "application/json",
              },
            });

            if (!response.ok) {
              throw new Error(`Failed to ${action} document.`);
            }
          }),
        );

        if (isServerMode) {
          // Re-fetch current page after action
          const targetPage = action === "delete" ? 1 : serverPage;
          await fetchPage(targetPage, serverSort, serverSearch);
          return;
        }

        // Reload with toast params so the server-side Toast component renders
        const count = rows.length;
        const label = count === 1 ? "document" : "documents";
        const pastTense = action === "publish" ? "published" : action === "unpublish" ? "unpublished" : "deleted";
        const msg = `${count} ${label} ${pastTense}`;
        const url = new URL(window.location.href);
        url.searchParams.set("_toast", "success");
        url.searchParams.set("_msg", msg);
        navigateTo(url.pathname + url.search);
      } catch (error) {
        const msg = error instanceof Error ? error.message : "Action failed";
        if (isServerMode) {
          setActionError(msg);
          return;
        }
        const url = new URL(window.location.href);
        url.searchParams.set("_toast", "error");
        url.searchParams.set("_msg", msg);
        navigateTo(url.pathname + url.search);
      }
    },
    [collectionSlug, isServerMode, serverPage, serverSort, serverSearch, fetchPage],
  );

  const tableColumns = React.useMemo<ColumnDef<DataTableRow>[]>(
    () => [
      {
        id: "select",
        header: ({ table }) => (
          <Checkbox
            checked={table.getIsAllPageRowsSelected()}
            indeterminate={table.getIsSomePageRowsSelected()}
            onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
            aria-label="Select all"
          />
        ),
        cell: ({ row }) => (
          <Checkbox
            checked={row.getIsSelected()}
            onCheckedChange={(value) => row.toggleSelected(!!value)}
            aria-label="Select row"
          />
        ),
        enableSorting: false,
        enableHiding: false,
      },
      ...(!isServerMode
        ? [
            {
              id: "search",
              accessorFn: (row: DataTableRow) =>
                [row.searchText, ...Object.values(row.values), row.locales.join(" ")].join(" ").toLowerCase(),
              header: () => null,
              cell: () => null,
              enableSorting: false,
              enableHiding: false,
            } as ColumnDef<DataTableRow>,
          ]
        : []),
      ...columns.map<ColumnDef<DataTableRow>>((column) => ({
        accessorFn: (row) => row.values[column.key] ?? "",
        id: column.key,
        enableSorting: column.sortable !== false,
        header: ({ column: headerColumn }) => <DataTableColumnHeader column={headerColumn} title={column.label} />,
        cell: ({ row }) => {
          const value = row.original.values[column.key] ?? "\u2014";
          if (column.key === "_status") {
            return (
              <StatusBadge
                status={row.original.status ?? value}
                className="text-muted-foreground text-sm font-normal"
              />
            );
          }
          if (column.key === "__page") {
            return row.original.pageHref ? (
              <a
                href={row.original.pageHref}
                target="_blank"
                rel="noreferrer"
                title={value}
                onClick={(e) => e.stopPropagation()}
                className="text-muted-foreground hover:text-foreground inline-flex max-w-64 min-w-0 items-center gap-1 underline-offset-2 hover:underline"
              >
                <span className="truncate">{value}</span>
                <ArrowUpRight className="size-3.5 shrink-0" />
              </a>
            ) : (
              <div className="text-muted-foreground max-w-64 truncate">{value}</div>
            );
          }
          const isPrimary = column.key === primaryColumnKey;
          return (
            <>
              {isPrimary ? (
                <a
                  href={row.original.editHref}
                  className="text-foreground font-medium underline-offset-2 hover:underline"
                >
                  {value}
                </a>
              ) : (
                <div className="text-muted-foreground">{value}</div>
              )}
            </>
          );
        },
      })),
      ...(showLocalesColumn
        ? [
            {
              accessorFn: (row: DataTableRow) => row.locales.join(", "),
              id: "locales",
              header: ({ column }: { column: Column<DataTableRow, unknown> }) => (
                <DataTableColumnHeader column={column} title="Languages" />
              ),
              cell: ({ row }: { row: { original: DataTableRow } }) => {
                const base = row.original.editHref.split("?")[0];
                const states = row.original.localeStates;
                const listed = supportedLocales && states ? supportedLocales : row.original.locales;
                // The API lists the original language first in _localeStates.
                const original = states ? Object.keys(states)[0] : undefined;
                const shown = original ? [original, ...listed.filter((locale) => locale !== original)] : listed;
                return (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {shown.map((locale, index) => {
                      const state = states?.[locale];
                      const missing = Boolean(states) && !state;
                      const label = states ? describeLocale(locale, state) : languageLabel(locale);
                      return (
                        <React.Fragment key={locale}>
                          {original && index === 1 && <span className="bg-border h-4 w-px" />}
                          <a
                            href={`${base}?locale=${locale}`}
                            title={label}
                            aria-label={label}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <Badge
                              variant="outline"
                              className={cn(
                                "gap-1.5 uppercase transition-colors",
                                missing
                                  ? "text-muted-foreground/60 hover:text-muted-foreground border-dashed"
                                  : "text-muted-foreground hover:border-foreground/50 hover:text-foreground",
                                state?.outdated && "border-amber-500/60",
                              )}
                            >
                              {state && (
                                <span
                                  className={cn("size-1.5 rounded-full", LOCALE_DOT[state.status] ?? LOCALE_DOT.draft)}
                                />
                              )}
                              {locale}
                            </Badge>
                          </a>
                        </React.Fragment>
                      );
                    })}
                  </div>
                );
              },
            } as ColumnDef<DataTableRow>,
          ]
        : []),
      {
        id: "actions",
        enableSorting: false,
        enableHiding: false,
        cell: ({ row }) => (
          <div className="flex justify-end">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" className="rounded-md" aria-label="Open actions menu">
                  <MoreHorizontal />
                  <span className="sr-only">Open menu</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuLabel>Actions</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => navigateTo(row.original.editHref)}>Edit document</DropdownMenuItem>
                {duplicateEnabled && !row.original.singleton && (
                  <DropdownMenuItem
                    disabled={isPending}
                    onClick={() =>
                      startTransition(() => {
                        void runAction("duplicate", [row.original]);
                      })
                    }
                  >
                    Duplicate
                  </DropdownMenuItem>
                )}
                {draftsEnabled && (
                  <>
                    <DropdownMenuItem
                      disabled={isPending || row.original.status === "published"}
                      onClick={() =>
                        startTransition(() => {
                          void runAction("publish", [row.original]);
                        })
                      }
                    >
                      Publish
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={isPending || row.original.status === "draft"}
                      onClick={() =>
                        startTransition(() => {
                          void runAction("unpublish", [row.original]);
                        })
                      }
                    >
                      Unpublish
                    </DropdownMenuItem>
                  </>
                )}
                {deleteEnabled && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      variant="destructive"
                      disabled={isPending}
                      onClick={() => setDeleteConfirm([row.original])}
                    >
                      Delete
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ),
      },
    ],
    [
      columns,
      draftsEnabled,
      duplicateEnabled,
      deleteEnabled,
      showLocalesColumn,
      supportedLocales,
      isPending,
      primaryColumnKey,
      isServerMode,
      runAction,
    ],
  );

  const table = useReactTable({
    data: isServerMode ? serverData : data,
    columns: tableColumns,
    getRowId: (row) => row.id,
    enableRowSelection: true,
    onSortingChange: isServerMode ? handleSortingChange : setSorting,
    onColumnFiltersChange: setColumnFilters,
    onColumnVisibilityChange: setColumnVisibility,
    onRowSelectionChange: setRowSelection,
    getCoreRowModel: getCoreRowModel(),
    ...(isServerMode
      ? {
          manualPagination: true,
          manualSorting: true,
          manualFiltering: true,
          pageCount: serverTotalPages,
        }
      : {
          getPaginationRowModel: getPaginationRowModel(),
          getSortedRowModel: getSortedRowModel(),
          getFilteredRowModel: getFilteredRowModel(),
          initialState: { pagination: { pageIndex: 0, pageSize: PAGE_SIZE } },
        }),
    state: {
      sorting,
      columnFilters,
      columnVisibility,
      rowSelection,
      ...(isServerMode ? { pagination: { pageIndex: serverPage - 1, pageSize: PAGE_SIZE } } : {}),
    },
  });

  const searchColumn = !isServerMode ? table.getColumn("search") : null;
  const selectedRows = table.getSelectedRowModel().rows.map((row) => row.original);
  const displayedTotal = isServerMode ? serverTotalDocs : table.getFilteredRowModel().rows.length;
  const displayedPageCount = isServerMode ? serverTotalPages : table.getPageCount();
  const displayedPageIndex = isServerMode ? serverPage : table.getState().pagination.pageIndex + 1;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <div className="relative w-full sm:w-80">
            <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
            <Input
              placeholder={searchPlaceholder}
              value={isServerMode ? searchInput : ((searchColumn?.getFilterValue() as string) ?? "")}
              onChange={(event) => {
                const value = event.target.value;
                if (isServerMode) {
                  handleSearchChange(value);
                } else {
                  searchColumn?.setFilterValue(value);
                }
              }}
              className="pl-9 text-sm"
            />
          </div>
          <div className="text-muted-foreground hidden text-sm md:block">
            {isLoading ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <>
                {displayedTotal} {title.toLowerCase()}
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {languageFilter && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm">
                  {languageFilter.active
                    ? (languageFilter.options.find((option) => option.value === languageFilter.active)?.label ??
                      "All languages")
                    : "All languages"}
                  <ChevronDown className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                {languageFilter.options.map((option) => (
                  <DropdownMenuItem key={option.value} onClick={() => navigateTo(option.href)}>
                    <Check
                      className={cn("size-4", option.value === languageFilter.active ? "opacity-100" : "opacity-0")}
                    />
                    {option.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {selectedRows.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" disabled={isPending}>
                  {isPending ? "Working..." : `${selectedRows.length} selected`}
                  <ChevronDown className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuLabel>Selected actions</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {selectedRows.length === 1 && (
                  <DropdownMenuItem onClick={() => navigateTo(selectedRows[0].editHref)}>
                    Edit document
                  </DropdownMenuItem>
                )}
                {draftsEnabled && (
                  <>
                    <DropdownMenuItem
                      disabled={isPending}
                      onClick={() =>
                        startTransition(() => {
                          void runAction("publish", selectedRows);
                        })
                      }
                    >
                      Publish selected
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={isPending}
                      onClick={() =>
                        startTransition(() => {
                          void runAction("unpublish", selectedRows);
                        })
                      }
                    >
                      Unpublish selected
                    </DropdownMenuItem>
                  </>
                )}
                {bulkActions.map((action) => (
                  <DropdownMenuItem key={action.label} onClick={() => action.onSelect(selectedRows)}>
                    {action.label}
                  </DropdownMenuItem>
                ))}
                {statusOptions && statusOptions.length > 0 && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuLabel>Set status</DropdownMenuLabel>
                    {statusOptions.map((status) => (
                      <DropdownMenuItem
                        key={status}
                        disabled={isPending}
                        onClick={() =>
                          startTransition(() => {
                            void runStatusChange(status, selectedRows);
                          })
                        }
                      >
                        Mark as {status}
                      </DropdownMenuItem>
                    ))}
                  </>
                )}
                {deleteEnabled && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      variant="destructive"
                      disabled={isPending}
                      onClick={() => setDeleteConfirm(selectedRows)}
                    >
                      Delete selected
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {actionError && (
        <div className="border-destructive/30 bg-destructive/5 text-destructive rounded-md border px-4 py-3 text-sm">
          {actionError}
        </div>
      )}

      <div className={cn("rounded-lg border", isLoading && "opacity-60")}>
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers
                  .filter((header) => header.column.id !== "search")
                  .map((header) => (
                    <TableHead
                      key={header.id}
                      className={cn(
                        header.column.id === "select" && "w-10",
                        header.column.id === primaryColumnKey && "max-sm:min-w-48",
                      )}
                    >
                      {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
                    </TableHead>
                  ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.length ? (
              table.getRowModel().rows.map((row) => (
                <TableRow
                  key={row.id}
                  data-state={row.getIsSelected() && "selected"}
                  draggable={onRowsDragStart ? true : undefined}
                  onDragStart={(event) => onRowsDragStart?.(row.getIsSelected() ? selectedRows : [row.original], event)}
                  onDragEnd={onRowsDragEnd}
                >
                  {row
                    .getVisibleCells()
                    .filter((cell) => cell.column.id !== "search")
                    .map((cell) => (
                      <TableCell
                        key={cell.id}
                        className={cn(
                          // Let long values (e.g. titles) wrap across lines instead of
                          // forcing one very wide row. Every column centers vertically,
                          // including a wrapped multi-line title, for a consistent row.
                          "align-middle break-words whitespace-normal",
                          cell.column.id === "select" && "w-10",
                          cell.column.id === primaryColumnKey && "max-sm:min-w-48",
                        )}
                      >
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </TableCell>
                    ))}
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={tableColumns.length - 1} className="text-muted-foreground h-24 text-center">
                  No documents found.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {displayedPageCount > 1 && (
        <div className="flex items-center justify-end px-1">
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                if (isServerMode) {
                  void fetchPage(serverPage - 1, serverSort, serverSearch);
                } else {
                  table.previousPage();
                }
              }}
              disabled={isServerMode ? serverPage <= 1 || isLoading : !table.getCanPreviousPage()}
            >
              <ChevronLeft className="size-4" />
              Previous
            </Button>
            <div className="text-muted-foreground text-sm">
              Page {displayedPageIndex} of {displayedPageCount}
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                if (isServerMode) {
                  void fetchPage(serverPage + 1, serverSort, serverSearch);
                } else {
                  table.nextPage();
                }
              }}
              disabled={isServerMode ? serverPage >= serverTotalPages || isLoading : !table.getCanNextPage()}
            >
              Next
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>
      )}
      <AlertDialog open={deleteConfirm !== null} onOpenChange={(open) => !open && setDeleteConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {deleteConfirm && deleteConfirm.length === 1 ? "Delete document" : "Delete documents"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deleteRefWarning && (
                <span className="mb-2 block font-medium text-amber-600 dark:text-amber-400">{deleteRefWarning}</span>
              )}
              {deleteConfirm && deleteConfirm.length === 1
                ? "This action cannot be undone. This will permanently delete this document."
                : `This action cannot be undone. This will permanently delete ${deleteConfirm?.length ?? 0} documents.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" type="button" />}>Cancel</AlertDialogClose>
            <Button
              variant="destructive"
              onClick={() => {
                if (deleteConfirm) {
                  startTransition(() => {
                    void runAction("delete", deleteConfirm);
                  });
                }
                setDeleteConfirm(null);
              }}
            >
              Delete
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

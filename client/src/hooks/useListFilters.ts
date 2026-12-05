import type { GridPaginationModel, GridSortModel } from "@mui/x-data-grid";
import { useEffect, useState } from "react";

const pageSizeOptions = [10];

export function useListFilters(
  initialSort = "name",
  initialOrder: "asc" | "desc" = "asc",
  scopeKey = "",
) {
  const [pagination, setPagination] = useState<GridPaginationModel>({
    page: 0,
    pageSize: 10,
  });
  const [sort, setSort] = useState<GridSortModel>([
    { field: initialSort, sort: initialOrder },
  ]);
  const [search, setSearch] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [status, setStatus] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearchTerm(search.trim());
      setPagination((current) =>
        current.page ? { ...current, page: 0 } : current,
      );
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPagination((current) =>
      current.page ? { ...current, page: 0 } : current,
    );
  }, [scopeKey]);

  function resetPage() {
    setPagination((current) =>
      current.page ? { ...current, page: 0 } : current,
    );
  }

  return {
    search,
    setSearch,
    status,
    resetPage,
    changeStatus(value: string) {
      setStatus(value);
      resetPage();
    },
    params: {
      page: pagination.page + 1,
      limit: pagination.pageSize,
      search: searchTerm,
      status: status || undefined,
      sort: sort[0]?.field,
      order: sort[0]?.sort ?? undefined,
    },
    gridProps: {
      paginationMode: "server" as const,
      sortingMode: "server" as const,
      pageSizeOptions,
      rowHeight: 56,
      disableColumnFilter: true,
      disableColumnMenu: true,
      disableRowSelectionOnClick: true,
      sx: { border: 0, borderTop: 1, borderColor: "divider", borderRadius: 0 },
      paginationModel: pagination,
      onPaginationModelChange: setPagination,
      sortModel: sort,
      onSortModelChange(model: GridSortModel) {
        setSort(model);
        resetPage();
      },
    },
  };
}

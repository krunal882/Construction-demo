import { useEffect, useState } from "react";

export function useListFilters() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [status, setStatus] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearchTerm(search.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);

  function changeStatus(value: string) {
    setStatus(value);
    setPage(1);
  }

  return { page, setPage, search, setSearch, searchTerm, status, changeStatus };
}

"use client";

import { SearchIcon } from "./icons";

export default function SearchBox({
  value,
  onChange,
  label = "Search UID or account",
  placeholder = `${label}…`,
}: {
  value: string;
  onChange: (q: string) => void;
  label?: string;
  placeholder?: string;
}) {
  return (
    <label className="af-search">
      <SearchIcon size={15} />
      <input
        type="search"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
      />
    </label>
  );
}

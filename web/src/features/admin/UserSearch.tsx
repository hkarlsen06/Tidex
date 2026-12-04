import { api } from "@convex/_generated/api";
import { CirclePlus } from "lucide-react";
import { useEffect, useState } from "react";
import { Spinner } from "@/ui/Spinner";
import { type AdminUser, useRead } from "./api";
import { SearchField, UserLabel } from "./components";

/** AdminUserSearchRows: a search field and the matching users to pick from. At least 2 characters, 300 ms debounce. */
export function UserSearch({ label = "Name, email or ID", excluding = [], onSelect }: { label?: string; excluding?: string[]; onSelect: (user: AdminUser) => void }) {
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 300);
    return () => clearTimeout(timer);
  }, [text]);
  const result = useRead(api.admin.listUsers, query.length >= 2 ? { page: 1, per_page: 10, search: query } : null);
  const users = (query.length >= 2 ? (result.data?.users ?? []) : []).filter((u) => !excluding.includes(u.id));

  return (
    <div>
      <SearchField label={label} value={text} onChange={setText} />
      {result.loading && <Spinner className="mx-auto mt-3" label="Searching" />}
      {users.length > 0 && (
        <ul aria-label="Matching users" className="mt-2 overflow-hidden rounded-lg border border-separator [&>li:not(:last-child)]:border-b [&>li:not(:last-child)]:border-separator">
          {users.map((user) => (
            <li key={user.id}>
              <button
                type="button"
                onClick={() => {
                  onSelect(user);
                  setText("");
                  setQuery("");
                }}
                className="flex min-h-12 w-full items-center justify-between gap-3 px-3 py-2 text-start transition-colors hover:bg-surface-2/60"
              >
                <UserLabel user={user} />
                <CirclePlus className="size-5 shrink-0 text-link" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      {query.length >= 2 && !result.loading && users.length === 0 && <p className="mt-2 px-1 text-footnote text-text-3">No matching users</p>}
    </div>
  );
}

import { api } from "@convex/_generated/api";
import { CirclePlus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/ui/cn";
import { Spinner } from "@/ui/Spinner";
import { Swap } from "@/ui/Swap";
import { type AdminUser, useRead } from "./api";
import { Present, rowPress, SearchField, UserLabel } from "./components";

/** AdminUserSearchRows: a search field and the matching users to pick from. At least 2 characters, 300 ms debounce. */
export function UserSearch({ label = "Name, email or ID", excluding = [], onSelect }: { label?: string; excluding?: string[]; onSelect: (user: AdminUser) => void }) {
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 300);
    return () => clearTimeout(timer);
  }, [text]);
  const searching = query.length >= 2;
  const result = useRead(api.admin.listUsers, searching ? { page: 1, per_page: 10, search: query } : null);
  // Typing on keeps the last matches up until the new ones arrive, so the list doesn't blink to a
  // spinner. A cleared field forgets them, so the next search starts from its spinner.
  const kept = useRef<typeof result.data>(undefined);
  if (!searching) kept.current = undefined;
  else if (result.data) kept.current = result.data;
  const latest = searching ? (result.data ?? kept.current) : undefined;
  const users = (latest?.users ?? []).filter((u) => !excluding.includes(u.id));
  const state = !searching ? "idle" : latest === undefined ? (result.loading ? "loading" : "idle") : users.length === 0 ? "empty" : "results";
  const box = useRef<HTMLDivElement>(null);

  return (
    <div ref={box}>
      <SearchField label={label} value={text} onChange={setText} />
      {/* One place under the field for the spinner, the matches or the empty note; it grows and shrinks as they swap. */}
      <Swap id={state}>
        <Present>
          {state === "loading" && <Spinner className="mx-auto mt-3" label="Searching" />}
          {state === "results" && (
            <ul aria-label="Matching users" className="mt-2 overflow-hidden rounded-lg border border-separator [&>li:not(:last-child)]:border-b [&>li:not(:last-child)]:border-separator">
              {users.map((user) => (
                <li key={user.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onSelect(user);
                      setText("");
                      setQuery("");
                      // The matches fade out from under the pressed row, so focus goes back to the field for the next search.
                      box.current?.querySelector("input")?.focus();
                    }}
                    className={cn("flex min-h-12 w-full items-center justify-between gap-3 px-3 py-2 text-start", rowPress)}
                  >
                    <UserLabel user={user} />
                    <CirclePlus className="size-5 shrink-0 text-link" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {state === "empty" && <p className="mt-2 px-1 text-footnote text-text-3">No matching users</p>}
        </Present>
      </Swap>
    </div>
  );
}

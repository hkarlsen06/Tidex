import { api } from "@convex/_generated/api";
import { CirclePlus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ErrorBanner } from "@/ui/Banner";
import { Spinner } from "@/ui/Spinner";
import { Swap } from "@/ui/Swap";
import { type AdminUser, adminError, useRead } from "./api";
import { Present, SearchField, UserLabel } from "./components";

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
  const state = !searching ? "idle" : result.error !== undefined ? "error" : latest === undefined ? "loading" : users.length === 0 ? "empty" : "results";
  const box = useRef<HTMLDivElement>(null);

  return (
    <div ref={box}>
      <SearchField label={label} value={text} onChange={setText} />
      {/* One place under the field for the spinner, the matches or the empty note; it grows and shrinks as they swap. */}
      <Swap id={state}>
        <Present>
          {state === "loading" && <Spinner className="mx-auto mt-3" label="Searching" />}
          {state === "error" && <ErrorBanner className="mt-2">{adminError(result.error)}</ErrorBanner>}
          {state === "results" && (
            <ul aria-label="Matching users" aria-busy={result.loading || undefined} className="grouped-separators mt-2 overflow-hidden rounded-lg border border-separator">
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
                    className="row-interactive flex min-h-12 w-full items-center justify-between gap-3 px-3 py-2 text-start"
                  >
                    <UserLabel user={user} />
                    <CirclePlus className="size-5 shrink-0 text-link" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {state === "empty" && <p role="status" className="label-inset-lg mt-2 text-footnote text-text-2">No matching users</p>}
        </Present>
      </Swap>
    </div>
  );
}

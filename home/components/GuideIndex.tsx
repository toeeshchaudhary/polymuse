"use client";

import { useEffect, useState } from "react";
import { Icon } from "./Icon";

type Group = { name: string; links: { id: string; title: string; keywords: string }[] };

/** Side index for the guide, built from the same list as the page's sections. */
export default function GuideIndex({ groups }: { groups: Group[] }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState(groups[0]?.links[0]?.id);

  const q = query.trim().toLowerCase();
  const matches = groups.map((group) => ({
    ...group,
    links: group.links.filter((l) => `${l.title} ${l.keywords}`.toLowerCase().includes(q))
  }));
  const empty = matches.every((group) => !group.links.length);

  // Mark the section being read: the last one whose heading has passed the top third of the viewport.
  useEffect(() => {
    const ids = groups.flatMap((g) => g.links.map((l) => l.id));
    const sections = ids.map((id) => document.getElementById(id)).filter((el): el is HTMLElement => !!el);
    const update = () => {
      const line = innerHeight / 3;
      let active = ids[0];
      for (const el of sections) if (el.getBoundingClientRect().top <= line) active = el.id;
      if (innerHeight + scrollY >= document.documentElement.scrollHeight - 2) active = ids[ids.length - 1];
      setCurrent(active);
    };
    update();
    addEventListener("scroll", update, { passive: true });
    addEventListener("resize", update);
    return () => {
      removeEventListener("scroll", update);
      removeEventListener("resize", update);
    };
  }, [groups]);

  return (
    <aside className="guide-index" data-open={open || q.length > 0 || undefined}>
      <div className="guide-index-top">
        <span className="guide-index-title">Contents</span>
        <button
          type="button"
          className="guide-index-toggle"
          aria-expanded={open}
          aria-controls="guide-topics"
          onClick={() => setOpen(!open)}
        >
          {open ? "Hide topics" : "Show topics"}
          <Icon name="chevron" />
        </button>
      </div>
      <input
        id="filter-topics"
        type="search"
        placeholder="Filter topics"
        aria-label="Filter guide topics"
        autoComplete="off"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <nav id="guide-topics" aria-label="Guide topics">
        {matches.map(
          (group) =>
            group.links.length > 0 && (
              <div key={group.name}>
                <strong>{group.name}</strong>
                {group.links.map(({ id, title }) => (
                  <a
                    key={id}
                    href={"#" + id}
                    aria-current={current === id ? "location" : undefined}
                    onClick={() => setOpen(false)}
                  >
                    {title}
                  </a>
                ))}
              </div>
            )
        )}
        {empty && <p role="status">No matching topics. Try “inputs” or “Python”.</p>}
      </nav>
    </aside>
  );
}

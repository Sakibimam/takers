import Avatar from "./Avatar";
import type { Parent } from "@/lib/types";

export default function Post({ parent, tw, big = false }: { parent: Parent; tw?: string | null; big?: boolean }) {
  const when = parent.createdAt ? new Date(parent.createdAt) : null;
  const text = parent.text.replace(/^(@\w+\s+)+/, "");
  return (
    <figure className={"post" + (big ? " big" : "")} style={{ margin: 0 }}>
      <Avatar handle={parent.author} src={parent.avatar} size={big ? 48 : 40} />
      <div style={{ minWidth: 0 }}>
        <figcaption className="post-head">
          <b>{parent.name}</b>
          <span className="h">@{parent.author}</span>
          {when ? (
            <span className="t">
              {tw ? (
                <a className="link" href={`https://x.com/${parent.author}/status/${tw}`} target="_blank" rel="noreferrer">
                  {when.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })} on X
                </a>
              ) : when.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}
            </span>
          ) : null}
        </figcaption>
        <blockquote className="post-text" style={{ margin: "4px 0 0" }}>{text}</blockquote>
      </div>
    </figure>
  );
}

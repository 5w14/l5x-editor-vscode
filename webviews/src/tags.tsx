import * as React from "react";
import { createRoot } from "react-dom/client";
import { TagTable } from "./components/tag-table";
import { applyTheme } from "./theme";
import type { PlcDocumentMessage } from "./types";
import { vscodeApi } from "./vscodeApi";
import "./styles.css";

function TagsApp(): React.ReactElement {
  const [data, setData] = React.useState<PlcDocumentMessage>();
  const [tagBreakpoints, setTagBreakpoints] = React.useState<Array<{ path: string; access?: "write" | "change" }>>([]);

  React.useEffect(() => {
    const listener = (event: MessageEvent) => {
      if (event.data?.type === "reload") {
        window.location.reload();
        return;
      }
      if (event.data?.type === "tagBreakpoints") {
        setTagBreakpoints(event.data.breakpoints ?? []);
        return;
      }
      if (event.data?.type !== "document") return;
      setData(event.data.document);
      applyTheme(event.data.document.theme);
    };
    window.addEventListener("message", listener);
    vscodeApi.postMessage({ type: "ready" });
    return () => window.removeEventListener("message", listener);
  }, []);

  if (!data) {
    return (
      <main className="flex h-screen items-center px-3 text-muted-foreground">
        Loading tags...
      </main>
    );
  }

  return (
    <main className="h-full overflow-hidden bg-background text-foreground">
      <TagTable data={data} programName={data.programName} tagBreakpoints={tagBreakpoints} />
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<TagsApp />);

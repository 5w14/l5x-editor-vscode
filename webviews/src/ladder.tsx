import * as React from "react";
import { createRoot } from "react-dom/client";
import { LadderEditor } from "./components/ladder-editor";
import { applyTheme } from "./theme";
import type { PlcDocumentMessage } from "./types";
import { vscodeApi } from "./vscodeApi";
import { registerDefaultInstructionRenderers } from "./instruction-renderers/defaults";
import "./styles.css";

registerDefaultInstructionRenderers();

function LadderApp(): React.ReactElement {
  const [data, setData] = React.useState<PlcDocumentMessage>();

  React.useEffect(() => {
    let hasDocument = false;
    const requestDocument = () => vscodeApi.postMessage({ type: "ready" });
    const listener = (event: MessageEvent) => {
      if (event.data?.type === "reload") {
        window.location.reload();
        return;
      }
      if (event.data?.type !== "document") return;
      hasDocument = true;
      setData(event.data.document);
      applyTheme(event.data.document.theme);
    };
    window.addEventListener("message", listener);
    requestDocument();
    const retry = window.setInterval(() => {
      if (hasDocument) {
        window.clearInterval(retry);
        return;
      }
      requestDocument();
    }, 250);
    return () => {
      window.clearInterval(retry);
      window.removeEventListener("message", listener);
    };
  }, []);

  if (!data) return <Loading label="Loading ladder..." />;

  return (
    <main className="h-full overflow-hidden bg-background text-foreground">
      <LadderEditor data={data} routineId={data.routineId} />
    </main>
  );
}

function Loading({ label }: { label: string }): React.ReactElement {
  return <main className="flex h-screen items-center px-3 text-muted-foreground">{label}</main>;
}

createRoot(document.getElementById("root")!).render(<LadderApp />);

import * as React from "react";
import { createRoot } from "react-dom/client";
import { AoiEditor } from "./components/aoi-editor";
import { registerDefaultInstructionRenderers } from "./instruction-renderers/defaults";
import { applyTheme } from "./theme";
import type { PlcDocumentMessage } from "./types";
import { vscodeApi } from "./vscodeApi";
import "./styles.css";

registerDefaultInstructionRenderers();

function AoiApp(): React.ReactElement {
  const [data, setData] = React.useState<PlcDocumentMessage>();

  React.useEffect(() => {
    const listener = (event: MessageEvent) => {
      if (event.data?.type === "reload") {
        window.location.reload();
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
    return <main className="flex h-screen items-center px-3 text-muted-foreground">Loading AOI...</main>;
  }

  return (
    <main className="h-full overflow-hidden bg-background text-foreground">
      <AoiEditor aoi={data.aois.find((aoi) => aoi.id === data.aoiId) ?? data.aois[0]} />
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<AoiApp />);

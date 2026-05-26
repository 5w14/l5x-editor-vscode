import * as React from "react";
import { createRoot } from "react-dom/client";
import { DataTypeDetail, ModuleDetail } from "./components/detail-view";
import { applyTheme } from "./theme";
import type { PlcDocumentMessage } from "./types";
import { vscodeApi } from "./vscodeApi";
import "./styles.css";

function DetailApp(): React.ReactElement {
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
    return <main className="flex h-full items-center px-3 text-muted-foreground">Loading details...</main>;
  }

  return (
    <main className="h-full overflow-hidden bg-background text-foreground">
      {data.detailKind === "module" ? (
        <ModuleDetail module={data.modules.find((module) => module.id === data.moduleId)} />
      ) : (
        <DataTypeDetail dataType={data.dataTypes.find((dataType) => dataType.name === data.dataTypeName)} />
      )}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<DetailApp />);

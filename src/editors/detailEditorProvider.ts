import * as vscode from "vscode";
import type { PlcL5xDocument } from "../documents/l5xCustomDocument";
import type { DataTypeNode, ModuleNode } from "../documents/l5xSerializer";
import {
  configurePlcWebview,
  getOrCreatePlcWebviewPanel,
  plcWebviewHtml,
  postPlcDocument,
} from "./plcWebview";

export class DetailEditorProvider {
  constructor(private readonly context: vscode.ExtensionContext) {}

  async openDataType(document: PlcL5xDocument, dataType: DataTypeNode | undefined): Promise<void> {
    if (!dataType) {
      await vscode.window.showWarningMessage("Data type could not be resolved.");
      return;
    }
    const { panel, created } = getOrCreatePlcWebviewPanel({
      key: `datatype:${document.uri.toString()}:${dataType.name}`,
      viewType: "plc.detail",
      title: `UDT: ${dataType.name}`,
    });
    if (created) {
      configurePlcWebview(this.context, panel.webview);
      panel.webview.html = plcWebviewHtml(this.context, panel.webview, `UDT: ${dataType.name}`, "detail");
      panel.webview.onDidReceiveMessage(
        async (message: { type?: string }) => {
          if (message.type === "ready") {
            await postPlcDocument(panel.webview, document, {
              view: "detail",
              detailKind: "dataType",
              dataTypeName: dataType.name,
            });
          }
        },
        undefined,
        [panel],
      );
    }
    await postPlcDocument(panel.webview, document, {
      view: "detail",
      detailKind: "dataType",
      dataTypeName: dataType.name,
    });
  }

  async openModule(document: PlcL5xDocument, module: ModuleNode | undefined): Promise<void> {
    if (!module) {
      await vscode.window.showWarningMessage("Module could not be resolved.");
      return;
    }
    const { panel, created } = getOrCreatePlcWebviewPanel({
      key: `module:${document.uri.toString()}:${module.id}`,
      viewType: "plc.detail",
      title: `Module: ${module.name}`,
    });
    if (created) {
      configurePlcWebview(this.context, panel.webview);
      panel.webview.html = plcWebviewHtml(this.context, panel.webview, `Module: ${module.name}`, "detail");
      panel.webview.onDidReceiveMessage(
        async (message: { type?: string }) => {
          if (message.type === "ready") {
            await postPlcDocument(panel.webview, document, {
              view: "detail",
              detailKind: "module",
              moduleId: module.id,
            });
          }
        },
        undefined,
        [panel],
      );
    }
    await postPlcDocument(panel.webview, document, {
      view: "detail",
      detailKind: "module",
      moduleId: module.id,
    });
  }
}

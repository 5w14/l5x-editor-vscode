import * as vscode from "vscode";
import type { PlcL5xDocument } from "../documents/l5xCustomDocument";
import type { AoiNode } from "../documents/l5xSerializer";
import {
  configurePlcWebview,
  getOrCreatePlcWebviewPanel,
  plcWebviewHtml,
  postPlcDocument,
} from "./plcWebview";

export class AoiEditorProvider {
  constructor(private readonly context: vscode.ExtensionContext) {}

  async open(document: PlcL5xDocument, aoi: AoiNode | undefined): Promise<void> {
    const selectedAoi = aoi ?? document.model.aois.all[0];
    if (!selectedAoi) {
      await vscode.window.showWarningMessage("This L5X document does not contain any AOIs.");
      return;
    }

    const { panel, created } = getOrCreatePlcWebviewPanel({
      key: `aoi:${document.uri.toString()}:${selectedAoi.id}`,
      viewType: "plc.aoiEditor",
      title: selectedAoi.name,
    });

    if (created) {
      configurePlcWebview(this.context, panel.webview);
      panel.webview.html = plcWebviewHtml(this.context, panel.webview, selectedAoi.name, "aoi");
      panel.webview.onDidReceiveMessage(
        async (message: { type?: string }) => {
          if (message.type === "ready") {
            await postPlcDocument(panel.webview, document, {
              view: "aoi",
              aoiId: selectedAoi.id,
            });
          }
        },
        undefined,
        [panel],
      );
    }

    await postPlcDocument(panel.webview, document, {
      view: "aoi",
      aoiId: selectedAoi.id,
    });
  }
}

import * as vscode from "vscode";
import type { PlcTreeItem } from "./plcTreeItems";

export class PlcTreeDragAndDropController implements vscode.TreeDragAndDropController<PlcTreeItem> {
  readonly dragMimeTypes = ["application/vnd.code.tree.plcExplorer"];
  readonly dropMimeTypes = [];

  handleDrag(
    source: readonly PlcTreeItem[],
    dataTransfer: vscode.DataTransfer,
    _token: vscode.CancellationToken,
  ): void {
    dataTransfer.set(
      "application/vnd.code.tree.plcExplorer",
      new vscode.DataTransferItem(source.map((item) => item.label).join("\n")),
    );
  }
}

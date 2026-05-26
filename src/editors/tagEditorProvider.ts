import * as vscode from "vscode";
import { createTagCreateTransaction, createTagDeleteTransaction, createTagPatchTransaction } from "../documents/editTransactions";
import type { PlcL5xDocument } from "../documents/l5xCustomDocument";
import type { RuntimeManager } from "../runtime/runtimeManager";
import {
  configurePlcWebview,
  getOrCreatePlcWebviewPanel,
  plcWebviewHtml,
  postPlcDocument,
  refreshPlcDocumentWebviews,
} from "./plcWebview";

export class TagEditorProvider {
  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly runtime?: RuntimeManager,
  ) {}

  async open(document: PlcL5xDocument, programName?: string): Promise<void> {
    const title = programName ? `Tags: ${programName}` : "Controller Tags";
    const { panel, created } = getOrCreatePlcWebviewPanel({
      key: `tags:${document.uri.toString()}:${programName ?? "controller"}`,
      viewType: "plc.tagTable",
      title,
    });
    if (created) {
      configurePlcWebview(this.context, panel.webview);
      panel.webview.html = plcWebviewHtml(this.context, panel.webview, title, "tags");
      const postTagBreakpoints = async () => {
        await panel.webview.postMessage({
          type: "tagBreakpoints",
          breakpoints: this.runtime?.tagBreakpoints() ?? [],
        });
      };
      const breakpointSubscription = this.runtime?.onDidChangeTagBreakpoints(() => {
        void postTagBreakpoints();
      });
      panel.onDidDispose(() => breakpointSubscription?.dispose());
      panel.webview.onDidReceiveMessage(
        async (message: {
          type?: string;
          tagId?: string;
          tag?: Record<string, string | undefined> & { constant?: string };
          path?: string;
          access?: "write" | "change";
        }) => {
          if (message.type === "ready") {
            await postPlcDocument(panel.webview, document, { view: "tags", programName });
            await postTagBreakpoints();
          } else if (message.type === "createTag" && message.tag) {
            document.apply(
              createTagCreateTransaction(document.uri.toString(), {
                name: message.tag.name ?? "NewTag",
                dataType: message.tag.dataType ?? "DINT",
                tagType: message.tag.tagType,
                scope: programName ? "program" : "controller",
                programName,
                value: message.tag.value,
                externalAccess: message.tag.externalAccess,
                constant: message.tag.constant,
              }),
            );
            await refreshPlcDocumentWebviews(document);
            await postPlcDocument(panel.webview, document, { view: "tags", programName });
          } else if (message.type === "updateTag" && message.tagId && message.tag) {
            const current = document.model.tags.all.find((tag) => tag.id === message.tagId);
            if (!current) return;
            document.apply(
              createTagPatchTransaction(document.uri.toString(), current.id, tagDefinitionRecord(current), message.tag),
            );
            await refreshPlcDocumentWebviews(document);
            await postPlcDocument(panel.webview, document, { view: "tags", programName });
          } else if (message.type === "addTagBreakpoint" && message.path) {
            this.runtime?.addTagBreakpoint(message.path, message.access ?? "write");
            await postTagBreakpoints();
          } else if (message.type === "removeTagBreakpoint" && message.path) {
            this.runtime?.removeTagBreakpoint(message.path, message.access);
            await postTagBreakpoints();
          } else if (message.type === "deleteTag" && message.tagId) {
            const current = document.model.tags.all.find((tag) => tag.id === message.tagId);
            if (!current) return;
            document.apply(
              createTagDeleteTransaction(document.uri.toString(), current.id, current),
            );
            await refreshPlcDocumentWebviews(document);
            await postPlcDocument(panel.webview, document, { view: "tags", programName });
          } else if (message.type === "undo") {
            if (!document.undo()) return;
            await refreshPlcDocumentWebviews(document);
            await postPlcDocument(panel.webview, document, { view: "tags", programName });
          } else if (message.type === "redo") {
            if (!document.redo()) return;
            await refreshPlcDocumentWebviews(document);
            await postPlcDocument(panel.webview, document, { view: "tags", programName });
          }
        },
        undefined,
        [panel],
      );
    }
    await postPlcDocument(panel.webview, document, { view: "tags", programName });
    await panel.webview.postMessage({
      type: "tagBreakpoints",
      breakpoints: this.runtime?.tagBreakpoints() ?? [],
    });
  }
}

function tagDefinitionRecord(tag: {
  name?: string;
  tagType?: string;
  dataType?: string;
  value?: string;
  externalAccess?: string;
  constant?: string;
}): Record<string, string | undefined> {
  return {
    name: tag.name,
    tagType: tag.tagType,
    dataType: tag.dataType,
    value: tag.value,
    externalAccess: tag.externalAccess,
    constant: tag.constant,
  };
}
